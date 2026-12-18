import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  CLOUD_SYNC_SCOPE_META,
  isCloudSyncConfigured,
  type CloudSyncConfig,
  type CloudSyncDirection,
  type CloudSyncEnvelope,
  type CloudSyncEnvelopeMeta,
  type CloudSyncPayload,
  type CloudSyncRunResult,
  type CloudSyncScopeDiff,
  type CloudSyncScopeKey,
  type CloudSyncScopes,
  type CloudSyncState,
  type CloudSyncStatusResponse,
  type CloudSyncTestResult,
} from '../../shared/cloudSync';
import { sanitizePreferencesPatch, type UserPreferences } from '../../shared/preferences';
import type {
  AutomationJob,
  ChartConfig,
  ConnectionConfig,
  ErModelDocument,
  FilterPreset,
  QueryHistoryItem,
  SavedQuery,
  SqlSnippetItem,
} from '../../shared/types';
import { connectionManager } from '../drivers/connectionManager';
import { getDemoDatabasesDir } from '../store/appData';
import {
  createEmptyCloudSyncState,
  createPreSyncBackup,
  computeTargetFingerprint,
  listPreSyncBackups,
  readCloudSyncState,
  readPreSyncBackup,
  readRawCloudSyncConfig,
  resolveCloudSyncConfigSecrets,
  sanitizeCloudSyncConfig,
  saveCloudSyncState,
} from '../store/cloudSyncStore';
import {
  PASSWORD_UNCHANGED,
  listCustomSqlSnippets,
  listFilterPresets,
  listQueryHistory,
  listRawConnectionFolders,
  listRawConnections,
  listSavedQueries,
  normalizeFolderPath,
  replaceConnectionFolders,
  replaceCustomSqlSnippets,
  replaceFilterPresets,
  replaceQueryHistory,
  replaceSavedQueries,
  saveConnectionsRaw,
} from '../store/connectionStore';
import { decryptSecret, encryptSecret } from '../store/crypto';
import {
  getPreferencesFile,
  readUserPreferences,
  replaceUserPreferences,
} from '../store/preferencesStore';
import {
  listErModels,
  listRawAutomationJobs,
  listRawCharts,
  replaceAutomationJobs,
  replaceCharts,
  replaceErModels,
} from '../store/premiumStore';
import { createCloudSyncProvider } from './cloudSyncProviders';
import { getAppVersionInfo } from './updateChecker';

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keyLen: 32 };
const DEMO_SQLITE_IDS = new Set(['demo-shop-prod', 'demo-shop-staging']);
const DEMO_PATH_PREFIX = '__SQLGOD_DEMO__/';

let activeSyncPromise: Promise<{ result: CloudSyncRunResult; state: CloudSyncState }> | null = null;

export function isCloudSyncRunning(): boolean {
  return activeSyncPromise !== null;
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

function hashStable(value: unknown): string {
  return crypto.createHash('sha256').update(stableStringify(value), 'utf8').digest('hex');
}

export function encryptSyncEnvelope(
  payload: CloudSyncPayload,
  passphrase: string,
  metaInput: Omit<CloudSyncEnvelopeMeta, 'payloadSha256'>
): CloudSyncEnvelope {
  if (!passphrase || !passphrase.trim()) {
    throw new Error('同步加密密码不能为空');
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, SCRYPT_PARAMS.keyLen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  });

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const ciphertext = encrypted.toString('base64');
  const payloadSha256 = crypto.createHash('sha256').update(ciphertext, 'utf8').digest('hex');

  return {
    format: 'sqlgod-cloud-sync',
    version: 1,
    kdf: 'scrypt',
    kdfParams: { ...SCRYPT_PARAMS },
    cipher: 'aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext,
    meta: {
      ...metaInput,
      payloadSha256,
    },
  };
}

export function parseSyncEnvelope(raw: string): CloudSyncEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('云端同步文件不是有效的 JSON 格式');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('云端同步文件结构无效');
  }
  const env = parsed as Partial<CloudSyncEnvelope>;
  if (env.format !== 'sqlgod-cloud-sync' || env.version !== 1) {
    throw new Error('不支持的云端同步文件格式或版本');
  }
  if (env.cipher !== 'aes-256-gcm' || env.kdf !== 'scrypt' || !env.kdfParams) {
    throw new Error('云端同步文件加密算法不受支持');
  }
  const { N, r, p, keyLen } = env.kdfParams;
  if (
    typeof N !== 'number' ||
    N < 1024 ||
    N > 131072 ||
    typeof r !== 'number' ||
    r < 1 ||
    r > 32 ||
    typeof p !== 'number' ||
    p < 1 ||
    p > 8 ||
    keyLen !== 32
  ) {
    throw new Error('云端同步文件密钥派生参数异常');
  }
  if (
    typeof env.salt !== 'string' ||
    !env.salt ||
    typeof env.iv !== 'string' ||
    !env.iv ||
    typeof env.tag !== 'string' ||
    !env.tag ||
    typeof env.ciphertext !== 'string' ||
    !env.ciphertext ||
    !env.meta ||
    typeof env.meta !== 'object'
  ) {
    throw new Error('云端同步文件缺少必要的加密字段');
  }
  return env as CloudSyncEnvelope;
}

export function decryptSyncEnvelope(
  envelope: CloudSyncEnvelope,
  passphrase: string
): CloudSyncPayload {
  if (!passphrase || !passphrase.trim()) {
    throw new Error('请先配置同步加密密码');
  }
  if (envelope.meta?.payloadSha256) {
    const actualSha = crypto
      .createHash('sha256')
      .update(envelope.ciphertext, 'utf8')
      .digest('hex');
    if (actualSha !== envelope.meta.payloadSha256) {
      throw new Error('云端同步文件校验和不一致，文件可能已损坏');
    }
  }

  try {
    const salt = Buffer.from(envelope.salt, 'base64');
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const key = crypto.scryptSync(passphrase, salt, envelope.kdfParams.keyLen, {
      N: envelope.kdfParams.N,
      r: envelope.kdfParams.r,
      p: envelope.kdfParams.p,
    });
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]);
    const data = JSON.parse(decrypted.toString('utf8')) as Partial<CloudSyncPayload>;
    return normalizePayloadShape(data);
  } catch {
    throw new Error('同步加密密码错误或云端文件已损坏，无法解密');
  }
}

