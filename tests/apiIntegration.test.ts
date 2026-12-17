import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('Express REST API Integration', () => {
  let tmpDataDir: string;
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'navicat-api-test-'));
    process.env.NAVICAT_STUDIO_DATA_DIR = tmpDataDir;
    const { startServer } = await import('../server/index');
    const started = await startServer(0);
    server = started.server;
    baseUrl = `http://127.0.0.1:${started.port}`;
  });

  afterAll(async () => {
    const { connectionManager } = await import('../server/drivers/connectionManager');
    await connectionManager.closeAll();
    await new Promise<void>((res) => server.close(() => res()));
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
    delete process.env.NAVICAT_STUDIO_DATA_DIR;
  });

  it('serves health and seeds demo Shop_Prod + Shop_Staging SQLite connections', async () => {
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    expect(health.ok).toBe(true);

    const connRes = await fetch(`${baseUrl}/api/connections`).then((r) => r.json());
    expect(connRes.connections.length).toBeGreaterThanOrEqual(2);
    const prod = connRes.connections.find(
      (c: { id: string }) => c.id === 'demo-shop-prod'
    );
    expect(prod).toBeDefined();

    // Test connection
    const testRes = await fetch(`${baseUrl}/api/connections/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'demo-shop-prod' }),
    }).then((r) => r.json());
    expect(testRes.ok).toBe(true);
    expect(testRes.serverVersion).toContain('SQLite');
  });

  it('runs object summary, visual filter query, SQL explain, and data/structure compare over HTTP', async () => {
    const sumRes = await fetch(
      `${baseUrl}/api/objects/demo-shop-prod/main/summary`
    ).then((r) => r.json());
    expect(sumRes.tables.some((t: { name: string }) => t.name === 'products')).toBe(
      true
    );

    const gridRes = await fetch(
      `${baseUrl}/api/data/demo-shop-prod/main/products/query`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          page: 1,
          pageSize: 20,
          filters: [
            {
              id: '1',
              enabled: true,
              logic: 'AND',
              field: 'name',
              operator: 'contains',
              value: 'Monitor',
            },
          ],
        }),
      }
    ).then((r) => r.json());
    expect(gridRes.rows.length).toBeGreaterThanOrEqual(2);
    expect(gridRes.filterSqlPreview).toContain('LIKE');

    const execRes = await fetch(`${baseUrl}/api/query/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connectionId: 'demo-shop-prod',
        database: 'main',
        sql: 'SELECT COUNT(*) AS cnt FROM orders;',
      }),
    }).then((r) => r.json());
    expect(execRes.results[0].rows[0].cnt).toBe(8);

    const diffRes = await fetch(`${baseUrl}/api/sync/data/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: { connectionId: 'demo-shop-prod', database: 'main' },
        target: { connectionId: 'demo-shop-staging', database: 'main' },
        options: {
          includeInsert: true,
          includeUpdate: true,
          includeDelete: true,
          ignoreCase: false,
          trimStrings: false,
          useTransaction: true,
        },
      }),
    }).then((r) => r.json());
    expect(diffRes.summary.updateCount).toBeGreaterThan(0);

    const structRes = await fetch(`${baseUrl}/api/sync/structure/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: { connectionId: 'demo-shop-prod', database: 'main' },
        target: { connectionId: 'demo-shop-staging', database: 'main' },
        options: {
          compareTables: true,
          compareViews: true,
          compareTriggers: true,
          compareIndexes: true,
          compareForeignKeys: true,
          includeDrops: true,
          useTransaction: false,
        },
      }),
    }).then((r) => r.json());
    expect(structRes.summary.alterCount).toBeGreaterThan(0);
  });
});
