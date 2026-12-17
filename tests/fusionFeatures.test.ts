import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  ConnectionConfig,
  EntityCodeLang,
  EntityCodeResponse,
  SqlSnippetItem,
} from '../shared/types';
import { analyzeSqlRisk } from '../server/core/sqlSafety';
import {
  computeColumnStats,
  decodeTimestampHint,
  detectDangerousSql,
  formatRowsForCopy,
  previewMutationSql,
} from '../src/utils/gridTools';

describe('All-in-One Database Tool Fusion Features', () => {
  let tmpDataDir: string;
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'navicat-fusion-test-'));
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

  it('supports nested connection folders CRUD without losing connections', async () => {
    const createRes = (await fetch(`${baseUrl}/api/connections/folders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '生产环境/核心库' }),
    }).then((r) => r.json())) as { folders: string[] };

    expect(createRes.folders).toContain('生产环境');
    expect(createRes.folders).toContain('生产环境/核心库');

    const moveRes = (await fetch(`${baseUrl}/api/connections/demo-shop-prod/folder`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ group: '生产环境/核心库' }),
    }).then((r) => r.json())) as { connection: ConnectionConfig; folders: string[] };

    expect(moveRes.connection.group).toBe('生产环境/核心库');

    const renameRes = (await fetch(`${baseUrl}/api/connections/folders/rename`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldPath: '生产环境', newPath: '线上集群' }),
    }).then((r) => r.json())) as { folders: string[]; connections: ConnectionConfig[] };

    expect(renameRes.folders).toContain('线上集群/核心库');
    const prod = renameRes.connections.find((c) => c.id === 'demo-shop-prod');
    expect(prod?.group).toBe('线上集群/核心库');

    const delRes = (await fetch(`${baseUrl}/api/connections/folders`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '线上集群/核心库' }),
    }).then((r) => r.json())) as { folders: string[]; connections: ConnectionConfig[] };

    expect(delRes.folders).not.toContain('线上集群/核心库');
    const prodAfterDel = delRes.connections.find((c) => c.id === 'demo-shop-prod');
    expect(prodAfterDel).toBeDefined();
    expect(prodAfterDel?.group).toBe('线上集群');
  });

  it('enforces read-only connection protection on SQL writes and grid mutations', async () => {
    const locked = (await fetch(`${baseUrl}/api/connections/demo-shop-staging/readonly`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ readOnly: true }),
    }).then((r) => r.json())) as ConnectionConfig;
    expect(locked.readOnly).toBe(true);

    // SELECT remains allowed
    const selectResp = await fetch(`${baseUrl}/api/query/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connectionId: 'demo-shop-staging',
        database: 'main',
        sql: 'SELECT COUNT(*) AS cnt FROM products;',
      }),
    });
    expect(selectResp.status).toBe(200);

    // Write SQL is blocked with 403
    const writeResp = await fetch(`${baseUrl}/api/query/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connectionId: 'demo-shop-staging',
        database: 'main',
        sql: "DELETE FROM products WHERE id = 999;",
      }),
    });
    expect(writeResp.status).toBe(403);

    // Grid mutation is blocked with 403
    const mutResp = await fetch(`${baseUrl}/api/data/demo-shop-staging/main/products/mutate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inserts: [],
        updates: [],
        deletes: [{ id: 999 }],
        keyColumns: ['id'],
      }),
    });
    expect(mutResp.status).toBe(403);

    // Unlock cleanly
    const unlocked = (await fetch(`${baseUrl}/api/connections/demo-shop-staging/readonly`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ readOnly: false }),
    }).then((r) => r.json())) as ConnectionConfig;
    expect(unlocked.readOnly).toBe(false);
  });

  it('analyzes dangerous SQL accurately and manages built-in + custom SQL snippets', () => {
    expect(analyzeSqlRisk('DELETE FROM users;').isDangerous).toBe(true);
    expect(analyzeSqlRisk("UPDATE users SET username = 'a';").isDangerous).toBe(true);
    expect(analyzeSqlRisk('DROP TABLE users;').isDangerous).toBe(true);
    expect(analyzeSqlRisk('TRUNCATE TABLE users;').isDangerous).toBe(true);

    const safeWrite = analyzeSqlRisk('DELETE FROM users WHERE id = 1;');
    expect(safeWrite.isWrite).toBe(true);
    expect(safeWrite.isDangerous).toBe(false);

    const safeComment = analyzeSqlRisk("SELECT '-- DELETE FROM users' AS note;");
    expect(safeComment.isWrite).toBe(false);
    expect(safeComment.isDangerous).toBe(false);

    expect(detectDangerousSql('DELETE FROM orders;').isDangerous).toBe(true);
    expect(detectDangerousSql('SELECT * FROM orders;').isWrite).toBe(false);
  });

  it('serves built-in snippets and supports custom snippet create/delete', async () => {
    const initial = (await fetch(`${baseUrl}/api/query/snippets`).then((r) =>
      r.json()
    )) as { snippets: SqlSnippetItem[] };
    expect(initial.snippets.length).toBeGreaterThanOrEqual(10);

    const created = (await fetch(`${baseUrl}/api/query/snippets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '自定义订单查询',
        category: '业务',
        sql: 'SELECT * FROM orders LIMIT 10;',
      }),
    }).then((r) => r.json())) as SqlSnippetItem;
    expect(created.id).toBeTruthy();

    const afterCreate = (await fetch(`${baseUrl}/api/query/snippets`).then((r) =>
      r.json()
    )) as { snippets: SqlSnippetItem[] };
    expect(afterCreate.snippets.some((s) => s.id === created.id)).toBe(true);

    const del = (await fetch(`${baseUrl}/api/query/snippets/${created.id}`, {
      method: 'DELETE',
    }).then((r) => r.json())) as { ok: boolean };
    expect(del.ok).toBe(true);
  });

  it('generates TypeScript, Java, Go, Python, and Prisma entity code from table schema', async () => {
    const langs: { lang: EntityCodeLang; expectText: string }[] = [
      { lang: 'typescript', expectText: 'export interface Orders' },
      { lang: 'java', expectText: 'public class Orders' },
      { lang: 'go', expectText: 'type Orders struct' },
      { lang: 'python', expectText: 'class Orders:' },
      { lang: 'prisma', expectText: 'model Orders {' },
    ];

    for (const item of langs) {
      const res = (await fetch(`${baseUrl}/api/premium/codegen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connectionId: 'demo-shop-prod',
          database: 'main',
          tableName: 'orders',
          lang: item.lang,
          camelCase: true,
          includeComments: true,
        }),
      }).then((r) => r.json())) as EntityCodeResponse;

      expect(res.code).toContain(item.expectText);
      expect(res.code.toLowerCase()).toContain('orderno');
    }
  });

  it('formats grid copy formats, computes column stats, decodes timestamps, and previews mutation SQL', () => {
    const sampleRows = [
      { id: 1, status: 'paid', amount: 100 },
      { id: 2, status: 'paid', amount: 250 },
      { id: 3, status: 'shipped', amount: null },
    ];

    expect(
      formatRowsForCopy('in_list', {
        tableName: 'orders',
        columns: ['id', 'status', 'amount'],
        rows: sampleRows,
        activeCol: 'id',
      })
    ).toBe('IN (1, 2, 3)');

    expect(
      formatRowsForCopy('insert_sql', {
        tableName: 'orders',
        columns: ['id', 'status'],
        rows: sampleRows.slice(0, 1),
      })
    ).toContain('INSERT INTO "orders" ("id", "status") VALUES (1, \'paid\');');

    expect(
      formatRowsForCopy('markdown', {
        tableName: 'orders',
        columns: ['id', 'status'],
        rows: sampleRows.slice(0, 1),
      })
    ).toContain('| id | status |\n| --- | --- |\n| 1 | paid |');

    expect(
      JSON.parse(
        formatRowsForCopy('json', {
          tableName: 'orders',
          columns: ['id', 'amount'],
          rows: sampleRows.slice(2, 3),
        })
      )[0]
    ).toEqual({ id: 3, amount: null });

    expect(
      formatRowsForCopy('csv', {
        tableName: 'orders',
        columns: ['id', 'status'],
        rows: sampleRows.slice(0, 1),
      })
    ).toBe('id,status\n1,paid');

    const stats = computeColumnStats(sampleRows, 'amount');
    expect(stats.nonNull).toBe(2);
    expect(stats.distinct).toBe(2);
    expect(stats.sum).toBe(350);
    expect(stats.avg).toBe(175);
    expect(stats.min).toBe(100);
    expect(stats.max).toBe(250);

    expect(decodeTimestampHint(1700000000)).toBeTruthy();
    expect(decodeTimestampHint(1700000000000)).toBeTruthy();
    expect(decodeTimestampHint(42)).toBeNull();

    const preview = previewMutationSql('orders', {
      inserts: [{ status: 'pending' }],
      updates: [{ key: { id: 1 }, changes: { status: 'completed' } }],
      deletes: [{ id: 9 }],
      keyColumns: ['id'],
    });
    expect(preview).toHaveLength(3);
    expect(preview[0]).toContain('INSERT INTO "orders"');
    expect(preview[1]).toContain('UPDATE "orders" SET "status" = \'completed\' WHERE "id" = 1;');
    expect(preview[2]).toContain('DELETE FROM "orders" WHERE "id" = 9;');
  });
});
