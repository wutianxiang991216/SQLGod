import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ConnectionConfig,
  FilterPreset,
  QueryHistoryItem,
  SavedQuery,
  SqlSnippetItem,
} from '../../shared/types';
import { getAppDataDir } from './appData';
import { decryptSecret, encryptSecret } from './crypto';

export const PASSWORD_UNCHANGED = '__UNCHANGED__';

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function getConnectionsFile(): string {
  return path.join(getAppDataDir(), 'connections.json');
}

function getSavedQueriesFile(): string {
  return path.join(getAppDataDir(), 'saved-queries.json');
}

function getHistoryFile(): string {
  return path.join(getAppDataDir(), 'history.json');
}

function getFilterPresetsFile(): string {
  return path.join(getAppDataDir(), 'filter-presets.json');
}

function getFoldersFile(): string {
  return path.join(getAppDataDir(), 'folders.json');
}

function getSnippetsFile(): string {
  return path.join(getAppDataDir(), 'sql-snippets.json');
}

export function hasConnectionsFile(): boolean {
  return fs.existsSync(getConnectionsFile());
}

export function sanitizeConnectionForClient(conn: ConnectionConfig): ConnectionConfig {
  const hasPassword = Boolean(conn.password);
  const hasApiKey = Boolean(conn.apiKey);
  const hasSshPassword = Boolean(conn.ssh?.password);
  const hasSshPassphrase = Boolean(conn.ssh?.passphrase);

  return {
    ...conn,
    password: hasPassword ? PASSWORD_UNCHANGED : undefined,
    hasPassword,
    apiKey: hasApiKey ? PASSWORD_UNCHANGED : undefined,
    hasApiKey,
    ssh: conn.ssh
      ? {
          ...conn.ssh,
          password: hasSshPassword ? PASSWORD_UNCHANGED : undefined,
          passphrase: hasSshPassphrase ? PASSWORD_UNCHANGED : undefined,
        }
      : undefined,
  };
}

export function listRawConnections(): ConnectionConfig[] {
  return readJsonFile<ConnectionConfig[]>(getConnectionsFile(), []);
}

export function listConnectionsForClient(): ConnectionConfig[] {
  return listRawConnections().map(sanitizeConnectionForClient);
}

export function getConnectionWithSecrets(id: string): ConnectionConfig | null {
  const found = listRawConnections().find((c) => c.id === id);
  if (!found) return null;
  return {
    ...found,
    password: decryptSecret(found.password),
    apiKey: decryptSecret(found.apiKey),
    ssh: found.ssh
      ? {
          ...found.ssh,
          password: decryptSecret(found.ssh.password),
          passphrase: decryptSecret(found.ssh.passphrase),
        }
      : undefined,
  };
}

export function saveConnectionsRaw(connections: ConnectionConfig[]): void {
  writeJsonFile(getConnectionsFile(), connections);
}

export function createConnection(
  input: Omit<ConnectionConfig, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): ConnectionConfig {
  const now = new Date().toISOString();
  const list = listRawConnections();
  const record: ConnectionConfig = {
    ...input,
    id: input.id || crypto.randomUUID(),
    password: input.password && input.password !== PASSWORD_UNCHANGED
      ? encryptSecret(input.password)
      : undefined,
    apiKey: input.apiKey && input.apiKey !== PASSWORD_UNCHANGED
      ? encryptSecret(input.apiKey)
      : undefined,
    ssh: input.ssh
      ? {
          ...input.ssh,
          password:
            input.ssh.password && input.ssh.password !== PASSWORD_UNCHANGED
              ? encryptSecret(input.ssh.password)
              : undefined,
          passphrase:
            input.ssh.passphrase && input.ssh.passphrase !== PASSWORD_UNCHANGED
              ? encryptSecret(input.ssh.passphrase)
              : undefined,
        }
      : undefined,
    createdAt: now,
    updatedAt: now,
  };
  list.push(record);
  saveConnectionsRaw(list);
  return sanitizeConnectionForClient(record);
}

