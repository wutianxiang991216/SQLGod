import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLOUD_SYNC_SECRET_UNCHANGED,
  createDefaultCloudSyncConfig,
  type CloudSyncPayload,
} from '../shared/cloudSync';
import {
  decryptSyncEnvelope,
  encryptSyncEnvelope,
  mergeKeyedCollection,
  parseSyncEnvelope,
  restoreCloudSyncBackup,
  runCloudSync,
  testCloudSync,
} from '../server/core/cloudSyncManager';
import { createCloudSyncProvider } from '../server/core/cloudSyncProviders';
import { connectionManager } from '../server/drivers/connectionManager';
import {
  listPreSyncBackups,
  readCloudSyncState,
  readRawCloudSyncConfig,
  sanitizeCloudSyncConfig,
  saveCloudSyncConfig,
} from '../server/store/cloudSyncStore';
import {
  BUILTIN_SQL_SNIPPETS,
  appendQueryHistory,
  createConnection,
  createConnectionFolder,
  deleteSavedQuery,
  getConnectionWithSecrets,
  listConnectionFolders,
  listConnectionsForClient,
  listCustomSqlSnippets,
  listFilterPresets,
  listQueryHistory,
  listSavedQueries,
  listSqlSnippets,
  saveFilterPreset,
  saveSavedQuery,
  saveSqlSnippet,
  updateConnection,
} from '../server/store/connectionStore';
import { resetKeyCacheForTests } from '../server/store/crypto';
import { readUserPreferences, saveUserPreferencesPatch } from '../server/store/preferencesStore';
import {
  deleteChart,
  listErModels,
  listRawAutomationJobs,
  listRawCharts,
  saveAutomationJob,
  saveChart,
  saveErModel,
} from '../server/store/premiumStore';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function useDataDir(dir: string): void {
  process.env.NAVICAT_STUDIO_DATA_DIR = dir;
  resetKeyCacheForTests();
}

