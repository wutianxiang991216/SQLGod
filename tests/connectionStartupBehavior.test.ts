import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnectionConfig } from '../shared/types';
import { useAppStore } from '../src/store/useAppStore';

describe('Lazy Connection & Database Opening Behavior', () => {
  const originalFetch = globalThis.fetch;
  let requestedUrls: string[] = [];

  const demoSqliteConn: ConnectionConfig = {
    id: 'demo-shop-prod',
    name: 'Shop_Prod (SQLite)',
    engine: 'sqlite',
    group: 'Demo Workspace',
    filePath: 'C:/tmp/shop_prod.sqlite',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  beforeEach(() => {
    requestedUrls = [];
    useAppStore.setState({
      connections: [],
      folders: [],
      openIds: [],
      connectionVersions: {},
      databasesByConn: {},
      summaryByConnDb: {},
      structuresByKey: {},
      expandedNodes: {},
      loadingNodes: {},
      selection: null,
      statusMessage: '就绪',
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);

      if (url === '/api/connections') {
        return new Response(
          JSON.stringify({
            connections: [demoSqliteConn],
            folders: ['Demo Workspace'],
            openIds: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url === '/api/connections/demo-shop-prod/open') {
        return new Response(
          JSON.stringify({ ok: true, version: 'SQLite 3.45', latencyMs: 1 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url === '/api/objects/demo-shop-prod/databases') {
        return new Response(
          JSON.stringify({ databases: [{ name: 'main' }, { name: 'temp_analytics' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url === '/api/connections/demo-shop-prod/close') {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/summary')) {
        return new Response(
          JSON.stringify({
            database: 'main',
            tables: [{ name: 'products', rowCount: 10 }],
            views: [],
            functions: [],
            triggers: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ error: `Unexpected URL: ${url}` }), {
        status: 404,
      });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('does not auto-open the first SQLite connection or load any database on startup', async () => {
    await useAppStore.getState().loadConnections();
    const state = useAppStore.getState();

    expect(state.connections).toHaveLength(1);
    expect(state.openIds).toEqual([]);
    expect(state.selection).toBeNull();
    expect(requestedUrls).toEqual(['/api/connections']);
    expect(requestedUrls.some((u) => u.includes('/open') || u.includes('/summary'))).toBe(false);
  });

  it('loads only the database list when opening a connection without auto-opening any database', async () => {
    await useAppStore.getState().loadConnections();
    requestedUrls = [];

    await useAppStore.getState().openConnection('demo-shop-prod');
    const state = useAppStore.getState();

    expect(state.openIds).toEqual(['demo-shop-prod']);
    expect(state.databasesByConn['demo-shop-prod']).toEqual([
      { name: 'main' },
      { name: 'temp_analytics' },
    ]);
    expect(state.expandedNodes['conn:demo-shop-prod']).toBe(true);
    expect(state.expandedNodes['db:demo-shop-prod:main']).toBeUndefined();
    expect(state.expandedNodes['cat:demo-shop-prod:main:tables']).toBeUndefined();
    expect(state.summaryByConnDb).toEqual({});
    expect(state.selection).toEqual({
      type: 'connection',
      connectionId: 'demo-shop-prod',
    });
    expect(requestedUrls).toEqual([
      '/api/connections/demo-shop-prod/open',
      '/api/objects/demo-shop-prod/databases',
    ]);
  });

  it('clears expanded database states and cached summaries when closing a connection', async () => {
    await useAppStore.getState().loadConnections();
    await useAppStore.getState().openConnection('demo-shop-prod');
    await useAppStore.getState().loadDatabaseSummary('demo-shop-prod', 'main');
    useAppStore.getState().setExpandNode('db:demo-shop-prod:main', true);
    useAppStore.getState().setExpandNode('cat:demo-shop-prod:main:tables', true);
    useAppStore.getState().setSelection({
      type: 'database',
      connectionId: 'demo-shop-prod',
      database: 'main',
    });

    await useAppStore.getState().closeConnection('demo-shop-prod');
    const state = useAppStore.getState();

    expect(state.openIds).toEqual([]);
    expect(state.expandedNodes['conn:demo-shop-prod']).toBe(false);
    expect(state.expandedNodes['db:demo-shop-prod:main']).toBeUndefined();
    expect(state.expandedNodes['cat:demo-shop-prod:main:tables']).toBeUndefined();
    expect(state.summaryByConnDb['demo-shop-prod::main']).toBeUndefined();
    expect(state.selection).toEqual({
      type: 'connection',
      connectionId: 'demo-shop-prod',
    });
  });
});
