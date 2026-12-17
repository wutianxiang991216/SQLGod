import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { BackupSnapshot, ConnectionConfig, SyncDeployResponse } from '../../shared/types';
import type { DatabaseDriver } from '../drivers/types';
import { getAppDataDir } from '../store/appData';
import { listBackupsMeta, saveBackupsMeta } from '../store/premiumStore';
import { deploySyncStatements } from './dataSync';
import { dumpDatabaseSql, splitSqlStatements } from './importExport';

function getBackupsDir(): string {
  const dir = path.join(getAppDataDir(), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export async function createBackup(
  driver: DatabaseDriver,
  connMeta: ConnectionConfig,
  database: string,
  options: { name?: string; tables?: string[]; comment?: string }
): Promise<BackupSnapshot> {
  const id = crypto.randomUUID();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const name = options.name?.trim() || `${connMeta.name}_${database}_${stamp}`;

  const summary = await driver.getDatabaseSummary(database);
  const includedTables =
    options.tables && options.tables.length > 0
      ? options.tables
      : summary.tables.map((t) => t.name);

  const sql = await dumpDatabaseSql(driver, database, {
    tables: includedTables,
    includeStructure: true,
    includeData: true,
  });

  const connDir = path.join(getBackupsDir(), connMeta.id);
  fs.mkdirSync(connDir, { recursive: true });
  const filePath = path.join(connDir, `${id}.sql`);
  fs.writeFileSync(filePath, sql, 'utf8');

  const snapshot: BackupSnapshot = {
    id,
    name,
    connectionId: connMeta.id,
    connectionName: connMeta.name,
    database,
    engine: driver.engine,
    tables: includedTables,
    filePath,
    sizeBytes: Buffer.byteLength(sql, 'utf8'),
    comment: options.comment,
    createdAt: new Date().toISOString(),
  };

  const list = listBackupsMeta();
  list.unshift(snapshot);
  saveBackupsMeta(list);
  return snapshot;
}

export function listBackups(connectionId?: string): BackupSnapshot[] {
  const all = listBackupsMeta();
  return connectionId ? all.filter((b) => b.connectionId === connectionId) : all;
}

export function readBackupSql(backupId: string): { snapshot: BackupSnapshot; sql: string } {
  const snapshot = listBackupsMeta().find((b) => b.id === backupId);
  if (!snapshot) throw new Error('备份记录不存在');
  if (!fs.existsSync(snapshot.filePath)) throw new Error('备份文件已被移动或删除');
  const sql = fs.readFileSync(snapshot.filePath, 'utf8');
  return { snapshot, sql };
}

export async function restoreBackup(
  driver: DatabaseDriver,
  backupId: string,
  targetDatabase: string,
  useTransaction = false
): Promise<SyncDeployResponse> {
  const { sql } = readBackupSql(backupId);
  const statements = splitSqlStatements(sql);
  return deploySyncStatements(driver, targetDatabase, statements, useTransaction, true);
}

export function deleteBackup(backupId: string): boolean {
  const all = listBackupsMeta();
  const target = all.find((b) => b.id === backupId);
  if (!target) return false;
  try {
    if (fs.existsSync(target.filePath)) fs.unlinkSync(target.filePath);
  } catch {
    // ignore file deletion failure
  }
  saveBackupsMeta(all.filter((b) => b.id !== backupId));
  return true;
}