function portableConnectionForSync(
  conn: ConnectionConfig,
  includeSecrets: boolean,
  alreadyPlain = false
): ConnectionConfig {
  const { hasPassword: _hp, hasApiKey: _ha, ...rest } = conn;
  const plainPassword = alreadyPlain ? conn.password : decryptSecret(conn.password);
  const plainApiKey = alreadyPlain ? conn.apiKey : decryptSecret(conn.apiKey);

  let filePath = conn.filePath;
  if (conn.engine === 'sqlite' && DEMO_SQLITE_IDS.has(conn.id) && conn.filePath) {
    filePath = `${DEMO_PATH_PREFIX}${path.basename(conn.filePath)}`;
  }

  const nextSsh = conn.ssh
    ? {
        ...conn.ssh,
        password: includeSecrets
          ? (alreadyPlain ? conn.ssh.password : decryptSecret(conn.ssh.password)) || undefined
          : undefined,
        passphrase: includeSecrets
          ? (alreadyPlain ? conn.ssh.passphrase : decryptSecret(conn.ssh.passphrase)) || undefined
          : undefined,
      }
    : undefined;

  return {
    ...rest,
    filePath,
    password: includeSecrets ? plainPassword || undefined : undefined,
    apiKey: includeSecrets ? plainApiKey || undefined : undefined,
    ssh: nextSsh,
  };
}

function restoreLocalConnectionFromSync(
  incoming: ConnectionConfig,
  localExistingRaw: ConnectionConfig | undefined,
  importSecrets: boolean
): ConnectionConfig {
  const { hasPassword: _hp, hasApiKey: _ha, ...rest } = incoming;

  let filePath = incoming.filePath;
  if (
    incoming.engine === 'sqlite' &&
    filePath &&
    (DEMO_SQLITE_IDS.has(incoming.id) || filePath.startsWith(DEMO_PATH_PREFIX))
  ) {
    const baseName = filePath.startsWith(DEMO_PATH_PREFIX)
      ? path.basename(filePath.slice(DEMO_PATH_PREFIX.length))
      : path.basename(filePath);
    filePath = path.join(getDemoDatabasesDir(), baseName);
  }

  const nextPassword = importSecrets
    ? incoming.password && incoming.password !== PASSWORD_UNCHANGED
      ? encryptSecret(incoming.password)
      : undefined
    : localExistingRaw?.password;

  const nextApiKey = importSecrets
    ? incoming.apiKey && incoming.apiKey !== PASSWORD_UNCHANGED
      ? encryptSecret(incoming.apiKey)
      : undefined
    : localExistingRaw?.apiKey;

  let nextSsh = incoming.ssh ? { ...incoming.ssh } : undefined;
  if (nextSsh) {
    if (importSecrets) {
      nextSsh.password =
        incoming.ssh?.password && incoming.ssh.password !== PASSWORD_UNCHANGED
          ? encryptSecret(incoming.ssh.password)
          : undefined;
      nextSsh.passphrase =
        incoming.ssh?.passphrase && incoming.ssh.passphrase !== PASSWORD_UNCHANGED
          ? encryptSecret(incoming.ssh.passphrase)
          : undefined;
    } else {
      nextSsh.password = localExistingRaw?.ssh?.password;
      nextSsh.passphrase = localExistingRaw?.ssh?.passphrase;
    }
  }

  return {
    ...rest,
    filePath,
    password: nextPassword,
    apiKey: nextApiKey,
    ssh: nextSsh,
  };
}

function decryptStoredConnectionForCompare(conn: ConnectionConfig): ConnectionConfig {
  const { hasPassword: _hp, hasApiKey: _ha, ...rest } = conn;
  return {
    ...rest,
    password: decryptSecret(conn.password) || undefined,
    apiKey: decryptSecret(conn.apiKey) || undefined,
    ssh: conn.ssh
      ? {
          ...conn.ssh,
          password: decryptSecret(conn.ssh.password) || undefined,
          passphrase: decryptSecret(conn.ssh.passphrase) || undefined,
        }
      : undefined,
  };
}

function normalizePayloadShape(raw: Partial<CloudSyncPayload>): CloudSyncPayload {
  return {
    connections: Array.isArray(raw.connections) ? raw.connections : [],
    folders: Array.isArray(raw.folders) ? raw.folders : [],
    savedQueries: Array.isArray(raw.savedQueries) ? raw.savedQueries : [],
    sqlSnippets: Array.isArray(raw.sqlSnippets)
      ? raw.sqlSnippets.filter((s) => s && s.builtin !== true)
      : [],
    filterPresets: Array.isArray(raw.filterPresets) ? raw.filterPresets : [],
    history: Array.isArray(raw.history) ? raw.history.slice(0, 250) : [],
    preferences: sanitizePreferencesPatch(raw.preferences || {}),
    preferencesUpdatedAt:
      typeof raw.preferencesUpdatedAt === 'string' ? raw.preferencesUpdatedAt : undefined,
    erModels: Array.isArray(raw.erModels) ? raw.erModels : [],
    charts: Array.isArray(raw.charts) ? raw.charts : [],
    automationJobs: Array.isArray(raw.automationJobs) ? raw.automationJobs : [],
  };
}

function readPreferencesUpdatedAt(): string | undefined {
  try {
    const file = getPreferencesFile();
    if (!fs.existsSync(file)) return undefined;
    return fs.statSync(file).mtime.toISOString();
  } catch {
    return undefined;
  }
}