export function updateConnection(
  id: string,
  patch: Partial<ConnectionConfig>
): ConnectionConfig | null {
  const list = listRawConnections();
  const idx = list.findIndex((c) => c.id === id);
  if (idx === -1) return null;

  const prev = list[idx];
  const nextPassword =
    patch.password === undefined || patch.password === PASSWORD_UNCHANGED
      ? prev.password
      : patch.password === ''
        ? undefined
        : encryptSecret(patch.password);
  const nextApiKey =
    patch.apiKey === undefined || patch.apiKey === PASSWORD_UNCHANGED
      ? prev.apiKey
      : patch.apiKey === ''
        ? undefined
        : encryptSecret(patch.apiKey);

  let nextSsh = prev.ssh;
  if (patch.ssh) {
    nextSsh = {
      ...patch.ssh,
      password:
        patch.ssh.password === undefined || patch.ssh.password === PASSWORD_UNCHANGED
          ? prev.ssh?.password
          : patch.ssh.password === ''
            ? undefined
            : encryptSecret(patch.ssh.password),
      passphrase:
        patch.ssh.passphrase === undefined || patch.ssh.passphrase === PASSWORD_UNCHANGED
          ? prev.ssh?.passphrase
          : patch.ssh.passphrase === ''
            ? undefined
            : encryptSecret(patch.ssh.passphrase),
    };
  }

  const updated: ConnectionConfig = {
    ...prev,
    ...patch,
    id: prev.id,
    password: nextPassword,
    apiKey: nextApiKey,
    ssh: nextSsh,
    createdAt: prev.createdAt,
    updatedAt: new Date().toISOString(),
  };
  if ((patch as { colorLabel?: string | null }).colorLabel === null) {
    delete updated.colorLabel;
  }

  list[idx] = updated;
  saveConnectionsRaw(list);
  return sanitizeConnectionForClient(updated);
}

export function duplicateConnection(id: string): ConnectionConfig | null {
  const existing = getConnectionWithSecrets(id);
  if (!existing) return null;
  return createConnection({
    ...existing,
    id: undefined,
    name: `${existing.name} (Copy)`,
  });
}

export function deleteConnection(id: string): boolean {
  const list = listRawConnections();
  const next = list.filter((c) => c.id !== id);
  if (next.length === list.length) return false;
  saveConnectionsRaw(next);
  return true;
}