const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Cloud Sync E2EE, 3-Way Merge, Providers, and Routes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await connectionManager.closeAll();
    delete process.env.NAVICAT_STUDIO_DATA_DIR;
    resetKeyCacheForTests();
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('encrypts and decrypts payloads with scrypt + AES-256-GCM and rejects wrong passphrase or tampering', () => {
    const payload: CloudSyncPayload = {
      connections: [
        {
          id: 'c1',
          name: 'Prod MySQL',
          engine: 'mysql',
          host: '10.20.30.40',
          port: 3306,
          username: 'root',
          password: 'super-secret-db-password',
          createdAt: '2026-12-17T00:00:00.000Z',
          updatedAt: '2026-12-17T00:00:00.000Z',
        },
      ],
      folders: ['生产环境'],
      savedQueries: [],
      sqlSnippets: [],
      filterPresets: [],
      history: [],
      preferences: { theme: 'dark' },
      erModels: [],
      charts: [],
      automationJobs: [],
    };

    const env = encryptSyncEnvelope(payload, 'CorrectSyncPass!99', {
      updatedAt: '2026-12-17T08:00:00.000Z',
      deviceId: 'dev-a',
      deviceName: 'OfficePC',
      appVersion: '1.3.0',
      revision: 1,
      counts: { connections: 1 },
      includesSecrets: true,
    });

    const serialized = JSON.stringify(env);
    expect(serialized).not.toContain('super-secret-db-password');
    expect(serialized).not.toContain('10.20.30.40');

    const parsed = parseSyncEnvelope(serialized);
    const decrypted = decryptSyncEnvelope(parsed, 'CorrectSyncPass!99');
    expect(decrypted.connections[0].password).toBe('super-secret-db-password');
    expect(decrypted.preferences.theme).toBe('dark');

    expect(() => decryptSyncEnvelope(parsed, 'WrongPassphrase')).toThrow(/密码错误|损坏/);

    const tampered = parseSyncEnvelope(serialized);
    const chars = tampered.ciphertext.split('');
    chars[0] = chars[0] === 'A' ? 'B' : 'A';
    tampered.ciphertext = chars.join('');
    expect(() => decryptSyncEnvelope(tampered, 'CorrectSyncPass!99')).toThrow(/校验和|损坏|错误/);
  });

  it('performs bidirectional 3-way cross-machine sync across all 10 scopes, re-encrypts secrets, remaps demo SQLite paths, and skips no-op uploads', async () => {
    const dirA = makeTempDir('sqlgod-cs-a-');
    const dirB = makeTempDir('sqlgod-cs-b-');
    const cloudDir = makeTempDir('sqlgod-cs-cloud-');

    // Machine A setup
    useDataDir(dirA);
    saveCloudSyncConfig({
      enabled: true,
      provider: 'folder',
      deviceName: 'CompanyPC',
      syncPassphrase: 'shared-team-passphrase',
      includeSecrets: true,
      folder: { dirPath: cloudDir, fileName: 'sqlgod-sync.enc.json' },
    });

    createConnectionFolder('公司/核心库');
    const connA = createConnection({
      id: 'conn-prod',
      name: '核心业务库',
      engine: 'mysql',
      group: '公司/核心库',
      color: 'red',
      colorLabel: '生产',
      host: 'db.company.internal',
      port: 3306,
      username: 'admin',
      password: 'mysql-secret-a',
      apiKey: 'api-key-a',
      ssh: {
        enabled: true,
        host: 'bastion.company.internal',
        port: 22,
        username: 'ops',
        authMethod: 'password',
        password: 'ssh-pwd-a',
        passphrase: 'ssh-key-pass-a',
      },
    });
    createConnection({
      id: 'demo-shop-prod',
      name: 'Shop_Prod (SQLite)',
      engine: 'sqlite',
      filePath: path.join(dirA, 'demo-databases', 'shop_prod.db'),
    });
    const q1 = saveSavedQuery({
      id: 'q1',
      name: '订单日统计',
      connectionId: connA.id,
      database: 'shop',
      sql: 'SELECT COUNT(*) FROM orders;',
    });
    const qToDelete = saveSavedQuery({
      id: 'q-del',
      name: '临时查询',
      connectionId: connA.id,
      database: 'shop',
      sql: 'SELECT 1;',
    });
    saveSqlSnippet({
      name: '分页查询模板',
      category: '常用',
      sql: 'SELECT * FROM tbl LIMIT 20 OFFSET 0;',
    });
    saveFilterPreset({
      name: '待支付订单',
      connectionId: connA.id,
      database: 'shop',
      tableName: 'orders',
      conditions: [
        { id: 'f1', enabled: true, logic: 'AND', field: 'status', operator: '=', value: 'pending' },
      ],
    });
    appendQueryHistory({
      connectionId: connA.id,
      connectionName: connA.name,
      database: 'shop',
      sql: 'SELECT NOW();',
      status: 'success',
      durationMs: 12,
    });
    saveUserPreferencesPatch({
      theme: 'dark',
      uiZoom: 1.15,
      fontSettings: { editorFontSize: 15 },
    });
    saveErModel({
      id: 'er1',
      name: '电商核心模型',
      connectionId: connA.id,
      database: 'shop',
      tables: [],
      relations: [],
    });
    const chart1 = saveChart({
      id: 'ch1',
      name: 'GMV 趋势',
      connectionId: connA.id,
      database: 'shop',
      sql: 'SELECT 1;',
      chartType: 'line',
      xField: 'd',
      yFields: ['v'],
      aggregation: 'none',
    });
    saveAutomationJob({
      id: 'job1',
      name: '每日巡检',
      enabled: false,
      intervalMinutes: 0,
      steps: [],
    });

    const firstA = await runCloudSync('sync');
    expect(firstA.result.uploaded).toBe(true);
    expect(firstA.result.remoteCreated).toBe(true);
    expect(firstA.result.revision).toBe(1);

    // Ensure Machine B has its own distinct secret.key
    useDataDir(dirB);
    saveCloudSyncConfig({
      enabled: true,
      provider: 'folder',
      deviceName: 'HomePC',
      syncPassphrase: 'shared-team-passphrase',
      includeSecrets: true,
      folder: { dirPath: cloudDir, fileName: 'sqlgod-sync.enc.json' },
    });

    const firstB = await runCloudSync('sync');
    expect(firstB.result.localChanged).toBe(true);
    expect(firstB.result.uploaded).toBe(false);
    expect(firstB.result.revision).toBe(1);

    // Verify secrets decrypted & re-encrypted with B's secret.key + demo SQLite remapped + snippets non-duplicated
    const bProd = getConnectionWithSecrets('conn-prod');
    expect(bProd?.password).toBe('mysql-secret-a');
    expect(bProd?.apiKey).toBe('api-key-a');
    expect(bProd?.ssh?.password).toBe('ssh-pwd-a');
    expect(bProd?.ssh?.passphrase).toBe('ssh-key-pass-a');
    expect(bProd?.colorLabel).toBe('生产');

    const bDemo = getConnectionWithSecrets('demo-shop-prod');
    expect(bDemo?.filePath).toBe(path.join(dirB, 'demo-databases', 'shop_prod.db'));
    expect(fs.readFileSync(path.join(dirA, 'secret.key'), 'utf8')).not.toBe(
      fs.readFileSync(path.join(dirB, 'secret.key'), 'utf8')
    );

    expect(listConnectionFolders()).toContain('公司/核心库');
    expect(listSavedQueries().map((q) => q.id)).toEqual(expect.arrayContaining([q1.id, qToDelete.id]));
    expect(listCustomSqlSnippets()).toHaveLength(1);
    expect(listSqlSnippets().filter((s) => s.builtin)).toHaveLength(BUILTIN_SQL_SNIPPETS.length);
    expect(listSqlSnippets()).toHaveLength(BUILTIN_SQL_SNIPPETS.length + 1);
    expect(listFilterPresets()).toHaveLength(1);
    expect(listQueryHistory()).toHaveLength(1);
    expect(readUserPreferences().theme).toBe('dark');
    expect(readUserPreferences().fontSettings?.editorFontSize).toBe(15);
    expect(listErModels()).toHaveLength(1);
    expect(listRawCharts()).toHaveLength(4);
    expect(listRawCharts().some((c) => c.id === chart1.id)).toBe(true);
    expect(listRawAutomationJobs()).toHaveLength(2);
    expect(listRawAutomationJobs().some((j) => j.id === 'job1')).toBe(true);

    // Immediate second sync on Machine B must be a pure no-op
    const noopB = await runCloudSync('sync');
    expect(noopB.result.uploaded).toBe(false);
    expect(noopB.result.localChanged).toBe(false);
    expect(noopB.result.revision).toBe(1);

    // Concurrent changes & deletions on both machines after base sync timestamp
    await waitMs(25);
    useDataDir(dirA);
    deleteSavedQuery(qToDelete.id);
    saveSavedQuery({
      id: 'q-a-new',
      name: '公司新增查询',
      connectionId: connA.id,
      database: 'shop',
      sql: 'SELECT 42;',
    });
    const syncA2 = await runCloudSync('sync');
    expect(syncA2.result.uploaded).toBe(true);
    expect(syncA2.result.revision).toBe(2);

    await waitMs(25);
    useDataDir(dirB);
    updateConnection(connA.id, { name: '核心业务库-家里改名', password: 'updated-pwd-b' });
    deleteChart(chart1.id);
    const syncB2 = await runCloudSync('sync');
    expect(syncB2.result.uploaded).toBe(true);
    expect(syncB2.result.localChanged).toBe(true);
    expect(syncB2.result.revision).toBe(3);

    // Pull merged state back onto Machine A
    useDataDir(dirA);
    const syncA3 = await runCloudSync('sync');
    expect(syncA3.result.localChanged).toBe(true);
    expect(syncA3.result.revision).toBe(3);
    expect(getConnectionWithSecrets(connA.id)?.name).toBe('核心业务库-家里改名');
    expect(getConnectionWithSecrets(connA.id)?.password).toBe('updated-pwd-b');
    expect(listSavedQueries().some((q) => q.id === qToDelete.id)).toBe(false);
    expect(listSavedQueries().some((q) => q.id === 'q-a-new')).toBe(true);
    expect(listRawCharts().some((c) => c.id === chart1.id)).toBe(false);
    expect(listRawCharts()).toHaveLength(3);

    // Switching targetFingerprint resets baseIds without silently deleting local connections
    const cloudDir2 = makeTempDir('sqlgod-cs-cloud2-');
    saveCloudSyncConfig({
      folder: { dirPath: cloudDir2, fileName: 'sqlgod-sync.enc.json' },
    });
    const syncSwitch = await runCloudSync('sync');
    expect(syncSwitch.result.remoteCreated).toBe(true);
    expect(syncSwitch.result.revision).toBe(1);
    expect(listConnectionsForClient().some((c) => c.id === connA.id)).toBe(true);
  });

  it('preserves local passwords when includeSecrets is false, preserves disabled remote scopes, and restores pre-sync backups', async () => {
    const dirA = makeTempDir('sqlgod-cs-sec-a-');
    const dirB = makeTempDir('sqlgod-cs-sec-b-');
    const cloudDir = makeTempDir('sqlgod-cs-sec-cloud-');

    // Machine A uploads with includeSecrets: false and two history items
    useDataDir(dirA);
    saveCloudSyncConfig({
      enabled: true,
      provider: 'folder',
      deviceName: 'MachineA',
      syncPassphrase: 'pass-no-secrets',
      includeSecrets: false,
      folder: { dirPath: cloudDir, fileName: 'sync.enc.json' },
    });
    createConnection({
      id: 'shared-pg',
      name: 'Analytics PG (Original)',
      engine: 'postgres',
      host: 'pg.example.com',
      port: 5432,
      username: 'analyst',
      password: 'a-local-only-password',
    });
    appendQueryHistory({
      connectionId: 'shared-pg',
      connectionName: 'Analytics PG',
      database: 'dw',
      sql: 'SELECT 100;',
      status: 'success',
      durationMs: 5,
    });
    await runCloudSync('push');

    // Machine B has local secret on same connection ID + disabled history scope
    useDataDir(dirB);
    createConnection({
      id: 'shared-pg',
      name: 'Analytics PG (Local Old Name)',
      engine: 'postgres',
      host: 'pg.example.com',
      port: 5432,
      username: 'analyst',
      password: 'b-keep-this-password',
    });
    appendQueryHistory({
      connectionId: 'shared-pg',
      connectionName: 'Analytics PG',
      database: 'dw',
      sql: 'SELECT 999;',
      status: 'success',
      durationMs: 3,
    });
    saveCloudSyncConfig({
      enabled: true,
      provider: 'folder',
      deviceName: 'MachineB',
      syncPassphrase: 'pass-no-secrets',
      includeSecrets: false,
      scopes: { history: false },
      folder: { dirPath: cloudDir, fileName: 'sync.enc.json' },
    });

    const pullRes = await runCloudSync('pull');
    expect(pullRes.result.localChanged).toBe(true);
    expect(pullRes.result.backupFileName).toBeTruthy();

    // Name updated from remote, local password preserved, disabled local history untouched
    expect(getConnectionWithSecrets('shared-pg')?.name).toBe('Analytics PG (Original)');
    expect(getConnectionWithSecrets('shared-pg')?.password).toBe('b-keep-this-password');
    expect(listQueryHistory()[0]?.sql).toBe('SELECT 999;');

    // Push from B with history: false must preserve remote history on A
    await waitMs(20);
    updateConnection('shared-pg', { name: 'Analytics PG (Edited B)' });
    await runCloudSync('push');

    useDataDir(dirA);
    const pullA = await runCloudSync('pull');
    expect(pullA.result.localChanged).toBe(true);
    expect(getConnectionWithSecrets('shared-pg')?.name).toBe('Analytics PG (Edited B)');
    expect(getConnectionWithSecrets('shared-pg')?.password).toBe('a-local-only-password');
    expect(listQueryHistory()[0]?.sql).toBe('SELECT 100;');

    // Restore B back to pre-sync backup created before pull
    useDataDir(dirB);
    const backupsB = listPreSyncBackups();
    expect(backupsB.length).toBeGreaterThanOrEqual(1);
    const restored = await restoreCloudSyncBackup(pullRes.result.backupFileName!);
    expect(restored.restoredScopes).toContain('connections');
    expect(getConnectionWithSecrets('shared-pg')?.name).toBe('Analytics PG (Local Old Name)');
    expect(getConnectionWithSecrets('shared-pg')?.password).toBe('b-keep-this-password');
  });

  it('merges keyed collections cleanly according to 3-way deletion and timestamp rules', () => {
    const base = new Set(['1', '2', '3']);
    const baseAt = '2026-12-17T08:00:00.000Z';
    const local = [
      { id: '1', name: 'local-updated', updatedAt: '2026-12-17T08:05:00.000Z' },
      { id: '3', name: 'deleted-on-remote', updatedAt: '2026-12-17T07:00:00.000Z' },
      { id: '4', name: 'local-added', updatedAt: '2026-12-17T08:01:00.000Z' },
    ];
    const remote = [
      { id: '1', name: 'remote-older', updatedAt: '2026-12-17T08:02:00.000Z' },
      { id: '2', name: 'deleted-on-local-but-modified-remotely', updatedAt: '2026-12-17T08:06:00.000Z' },
      { id: '5', name: 'remote-added', updatedAt: '2026-12-17T08:03:00.000Z' },
    ];

    const res = mergeKeyedCollection(local, remote, base, baseAt, (i) => i.updatedAt);
    const byId = new Map(res.merged.map((i) => [i.id, i.name]));
    expect(byId.get('1')).toBe('local-updated');
    expect(byId.get('2')).toBe('deleted-on-local-but-modified-remotely');
    expect(byId.has('3')).toBe(false);
    expect(byId.get('4')).toBe('local-added');
    expect(byId.get('5')).toBe('remote-added');
  });

  it('supports WebDAV protocol operations (401 auth error, PROPFIND, MKCOL, PUT, GET) against a real HTTP server', async () => {
    const dir = makeTempDir('sqlgod-cs-webdav-');
    useDataDir(dir);

    const files = new Map<string, string>();
    const dirs = new Set<string>(['/dav', '/dav/']);
    const methodsSeen: string[] = [];

    const davServer = http.createServer((req, res) => {
      methodsSeen.push(`${req.method} ${req.url}`);
      const auth = req.headers.authorization || '';
      const expected = 'Basic ' + Buffer.from('alice:app-pwd-123', 'utf8').toString('base64');
      if (auth !== expected) {
        res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="WebDAV"' });
        res.end('Unauthorized');
        return;
      }

      const urlPath = decodeURIComponent(req.url || '/');
      if (req.method === 'PROPFIND') {
        res.writeHead(207, { 'Content-Type': 'application/xml' });
        res.end('<?xml version="1.0"?><multistatus/>');
        return;
      }
      if (req.method === 'MKCOL') {
        dirs.add(urlPath.replace(/\/+$/, ''));
        res.writeHead(dirs.has(urlPath) ? 405 : 201);
        res.end();
        return;
      }
      if (req.method === 'GET') {
        const hit = files.get(urlPath);
        if (!hit) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: '"v1"' });
        res.end(hit);
        return;
      }
      if (req.method === 'PUT') {
        const parent = path.posix.dirname(urlPath);
        if (!dirs.has(parent)) {
          res.writeHead(409);
          res.end('Parent dir missing');
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          files.set(urlPath, Buffer.concat(chunks).toString('utf8'));
          res.writeHead(201, { ETag: '"v1"' });
          res.end();
        });
        return;
      }
      res.writeHead(405);
      res.end();
    });

    await new Promise<void>((resolve) => davServer.listen(0, '127.0.0.1', resolve));
    const port = (davServer.address() as { port: number }).port;
    const baseDavUrl = `http://127.0.0.1:${port}/dav/`;

    try {
      const badTest = await testCloudSync({
        provider: 'webdav',
        webdav: {
          url: baseDavUrl,
          username: 'alice',
          password: 'wrong-password',
          remotePath: 'SQLGod/vault.enc.json',
        },
      });
      expect(badTest.ok).toBe(false);
      expect(badTest.error).toMatch(/401|认证失败/);

      saveCloudSyncConfig({
        enabled: true,
        provider: 'webdav',
        deviceName: 'DavBox',
        syncPassphrase: 'dav-e2ee-password',
        webdav: {
          url: baseDavUrl,
          username: 'alice',
          password: 'app-pwd-123',
          remotePath: 'SQLGod/nested/vault.enc.json',
        },
      });
      createConnection({
        name: 'DAV Test Conn',
        engine: 'redis',
        host: '127.0.0.1',
        port: 6379,
      });

      const okTest = await testCloudSync();
      expect(okTest.ok).toBe(true);
      expect(okTest.remoteExists).toBe(false);

      const syncOut = await runCloudSync('sync');
      expect(syncOut.result.uploaded).toBe(true);
      expect(methodsSeen.some((m) => m.startsWith('MKCOL /dav/SQLGod/'))).toBe(true);
      expect(files.has('/dav/SQLGod/nested/vault.enc.json')).toBe(true);

      const okAfter = await testCloudSync();
      expect(okAfter.ok).toBe(true);
      expect(okAfter.remoteExists).toBe(true);
      expect(okAfter.remoteMeta?.deviceName).toBe('DavBox');
    } finally {
      if (typeof davServer.closeAllConnections === 'function') davServer.closeAllConnections();
      await new Promise<void>((resolve) => davServer.close(() => resolve()));
    }
  });

  it('signs S3 requests with AWS4-HMAC-SHA256 and handles Gitee & GitHub contents API quirks', async () => {
    const s3Requests: {
      method?: string;
      url?: string;
      auth?: string;
      amzDate?: string;
      contentHash?: string;
    }[] = [];
    const s3Objects = new Map<string, string>();

    const s3Server = http.createServer((req, res) => {
      s3Requests.push({
        method: req.method,
        url: req.url,
        auth: req.headers.authorization,
        amzDate: String(req.headers['x-amz-date'] || ''),
        contentHash: String(req.headers['x-amz-content-sha256'] || ''),
      });
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'GET' && parsed.searchParams.get('list-type') === '2') {
        res.writeHead(200, { 'Content-Type': 'application/xml' });
        res.end('<ListBucketResult/>');
        return;
      }
      if (req.method === 'GET') {
        const val = s3Objects.get(parsed.pathname);
        if (!val) {
          res.writeHead(404);
          res.end('<Error><Code>NoSuchKey</Code></Error>');
          return;
        }
        res.writeHead(200);
        res.end(val);
        return;
      }
      if (req.method === 'PUT') {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          s3Objects.set(parsed.pathname, Buffer.concat(chunks).toString('utf8'));
          res.writeHead(200, { ETag: '"s3-etag"' });
          res.end();
        });
        return;
      }
      res.writeHead(405);
      res.end();
    });

    await new Promise<void>((resolve) => s3Server.listen(0, '127.0.0.1', resolve));
    const s3Port = (s3Server.address() as { port: number }).port;

    try {
      const cfg = createDefaultCloudSyncConfig('dev-s3', 'S3Box');
      cfg.provider = 's3';
      cfg.s3 = {
        endpoint: `http://127.0.0.1:${s3Port}`,
        region: 'cn-hangzhou',
        bucket: 'sqlgod-bucket',
        objectKey: 'team/vault.enc.json',
        accessKeyId: 'AKIA_TEST_KEY',
        secretAccessKey: 'SECRET_KEY_VALUE',
        forcePathStyle: false,
      };
      const s3 = createCloudSyncProvider(cfg);
      const testRes = await s3.test();
      expect(testRes.message).toContain('S3');
      // Path-style auto-forced on 127.0.0.1 + SigV4 Authorization header
      expect(s3Requests[0].url).toBe('/sqlgod-bucket?list-type=2&max-keys=1');
      expect(s3Requests[0].auth).toMatch(
        /^AWS4-HMAC-SHA256 Credential=AKIA_TEST_KEY\/\d{8}\/cn-hangzhou\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/
      );

      expect((await s3.download()).exists).toBe(false);
      await s3.upload('{"ok":true}');
      const dl = await s3.download();
      expect(dl.exists).toBe(true);
      expect(dl.raw).toBe('{"ok":true}');
    } finally {
      if (typeof s3Server.closeAllConnections === 'function') s3Server.closeAllConnections();
      await new Promise<void>((resolve) => s3Server.close(() => resolve()));
    }

    // Gitee & GitHub provider fetch mock tests
    const calls: { url: string; method: string; body?: Record<string, unknown>; auth?: string }[] =
      [];
    let giteeExists = false;
    let githubExists = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method || 'GET').toUpperCase();
      const headers = (init?.headers || {}) as Record<string, string>;
      const parsedBody =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      calls.push({ url, method, body: parsedBody, auth: headers.Authorization });

      if (url.includes('gitee.com')) {
        if (method === 'GET' && !url.includes('/contents/')) {
          return new Response(JSON.stringify({ id: 1 }), { status: 200 });
        }
        if (method === 'GET') {
          if (!giteeExists) {
            // Gitee returns HTTP 200 with [] when file doesn't exist
            return new Response(JSON.stringify([]), { status: 200 });
          }
          return new Response(
            JSON.stringify({
              sha: 'gitee-sha-1',
              content: Buffer.from('{"hello":"gitee"}', 'utf8').toString('base64'),
            }),
            { status: 200 }
          );
        }
        if (method === 'POST' || method === 'PUT') {
          giteeExists = true;
          return new Response(JSON.stringify({ content: { sha: 'gitee-sha-2' } }), { status: 201 });
        }
      }

      if (url.includes('api.github.com')) {
        if (method === 'GET' && !url.includes('/contents/')) {
          return new Response(JSON.stringify({ id: 2 }), { status: 200 });
        }
        if (method === 'GET') {
          if (!githubExists) {
            return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
          }
          return new Response(
            JSON.stringify({
              sha: 'gh-sha-1',
              content: Buffer.from('{"hello":"github"}', 'utf8').toString('base64'),
            }),
            { status: 200 }
          );
        }
        if (method === 'PUT') {
          githubExists = true;
          return new Response(JSON.stringify({ content: { sha: 'gh-sha-2' } }), { status: 200 });
        }
      }

      return new Response('Unhandled', { status: 500 });
    });

    const giteeCfg = createDefaultCloudSyncConfig('dev-git', 'GitBox');
    giteeCfg.provider = 'git';
    giteeCfg.git = {
      platform: 'gitee',
      owner: 'alice',
      repo: 'vault',
      branch: 'main',
      filePath: 'sqlgod-sync.enc.json',
      token: 'gitee-token-xyz',
    };
    const gitee = createCloudSyncProvider(giteeCfg);
    expect((await gitee.test()).message).toContain('Gitee');
    expect((await gitee.download()).exists).toBe(false);
    await gitee.upload('{"v":1}');
    expect(calls.some((c) => c.url.includes('gitee.com') && c.method === 'POST')).toBe(true);
    expect((await gitee.download()).raw).toBe('{"hello":"gitee"}');
    await gitee.upload('{"v":2}');
    expect(calls.some((c) => c.url.includes('gitee.com') && c.method === 'PUT')).toBe(true);

    const ghCfg = createDefaultCloudSyncConfig('dev-gh', 'GitBox');
    ghCfg.provider = 'git';
    ghCfg.git = {
      platform: 'github',
      owner: 'alice',
      repo: 'vault',
      branch: 'main',
      filePath: 'sqlgod-sync.enc.json',
      token: 'gh-pat-123',
    };
    const gh = createCloudSyncProvider(ghCfg);
    expect((await gh.test()).message).toContain('GitHub');
    expect((await gh.download()).exists).toBe(false);
    await gh.upload('{"v":1}');
    expect(
      calls.some(
        (c) =>
          c.url.includes('api.github.com') &&
          c.method === 'PUT' &&
          c.auth === 'Bearer gh-pat-123'
      )
    ).toBe(true);
    expect((await gh.download()).raw).toBe('{"hello":"github"}');
  });

  it('exposes /api/cloud-sync HTTP routes with secret masking, test, run, backup restore, and reset', async () => {
    const dir = makeTempDir('sqlgod-cs-http-');
    const syncDir = makeTempDir('sqlgod-cs-http-cloud-');
    useDataDir(dir);

    const { startServer } = await import('../server/index');
    const started = await startServer(0);
    const baseUrl = `http://127.0.0.1:${started.port}`;

    try {
      const initial = await fetch(`${baseUrl}/api/cloud-sync/status`).then((r) => r.json());
      expect(initial.configured).toBe(false);

      const saved = await fetch(`${baseUrl}/api/cloud-sync/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: true,
          provider: 'folder',
          deviceName: 'ApiBox',
          syncPassphrase: 'api-route-secret-pass',
          folder: { dirPath: syncDir, fileName: 'api-sync.enc.json' },
        }),
      }).then((r) => r.json());

      expect(saved.configured).toBe(true);
      expect(saved.config.syncPassphrase).toBe(CLOUD_SYNC_SECRET_UNCHANGED);
      expect(saved.config.hasSyncPassphrase).toBe(true);
      expect(JSON.stringify(saved)).not.toContain('api-route-secret-pass');

      const testRes = await fetch(`${baseUrl}/api/cloud-sync/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'folder',
          syncPassphrase: CLOUD_SYNC_SECRET_UNCHANGED,
          folder: { dirPath: syncDir, fileName: 'api-sync.enc.json' },
        }),
      }).then((r) => r.json());
      expect(testRes.ok).toBe(true);
      expect(testRes.remoteExists).toBe(false);

      const runRes = await fetch(`${baseUrl}/api/cloud-sync/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction: 'sync' }),
      }).then((r) => r.json());
      expect(runRes.result.uploaded).toBe(true);
      expect(runRes.result.revision).toBe(1);
      expect(readCloudSyncState().lastRevision).toBe(1);

      // Modify local connection, then pull to generate pre-sync backup and restore it via HTTP
      createConnection({
        id: 'temp-local-only',
        name: 'Temp Local Conn',
        engine: 'mysql',
        host: '127.0.0.1',
        port: 3306,
      });
      const pullRes = await fetch(`${baseUrl}/api/cloud-sync/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction: 'pull' }),
      }).then((r) => r.json());
      expect(pullRes.result.localChanged).toBe(true);
      expect(pullRes.result.backupFileName).toBeTruthy();

      const backupsRes = await fetch(`${baseUrl}/api/cloud-sync/backups`).then((r) => r.json());
      expect(backupsRes.backups.length).toBeGreaterThanOrEqual(1);

      const restoreRes = await fetch(`${baseUrl}/api/cloud-sync/backups/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: pullRes.result.backupFileName }),
      }).then((r) => r.json());
      expect(restoreRes.restoredScopes).toContain('connections');
      expect(getConnectionWithSecrets('temp-local-only')?.name).toBe('Temp Local Conn');

      const resetRes = await fetch(`${baseUrl}/api/cloud-sync/config`, {
        method: 'DELETE',
      }).then((r) => r.json());
      expect(resetRes.configured).toBe(false);
    } finally {
      if (typeof started.server.closeAllConnections === 'function') {
        started.server.closeAllConnections();
      }
      await new Promise<void>((resolve) => started.server.close(() => resolve()));
    }
  });

  it('supports SSH / SFTP direct cloud server sync via built-in ssh2 (auth errors, ~ expansion, mkdir, upload/download)', async () => {
    const dir = makeTempDir('sqlgod-cs-sftp-');
    useDataDir(dir);

    const { Server, utils } = await import('ssh2');
    const STATUS = utils.sftp.STATUS_CODE;
    const OPEN_MODE = utils.sftp.OPEN_MODE;
    const { privateKey: hostKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
      publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
    });

    const virtualHome = '/home/ubuntu';
    const remoteDirs = new Set<string>(['/', '/home', virtualHome]);
    const remoteFiles = new Map<string, Buffer>();
    let nextHandleId = 1;

    const makeFileAttrs = (size: number) => ({
      mode: 0o100644,
      uid: 1000,
      gid: 1000,
      size,
      atime: Math.floor(Date.now() / 1000),
      mtime: Math.floor(Date.now() / 1000),
    });

    const makeDirAttrs = () => ({
      mode: 0o040755,
      uid: 1000,
      gid: 1000,
      size: 4096,
      atime: Math.floor(Date.now() / 1000),
      mtime: Math.floor(Date.now() / 1000),
    });

    const sshServer = new Server({ hostKeys: [hostKey] }, (client) => {
      client.on('authentication', (ctx) => {
        if (
          ctx.method === 'password' &&
          ctx.username === 'ubuntu' &&
          ctx.password === 'sftp-pass-2026'
        ) {
          ctx.accept();
        } else {
          ctx.reject(['password']);
        }
      });

      client.on('ready', () => {
        client.on('session', (accept) => {
          const session = accept();
          session.on('sftp', (acceptSftp) => {
            const sftp = acceptSftp();
            const openHandles = new Map<
              number,
              { filePath: string; buf: Buffer; isWrite: boolean }
            >();

            const normPath = (p: string) =>
              path.posix.normalize(p.startsWith('/') ? p : path.posix.join(virtualHome, p));

            sftp.on('REALPATH', (reqId, reqPath) => {
              const resolved =
                reqPath === '.' || !reqPath
                  ? virtualHome
                  : reqPath.startsWith('~/')
                    ? path.posix.join(virtualHome, reqPath.slice(2))
                    : normPath(reqPath);
              sftp.name(reqId, [
                {
                  filename: resolved,
                  longname: `drwxr-xr-x 1 ubuntu ubuntu 4096 Dec 17 17:00 ${resolved}`,
                  attrs: makeDirAttrs(),
                },
              ]);
            });

            const handleStat = (reqId: number, reqPath: string) => {
              const target = normPath(reqPath);
              if (remoteDirs.has(target)) {
                sftp.attrs(reqId, makeDirAttrs());
              } else if (remoteFiles.has(target)) {
                sftp.attrs(reqId, makeFileAttrs(remoteFiles.get(target)!.length));
              } else {
                sftp.status(reqId, STATUS.NO_SUCH_FILE);
              }
            };
            sftp.on('STAT', handleStat);
            sftp.on('LSTAT', handleStat);

            sftp.on('MKDIR', (reqId, reqPath) => {
              const target = normPath(reqPath);
              remoteDirs.add(target);
              sftp.status(reqId, STATUS.OK);
            });

            sftp.on('OPEN', (reqId, filename, flags) => {
              const target = normPath(filename);
              const isWrite = Boolean(flags & (OPEN_MODE.WRITE | OPEN_MODE.CREAT | OPEN_MODE.TRUNC));
              if (!isWrite && !remoteFiles.has(target)) {
                sftp.status(reqId, STATUS.NO_SUCH_FILE);
                return;
              }
              const handleNum = nextHandleId++;
              const initial =
                flags & OPEN_MODE.TRUNC
                  ? Buffer.alloc(0)
                  : Buffer.from(remoteFiles.get(target) || Buffer.alloc(0));
              openHandles.set(handleNum, { filePath: target, buf: initial, isWrite });
              if (isWrite) {
                remoteFiles.set(target, initial);
              }
              const h = Buffer.alloc(4);
              h.writeUInt32BE(handleNum, 0);
              sftp.handle(reqId, h);
            });

            sftp.on('FSTAT', (reqId, handle) => {
              const id = handle.readUInt32BE(0);
              const entry = openHandles.get(id);
              if (!entry) {
                sftp.status(reqId, STATUS.FAILURE);
                return;
              }
              sftp.attrs(reqId, makeFileAttrs(entry.buf.length));
            });

            sftp.on('READ', (reqId, handle, offset, len) => {
              const id = handle.readUInt32BE(0);
              const entry = openHandles.get(id);
              if (!entry) {
                sftp.status(reqId, STATUS.FAILURE);
                return;
              }
              if (offset >= entry.buf.length) {
                sftp.status(reqId, STATUS.EOF);
                return;
              }
              const slice = entry.buf.subarray(offset, Math.min(entry.buf.length, offset + len));
              sftp.data(reqId, slice);
            });

            sftp.on('WRITE', (reqId, handle, offset, data) => {
              const id = handle.readUInt32BE(0);
              const entry = openHandles.get(id);
              if (!entry || !entry.isWrite) {
                sftp.status(reqId, STATUS.FAILURE);
                return;
              }
              const needed = offset + data.length;
              if (needed > entry.buf.length) {
                const next = Buffer.alloc(needed);
                entry.buf.copy(next);
                entry.buf = next;
              }
              data.copy(entry.buf, offset);
              remoteFiles.set(entry.filePath, entry.buf);
              sftp.status(reqId, STATUS.OK);
            });

            sftp.on('CLOSE', (reqId, handle) => {
              const id = handle.readUInt32BE(0);
              openHandles.delete(id);
              sftp.status(reqId, STATUS.OK);
            });

            sftp.on('RENAME', (reqId, oldPath, newPath) => {
              const src = normPath(oldPath);
              const dst = normPath(newPath);
              const buf = remoteFiles.get(src);
              if (!buf) {
                sftp.status(reqId, STATUS.NO_SUCH_FILE);
                return;
              }
              remoteFiles.set(dst, buf);
              remoteFiles.delete(src);
              sftp.status(reqId, STATUS.OK);
            });

            sftp.on('REMOVE', (reqId, reqPath) => {
              const target = normPath(reqPath);
              if (!remoteFiles.has(target)) {
                sftp.status(reqId, STATUS.NO_SUCH_FILE);
                return;
              }
              remoteFiles.delete(target);
              sftp.status(reqId, STATUS.OK);
            });
          });
        });
      });
    });

    await new Promise<void>((resolve) => sshServer.listen(0, '127.0.0.1', resolve));
    const sshPort = (sshServer.address() as { port: number }).port;

    try {
      const badAuth = await testCloudSync({
        provider: 'sftp',
        sftp: {
          host: '127.0.0.1',
          port: sshPort,
          username: 'ubuntu',
          authMethod: 'password',
          password: 'wrong-ssh-password',
          remotePath: '~/sqlgod-sync/nested/vault.enc.json',
        },
      });
      expect(badAuth.ok).toBe(false);
      expect(badAuth.error).toMatch(/认证失败/);

      const saved = saveCloudSyncConfig({
        enabled: true,
        provider: 'sftp',
        deviceName: 'CloudVpsBox',
        syncPassphrase: 'sftp-e2ee-passphrase',
        sftp: {
          host: '127.0.0.1',
          port: sshPort,
          username: 'ubuntu',
          authMethod: 'password',
          password: 'sftp-pass-2026',
          passphrase: 'optional-key-passphrase',
          remotePath: '~/sqlgod-sync/nested/vault.enc.json',
        },
      });
      expect(saved.sftp.password).toBe(CLOUD_SYNC_SECRET_UNCHANGED);
      expect(saved.sftp.passphrase).toBe(CLOUD_SYNC_SECRET_UNCHANGED);
      expect(saved.sftp.hasPassword).toBe(true);
      expect(saved.sftp.hasPassphrase).toBe(true);
      expect(JSON.stringify(sanitizeCloudSyncConfig(readRawCloudSyncConfig()))).not.toContain(
        'sftp-pass-2026'
      );

      createConnection({
        id: 'sftp-conn-1',
        name: 'Cloud MySQL',
        engine: 'mysql',
        host: '10.0.0.8',
        port: 3306,
      });

      const okTestBefore = await testCloudSync();
      expect(okTestBefore.ok).toBe(true);
      expect(okTestBefore.remoteExists).toBe(false);
      expect(remoteDirs.has('/home/ubuntu/sqlgod-sync/nested')).toBe(true);

      const sync1 = await runCloudSync('sync');
      expect(sync1.result.uploaded).toBe(true);
      expect(sync1.result.revision).toBe(1);
      expect(remoteFiles.has('/home/ubuntu/sqlgod-sync/nested/vault.enc.json')).toBe(true);

      const okTestAfter = await testCloudSync();
      expect(okTestAfter.ok).toBe(true);
      expect(okTestAfter.remoteExists).toBe(true);
      expect(okTestAfter.remoteMeta?.deviceName).toBe('CloudVpsBox');

      await waitMs(20);
      updateConnection('sftp-conn-1', { name: 'Cloud MySQL Updated' });
      const sync2 = await runCloudSync('sync');
      expect(sync2.result.uploaded).toBe(true);
      expect(sync2.result.revision).toBe(2);
    } finally {
      await new Promise<void>((resolve) => sshServer.close(() => resolve()));
    }
  });
});