export function readLocalPayload(includeSecrets: boolean): CloudSyncPayload {
  const connections = listRawConnections().map((c) =>
    portableConnectionForSync(c, includeSecrets, false)
  );
  const folders = Array.from(
    new Set(
      listRawConnectionFolders()
        .map((f) => normalizeFolderPath(f))
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b, 'zh-CN'));

  return {
    connections,
    folders,
    savedQueries: listSavedQueries(),
    sqlSnippets: listCustomSqlSnippets(),
    filterPresets: listFilterPresets(),
    history: listQueryHistory().slice(0, 250),
    preferences: readUserPreferences(),
    preferencesUpdatedAt: readPreferencesUpdatedAt(),
    erModels: listErModels(),
    charts: listRawCharts(),
    automationJobs: listRawAutomationJobs(),
  };
}

function parseTimestamp(ts?: string | null): number {
  if (!ts) return 0;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mergeKeyedCollection<T extends { id: string }>(
  local: T[],
  remote: T[],
  baseIds: Set<string>,
  baseSyncedAt: string | null,
  getTs: (item: T) => string | undefined
): { merged: T[]; diff: CloudSyncScopeDiff } {
  const baseMs = parseTimestamp(baseSyncedAt);
  const localMap = new Map(local.map((item) => [item.id, item]));
  const remoteMap = new Map(remote.map((item) => [item.id, item]));
  const allIds = Array.from(new Set([...localMap.keys(), ...remoteMap.keys()]));

  const merged: T[] = [];
  let added = 0;
  let updated = 0;
  let removed = 0;

  for (const id of allIds) {
    const l = localMap.get(id);
    const r = remoteMap.get(id);

    if (l && r) {
      if (stableStringify(l) === stableStringify(r)) {
        merged.push(l);
      } else {
        const lTs = parseTimestamp(getTs(l));
        const rTs = parseTimestamp(getTs(r));
        if (rTs > lTs) {
          merged.push(r);
          updated++;
        } else {
          merged.push(l);
          updated++;
        }
      }
      continue;
    }

    if (l && !r) {
      const lTs = parseTimestamp(getTs(l));
      if (baseIds.has(id) && !(baseMs > 0 && lTs > baseMs)) {
        removed++;
      } else {
        merged.push(l);
      }
      continue;
    }

    if (!l && r) {
      const rTs = parseTimestamp(getTs(r));
      if (baseIds.has(id) && !(baseMs > 0 && rTs > baseMs)) {
        removed++;
      } else {
        merged.push(r);
        added++;
      }
    }
  }

  merged.sort((a, b) => {
    const ca = parseTimestamp((a as { createdAt?: string }).createdAt);
    const cb = parseTimestamp((b as { createdAt?: string }).createdAt);
    if (cb !== ca) return cb - ca;
    return a.id.localeCompare(b.id);
  });

  return {
    merged,
    diff: {
      added,
      updated,
      removed,
      total: merged.length,
    },
  };
}

export function mergeFolders(
  local: string[],
  remote: string[],
  baseIds: Set<string>,
  survivingConnections: ConnectionConfig[]
): { merged: string[]; diff: CloudSyncScopeDiff } {
  const localSet = new Set(local.map((f) => normalizeFolderPath(f)).filter(Boolean));
  const remoteSet = new Set(remote.map((f) => normalizeFolderPath(f)).filter(Boolean));
  const all = new Set([...localSet, ...remoteSet]);

  const resultSet = new Set<string>();
  let added = 0;
  let removed = 0;

  for (const f of all) {
    const inL = localSet.has(f);
    const inR = remoteSet.has(f);
    if (inL && inR) {
      resultSet.add(f);
    } else if (inL && !inR) {
      if (baseIds.has(f)) {
        removed++;
      } else {
        resultSet.add(f);
      }
    } else if (!inL && inR) {
      if (baseIds.has(f)) {
        removed++;
      } else {
        resultSet.add(f);
        added++;
      }
    }
  }

  for (const conn of survivingConnections) {
    const norm = normalizeFolderPath(conn.group);
    if (!norm) continue;
    const parts = norm.split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i++) {
      resultSet.add(parts.slice(0, i).join('/'));
    }
  }

  const merged = Array.from(resultSet).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  return {
    merged,
    diff: { added, updated: 0, removed, total: merged.length },
  };
}

export function mergeHistory(
  local: QueryHistoryItem[],
  remote: QueryHistoryItem[]
): { merged: QueryHistoryItem[]; diff: CloudSyncScopeDiff } {
  const byId = new Map<string, QueryHistoryItem>();
  const localIds = new Set(local.map((i) => i.id));
  for (const item of local) {
    byId.set(item.id, item);
  }
  let added = 0;
  for (const item of remote) {
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
      if (!localIds.has(item.id)) added++;
    }
  }
  const merged = Array.from(byId.values())
    .sort(
      (a, b) =>
        parseTimestamp(b.executedAt) - parseTimestamp(a.executedAt) ||
        a.id.localeCompare(b.id)
    )
    .slice(0, 250);

  return {
    merged,
    diff: { added, updated: 0, removed: 0, total: merged.length },
  };
}

export function mergePreferences(
  local: UserPreferences,
  remote: UserPreferences,
  localTs: string | undefined,
  remoteTs: string | undefined,
  lastPreferencesHash: string | null
): { merged: UserPreferences; changedFromLocal: boolean } {
  const cleanLocal = sanitizePreferencesPatch(local);
  const cleanRemote = sanitizePreferencesPatch(remote);

  if (stableStringify(cleanLocal) === stableStringify(cleanRemote)) {
    return { merged: cleanLocal, changedFromLocal: false };
  }

  const localHash = hashStable(cleanLocal);
  const remoteHash = hashStable(cleanRemote);

  if (lastPreferencesHash) {
    const localDirty = localHash !== lastPreferencesHash;
    const remoteDirty = remoteHash !== lastPreferencesHash;
    if (localDirty && !remoteDirty) {
      return { merged: cleanLocal, changedFromLocal: false };
    }
    if (!localDirty && remoteDirty) {
      return { merged: cleanRemote, changedFromLocal: true };
    }
  }

  const preferRemote = parseTimestamp(remoteTs) > parseTimestamp(localTs);
  const older = preferRemote ? cleanLocal : cleanRemote;
  const newer = preferRemote ? cleanRemote : cleanLocal;
  const merged = sanitizePreferencesPatch({
    ...older,
    ...newer,
    ...(older.fontSettings || newer.fontSettings
      ? {
          fontSettings: {
            ...(older.fontSettings || {}),
            ...(newer.fontSettings || {}),
          },
        }
      : {}),
  });
  return {
    merged,
    changedFromLocal: stableStringify(merged) !== stableStringify(cleanLocal),
  };
}

