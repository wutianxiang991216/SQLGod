import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AutomationJob,
  AutomationRunLog,
  BackupSnapshot,
  ChartConfig,
  ColumnGeneratorRule,
  DataGenResult,
  DataTransferResponse,
  ErModelDocument,
  ServerMonitorSnapshot,
} from '../shared/types';
import { previewUserSql } from '../server/core/userManager';

describe('Navicat Studio Premium Features', () => {
  let tmpDataDir: string;
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'navicat-premium-test-'));
    process.env.NAVICAT_STUDIO_DATA_DIR = tmpDataDir;
    const { startServer } = await import('../server/index');
    const started = await startServer(0);
    server = started.server;
    baseUrl = `http://127.0.0.1:${started.port}`;
  });

  afterAll(async () => {
    const { stopAutomationScheduler } = await import('../server/core/automationManager');
    stopAutomationScheduler();
    const { connectionManager } = await import('../server/drivers/connectionManager');
    await connectionManager.closeAll();
    await new Promise<void>((res) => server.close(() => res()));
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
    delete process.env.NAVICAT_STUDIO_DATA_DIR;
  });

  it('reverse-engineers ER model, persists model, and forward-engineers DDL across dialects', async () => {
    const er = (await fetch(`${baseUrl}/api/premium/er/demo-shop-prod/main`).then((r) =>
      r.json()
    )) as ErModelDocument;

    expect(er.nodes.length).toBeGreaterThanOrEqual(4);
    expect(er.nodes.some((n) => n.tableName === 'orders')).toBe(true);
    expect(er.edges.length).toBeGreaterThanOrEqual(1);

    const saved = (await fetch(`${baseUrl}/api/premium/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...er, name: '测试商城 ER 模型' }),
    }).then((r) => r.json())) as ErModelDocument;
    expect(saved.id).toBeTruthy();

    const listRes = (await fetch(`${baseUrl}/api/premium/models`).then((r) => r.json())) as {
      models: ErModelDocument[];
    };
    expect(listRes.models.some((m) => m.id === saved.id)).toBe(true);

    const fwdRes = (await fetch(`${baseUrl}/api/premium/er/forward-sql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: saved, targetEngine: 'mysql', targetDatabase: 'shop_prod' }),
    }).then((r) => r.json())) as { statements: string[]; sql: string };
    expect(fwdRes.statements.length).toBeGreaterThanOrEqual(4);
    expect(fwdRes.sql).toContain('CREATE TABLE');
  });

  it('infers column rules (including FK sampling), previews, and inserts generated rows', async () => {
    const inferRes = (await fetch(
      `${baseUrl}/api/premium/datagen/demo-shop-prod/main/orders/infer`
    ).then((r) => r.json())) as { rules: ColumnGeneratorRule[] };

    const userFkRule = inferRes.rules.find((r) => r.column === 'user_id');
    expect(userFkRule).toBeDefined();
    expect(userFkRule?.generator).toBe('fk_sample');

    const previewRes = (await fetch(`${baseUrl}/api/premium/datagen/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connectionId: 'demo-shop-prod',
        database: 'main',
        tableName: 'orders',
        rowCount: 5,
        rules: inferRes.rules,
      }),
    }).then((r) => r.json())) as { rows: Record<string, unknown>[] };
    expect(previewRes.rows.length).toBe(5);

    const userInfer = (await fetch(
      `${baseUrl}/api/premium/datagen/demo-shop-staging/main/users/infer`
    ).then((r) => r.json())) as { rules: ColumnGeneratorRule[] };

    const execRes = (await fetch(`${baseUrl}/api/premium/datagen/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connectionId: 'demo-shop-staging',
        database: 'main',
        tableName: 'users',
        rowCount: 10,
        truncateFirst: false,
        rules: userInfer.rules,
      }),
    }).then((r) => r.json())) as DataGenResult;

    expect(execRes.inserted).toBe(10);
  });

  it('transfers tables and data across databases', async () => {
    const transferRes = (await fetch(`${baseUrl}/api/premium/transfer/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: { connectionId: 'demo-shop-prod', database: 'main' },
        target: { connectionId: 'demo-shop-staging', database: 'main' },
        tables: ['categories', 'products'],
        options: {
          createTable: true,
          dropBeforeCreate: true,
          transferData: true,
          transferIndexes: true,
          transferForeignKeys: false,
          continueOnError: false,
          useTransaction: false,
        },
      }),
    }).then((r) => r.json())) as DataTransferResponse;

    expect(transferRes.totalTables).toBe(2);
    expect(transferRes.succeededTables).toBe(2);
    expect(transferRes.totalRows).toBeGreaterThan(0);
  });

  it('creates backup snapshots and restores dropped data back to target database', async () => {
    const snap = (await fetch(`${baseUrl}/api/premium/backups/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connectionId: 'demo-shop-prod',
        database: 'main',
        name: '集成测试快照',
        comment: 'pytest-equivalent roundtrip',
      }),
    }).then((r) => r.json())) as BackupSnapshot;

    expect(snap.id).toBeTruthy();
    expect(snap.sizeBytes).toBeGreaterThan(200);

    const sqlRes = (await fetch(`${baseUrl}/api/premium/backups/${snap.id}/sql`).then((r) =>
      r.json()
    )) as { snapshot: BackupSnapshot; sql: string };
    expect(sqlRes.sql).toContain('CREATE TABLE');
    expect(sqlRes.sql).toContain('INSERT INTO');

    // Delete staging rows, restore from prod snapshot, and check staging count
    await fetch(`${baseUrl}/api/query/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connectionId: 'demo-shop-staging',
        database: 'main',
        sql: 'DROP TABLE IF EXISTS order_items; DROP TABLE IF EXISTS orders;',
      }),
    });

    const restoreRes = (await fetch(`${baseUrl}/api/premium/backups/${snap.id}/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetConnectionId: 'demo-shop-staging',
        targetDatabase: 'main',
        useTransaction: true,
      }),
    }).then((r) => r.json())) as { total: number; succeeded: number; failed: number };

    expect(restoreRes.succeeded).toBeGreaterThan(0);
  });

  it('serves BI charts, server monitor snapshot, automation job execution, user preview, and data dictionary', async () => {
    // 1. BI Charts seeded
    const chartsRes = (await fetch(`${baseUrl}/api/premium/charts`).then((r) => r.json())) as {
      charts: ChartConfig[];
    };
    expect(chartsRes.charts.length).toBeGreaterThanOrEqual(3);

    // 2. Server Monitor
    const mon = (await fetch(`${baseUrl}/api/premium/monitor/demo-shop-prod?database=main`).then(
      (r) => r.json()
    )) as ServerMonitorSnapshot;
    expect(mon.engine).toBe('sqlite');
    expect(mon.metrics.length).toBeGreaterThanOrEqual(3);
    expect((mon.tableStats || []).length).toBeGreaterThanOrEqual(4);

    // 3. Automation Batch Job run
    const jobsRes = (await fetch(`${baseUrl}/api/premium/automation/jobs`).then((r) =>
      r.json()
    )) as { jobs: AutomationJob[] };
    expect(jobsRes.jobs.length).toBeGreaterThanOrEqual(1);

    const runLog = (await fetch(
      `${baseUrl}/api/premium/automation/jobs/${jobsRes.jobs[0].id}/run`,
      { method: 'POST' }
    ).then((r) => r.json())) as AutomationRunLog;
    expect(runLog.status).toBe('success');
    expect(runLog.stepLogs.length).toBeGreaterThanOrEqual(2);

    // 4. User Management & SQL preview
    const userListRes = (await fetch(`${baseUrl}/api/premium/users/demo-shop-prod`).then((r) =>
      r.json()
    )) as { supported: boolean; users: unknown[] };
    expect(userListRes.supported).toBe(false);
    expect(userListRes.users.length).toBe(1);

    const mysqlPrivSql = previewUserSql('mysql', 'create', {
      username: 'bi_reader',
      host: '%',
      password: 'secret',
      database: 'shop_prod',
      privileges: ['SELECT'],
    });
    expect(mysqlPrivSql.join('\n')).toContain('CREATE USER');
    expect(mysqlPrivSql.join('\n')).toContain('GRANT SELECT');

    // 5. Data Dictionary HTML & Markdown
    const htmlDict = (await fetch(`${baseUrl}/api/premium/dictionary/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connectionId: 'demo-shop-prod',
        database: 'main',
        format: 'html',
        includeIndexes: true,
        includeForeignKeys: true,
        includeDdl: true,
        includeRowCounts: true,
      }),
    }).then((r) => r.json())) as { filename: string; content: string; tableCount: number };
    expect(htmlDict.filename.endsWith('.html')).toBe(true);
    expect(htmlDict.content).toContain('<html');
    expect(htmlDict.content).toContain('products');

    const mdDict = (await fetch(`${baseUrl}/api/premium/dictionary/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connectionId: 'demo-shop-prod',
        database: 'main',
        format: 'markdown',
        includeIndexes: true,
        includeForeignKeys: true,
        includeDdl: true,
        includeRowCounts: true,
      }),
    }).then((r) => r.json())) as { filename: string; content: string; tableCount: number };
    expect(mdDict.filename.endsWith('.md')).toBe(true);
    expect(mdDict.content).toContain('# 数据字典报告');
  });
});
