import crypto from 'crypto';
import type {
  AutomationJob,
  AutomationRunLog,
  DataSyncOptions,
  StructureSyncOptions,
} from '../../shared/types';
import { connectionManager } from '../drivers/connectionManager';
import { getConnectionWithSecrets } from '../store/connectionStore';
import {
  appendAutomationLog,
  listAutomationJobs,
  saveAutomationJob,
} from '../store/premiumStore';
import { createBackup } from './backupManager';
import { compareData, deploySyncStatements } from './dataSync';
import { executeDataTransfer } from './dataTransfer';
import { compareStructure } from './structureSync';

let schedulerTimer: NodeJS.Timeout | null = null;
const activeJobs = new Set<string>();

export async function runAutomationJob(jobId: string): Promise<AutomationRunLog> {
  const job = listAutomationJobs().find((j) => j.id === jobId);
  if (!job) throw new Error(`批处理作业不存在: ${jobId}`);
  if (activeJobs.has(jobId)) throw new Error(`作业 "${job.name}" 正在运行中`);

  activeJobs.add(jobId);
  const startedAt = new Date().toISOString();
  const jobStart = Date.now();
  const stepLogs: AutomationRunLog['stepLogs'] = [];
  let overallStatus: 'success' | 'error' = 'success';

  try {
    for (const step of job.steps) {
      if (!step.enabled) {
        stepLogs.push({
          stepName: step.name,
          type: step.type,
          status: 'skipped',
          message: '步骤已禁用，跳过执行',
          durationMs: 0,
        });
        continue;
      }

      const stepStart = Date.now();
      try {
        let message = '完成';
        const cfg = step.config || {};

        if (step.type === 'query') {
          const connId = String(cfg.connectionId || '');
          const db = String(cfg.database || 'main');
          const sql = String(cfg.sql || '');
          const driver = await connectionManager.getOrOpenDriver(connId);
          const results = await driver.executeSql(db, sql);
          const err = results.find((r) => r.error)?.error;
          if (err) throw new Error(err);
          const rows = results.reduce((acc, r) => acc + r.rows.length, 0);
          message = `执行 ${results.length} 条语句，返回 ${rows} 行`;
        } else if (step.type === 'backup') {
          const connId = String(cfg.connectionId || '');
          const db = String(cfg.database || 'main');
          const driver = await connectionManager.getOrOpenDriver(connId);
          const meta = getConnectionWithSecrets(connId);
          if (!meta) throw new Error('连接不存在');
          const snap = await createBackup(driver, meta, db, {
            name: cfg.backupName ? String(cfg.backupName) : undefined,
            comment: cfg.comment ? String(cfg.comment) : `自动化作业: ${job.name}`,
          });
          message = `备份已创建: ${snap.name} (${snap.tables.length} 张表)`;
        } else if (step.type === 'data_sync') {
          const srcConn = String(cfg.sourceConnectionId || '');
          const srcDb = String(cfg.sourceDatabase || 'main');
          const tgtConn = String(cfg.targetConnectionId || '');
          const tgtDb = String(cfg.targetDatabase || 'main');
          const [sd, td] = await Promise.all([
            connectionManager.getOrOpenDriver(srcConn),
            connectionManager.getOrOpenDriver(tgtConn),
          ]);
          const opts: DataSyncOptions = {
            includeInsert: cfg.includeInsert !== false,
            includeUpdate: cfg.includeUpdate !== false,
            includeDelete: cfg.includeDelete !== false,
            ignoreCase: Boolean(cfg.ignoreCase),
            trimStrings: Boolean(cfg.trimStrings),
            useTransaction: cfg.useTransaction !== false,
          };
          const diff = await compareData(sd, td, {
            source: { connectionId: srcConn, database: srcDb },
            target: { connectionId: tgtConn, database: tgtDb },
            options: opts,
          });
          const stmts = diff.tables.flatMap((t) =>
            t.rows.map((r) => r.sql).filter((s): s is string => Boolean(s))
          );
          if (stmts.length > 0) {
            const dep = await deploySyncStatements(td, tgtDb, stmts, opts.useTransaction, true);
            if (dep.failed > 0) throw new Error(`同步失败 ${dep.failed} 条`);
          }
          message = `数据同步完成，执行 ${stmts.length} 条变更语句`;
        } else if (step.type === 'structure_sync') {
          const srcConn = String(cfg.sourceConnectionId || '');
          const srcDb = String(cfg.sourceDatabase || 'main');
          const tgtConn = String(cfg.targetConnectionId || '');
          const tgtDb = String(cfg.targetDatabase || 'main');
          const [sd, td] = await Promise.all([
            connectionManager.getOrOpenDriver(srcConn),
            connectionManager.getOrOpenDriver(tgtConn),
          ]);
          const opts: StructureSyncOptions = {
            compareTables: true,
            compareViews: true,
            compareTriggers: true,
            compareIndexes: true,
            compareForeignKeys: true,
            includeDrops: cfg.includeDrops !== false,
            useTransaction: false,
          };
          const diff = await compareStructure(sd, td, {
            source: { connectionId: srcConn, database: srcDb },
            target: { connectionId: tgtConn, database: tgtDb },
            options: opts,
          });
          const stmts = diff.objects.flatMap((o) => o.statements);
          if (stmts.length > 0) {
            const dep = await deploySyncStatements(td, tgtDb, stmts, false, true);
            if (dep.failed > 0) throw new Error(`结构同步失败 ${dep.failed} 条`);
          }
          message = `结构同步完成，执行 ${stmts.length} 条 DDL`;
        } else if (step.type === 'data_transfer') {
          const srcConn = String(cfg.sourceConnectionId || '');
          const srcDb = String(cfg.sourceDatabase || 'main');
          const tgtConn = String(cfg.targetConnectionId || '');
          const tgtDb = String(cfg.targetDatabase || 'main');
          const [sd, td] = await Promise.all([
            connectionManager.getOrOpenDriver(srcConn),
            connectionManager.getOrOpenDriver(tgtConn),
          ]);
          const sum = await sd.getDatabaseSummary(srcDb);
          const tables = Array.isArray(cfg.tables) && cfg.tables.length > 0
            ? (cfg.tables as string[])
            : sum.tables.map((t) => t.name);
          const res = await executeDataTransfer(sd, td, {
            source: { connectionId: srcConn, database: srcDb },
            target: { connectionId: tgtConn, database: tgtDb },
            tables,
            options: {
              createTable: true,
              dropBeforeCreate: Boolean(cfg.dropBeforeCreate),
              transferData: true,
              transferIndexes: true,
              transferForeignKeys: true,
              continueOnError: true,
              useTransaction: true,
            },
          });
          message = `传输 ${res.succeededTables}/${res.totalTables} 张表 (${res.totalRows} 行)`;
        }

        stepLogs.push({
          stepName: step.name,
          type: step.type,
          status: 'success',
          message,
          durationMs: Date.now() - stepStart,
        });
      } catch (err) {
        overallStatus = 'error';
        stepLogs.push({
          stepName: step.name,
          type: step.type,
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
          durationMs: Date.now() - stepStart,
        });
      }
    }
  } finally {
    activeJobs.delete(jobId);
  }

  const finishedAt = new Date().toISOString();
  const log: AutomationRunLog = {
    id: crypto.randomUUID(),
    jobId: job.id,
    jobName: job.name,
    startedAt,
    finishedAt,
    durationMs: Date.now() - jobStart,
    status: overallStatus,
    stepLogs,
  };

  saveAutomationJob({
    ...job,
    lastRunAt: finishedAt,
    lastStatus: overallStatus,
  } as AutomationJob);
  appendAutomationLog(log);

  return log;
}

function isJobScheduled(job: AutomationJob): boolean {
  return Boolean(job.enabled && job.intervalMinutes && job.intervalMinutes > 0);
}

/**
 * Starts the 60s scheduler only while at least one enabled job has an interval,
 * and stops it immediately when none remain.
 */
export function syncAutomationScheduler(): void {
  const jobs = listAutomationJobs();
  if (!jobs.some(isJobScheduled)) {
    stopAutomationScheduler();
    return;
  }
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    const scheduled = listAutomationJobs().filter(isJobScheduled);
    if (scheduled.length === 0) {
      stopAutomationScheduler();
      return;
    }
    const now = Date.now();
    for (const job of scheduled) {
      const last = job.lastRunAt ? new Date(job.lastRunAt).getTime() : 0;
      if (now - last >= (job.intervalMinutes as number) * 60_000) {
        runAutomationJob(job.id).catch(() => {});
      }
    }
  }, 60_000);
  schedulerTimer.unref?.();
}

export function startAutomationScheduler(): void {
  syncAutomationScheduler();
}

export function stopAutomationScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