function mergeTwoPayloads(
  local: CloudSyncPayload,
  remote: CloudSyncPayload,
  scopes: CloudSyncScopes,
  state: CloudSyncState
): {
  mergedLocal: CloudSyncPayload;
  mergedRemote: CloudSyncPayload;
  summary: Partial<Record<CloudSyncScopeKey, CloudSyncScopeDiff>>;
} {
  const baseIds = state.baseIds || {};
  const baseSyncedAt = state.baseSyncedAt;
  const summary: Partial<Record<CloudSyncScopeKey, CloudSyncScopeDiff>> = {};

  const toSet = (key: CloudSyncScopeKey) => new Set(baseIds[key] || []);

  const connectionsRes = scopes.connections
    ? mergeKeyedCollection(
        local.connections,
        remote.connections,
        toSet('connections'),
        baseSyncedAt,
        (c) => c.updatedAt || c.createdAt
      )
    : null;
  if (connectionsRes) summary.connections = connectionsRes.diff;

  const survivingConns = connectionsRes ? connectionsRes.merged : local.connections;
  const foldersRes = scopes.folders
    ? mergeFolders(local.folders, remote.folders, toSet('folders'), survivingConns)
    : null;
  if (foldersRes) summary.folders = foldersRes.diff;

  const savedRes = scopes.savedQueries
    ? mergeKeyedCollection(
        local.savedQueries,
        remote.savedQueries,
        toSet('savedQueries'),
        baseSyncedAt,
        (q) => q.updatedAt || q.createdAt
      )
    : null;
  if (savedRes) summary.savedQueries = savedRes.diff;

  const snippetsRes = scopes.sqlSnippets
    ? mergeKeyedCollection(
        local.sqlSnippets,
        remote.sqlSnippets,
        toSet('sqlSnippets'),
        baseSyncedAt,
        (s) => s.updatedAt || s.createdAt
      )
    : null;
  if (snippetsRes) summary.sqlSnippets = snippetsRes.diff;

  const presetsRes = scopes.filterPresets
    ? mergeKeyedCollection(
        local.filterPresets,
        remote.filterPresets,
        toSet('filterPresets'),
        baseSyncedAt,
        (p) => p.createdAt
      )
    : null;
  if (presetsRes) summary.filterPresets = presetsRes.diff;

  const historyRes = scopes.history ? mergeHistory(local.history, remote.history) : null;
  if (historyRes) summary.history = historyRes.diff;

  const prefsRes = scopes.preferences
    ? mergePreferences(
        local.preferences,
        remote.preferences,
        local.preferencesUpdatedAt,
        remote.preferencesUpdatedAt,
        state.lastPreferencesHash
      )
    : null;
  if (prefsRes) {
    summary.preferences = {
      added: 0,
      updated: prefsRes.changedFromLocal ? 1 : 0,
      removed: 0,
      total: Object.keys(prefsRes.merged).length,
    };
  }

  const erRes = scopes.erModels
    ? mergeKeyedCollection(
        local.erModels,
        remote.erModels,
        toSet('erModels'),
        baseSyncedAt,
        (m) => m.updatedAt || m.createdAt
      )
    : null;
  if (erRes) summary.erModels = erRes.diff;

  const chartsRes = scopes.charts
    ? mergeKeyedCollection(
        local.charts,
        remote.charts,
        toSet('charts'),
        baseSyncedAt,
        (c) => c.updatedAt || c.createdAt
      )
    : null;
  if (chartsRes) summary.charts = chartsRes.diff;

  const jobsRes = scopes.automationJobs
    ? mergeKeyedCollection(
        local.automationJobs,
        remote.automationJobs,
        toSet('automationJobs'),
        baseSyncedAt,
        (j) => j.updatedAt || j.createdAt
      )
    : null;
  if (jobsRes) summary.automationJobs = jobsRes.diff;

  const mergedLocal: CloudSyncPayload = {
    connections: connectionsRes ? connectionsRes.merged : local.connections,
    folders: foldersRes ? foldersRes.merged : local.folders,
    savedQueries: savedRes ? savedRes.merged : local.savedQueries,
    sqlSnippets: snippetsRes ? snippetsRes.merged : local.sqlSnippets,
    filterPresets: presetsRes ? presetsRes.merged : local.filterPresets,
    history: historyRes ? historyRes.merged : local.history,
    preferences: prefsRes ? prefsRes.merged : local.preferences,
    preferencesUpdatedAt: prefsRes
      ? prefsRes.changedFromLocal
        ? remote.preferencesUpdatedAt || new Date().toISOString()
        : local.preferencesUpdatedAt
      : local.preferencesUpdatedAt,
    erModels: erRes ? erRes.merged : local.erModels,
    charts: chartsRes ? chartsRes.merged : local.charts,
    automationJobs: jobsRes ? jobsRes.merged : local.automationJobs,
  };

  const mergedRemote: CloudSyncPayload = {
    connections: connectionsRes ? connectionsRes.merged : remote.connections,
    folders: foldersRes ? foldersRes.merged : remote.folders,
    savedQueries: savedRes ? savedRes.merged : remote.savedQueries,
    sqlSnippets: snippetsRes ? snippetsRes.merged : remote.sqlSnippets,
    filterPresets: presetsRes ? presetsRes.merged : remote.filterPresets,
    history: historyRes ? historyRes.merged : remote.history,
    preferences: prefsRes ? prefsRes.merged : remote.preferences,
    preferencesUpdatedAt:
      prefsRes && stableStringify(prefsRes.merged) === stableStringify(remote.preferences)
        ? remote.preferencesUpdatedAt
        : mergedLocal.preferencesUpdatedAt || new Date().toISOString(),
    erModels: erRes ? erRes.merged : remote.erModels,
    charts: chartsRes ? chartsRes.merged : remote.charts,
    automationJobs: jobsRes ? jobsRes.merged : remote.automationJobs,
  };

  return { mergedLocal, mergedRemote, summary };
}

