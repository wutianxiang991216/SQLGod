import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConnectionConfig } from '../shared/types';
import { compileEsFilter } from '../server/core/filterCompiler';
import { ElasticsearchDriver } from '../server/drivers/elasticsearch';
import { isEsRequestMutating } from '../server/routes/elasticsearch';

interface MockDoc {
  _id: string;
  _source: Record<string, unknown>;
}

interface MockIndexData {
  mappings: Record<string, unknown>;
  settings: Record<string, unknown>;
  docs: MockDoc[];
}

function createMockEsServer(requiredApiKey = 'secret-es-key-123') {
  const indices = new Map<string, MockIndexData>();
  indices.set('orders_idx', {
    mappings: {
      properties: {
        order_no: { type: 'keyword' },
        status: {
          type: 'text',
          fields: { keyword: { type: 'keyword', ignore_above: 256 } },
        },
        amount: { type: 'double' },
        customer: {
          properties: {
            name: { type: 'keyword' },
          },
        },
      },
    },
    settings: {
      index: {
        number_of_shards: '1',
        number_of_replicas: '0',
      },
    },
    docs: [
      {
        _id: 'ord-1',
        _source: {
          order_no: 'ORD-1001',
          status: 'completed',
          amount: 299.5,
          customer: { name: 'Alice' },
        },
      },
      {
        _id: 'ord-2',
        _source: {
          order_no: 'ORD-1002',
          status: 'paid',
          amount: 120,
          customer: { name: 'Bob' },
        },
      },
    ],
  });
  indices.set('.kibana_task_manager', {
    mappings: { properties: { taskId: { type: 'keyword' } } },
    settings: { index: { number_of_shards: '1', number_of_replicas: '0' } },
    docs: [],
  });

  let lastSearchBody: Record<string, unknown> | null = null;
  let seq = 10;

  const server = http.createServer(async (req, res) => {
    const auth = req.headers.authorization || '';
    if (requiredApiKey && auth !== `ApiKey ${requiredApiKey}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { type: 'security_exception', reason: 'missing api key' } }));
      return;
    }

    const rawUrl = req.url || '/';
    const [pathnameRaw] = rawUrl.split('?');
    const pathname = decodeURIComponent(pathnameRaw);
    const method = (req.method || 'GET').toUpperCase();

    const chunks: Buffer[] = [];
    for await (const ch of req) {
      chunks.push(ch as Buffer);
    }
    const rawBody = Buffer.concat(chunks).toString('utf8').trim();
    let jsonBody: Record<string, unknown> = {};
    if (rawBody) {
      try {
        jsonBody = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        jsonBody = {};
      }
    }

    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };

    if (method === 'GET' && pathname === '/') {
      return send(200, {
        name: 'es-node-1',
        cluster_name: 'mock-es-cluster',
        version: { number: '8.15.0', distribution: 'elasticsearch' },
      });
    }

    if (method === 'GET' && pathname === '/_cluster/health') {
      return send(200, {
        cluster_name: 'mock-es-cluster',
        status: 'green',
        number_of_nodes: 1,
        number_of_data_nodes: 1,
        active_primary_shards: 2,
        active_shards: 2,
        unassigned_shards: 0,
      });
    }

    if (method === 'GET' && pathname === '/_cat/indices') {
      return send(
        200,
        Array.from(indices.entries()).map(([name, info]) => ({
          index: name,
          health: 'green',
          status: 'open',
          pri: '1',
          rep: '0',
          'docs.count': String(info.docs.length),
          'store.size': String(1024 + info.docs.length * 512),
        }))
      );
    }

    if (method === 'GET' && pathname === '/_cat/aliases') {
      return send(200, [{ alias: 'orders_live', index: 'orders_idx' }]);
    }

    if (method === 'GET' && pathname === '/_cat/nodes') {
      return send(200, [
        {
          name: 'es-node-1',
          ip: '127.0.0.1',
          'node.role': 'cdfhilmrstw',
          master: '*',
          'heap.percent': '42',
          'ram.percent': '58',
          cpu: '7',
          load_1m: '0.45',
        },
      ]);
    }

    if (method === 'POST' && pathname === '/_sql') {
      return send(200, {
        columns: [
          { name: 'order_no', type: 'keyword' },
          { name: 'amount', type: 'double' },
        ],
        rows: [
          ['ORD-1001', 299.5],
          ['ORD-1002', 120],
        ],
      });
    }

    if (method === 'POST' && pathname === '/_reindex') {
      const srcName = String((jsonBody.source as { index?: string })?.index || '');
      const destName = String((jsonBody.dest as { index?: string })?.index || '');
      const src = indices.get(srcName);
      const dst = indices.get(destName);
      if (src && dst) {
        dst.docs = src.docs.map((d) => ({ ...d, _source: structuredClone(d._source) }));
      }
      return send(200, { total: src?.docs.length || 0 });
    }

    const parts = pathname.split('/').filter(Boolean);
    if (parts.length === 1) {
      const idxName = parts[0];
      if (method === 'PUT') {
        indices.set(idxName, {
          mappings: (jsonBody.mappings as Record<string, unknown>) || { properties: {} },
          settings: (jsonBody.settings as Record<string, unknown>) || {
            index: { number_of_shards: '1', number_of_replicas: '0' },
          },
          docs: [],
        });
        return send(200, { acknowledged: true, index: idxName });
      }
      if (method === 'DELETE') {
        indices.delete(idxName);
        return send(200, { acknowledged: true });
      }
    }

    if (parts.length >= 2) {
      const idxName = parts[0];
      const action = parts[1];
      const idxData = indices.get(idxName);
      if (!idxData) {
        return send(404, { error: { type: 'index_not_found_exception', reason: `no such index [${idxName}]` } });
      }

      if (method === 'GET' && action === '_mapping') {
        return send(200, { [idxName]: { mappings: idxData.mappings } });
      }
      if (method === 'GET' && action === '_settings') {
        return send(200, { [idxName]: { settings: idxData.settings } });
      }
      if (method === 'GET' && action === '_alias') {
        return send(200, { [idxName]: { aliases: {} } });
      }
      if (method === 'GET' && action === '_stats') {
        return send(200, { indices: { [idxName]: { total: { docs: { count: idxData.docs.length } } } } });
      }

      if (method === 'POST' && action === '_search') {
        lastSearchBody = jsonBody;
        const from = Number(jsonBody.from || 0);
        const size = Number(jsonBody.size ?? 100);
        const sliced = idxData.docs.slice(from, from + size);
        return send(200, {
          took: 2,
          hits: {
            total: { value: idxData.docs.length, relation: 'eq' },
            hits: sliced.map((d) => ({
              _index: idxName,
              _id: d._id,
              _score: 1.0,
              _source: d._source,
            })),
          },
        });
      }

      if (action === '_doc') {
        if (method === 'POST') {
          const newId = `gen-${++seq}`;
          idxData.docs.push({ _id: newId, _source: jsonBody });
          return send(201, { _index: idxName, _id: newId, result: 'created' });
        }
        if (method === 'PUT' && parts[2]) {
          const docId = parts[2];
          const existingIdx = idxData.docs.findIndex((d) => d._id === docId);
          if (existingIdx >= 0) idxData.docs[existingIdx]._source = jsonBody;
          else idxData.docs.push({ _id: docId, _source: jsonBody });
          return send(201, { _index: idxName, _id: docId, result: 'created' });
        }
        if (method === 'DELETE' && parts[2]) {
          idxData.docs = idxData.docs.filter((d) => d._id !== parts[2]);
          return send(200, { _index: idxName, _id: parts[2], result: 'deleted' });
        }
      }

      if (method === 'POST' && action === '_update' && parts[2]) {
        const doc = idxData.docs.find((d) => d._id === parts[2]);
        if (doc && jsonBody.doc && typeof jsonBody.doc === 'object') {
          doc._source = { ...doc._source, ...(jsonBody.doc as Record<string, unknown>) };
        }
        return send(200, { _index: idxName, _id: parts[2], result: 'updated' });
      }

      if (method === 'POST' && action === '_delete_by_query') {
        const count = idxData.docs.length;
        idxData.docs = [];
        return send(200, { deleted: count });
      }
    }

    return send(404, { error: 'Not found' });
  });

  return {
    server,
    getLastSearchBody: () => lastSearchBody,
  };
}

describe('Elasticsearch Driver, Filter DSL Compiler & API Integration', () => {
  let mockEs: ReturnType<typeof createMockEsServer>;
  let esPort = 0;
  let apiServer: http.Server;
  let apiBaseUrl = '';
  let tmpDataDir = '';

  beforeAll(async () => {
    mockEs = createMockEsServer('secret-es-key-123');
    await new Promise<void>((resolve) => {
      mockEs.server.listen(0, '127.0.0.1', () => {
        const addr = mockEs.server.address();
        esPort = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });

    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'navicat-es-test-'));
    process.env.NAVICAT_STUDIO_DATA_DIR = tmpDataDir;
    const { createApp } = await import('../server/index');
    const app = createApp();
    await new Promise<void>((resolve) => {
      apiServer = app.listen(0, '127.0.0.1', () => {
        const addr = apiServer.address();
        const p = typeof addr === 'object' && addr ? addr.port : 0;
        apiBaseUrl = `http://127.0.0.1:${p}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    const { connectionManager } = await import('../server/drivers/connectionManager');
    await connectionManager.closeAll();
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) => mockEs.server.close(() => resolve()));
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
    delete process.env.NAVICAT_STUDIO_DATA_DIR;
  });

  it('compiles FilterConditions into accurate Elasticsearch Query DSL with .keyword support', () => {
    expect(compileEsFilter([])).toEqual({ match_all: {} });

    const kwFields = new Set(['status', 'title']);
    const dsl = compileEsFilter(
      [
        { id: '1', enabled: true, logic: 'AND', field: 'status', operator: '=', value: 'completed' },
        { id: '2', enabled: true, logic: 'AND', field: 'amount', operator: 'between', value: '100', value2: '500' },
        { id: '3', enabled: true, logic: 'OR', field: 'title', operator: 'contains', value: 'vip*' },
      ],
      kwFields
    );

    expect(dsl).toEqual({
      bool: {
        should: [
          {
            bool: {
              must: [
                { term: { 'status.keyword': 'completed' } },
                { range: { amount: { gte: 100, lte: 500 } } },
              ],
            },
          },
          {
            wildcard: {
              'title.keyword': { value: '*vip\\**', case_insensitive: true },
            },
          },
        ],
        minimum_should_match: 1,
      },
    });
  });

  it('detects mutating vs read-only ES REST calls accurately', () => {
    expect(isEsRequestMutating('GET', '/_cluster/health')).toBe(false);
    expect(isEsRequestMutating('POST', '/orders/_search?typed_keys=true')).toBe(false);
    expect(isEsRequestMutating('POST', '/_sql?format=json')).toBe(false);
    expect(isEsRequestMutating('POST', '/orders/_doc')).toBe(true);
    expect(isEsRequestMutating('PUT', '/new_idx')).toBe(true);
    expect(isEsRequestMutating('DELETE', '/orders_idx')).toBe(true);
  });

  it('operates ElasticsearchDriver end-to-end (ping, mappings, search, mutate, REST & ES SQL)', async () => {
    const config: ConnectionConfig = {
      id: 'es-direct',
      name: 'Mock ES',
      engine: 'elasticsearch',
      host: '127.0.0.1',
      port: esPort,
      apiKey: 'secret-es-key-123',
      createdAt: '',
      updatedAt: '',
    };
    const driver = new ElasticsearchDriver(config);
    await driver.connect();

    const ping = await driver.ping();
    expect(ping.version).toContain('Elasticsearch 8.15.0');
    expect(ping.version).toContain('mock-es-cluster');

    const dbs = await driver.listDatabases();
    expect(dbs.map((d) => d.name)).toEqual(['indices', 'system_indices']);

    const summary = await driver.getDatabaseSummary('indices');
    expect(summary.tables.some((t) => t.name === 'orders_idx')).toBe(true);
    expect(summary.tables.some((t) => t.name === '.kibana_task_manager')).toBe(false);
    expect(summary.views.some((v) => v.name === 'orders_live')).toBe(true);

    const struct = await driver.getTableStructure('indices', 'orders_idx');
    expect(struct.columns.map((c) => c.name)).toEqual([
      '_id',
      'order_no',
      'status',
      'amount',
      'customer.name',
    ]);

    const grid = await driver.queryTableData('indices', 'orders_idx', {
      page: 1,
      pageSize: 50,
      filters: [{ id: 'f1', enabled: true, logic: 'AND', field: 'status', operator: '=', value: 'completed' }],
      sorts: [{ field: 'status', direction: 'ASC' }],
    });
    expect(grid.totalCount).toBe(2);
    expect(grid.rows[0]._id).toBe('ord-1');
    expect(grid.rows[0]['customer.name']).toBe('Alice');
    expect(mockEs.getLastSearchBody()?.sort).toEqual([
      { 'status.keyword': { order: 'asc', unmapped_type: 'keyword' } },
    ]);

    // Mutate: insert, update, delete
    const mutRes = await driver.mutateTableRows('indices', 'orders_idx', {
      inserts: [{ _id: 'ord-3', order_no: 'ORD-1003', status: 'pending', amount: 88 }],
      updates: [{ key: { _id: 'ord-2' }, changes: { status: 'shipped' } }],
      deletes: [{ _id: 'ord-1' }],
      keyColumns: ['_id'],
    });
    expect(mutRes.inserted).toBe(1);
    expect(mutRes.updated).toBe(1);
    expect(mutRes.deleted).toBe(1);

    // Execute Dev Tools REST & ES SQL through executeSql
    const restRes = await driver.executeSql('indices', 'GET /_cluster/health');
    expect(restRes[0].rows[0].status).toBe('green');

    const sqlRes = await driver.executeSql('indices', 'SELECT order_no, amount FROM orders_idx');
    expect(sqlRes[0].rows.length).toBe(2);
    expect(sqlRes[0].rows[0].order_no).toBe('ORD-1001');

    // Create & drop index
    await driver.createEsIndex('logs_2026', { settings: { number_of_shards: 1 } });
    const overview = await driver.getEsClusterOverview();
    expect(overview.indices.some((i) => i.index === 'logs_2026')).toBe(true);
    await driver.dropTable('indices', 'logs_2026');

    await driver.close();
  });

  it('serves /api/es endpoints, masks apiKey, and enforces Read-Only lock', async () => {
    // 1. Test connection
    const testRes = await fetch(`${apiBaseUrl}/api/connections/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        engine: 'elasticsearch',
        uri: `http://127.0.0.1:${esPort}`,
        apiKey: 'secret-es-key-123',
      }),
    }).then((r) => r.json());
    expect(testRes.ok).toBe(true);
    expect(testRes.serverVersion).toContain('8.15.0');

    // 2. Create Read-Only ES connection and verify apiKey is masked on response
    const created = await fetch(`${apiBaseUrl}/api/connections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'ES Prod Cluster',
        engine: 'elasticsearch',
        host: '127.0.0.1',
        port: esPort,
        apiKey: 'secret-es-key-123',
        readOnly: true,
      }),
    }).then((r) => r.json());
    expect(created.hasApiKey).toBe(true);
    expect(created.apiKey).not.toBe('secret-es-key-123');

    // 3. Overview & read-only _search work
    const overview = await fetch(`${apiBaseUrl}/api/es/${created.id}/overview`).then((r) => r.json());
    expect(overview.status).toBe('green');
    expect(overview.nodes.length).toBe(1);

    const searchRes = await fetch(`${apiBaseUrl}/api/es/${created.id}/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        method: 'POST',
        path: '/orders_idx/_search',
        body: { query: { match_all: {} } },
      }),
    }).then((r) => r.json());
    expect(searchRes.ok).toBe(true);

    // 4. Mutating calls blocked with HTTP 403 while readOnly is true
    const blockedPut = await fetch(`${apiBaseUrl}/api/es/${created.id}/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        method: 'PUT',
        path: '/should_block',
        body: {},
      }),
    });
    expect(blockedPut.status).toBe(403);

    const blockedCreate = await fetch(`${apiBaseUrl}/api/es/${created.id}/index`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'should_block' }),
    });
    expect(blockedCreate.status).toBe(403);
  });
});
