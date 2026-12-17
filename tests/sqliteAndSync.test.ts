import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConnectionConfig } from '../shared/types';
import { compareData, deploySyncStatements } from '../server/core/dataSync';
import { seedTempDemoFilesForTest } from '../server/core/demoSeeder';
import {
  dumpDatabaseSql,
  exportRows,
  parseImportFile,
  splitSqlStatements,
} from '../server/core/importExport';
import { compareStructure } from '../server/core/structureSync';
import { generateAlterTableStatements } from '../server/core/tableDesigner';
import { SqliteDriver } from '../server/drivers/sqlite';

describe('SQLite Driver, Filter, Data Sync, Structure Sync, and Import/Export E2E', () => {
  let tmpDir: string;
  let prodDriver: SqliteDriver;
  let stagingDriver: SqliteDriver;

  const makeConn = (id: string, filePath: string): ConnectionConfig => ({
    id,
    name: id,
    engine: 'sqlite',
    filePath,
    database: 'main',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'navicat-studio-e2e-'));
    const { prodPath, stagingPath } = await seedTempDemoFilesForTest(tmpDir);
    prodDriver = new SqliteDriver(makeConn('prod', prodPath));
    stagingDriver = new SqliteDriver(makeConn('staging', stagingPath));
    await Promise.all([prodDriver.connect(), stagingDriver.connect()]);
  });

  afterAll(async () => {
    await Promise.all([prodDriver.close(), stagingDriver.close()]);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('introspects schema, queries with visual filter + sort, and mutates rows', async () => {
    const summary = await prodDriver.getDatabaseSummary('main');
    expect(summary.tables.map((t) => t.name)).toContain('products');
    expect(summary.views.map((v) => v.name)).toContain('v_order_summary');
    expect(summary.triggers.map((t) => t.name)).toContain('trg_order_audit');

    const filtered = await prodDriver.queryTableData('main', 'products', {
      page: 1,
      pageSize: 50,
      filters: [
        { id: 'f1', enabled: true, logic: 'AND', field: 'price', operator: '>=', value: '200' },
        { id: 'f2', enabled: true, logic: 'AND', field: 'is_active', operator: '=', value: '1' },
      ],
      sorts: [{ field: 'price', direction: 'DESC' }],
    });
    expect(filtered.totalCount).toBeGreaterThan(0);
    expect(filtered.rows.every((r) => Number(r.price) >= 200)).toBe(true);

    // Mutate batch: insert -> update -> delete
    const mutRes = await prodDriver.mutateTableRows('main', 'categories', {
      inserts: [
        {
          id: 99,
          name: 'Test Category',
          slug: 'test-cat',
          parent_id: null,
          sort_order: 99,
          created_at: '2026-03-08 00:00:00',
        },
      ],
      updates: [{ key: { id: 99 }, changes: { name: 'Updated Category' } }],
      deletes: [],
      keyColumns: ['id'],
    });
    expect(mutRes.inserted).toBe(1);
    expect(mutRes.updated).toBe(1);

    const check = await prodDriver.executeSql(
      'main',
      'SELECT name FROM categories WHERE id = 99'
    );
    expect(check[0].rows[0].name).toBe('Updated Category');

    await prodDriver.mutateTableRows('main', 'categories', {
      inserts: [],
      updates: [],
      deletes: [{ id: 99 }],
      keyColumns: ['id'],
    });
  });

  it('compares structure between prod and staging and deploys structure sync', async () => {
    const subDir = fs.mkdtempSync(path.join(tmpDir, 'struct-'));
    const { prodPath, stagingPath } = await seedTempDemoFilesForTest(subDir);
    const pDrv = new SqliteDriver(makeConn('prod-s', prodPath));
    const sDrv = new SqliteDriver(makeConn('staging-s', stagingPath));
    await Promise.all([pDrv.connect(), sDrv.connect()]);

    try {
      const before = await compareStructure(pDrv, sDrv, {
        source: { connectionId: 'prod-s', database: 'main' },
        target: { connectionId: 'staging-s', database: 'main' },
        options: {
          compareTables: true,
          compareViews: true,
          compareTriggers: true,
          compareIndexes: true,
          compareForeignKeys: true,
          includeDrops: true,
          useTransaction: false,
        },
      });

      expect(before.summary.createCount).toBeGreaterThan(0); // audit_logs, trg_order_audit
      expect(before.summary.alterCount).toBeGreaterThan(0); // users, products, v_order_summary
      expect(before.summary.dropCount).toBeGreaterThan(0); // feature_flags

      const allStmts = before.objects.flatMap((o) => o.statements);
      const deployRes = await deploySyncStatements(
        sDrv,
        'main',
        allStmts,
        false,
        true
      );
      expect(deployRes.failed).toBe(0);

      const after = await compareStructure(pDrv, sDrv, {
        source: { connectionId: 'prod-s', database: 'main' },
        target: { connectionId: 'staging-s', database: 'main' },
        options: {
          compareTables: true,
          compareViews: true,
          compareTriggers: true,
          compareIndexes: true,
          compareForeignKeys: true,
          includeDrops: true,
          useTransaction: false,
        },
      });

      expect(after.summary.createCount).toBe(0);
      expect(after.summary.alterCount).toBe(0);
      expect(after.summary.dropCount).toBe(0);
    } finally {
      await Promise.all([pDrv.close(), sDrv.close()]);
    }
  });

  it('compares data between prod and staging and deploys data sync to 0 diffs', async () => {
    const subDir = fs.mkdtempSync(path.join(tmpDir, 'data-'));
    const { prodPath, stagingPath } = await seedTempDemoFilesForTest(subDir);
    const pDrv = new SqliteDriver(makeConn('prod-d', prodPath));
    const sDrv = new SqliteDriver(makeConn('staging-d', stagingPath));
    await Promise.all([pDrv.connect(), sDrv.connect()]);

    try {
      const before = await compareData(pDrv, sDrv, {
        source: { connectionId: 'prod-d', database: 'main' },
        target: { connectionId: 'staging-d', database: 'main' },
        options: {
          includeInsert: true,
          includeUpdate: true,
          includeDelete: true,
          ignoreCase: false,
          trimStrings: false,
          useTransaction: true,
        },
      });

      expect(
        before.summary.insertCount +
          before.summary.updateCount +
          before.summary.deleteCount
      ).toBeGreaterThan(0);

      const stmts = before.tables.flatMap((t) =>
        t.rows.map((r) => r.sql).filter((s): s is string => Boolean(s))
      );
      const deployRes = await deploySyncStatements(
        sDrv,
        'main',
        stmts,
        true,
        true
      );
      expect(deployRes.failed).toBe(0);

      const after = await compareData(pDrv, sDrv, {
        source: { connectionId: 'prod-d', database: 'main' },
        target: { connectionId: 'staging-d', database: 'main' },
        options: {
          includeInsert: true,
          includeUpdate: true,
          includeDelete: true,
          ignoreCase: false,
          trimStrings: false,
          useTransaction: true,
        },
      });

      expect(after.summary.insertCount).toBe(0);
      expect(after.summary.updateCount).toBe(0);
      expect(after.summary.deleteCount).toBe(0);
    } finally {
      await Promise.all([pDrv.close(), sDrv.close()]);
    }
  });

  it('exports & imports CSV/JSON/XLSX and dumps/re-runs SQL cleanly', async () => {
    const data = await prodDriver.queryTableData('main', 'categories', {
      page: 1,
      pageSize: 100,
    });
    const cols = data.columns.map((c) => c.name);

    for (const fmt of ['csv', 'json', 'xlsx'] as const) {
      const exported = exportRows(fmt, 'categories', 'sqlite', 'main', cols, data.rows);
      const parsed = parseImportFile(fmt, exported.buffer.toString('base64'));
      expect(parsed.preview.totalRows).toBe(data.rows.length);
    }

    const dumpSql = await dumpDatabaseSql(prodDriver, 'main', {
      includeStructure: true,
      includeData: true,
    });
    expect(dumpSql).toContain('CREATE TABLE');
    expect(dumpSql).toContain('INSERT INTO');

    const stmts = splitSqlStatements(dumpSql);
    expect(stmts.some((s) => s.includes('CREATE TRIGGER'))).toBe(true);

    // Execute dumped SQL into a fresh SQLite DB file
    const clonePath = path.join(tmpDir, 'restored_clone.sqlite');
    const cloneDriver = new SqliteDriver(makeConn('clone', clonePath));
    await cloneDriver.connect();
    const restoreRes = await deploySyncStatements(cloneDriver, 'main', stmts, false, false);
    expect(restoreRes.failed).toBe(0);

    const cloneSummary = await cloneDriver.getDatabaseSummary('main');
    expect(cloneSummary.tables.length).toBeGreaterThanOrEqual(6);
    await cloneDriver.close();
  });

  it('applies table designer alter statements on real SQLite table', async () => {
    const orig = await prodDriver.getTableStructure('main', 'categories');
    const draft = {
      ...orig,
      columns: [
        ...orig.columns,
        {
          name: 'icon_name',
          type: 'TEXT',
          rawType: 'TEXT',
          nullable: true,
          primaryKey: false,
          autoIncrement: false,
          ordinalPosition: orig.columns.length + 1,
        },
      ],
    };
    const stmts = generateAlterTableStatements('sqlite', 'main', orig, draft);
    const res = await deploySyncStatements(prodDriver, 'main', stmts, false, false);
    expect(res.failed).toBe(0);
    const updated = await prodDriver.getTableStructure('main', 'categories');
    expect(updated.columns.some((c) => c.name === 'icon_name')).toBe(true);
  });
});