function captureFullLocalRawSnapshot(): Record<string, unknown> {
  return {
    capturedAt: new Date().toISOString(),
    connections: listRawConnections(),
    folders: listRawConnectionFolders(),
    savedQueries: listSavedQueries(),
    sqlSnippets: listCustomSqlSnippets(),
    filterPresets: listFilterPresets(),
    history: listQueryHistory().slice(0, 250),
    preferences: readUserPreferences(),
    erModels: listErModels(),
    charts: listRawCharts(),
    automationJobs: listRawAutomationJobs(),
  };
}

async function applyLocalPayload(
  targetPayload: CloudSyncPayload,
  scopes: CloudSyncScopes,
  opts: { importSecrets: boolean; createBackup: boolean }
): Promise<{
  localChanged: boolean;
  changedScopes: CloudSyncScopeKey[];
  backupFileName?: string;
}> {
  const changedScopes: CloudSyncScopeKey[] = [];
  let changedConnIds: string[] = [];
  let nextRawConnections: ConnectionConfig[] | null = null;

  if (scopes.connections) {
    const currentRaw = listRawConnections();
    const currentRawById = new Map(currentRaw.map((c) => [c.id, c]));
    nextRawConnections = targetPayload.connections.map((c) =>
      restoreLocalConnectionFromSync(c, currentRawById.get(c.id), opts.importSecrets)
    );

    const currentPlain = currentRaw.map(decryptStoredConnectionForCompare);
    const nextPlain = nextRawConnections.map(decryptStoredConnectionForCompare);

    if (stableStringify(currentPlain) !== stableStringify(nextPlain)) {
      changedScopes.push('connections');
      const curById = new Map(currentPlain.map((c) => [c.id, c]));
      const nextById = new Map(nextPlain.map((c) => [c.id, c]));
      const touched = new Set<string>();
      for (const [id, cur] of curById.entries()) {
        const nxt = nextById.get(id);
        if (!nxt || stableStringify(cur) !== stableStringify(nxt)) {
          touched.add(id);
        }
      }
      changedConnIds = Array.from(touched);
    }
  }

  if (scopes.folders) {
    const currentFolders = listRawConnectionFolders()
      .map((f) => normalizeFolderPath(f))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const nextFolders = Array.from(
      new Set(targetPayload.folders.map((f) => normalizeFolderPath(f)).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, 'zh-CN'));
    if (stableStringify(currentFolders) !== stableStringify(nextFolders)) {
      changedScopes.push('folders');
    }
  }

  if (
    scopes.savedQueries &&
    stableStringify(listSavedQueries()) !== stableStringify(targetPayload.savedQueries)
  ) {
    changedScopes.push('savedQueries');
  }

  if (
    scopes.sqlSnippets &&
    stableStringify(listCustomSqlSnippets()) !==
      stableStringify(targetPayload.sqlSnippets.filter((s) => s.builtin !== true))
  ) {
    changedScopes.push('sqlSnippets');
  }

  if (
    scopes.filterPresets &&
    stableStringify(listFilterPresets()) !== stableStringify(targetPayload.filterPresets)
  ) {
    changedScopes.push('filterPresets');
  }

  if (
    scopes.history &&
    stableStringify(listQueryHistory().slice(0, 250)) !==
      stableStringify(targetPayload.history.slice(0, 250))
  ) {
    changedScopes.push('history');
  }

  if (
    scopes.preferences &&
    stableStringify(readUserPreferences()) !==
      stableStringify(sanitizePreferencesPatch(targetPayload.preferences))
  ) {
    changedScopes.push('preferences');
  }

  if (
    scopes.erModels &&
    stableStringify(listErModels()) !== stableStringify(targetPayload.erModels)
  ) {
    changedScopes.push('erModels');
  }

  if (
    scopes.charts &&
    stableStringify(listRawCharts()) !== stableStringify(targetPayload.charts)
  ) {
    changedScopes.push('charts');
  }

  if (
    scopes.automationJobs &&
    stableStringify(listRawAutomationJobs()) !== stableStringify(targetPayload.automationJobs)
  ) {
    changedScopes.push('automationJobs');
  }

  if (changedScopes.length === 0) {
    return { localChanged: false, changedScopes: [] };
  }

  let backupFileName: string | undefined;
  if (opts.createBackup) {
    backupFileName = createPreSyncBackup(captureFullLocalRawSnapshot());
  }

  if (changedScopes.includes('connections') && nextRawConnections) {
    saveConnectionsRaw(nextRawConnections);
    await Promise.all(
      changedConnIds.map((id) => connectionManager.invalidateConnection(id).catch(() => {}))
    );
  }
  if (changedScopes.includes('folders')) {
    replaceConnectionFolders(targetPayload.folders);
  }
  if (changedScopes.includes('savedQueries')) {
    replaceSavedQueries(targetPayload.savedQueries);
  }
  if (changedScopes.includes('sqlSnippets')) {
    replaceCustomSqlSnippets(targetPayload.sqlSnippets);
  }
  if (changedScopes.includes('filterPresets')) {
    replaceFilterPresets(targetPayload.filterPresets);
  }
  if (changedScopes.includes('history')) {
    replaceQueryHistory(targetPayload.history);
  }
  if (changedScopes.includes('preferences')) {
    replaceUserPreferences(targetPayload.preferences);
  }
  if (changedScopes.includes('erModels')) {
    replaceErModels(targetPayload.erModels);
  }
  if (changedScopes.includes('charts')) {
    replaceCharts(targetPayload.charts);
  }
  if (changedScopes.includes('automationJobs')) {
    replaceAutomationJobs(targetPayload.automationJobs);
  }

  return { localChanged: true, changedScopes, backupFileName };
}