export function resolveRuntimeConnection(
  draft: Partial<ConnectionConfig> & { id?: string }
): ConnectionConfig {
  const existing = draft.id ? getConnectionWithSecrets(draft.id) : null;
  const resolvedPassword =
    draft.password === PASSWORD_UNCHANGED || draft.password === undefined
      ? existing?.password
      : draft.password;
  const resolvedApiKey =
    draft.apiKey === PASSWORD_UNCHANGED || draft.apiKey === undefined
      ? existing?.apiKey
      : draft.apiKey;

  const resolvedSsh = draft.ssh
    ? {
        ...draft.ssh,
        password:
          draft.ssh.password === PASSWORD_UNCHANGED || draft.ssh.password === undefined
            ? existing?.ssh?.password
            : draft.ssh.password,
        passphrase:
          draft.ssh.passphrase === PASSWORD_UNCHANGED || draft.ssh.passphrase === undefined
            ? existing?.ssh?.passphrase
            : draft.ssh.passphrase,
      }
    : existing?.ssh;

  const now = new Date().toISOString();
  return {
    id: draft.id || existing?.id || 'temp-test',
    name: draft.name || existing?.name || 'Test Connection',
    engine: draft.engine || existing?.engine || 'mysql',
    group: draft.group ?? existing?.group,
    color: draft.color ?? existing?.color,
    host: draft.host ?? existing?.host,
    port: draft.port ?? existing?.port,
    username: draft.username ?? existing?.username,
    password: resolvedPassword,
    apiKey: resolvedApiKey,
    database: draft.database ?? existing?.database,
    filePath: draft.filePath ?? existing?.filePath,
    serviceName: draft.serviceName ?? existing?.serviceName,
    sid: draft.sid ?? existing?.sid,
    connectMode: draft.connectMode ?? existing?.connectMode,
    uri: draft.uri ?? existing?.uri,
    authSource: draft.authSource ?? existing?.authSource,
    redisDb: draft.redisDb ?? existing?.redisDb,
    ssl: draft.ssl ?? existing?.ssl,
    ssh: resolvedSsh,
    options: draft.options ?? existing?.options,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
}

// Saved Queries
export function listSavedQueries(): SavedQuery[] {
  return readJsonFile<SavedQuery[]>(getSavedQueriesFile(), []);
}

export function saveSavedQuery(
  input: Omit<SavedQuery, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): SavedQuery {
  const list = listSavedQueries();
  const now = new Date().toISOString();
  if (input.id) {
    const idx = list.findIndex((q) => q.id === input.id);
    if (idx !== -1) {
      const updated: SavedQuery = {
        ...list[idx],
        ...input,
        id: list[idx].id,
        updatedAt: now,
      };
      list[idx] = updated;
      writeJsonFile(getSavedQueriesFile(), list);
      return updated;
    }
  }
  const created: SavedQuery = {
    ...input,
    id: input.id || crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
  };
  list.unshift(created);
  writeJsonFile(getSavedQueriesFile(), list);
  return created;
}

export function deleteSavedQuery(id: string): boolean {
  const list = listSavedQueries();
  const next = list.filter((q) => q.id !== id);
  if (next.length === list.length) return false;
  writeJsonFile(getSavedQueriesFile(), next);
  return true;
}

// Query History (keep latest 250)
export function listQueryHistory(): QueryHistoryItem[] {
  return readJsonFile<QueryHistoryItem[]>(getHistoryFile(), []);
}

export function appendQueryHistory(
  item: Omit<QueryHistoryItem, 'id' | 'executedAt'>
): QueryHistoryItem {
  const list = listQueryHistory();
  const record: QueryHistoryItem = {
    ...item,
    id: crypto.randomUUID(),
    executedAt: new Date().toISOString(),
  };
  list.unshift(record);
  if (list.length > 250) list.length = 250;
  writeJsonFile(getHistoryFile(), list);
  return record;
}

export function clearQueryHistory(): void {
  writeJsonFile(getHistoryFile(), []);
}

// Filter Presets
export function listFilterPresets(): FilterPreset[] {
  return readJsonFile<FilterPreset[]>(getFilterPresetsFile(), []);
}

export function saveFilterPreset(
  input: Omit<FilterPreset, 'id' | 'createdAt'> & { id?: string }
): FilterPreset {
  const list = listFilterPresets();
  const record: FilterPreset = {
    ...input,
    id: input.id || crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  const existingIdx = list.findIndex((p) => p.id === record.id);
  if (existingIdx !== -1) {
    list[existingIdx] = record;
  } else {
    list.unshift(record);
  }
  writeJsonFile(getFilterPresetsFile(), list);
  return record;
}

export function deleteFilterPreset(id: string): boolean {
  const list = listFilterPresets();
  const next = list.filter((p) => p.id !== id);
  if (next.length === list.length) return false;
  writeJsonFile(getFilterPresetsFile(), next);
  return true;
}

// Connection Folders (multi-level nested folder support)
export function normalizeFolderPath(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .join('/');
}

function expandFolderAncestors(folderPath: string): string[] {
  const parts = normalizeFolderPath(folderPath).split('/').filter(Boolean);
  const res: string[] = [];
  for (let i = 1; i <= parts.length; i++) {
    res.push(parts.slice(0, i).join('/'));
  }
  return res;
}

export function listConnectionFolders(): string[] {
  const stored = readJsonFile<string[]>(getFoldersFile(), []);
  const set = new Set<string>();
  for (const f of stored) {
    for (const seg of expandFolderAncestors(f)) set.add(seg);
  }
  for (const conn of listRawConnections()) {
    if (conn.group) {
      for (const seg of expandFolderAncestors(conn.group)) set.add(seg);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

export function createConnectionFolder(folderPath: string): string[] {
  const norm = normalizeFolderPath(folderPath);
  if (!norm) return listConnectionFolders();
  const current = new Set(readJsonFile<string[]>(getFoldersFile(), []));
  for (const seg of expandFolderAncestors(norm)) current.add(seg);
  writeJsonFile(getFoldersFile(), Array.from(current));
  return listConnectionFolders();
}

export function renameConnectionFolder(
  oldPath: string,
  newPath: string
): { folders: string[]; connections: ConnectionConfig[] } {
  const src = normalizeFolderPath(oldPath);
  const dst = normalizeFolderPath(newPath);
  if (!src || !dst || src === dst) {
    return { folders: listConnectionFolders(), connections: listConnectionsForClient() };
  }

  const stored = readJsonFile<string[]>(getFoldersFile(), []);
  const nextFolders = new Set<string>();
  for (const f of stored) {
    const nf = normalizeFolderPath(f);
    if (!nf) continue;
    if (nf === src || nf.startsWith(`${src}/`)) {
      const remapped = dst + nf.slice(src.length);
      for (const seg of expandFolderAncestors(remapped)) nextFolders.add(seg);
    } else {
      for (const seg of expandFolderAncestors(nf)) nextFolders.add(seg);
    }
  }
  for (const seg of expandFolderAncestors(dst)) nextFolders.add(seg);
  writeJsonFile(getFoldersFile(), Array.from(nextFolders));

  const conns = listRawConnections();
  let changed = false;
  const now = new Date().toISOString();
  const updatedConns = conns.map((c) => {
    const ng = normalizeFolderPath(c.group);
    if (ng === src || ng.startsWith(`${src}/`)) {
      changed = true;
      return { ...c, group: dst + ng.slice(src.length), updatedAt: now };
    }
    return c;
  });
  if (changed) saveConnectionsRaw(updatedConns);

  return {
    folders: listConnectionFolders(),
    connections: listConnectionsForClient(),
  };
}

export function deleteConnectionFolder(folderPath: string): {
  folders: string[];
  connections: ConnectionConfig[];
} {
  const target = normalizeFolderPath(folderPath);
  if (!target) {
    return { folders: listConnectionFolders(), connections: listConnectionsForClient() };
  }
  const parts = target.split('/');
  const parentPath = parts.length > 1 ? parts.slice(0, -1).join('/') : undefined;

  const stored = readJsonFile<string[]>(getFoldersFile(), []);
  const nextStored = stored
    .map(normalizeFolderPath)
    .filter((f) => f && f !== target && !f.startsWith(`${target}/`));
  writeJsonFile(getFoldersFile(), Array.from(new Set(nextStored)));

  const conns = listRawConnections();
  let changed = false;
  const now = new Date().toISOString();
  const updatedConns = conns.map((c) => {
    const ng = normalizeFolderPath(c.group);
    if (ng === target || ng.startsWith(`${target}/`)) {
      changed = true;
      return { ...c, group: parentPath, updatedAt: now };
    }
    return c;
  });
  if (changed) saveConnectionsRaw(updatedConns);

  return {
    folders: listConnectionFolders(),
    connections: listConnectionsForClient(),
  };
}

export function moveConnectionToFolder(
  id: string,
  folderPath?: string
): ConnectionConfig | null {
  const norm = normalizeFolderPath(folderPath);
  if (norm) createConnectionFolder(norm);
  return updateConnection(id, { group: norm || undefined });
}

// SQL Snippets (Built-in + User Custom)
export const BUILTIN_SQL_SNIPPETS: SqlSnippetItem[] = [
  {
    id: 'builtin-page-query',
    name: '标准分页查询',
    category: '常用查询',
    description: '按主键倒序分页查询单表记录',
    sql: 'SELECT *\nFROM table_name\nWHERE 1 = 1\nORDER BY id DESC\nLIMIT 50 OFFSET 0;',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-find-dups',
    name: '字段查重统计',
    category: '数据分析',
    description: '快速定位某字段存在重复值的记录',
    sql: 'SELECT col_name, COUNT(*) AS dup_count\nFROM table_name\nGROUP BY col_name\nHAVING COUNT(*) > 1\nORDER BY dup_count DESC;',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-window-topn',
    name: '分组 Top N (窗口函数)',
    category: '数据分析',
    description: '使用 ROW_NUMBER() 取每组排名靠前的数据',
    sql: 'WITH ranked AS (\n  SELECT *,\n         ROW_NUMBER() OVER (PARTITION BY group_col ORDER BY metric_col DESC) AS rn\n  FROM table_name\n)\nSELECT *\nFROM ranked\nWHERE rn <= 3;',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-join-agg',
    name: '多表左连接聚合',
    category: '常用查询',
    description: '订单/明细类关联统计示例模板',
    sql: 'SELECT u.id, u.username, COUNT(o.id) AS order_cnt, COALESCE(SUM(o.total_amount), 0) AS total_spent\nFROM users u\nLEFT JOIN orders o ON o.user_id = u.id\nGROUP BY u.id, u.username\nORDER BY total_spent DESC;',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-case-when',
    name: 'CASE WHEN 条件透视',
    category: '数据分析',
    description: '一行展示不同状态的数量与金额汇总',
    sql: "SELECT status,\n       COUNT(*) AS cnt,\n       SUM(CASE WHEN total_amount >= 500 THEN 1 ELSE 0 END) AS high_value_cnt,\n       ROUND(SUM(total_amount), 2) AS sum_amount\nFROM orders\nGROUP BY status;",
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-safe-update',
    name: '安全更新模板 (带 WHERE + 事务)',
    category: '安全变更',
    description: '在事务内更新并在确认后 COMMIT',
    sql: 'BEGIN;\n\nUPDATE table_name\nSET col_a = :new_val\nWHERE id = :target_id;\n\n-- 检查受影响行后再提交\nCOMMIT;',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-create-table',
    name: '建表规范模板',
    category: 'DDL 结构',
    description: '包含自增主键、状态位及创建/更新时间字段',
    sql: 'CREATE TABLE IF NOT EXISTS new_table (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  name VARCHAR(128) NOT NULL,\n  status VARCHAR(32) NOT NULL DEFAULT \'active\',\n  created_at DATETIME NOT NULL,\n  updated_at DATETIME\n);',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-add-index',
    name: '添加复合索引',
    category: 'DDL 结构',
    description: '为高频筛选字段组合建立索引',
    sql: 'CREATE INDEX idx_table_col1_col2 ON table_name (col1, col2);',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-daily-summary',
    name: '按日期切片汇总',
    category: '数据分析',
    description: '按天统计订单/日志趋势',
    sql: 'SELECT SUBSTR(created_at, 1, 10) AS stat_day,\n       COUNT(*) AS row_cnt\nFROM orders\nGROUP BY SUBSTR(created_at, 1, 10)\nORDER BY stat_day DESC;',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-explain',
    name: '查询性能诊断对比',
    category: '性能优化',
    description: '检查目标 SQL 是否走索引或出现全表扫描',
    sql: 'EXPLAIN QUERY PLAN\nSELECT *\nFROM orders\nWHERE user_id = 1\nORDER BY created_at DESC;',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function listSqlSnippets(): SqlSnippetItem[] {
  const custom = readJsonFile<SqlSnippetItem[]>(getSnippetsFile(), []);
  return [...custom, ...BUILTIN_SQL_SNIPPETS];
}

export function saveSqlSnippet(
  input: Omit<SqlSnippetItem, 'id' | 'createdAt' | 'updatedAt' | 'builtin'> & { id?: string }
): SqlSnippetItem {
  const custom = readJsonFile<SqlSnippetItem[]>(getSnippetsFile(), []);
  const now = new Date().toISOString();
  if (input.id) {
    const idx = custom.findIndex((s) => s.id === input.id);
    if (idx !== -1) {
      const updated: SqlSnippetItem = {
        ...custom[idx],
        ...input,
        builtin: false,
        updatedAt: now,
      };
      custom[idx] = updated;
      writeJsonFile(getSnippetsFile(), custom);
      return updated;
    }
  }
  const created: SqlSnippetItem = {
    id: crypto.randomUUID(),
    name: input.name.trim() || '自定义片段',
    category: input.category.trim() || '自定义',
    sql: input.sql,
    description: input.description,
    builtin: false,
    createdAt: now,
    updatedAt: now,
  };
  custom.unshift(created);
  writeJsonFile(getSnippetsFile(), custom);
  return created;
}

export function deleteSqlSnippet(id: string): boolean {
  const custom = readJsonFile<SqlSnippetItem[]>(getSnippetsFile(), []);
  const next = custom.filter((s) => s.id !== id);
  if (next.length === custom.length) return false;
  writeJsonFile(getSnippetsFile(), next);
  return true;
}

export function listRawConnectionFolders(): string[] {
  return readJsonFile<string[]>(getFoldersFile(), []);
}

export function replaceConnectionFolders(folders: string[]): void {
  const normalized = Array.from(
    new Set(
      folders
        .map((f) => normalizeFolderPath(f))
        .filter((f) => f.length > 0)
    )
  ).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  writeJsonFile(getFoldersFile(), normalized);
}

export function replaceSavedQueries(items: SavedQuery[]): void {
  writeJsonFile(getSavedQueriesFile(), items);
}

export function replaceQueryHistory(items: QueryHistoryItem[]): void {
  writeJsonFile(getHistoryFile(), items.slice(0, 250));
}

export function replaceFilterPresets(items: FilterPreset[]): void {
  writeJsonFile(getFilterPresetsFile(), items);
}

export function listCustomSqlSnippets(): SqlSnippetItem[] {
  return readJsonFile<SqlSnippetItem[]>(getSnippetsFile(), []).filter((s) => !s.builtin);
}

export function replaceCustomSqlSnippets(items: SqlSnippetItem[]): void {
  writeJsonFile(
    getSnippetsFile(),
    items.filter((s) => s.builtin !== true).map((s) => ({ ...s, builtin: false }))
  );
}