function stripSecretsIfDisabled(
  payload: CloudSyncPayload,
  includeSecrets: boolean
): CloudSyncPayload {
  if (includeSecrets) return payload;
  return {
    ...payload,
    connections: payload.connections.map((c) => portableConnectionForSync(c, false, true)),
  };
}

function payloadsSemanticallyEqual(a: CloudSyncPayload, b: CloudSyncPayload): boolean {
  const byId = <T extends { id: string }>(arr: T[]) =>
    [...arr].sort((x, y) => x.id.localeCompare(y.id));
  const norm = (p: CloudSyncPayload) => ({
    connections: byId(p.connections),
    folders: [...p.folders].sort((x, y) => x.localeCompare(y)),
    savedQueries: byId(p.savedQueries),
    sqlSnippets: byId(p.sqlSnippets),
    filterPresets: byId(p.filterPresets),
    history: byId(p.history),
    preferences: p.preferences,
    erModels: byId(p.erModels),
    charts: byId(p.charts),
    automationJobs: byId(p.automationJobs),
  });
  return stableStringify(norm(a)) === stableStringify(norm(b));
}

function buildMetaCounts(payload: CloudSyncPayload): Partial<Record<CloudSyncScopeKey, number>> {
  return {
    connections: payload.connections.length,
    folders: payload.folders.length,
    savedQueries: payload.savedQueries.length,
    sqlSnippets: payload.sqlSnippets.length,
    filterPresets: payload.filterPresets.length,
    history: payload.history.length,
    preferences: Object.keys(payload.preferences || {}).length,
    erModels: payload.erModels.length,
    charts: payload.charts.length,
    automationJobs: payload.automationJobs.length,
  };
}

function buildBaseIds(payload: CloudSyncPayload): Partial<Record<CloudSyncScopeKey, string[]>> {
  return {
    connections: payload.connections.map((c) => c.id),
    folders: [...payload.folders],
    savedQueries: payload.savedQueries.map((q) => q.id),
    sqlSnippets: payload.sqlSnippets.map((s) => s.id),
    filterPresets: payload.filterPresets.map((p) => p.id),
    history: payload.history.map((h) => h.id),
    erModels: payload.erModels.map((m) => m.id),
    charts: payload.charts.map((c) => c.id),
    automationJobs: payload.automationJobs.map((j) => j.id),
  };
}

function summarizeDiffFromPayloads(
  before: CloudSyncPayload,
  after: CloudSyncPayload,
  scopes: CloudSyncScopes
): Partial<Record<CloudSyncScopeKey, CloudSyncScopeDiff>> {
  const out: Partial<Record<CloudSyncScopeKey, CloudSyncScopeDiff>> = {};
  const diffKeyed = <T extends { id: string }>(arrA: T[], arrB: T[]): CloudSyncScopeDiff => {
    const mapA = new Map(arrA.map((i) => [i.id, i]));
    const mapB = new Map(arrB.map((i) => [i.id, i]));
    let added = 0;
    let updated = 0;
    let removed = 0;
    for (const [id, itemB] of mapB.entries()) {
      const itemA = mapA.get(id);
      if (!itemA) added++;
      else if (stableStringify(itemA) !== stableStringify(itemB)) updated++;
    }
    for (const id of mapA.keys()) {
      if (!mapB.has(id)) removed++;
    }
    return { added, updated, removed, total: arrB.length };
  };

  if (scopes.connections) out.connections = diffKeyed(before.connections, after.connections);
  if (scopes.folders) {
    const setA = new Set(before.folders);
    const setB = new Set(after.folders);
    out.folders = {
      added: after.folders.filter((f) => !setA.has(f)).length,
      updated: 0,
      removed: before.folders.filter((f) => !setB.has(f)).length,
      total: after.folders.length,
    };
  }
  if (scopes.savedQueries) out.savedQueries = diffKeyed(before.savedQueries, after.savedQueries);
  if (scopes.sqlSnippets) out.sqlSnippets = diffKeyed(before.sqlSnippets, after.sqlSnippets);
  if (scopes.filterPresets) out.filterPresets = diffKeyed(before.filterPresets, after.filterPresets);
  if (scopes.history) out.history = diffKeyed(before.history, after.history);
  if (scopes.preferences) {
    out.preferences = {
      added: 0,
      updated: stableStringify(before.preferences) !== stableStringify(after.preferences) ? 1 : 0,
      removed: 0,
      total: Object.keys(after.preferences || {}).length,
    };
  }
  if (scopes.erModels) out.erModels = diffKeyed(before.erModels, after.erModels);
  if (scopes.charts) out.charts = diffKeyed(before.charts, after.charts);
  if (scopes.automationJobs) out.automationJobs = diffKeyed(before.automationJobs, after.automationJobs);
  return out;
}

export function getCloudSyncStatus(): CloudSyncStatusResponse {
  const raw = readRawCloudSyncConfig();
  const sanitized = sanitizeCloudSyncConfig(raw);
  const state = readCloudSyncState();
  const backups = listPreSyncBackups();
  return {
    config: sanitized,
    state,
    configured: isCloudSyncConfigured(sanitized),
    syncing: isCloudSyncRunning(),
    backupCount: backups.length,
  };
}

export async function testCloudSync(draft?: Partial<CloudSyncConfig>): Promise<CloudSyncTestResult> {
  const config = resolveCloudSyncConfigSecrets(draft);
  const started = Date.now();
  try {
    const provider = createCloudSyncProvider(config);
    const providerRes = await provider.test();

    let remoteExists = false;
    let remoteMeta: CloudSyncEnvelopeMeta | undefined;
    try {
      const downloaded = await provider.download();
      if (downloaded.exists && downloaded.raw) {
        remoteExists = true;
        remoteMeta = parseSyncEnvelope(downloaded.raw).meta;
      }
    } catch {
      // ignore metadata inspection errors if remote file isn't a valid envelope yet
    }

    return {
      ok: true,
      latencyMs: providerRes.latencyMs || Date.now() - started,
      remoteExists,
      remoteMeta,
      message: remoteExists
        ? `${providerRes.message}（云端已有配置，修订 #${remoteMeta?.revision ?? '?'}）`
        : `${providerRes.message}（云端尚无同步文件，首次同步将自动上传）`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function executeCloudSync(
  direction: CloudSyncDirection
): Promise<{ result: CloudSyncRunResult; state: CloudSyncState }> {
  const config = resolveCloudSyncConfigSecrets();
  if (!isCloudSyncConfigured(config)) {
    throw new Error('请先完整填写云端连接参数与端到端加密同步密码');
  }

  const passphrase = config.syncPassphrase || '';
  const provider = createCloudSyncProvider(config);
  const targetFingerprint = computeTargetFingerprint(config);
  const prevState = readCloudSyncState();
  const sameTarget = prevState.targetFingerprint === targetFingerprint;
  const effectiveState: CloudSyncState = sameTarget
    ? prevState
    : {
        ...createEmptyCloudSyncState(),
        targetFingerprint,
      };

  const now = new Date().toISOString();
  const appVersion = getAppVersionInfo().version;

  try {
    const downloaded = await provider.download();
    let remoteEnvelope: CloudSyncEnvelope | null = null;
    let remotePayload: CloudSyncPayload | null = null;
    let remoteCreated = false;
    let uploaded = false;
    let localChanged = false;
    let changedScopes: CloudSyncScopeKey[] = [];
    let backupFileName: string | undefined;
    let summary: Partial<Record<CloudSyncScopeKey, CloudSyncScopeDiff>> = {};
    let finalRevision = effectiveState.lastRevision || 0;
    let finalPayloadForBase: CloudSyncPayload;

    if (downloaded.exists && downloaded.raw) {
      remoteEnvelope = parseSyncEnvelope(downloaded.raw);
      const anyScopeDisabled = CLOUD_SYNC_SCOPE_META.some((s) => !config.scopes[s.key]);
      if (direction !== 'push' || anyScopeDisabled) {
        remotePayload = decryptSyncEnvelope(remoteEnvelope, passphrase);
      }
      finalRevision = remoteEnvelope.meta.revision || 0;
    }

    const localPayload = readLocalPayload(config.includeSecrets);

    if (direction === 'push') {
      const baseRemote = remotePayload || normalizePayloadShape({});
      const uploadCandidate = stripSecretsIfDisabled(
        {
          connections: config.scopes.connections ? localPayload.connections : baseRemote.connections,
          folders: config.scopes.folders ? localPayload.folders : baseRemote.folders,
          savedQueries: config.scopes.savedQueries
            ? localPayload.savedQueries
            : baseRemote.savedQueries,
          sqlSnippets: config.scopes.sqlSnippets
            ? localPayload.sqlSnippets
            : baseRemote.sqlSnippets,
          filterPresets: config.scopes.filterPresets
            ? localPayload.filterPresets
            : baseRemote.filterPresets,
          history: config.scopes.history ? localPayload.history : baseRemote.history,
          preferences: config.scopes.preferences ? localPayload.preferences : baseRemote.preferences,
          preferencesUpdatedAt: config.scopes.preferences
            ? localPayload.preferencesUpdatedAt || now
            : baseRemote.preferencesUpdatedAt,
          erModels: config.scopes.erModels ? localPayload.erModels : baseRemote.erModels,
          charts: config.scopes.charts ? localPayload.charts : baseRemote.charts,
          automationJobs: config.scopes.automationJobs
            ? localPayload.automationJobs
            : baseRemote.automationJobs,
        },
        config.includeSecrets
      );

      finalRevision = (remoteEnvelope?.meta.revision || 0) + 1;
      const envelope = encryptSyncEnvelope(uploadCandidate, passphrase, {
        updatedAt: now,
        deviceId: config.deviceId,
        deviceName: config.deviceName,
        appVersion,
        revision: finalRevision,
        counts: buildMetaCounts(uploadCandidate),
        includesSecrets: config.includeSecrets,
      });
      await provider.upload(JSON.stringify(envelope, null, 2), { expectedSha: downloaded.sha });
      uploaded = true;
      remoteCreated = !remoteEnvelope;
      summary = remotePayload
        ? summarizeDiffFromPayloads(remotePayload, uploadCandidate, config.scopes)
        : summarizeDiffFromPayloads(normalizePayloadShape({}), uploadCandidate, config.scopes);
      finalPayloadForBase = uploadCandidate;
    } else if (direction === 'pull') {
      if (!remoteEnvelope || !remotePayload) {
        throw new Error('云端尚无同步配置文件，无法从云端拉取');
      }
      const importSecrets = config.includeSecrets && remoteEnvelope.meta.includesSecrets;
      const applied = await applyLocalPayload(remotePayload, config.scopes, {
        importSecrets,
        createBackup: true,
      });
      localChanged = applied.localChanged;
      changedScopes = applied.changedScopes;
      backupFileName = applied.backupFileName;
      summary = summarizeDiffFromPayloads(localPayload, remotePayload, config.scopes);
      finalPayloadForBase = remotePayload;
    } else {
      // direction === 'sync' (bidirectional 3-way merge)
      if (!remoteEnvelope || !remotePayload) {
        const uploadCandidate = stripSecretsIfDisabled(localPayload, config.includeSecrets);
        finalRevision = 1;
        const envelope = encryptSyncEnvelope(uploadCandidate, passphrase, {
          updatedAt: now,
          deviceId: config.deviceId,
          deviceName: config.deviceName,
          appVersion,
          revision: finalRevision,
          counts: buildMetaCounts(uploadCandidate),
          includesSecrets: config.includeSecrets,
        });
        await provider.upload(JSON.stringify(envelope, null, 2), { expectedSha: downloaded.sha });
        uploaded = true;
        remoteCreated = true;
        summary = summarizeDiffFromPayloads(
          normalizePayloadShape({}),
          uploadCandidate,
          config.scopes
        );
        finalPayloadForBase = uploadCandidate;
      } else {
        const mergeOutcome = mergeTwoPayloads(
          localPayload,
          remotePayload,
          config.scopes,
          effectiveState
        );
        summary = mergeOutcome.summary;
        const importSecrets = config.includeSecrets && remoteEnvelope.meta.includesSecrets;
        const applied = await applyLocalPayload(mergeOutcome.mergedLocal, config.scopes, {
          importSecrets,
          createBackup: true,
        });
        localChanged = applied.localChanged;
        changedScopes = applied.changedScopes;
        backupFileName = applied.backupFileName;

        const uploadCandidate = stripSecretsIfDisabled(
          mergeOutcome.mergedRemote,
          config.includeSecrets
        );
        const remoteNeedsUpdate =
          !payloadsSemanticallyEqual(uploadCandidate, remotePayload) ||
          remoteEnvelope.meta.includesSecrets !== config.includeSecrets;

        if (remoteNeedsUpdate) {
          finalRevision = (remoteEnvelope.meta.revision || 0) + 1;
          const envelope = encryptSyncEnvelope(uploadCandidate, passphrase, {
            updatedAt: now,
            deviceId: config.deviceId,
            deviceName: config.deviceName,
            appVersion,
            revision: finalRevision,
            counts: buildMetaCounts(uploadCandidate),
            includesSecrets: config.includeSecrets,
          });
          await provider.upload(JSON.stringify(envelope, null, 2), {
            expectedSha: downloaded.sha,
          });
          uploaded = true;
        }
        finalPayloadForBase = uploadCandidate;
      }
    }

    const latestLocal = readLocalPayload(config.includeSecrets);
    const nextState: CloudSyncState = {
      targetFingerprint,
      lastSyncedAt: now,
      lastDirection: direction,
      lastRevision: finalRevision,
      lastDeviceId: uploaded
        ? config.deviceId
        : remoteEnvelope?.meta.deviceId || config.deviceId,
      lastDeviceName: uploaded
        ? config.deviceName
        : remoteEnvelope?.meta.deviceName || config.deviceName,
      lastError: null,
      lastSummary: summary,
      baseSyncedAt: now,
      baseIds: buildBaseIds(finalPayloadForBase),
      lastPreferencesHash: hashStable(sanitizePreferencesPatch(latestLocal.preferences)),
    };
    saveCloudSyncState(nextState);

    let message = '本地与云端已保持一致（无变更）';
    if (direction === 'push') {
      message = remoteCreated
        ? `已首次上传至云端（修订 #${finalRevision}）`
        : `已强制覆盖云端配置（修订 #${finalRevision}）`;
    } else if (direction === 'pull') {
      message = localChanged
        ? `已从云端拉取并更新 ${changedScopes.length} 项本机配置`
        : '本机已与云端保持一致，无需覆盖';
    } else if (uploaded && localChanged) {
      message = `双向同步完成：已更新本机 ${changedScopes.length} 项并上传至云端（修订 #${finalRevision}）`;
    } else if (uploaded) {
      message = remoteCreated
        ? `首次初始化云端配置成功（修订 #${finalRevision}）`
        : `已将本机变更同步上传至云端（修订 #${finalRevision}）`;
    } else if (localChanged) {
      message = `已拉取云端更新并应用到本地（修订 #${finalRevision}）`;
    }

    return {
      result: {
        direction,
        syncedAt: now,
        revision: finalRevision,
        uploaded,
        localChanged,
        changedScopes,
        remoteCreated,
        backupFileName,
        summary,
        message,
      },
      state: nextState,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    saveCloudSyncState({
      ...prevState,
      targetFingerprint,
      lastError: errMsg,
    });
    throw new Error(errMsg);
  }
}

export async function runCloudSync(
  direction: CloudSyncDirection = 'sync'
): Promise<{ result: CloudSyncRunResult; state: CloudSyncState }> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }
  const run = executeCloudSync(direction).finally(() => {
    activeSyncPromise = null;
  });
  activeSyncPromise = run;
  return run;
}

export async function restoreCloudSyncBackup(
  fileName: string
): Promise<{ restoredScopes: CloudSyncScopeKey[] }> {
  const snapshot = readPreSyncBackup(fileName);
  const restoredScopes: CloudSyncScopeKey[] = [];

  if (Array.isArray(snapshot.connections)) {
    saveConnectionsRaw(snapshot.connections as ConnectionConfig[]);
    restoredScopes.push('connections');
  }
  if (Array.isArray(snapshot.folders)) {
    replaceConnectionFolders(snapshot.folders as string[]);
    restoredScopes.push('folders');
  }
  if (Array.isArray(snapshot.savedQueries)) {
    replaceSavedQueries(snapshot.savedQueries as SavedQuery[]);
    restoredScopes.push('savedQueries');
  }
  if (Array.isArray(snapshot.sqlSnippets)) {
    replaceCustomSqlSnippets(snapshot.sqlSnippets as SqlSnippetItem[]);
    restoredScopes.push('sqlSnippets');
  }
  if (Array.isArray(snapshot.filterPresets)) {
    replaceFilterPresets(snapshot.filterPresets as FilterPreset[]);
    restoredScopes.push('filterPresets');
  }
  if (Array.isArray(snapshot.history)) {
    replaceQueryHistory(snapshot.history as QueryHistoryItem[]);
    restoredScopes.push('history');
  }
  if (snapshot.preferences && typeof snapshot.preferences === 'object') {
    replaceUserPreferences(snapshot.preferences);
    restoredScopes.push('preferences');
  }
  if (Array.isArray(snapshot.erModels)) {
    replaceErModels(snapshot.erModels as ErModelDocument[]);
    restoredScopes.push('erModels');
  }
  if (Array.isArray(snapshot.charts)) {
    replaceCharts(snapshot.charts as ChartConfig[]);
    restoredScopes.push('charts');
  }
  if (Array.isArray(snapshot.automationJobs)) {
    replaceAutomationJobs(snapshot.automationJobs as AutomationJob[]);
    restoredScopes.push('automationJobs');
  }

  await connectionManager.closeAll();

  const state = readCloudSyncState();
  saveCloudSyncState({
    ...state,
    lastError: null,
  });

  return { restoredScopes };
}
