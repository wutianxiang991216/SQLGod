import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  CLOUD_SYNC_SECRET_UNCHANGED,
  DEFAULT_CLOUD_SYNC_SCOPES,
  createDefaultCloudSyncConfig,
  normalizeRemotePath,
  type CloudSyncBackupItem,
  type CloudSyncConfig,
  type CloudSyncProviderType,
  type CloudSyncScopeKey,
  type CloudSyncScopes,
  type CloudSyncState,
  type SanitizedCloudSyncConfig,
} from '../../shared/cloudSync';
import { getAppDataDir } from './appData';
import { decryptSecret, encryptSecret } from './crypto';

const VALID_PROVIDERS = new Set<CloudSyncProviderType>(['webdav', 'sftp', 'git', 's3', 'folder']);
const ALLOWED_INTERVALS = new Set([0, 5, 15, 30, 60]);
const MAX_PRE_SYNC_BACKUPS = 5;

function getCloudSyncConfigFile(): string {
  return path.join(getAppDataDir(), 'cloud-sync.json');
}

function getCloudSyncStateFile(): string {
  return path.join(getAppDataDir(), 'cloud-sync-state.json');
}

export function getCloudSyncBackupsDir(): string {
  return path.join(getAppDataDir(), 'cloud-sync-backups');
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const serialized = JSON.stringify(data, null, 2);
  const tmpFile = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpFile, serialized, 'utf8');
    fs.renameSync(tmpFile, filePath);
  } catch {
    try {
      fs.writeFileSync(filePath, serialized, 'utf8');
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  }
}

function mergeScopes(
  base: CloudSyncScopes,
  patch?: Partial<CloudSyncScopes> | null
): CloudSyncScopes {
  if (!patch || typeof patch !== 'object') return { ...base };
  const next = { ...base };
  for (const key of Object.keys(DEFAULT_CLOUD_SYNC_SCOPES) as CloudSyncScopeKey[]) {
    if (typeof patch[key] === 'boolean') {
      next[key] = patch[key] as boolean;
    }
  }
  return next;
}

function normalizeIntervalMinutes(val: unknown, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (Number.isFinite(n) && ALLOWED_INTERVALS.has(n)) {
    return n;
  }
  return ALLOWED_INTERVALS.has(fallback) ? fallback : 0;
}

function normalizePort(val: unknown, fallback = 22): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(1, Math.min(65535, Math.round(n)));
}

export function normalizeSftpRemotePath(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '');
  return cleaned || '~/sqlgod-sync/sqlgod-sync.enc.json';
}

function resolveIncomingSecret(incoming: unknown, existingEncrypted?: string): string | undefined {
  if (incoming === undefined || incoming === CLOUD_SYNC_SECRET_UNCHANGED) {
    return decryptSecret(existingEncrypted);
  }
  if (typeof incoming !== 'string') {
    return decryptSecret(existingEncrypted);
  }
  const trimmed = incoming.trim();
  if (!trimmed) return undefined;
  return incoming;
}

function persistPlainSecret(plain?: string): string | undefined {
  if (!plain) return undefined;
  return encryptSecret(plain);
}

export function createEmptyCloudSyncState(): CloudSyncState {
  return {
    targetFingerprint: null,
    lastSyncedAt: null,
    lastDirection: null,
    lastRevision: 0,
    lastDeviceId: null,
    lastDeviceName: null,
    lastError: null,
    lastSummary: null,
    baseSyncedAt: null,
    baseIds: {},
    lastPreferencesHash: null,
  };
}

export function readRawCloudSyncConfig(): CloudSyncConfig {
  const defaults = createDefaultCloudSyncConfig('', os.hostname() || 'SQLGod-Desktop');
  const saved = readJsonSafe<Partial<CloudSyncConfig>>(getCloudSyncConfigFile(), {});

  const deviceId =
    typeof saved.deviceId === 'string' && saved.deviceId.trim()
      ? saved.deviceId.trim()
      : crypto.randomUUID();
  const deviceName =
    typeof saved.deviceName === 'string' && saved.deviceName.trim()
      ? saved.deviceName.trim()
      : defaults.deviceName;
  const provider: CloudSyncProviderType =
    saved.provider && VALID_PROVIDERS.has(saved.provider) ? saved.provider : defaults.provider;

  const merged: CloudSyncConfig = {
    enabled: typeof saved.enabled === 'boolean' ? saved.enabled : defaults.enabled,
    provider,
    deviceId,
    deviceName,
    syncPassphrase: saved.syncPassphrase || undefined,
    hasSyncPassphrase: Boolean(saved.syncPassphrase),
    includeSecrets:
      typeof saved.includeSecrets === 'boolean' ? saved.includeSecrets : defaults.includeSecrets,
    autoSyncOnStartup:
      typeof saved.autoSyncOnStartup === 'boolean'
        ? saved.autoSyncOnStartup
        : defaults.autoSyncOnStartup,
    autoSyncIntervalMinutes: normalizeIntervalMinutes(
      saved.autoSyncIntervalMinutes,
      defaults.autoSyncIntervalMinutes
    ),
    scopes: mergeScopes(defaults.scopes, saved.scopes),
    webdav: {
      url: typeof saved.webdav?.url === 'string' ? saved.webdav.url : defaults.webdav.url,
      username:
        typeof saved.webdav?.username === 'string'
          ? saved.webdav.username
          : defaults.webdav.username,
      password: saved.webdav?.password || undefined,
      hasPassword: Boolean(saved.webdav?.password),
      remotePath: normalizeRemotePath(saved.webdav?.remotePath, defaults.webdav.remotePath),
    },
    sftp: {
      host: typeof saved.sftp?.host === 'string' ? saved.sftp.host : defaults.sftp.host,
      port: normalizePort(saved.sftp?.port, defaults.sftp.port),
      username:
        typeof saved.sftp?.username === 'string' && saved.sftp.username.trim()
          ? saved.sftp.username
          : defaults.sftp.username,
      authMethod: saved.sftp?.authMethod === 'key' ? 'key' : 'password',
      password: saved.sftp?.password || undefined,
      hasPassword: Boolean(saved.sftp?.password),
      privateKeyPath:
        typeof saved.sftp?.privateKeyPath === 'string'
          ? saved.sftp.privateKeyPath
          : defaults.sftp.privateKeyPath,
      passphrase: saved.sftp?.passphrase || undefined,
      hasPassphrase: Boolean(saved.sftp?.passphrase),
      remotePath: normalizeSftpRemotePath(saved.sftp?.remotePath),
    },
    git: {
      platform: saved.git?.platform === 'github' ? 'github' : 'gitee',
      owner: typeof saved.git?.owner === 'string' ? saved.git.owner : defaults.git.owner,
      repo: typeof saved.git?.repo === 'string' ? saved.git.repo : defaults.git.repo,
      branch:
        typeof saved.git?.branch === 'string' && saved.git.branch.trim()
          ? saved.git.branch.trim()
          : defaults.git.branch,
      filePath: normalizeRemotePath(saved.git?.filePath, defaults.git.filePath),
      token: saved.git?.token || undefined,
      hasToken: Boolean(saved.git?.token),
    },
    s3: {
      endpoint: typeof saved.s3?.endpoint === 'string' ? saved.s3.endpoint : defaults.s3.endpoint,
      region:
        typeof saved.s3?.region === 'string' && saved.s3.region.trim()
          ? saved.s3.region.trim()
          : defaults.s3.region,
      bucket: typeof saved.s3?.bucket === 'string' ? saved.s3.bucket : defaults.s3.bucket,
      objectKey: normalizeRemotePath(saved.s3?.objectKey, defaults.s3.objectKey),
      accessKeyId:
        typeof saved.s3?.accessKeyId === 'string'
          ? saved.s3.accessKeyId
          : defaults.s3.accessKeyId,
      secretAccessKey: saved.s3?.secretAccessKey || undefined,
      hasSecretAccessKey: Boolean(saved.s3?.secretAccessKey),
      forcePathStyle:
        typeof saved.s3?.forcePathStyle === 'boolean'
          ? saved.s3.forcePathStyle
          : defaults.s3.forcePathStyle,
    },
    folder: {
      dirPath:
        typeof saved.folder?.dirPath === 'string' ? saved.folder.dirPath : defaults.folder.dirPath,
      fileName:
        typeof saved.folder?.fileName === 'string' && saved.folder.fileName.trim()
          ? path.basename(saved.folder.fileName.trim())
          : defaults.folder.fileName,
    },
  };

  if (!saved.deviceId && fs.existsSync(getCloudSyncConfigFile())) {
    writeJsonAtomic(getCloudSyncConfigFile(), merged);
  }

  return merged;
}

export function sanitizeCloudSyncConfig(raw: CloudSyncConfig): SanitizedCloudSyncConfig {
  const hasSyncPassphrase = Boolean(raw.syncPassphrase);
  const hasWebDavPassword = Boolean(raw.webdav.password);
  const hasSftpPassword = Boolean(raw.sftp.password);
  const hasSftpPassphrase = Boolean(raw.sftp.passphrase);
  const hasGitToken = Boolean(raw.git.token);
  const hasS3Secret = Boolean(raw.s3.secretAccessKey);

  return {
    ...raw,
    syncPassphrase: hasSyncPassphrase ? CLOUD_SYNC_SECRET_UNCHANGED : undefined,
    hasSyncPassphrase,
    webdav: {
      ...raw.webdav,
      password: hasWebDavPassword ? CLOUD_SYNC_SECRET_UNCHANGED : undefined,
      hasPassword: hasWebDavPassword,
    },
    sftp: {
      ...raw.sftp,
      password: hasSftpPassword ? CLOUD_SYNC_SECRET_UNCHANGED : undefined,
      hasPassword: hasSftpPassword,
      passphrase: hasSftpPassphrase ? CLOUD_SYNC_SECRET_UNCHANGED : undefined,
      hasPassphrase: hasSftpPassphrase,
    },
    git: {
      ...raw.git,
      token: hasGitToken ? CLOUD_SYNC_SECRET_UNCHANGED : undefined,
      hasToken: hasGitToken,
    },
    s3: {
      ...raw.s3,
      secretAccessKey: hasS3Secret ? CLOUD_SYNC_SECRET_UNCHANGED : undefined,
      hasSecretAccessKey: hasS3Secret,
    },
    folder: {
      ...raw.folder,
    },
  };
}

export function resolveCloudSyncConfigSecrets(draft?: Partial<CloudSyncConfig>): CloudSyncConfig {
  const saved = readRawCloudSyncConfig();
  const patch = draft || {};

  const provider: CloudSyncProviderType =
    patch.provider && VALID_PROVIDERS.has(patch.provider) ? patch.provider : saved.provider;

  const plainSyncPass = resolveIncomingSecret(patch.syncPassphrase, saved.syncPassphrase);
  const plainWebDavPass = resolveIncomingSecret(patch.webdav?.password, saved.webdav.password);
  const plainSftpPass = resolveIncomingSecret(patch.sftp?.password, saved.sftp.password);
  const plainSftpPassphrase = resolveIncomingSecret(patch.sftp?.passphrase, saved.sftp.passphrase);
  const plainGitToken = resolveIncomingSecret(patch.git?.token, saved.git.token);
  const plainS3Secret = resolveIncomingSecret(
    patch.s3?.secretAccessKey,
    saved.s3.secretAccessKey
  );

  const fileNameCandidate =
    typeof patch.folder?.fileName === 'string'
      ? path.basename(patch.folder.fileName.trim())
      : saved.folder.fileName;

  return {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : saved.enabled,
    provider,
    deviceId:
      typeof patch.deviceId === 'string' && patch.deviceId.trim()
        ? patch.deviceId.trim()
        : saved.deviceId,
    deviceName:
      typeof patch.deviceName === 'string' && patch.deviceName.trim()
        ? patch.deviceName.trim()
        : saved.deviceName,
    syncPassphrase: plainSyncPass,
    hasSyncPassphrase: Boolean(plainSyncPass),
    includeSecrets:
      typeof patch.includeSecrets === 'boolean' ? patch.includeSecrets : saved.includeSecrets,
    autoSyncOnStartup:
      typeof patch.autoSyncOnStartup === 'boolean'
        ? patch.autoSyncOnStartup
        : saved.autoSyncOnStartup,
    autoSyncIntervalMinutes: normalizeIntervalMinutes(
      patch.autoSyncIntervalMinutes,
      saved.autoSyncIntervalMinutes
    ),
    scopes: mergeScopes(saved.scopes, patch.scopes),
    webdav: {
      url:
        typeof patch.webdav?.url === 'string' ? patch.webdav.url.trim() : saved.webdav.url.trim(),
      username:
        typeof patch.webdav?.username === 'string'
          ? patch.webdav.username.trim()
          : saved.webdav.username.trim(),
      password: plainWebDavPass,
      hasPassword: Boolean(plainWebDavPass),
      remotePath: normalizeRemotePath(
        patch.webdav?.remotePath ?? saved.webdav.remotePath,
        'SQLGod/sqlgod-sync.enc.json'
      ),
    },
    sftp: {
      host:
        typeof patch.sftp?.host === 'string' ? patch.sftp.host.trim() : saved.sftp.host.trim(),
      port: normalizePort(patch.sftp?.port, saved.sftp.port),
      username:
        typeof patch.sftp?.username === 'string' && patch.sftp.username.trim()
          ? patch.sftp.username.trim()
          : saved.sftp.username.trim() || 'root',
      authMethod:
        patch.sftp?.authMethod === 'key' || patch.sftp?.authMethod === 'password'
          ? patch.sftp.authMethod
          : saved.sftp.authMethod,
      password: plainSftpPass,
      hasPassword: Boolean(plainSftpPass),
      privateKeyPath:
        typeof patch.sftp?.privateKeyPath === 'string'
          ? patch.sftp.privateKeyPath.trim()
          : (saved.sftp.privateKeyPath || '').trim(),
      passphrase: plainSftpPassphrase,
      hasPassphrase: Boolean(plainSftpPassphrase),
      remotePath: normalizeSftpRemotePath(patch.sftp?.remotePath ?? saved.sftp.remotePath),
    },
    git: {
      platform:
        patch.git?.platform === 'github' || patch.git?.platform === 'gitee'
          ? patch.git.platform
          : saved.git.platform,
      owner:
        typeof patch.git?.owner === 'string' ? patch.git.owner.trim() : saved.git.owner.trim(),
      repo: typeof patch.git?.repo === 'string' ? patch.git.repo.trim() : saved.git.repo.trim(),
      branch:
        typeof patch.git?.branch === 'string' && patch.git.branch.trim()
          ? patch.git.branch.trim()
          : saved.git.branch,
      filePath: normalizeRemotePath(
        patch.git?.filePath ?? saved.git.filePath,
        'sqlgod-sync.enc.json'
      ),
      token: plainGitToken,
      hasToken: Boolean(plainGitToken),
    },
    s3: {
      endpoint:
        typeof patch.s3?.endpoint === 'string'
          ? patch.s3.endpoint.trim()
          : saved.s3.endpoint.trim(),
      region:
        typeof patch.s3?.region === 'string' && patch.s3.region.trim()
          ? patch.s3.region.trim()
          : saved.s3.region,
      bucket:
        typeof patch.s3?.bucket === 'string' ? patch.s3.bucket.trim() : saved.s3.bucket.trim(),
      objectKey: normalizeRemotePath(
        patch.s3?.objectKey ?? saved.s3.objectKey,
        'sqlgod/sqlgod-sync.enc.json'
      ),
      accessKeyId:
        typeof patch.s3?.accessKeyId === 'string'
          ? patch.s3.accessKeyId.trim()
          : saved.s3.accessKeyId.trim(),
      secretAccessKey: plainS3Secret,
      hasSecretAccessKey: Boolean(plainS3Secret),
      forcePathStyle:
        typeof patch.s3?.forcePathStyle === 'boolean'
          ? patch.s3.forcePathStyle
          : Boolean(saved.s3.forcePathStyle),
    },
    folder: {
      dirPath:
        typeof patch.folder?.dirPath === 'string'
          ? patch.folder.dirPath.trim()
          : saved.folder.dirPath.trim(),
      fileName: fileNameCandidate || 'sqlgod-sync.enc.json',
    },
  };
}

export function saveCloudSyncConfig(patch: Partial<CloudSyncConfig>): SanitizedCloudSyncConfig {
  const resolved = resolveCloudSyncConfigSecrets(patch);
  const toPersist: CloudSyncConfig = {
    ...resolved,
    syncPassphrase: persistPlainSecret(resolved.syncPassphrase),
    hasSyncPassphrase: Boolean(resolved.syncPassphrase),
    webdav: {
      ...resolved.webdav,
      password: persistPlainSecret(resolved.webdav.password),
      hasPassword: Boolean(resolved.webdav.password),
    },
    sftp: {
      ...resolved.sftp,
      password: persistPlainSecret(resolved.sftp.password),
      hasPassword: Boolean(resolved.sftp.password),
      passphrase: persistPlainSecret(resolved.sftp.passphrase),
      hasPassphrase: Boolean(resolved.sftp.passphrase),
    },
    git: {
      ...resolved.git,
      token: persistPlainSecret(resolved.git.token),
      hasToken: Boolean(resolved.git.token),
    },
    s3: {
      ...resolved.s3,
      secretAccessKey: persistPlainSecret(resolved.s3.secretAccessKey),
      hasSecretAccessKey: Boolean(resolved.s3.secretAccessKey),
    },
  };

  writeJsonAtomic(getCloudSyncConfigFile(), toPersist);
  return sanitizeCloudSyncConfig(toPersist);
}

export function resetCloudSyncConfig(): void {
  fs.rmSync(getCloudSyncConfigFile(), { force: true });
  fs.rmSync(getCloudSyncStateFile(), { force: true });
}

export function readCloudSyncState(): CloudSyncState {
  const defaults = createEmptyCloudSyncState();
  const saved = readJsonSafe<Partial<CloudSyncState>>(getCloudSyncStateFile(), {});
  return {
    ...defaults,
    ...saved,
    baseIds: saved.baseIds && typeof saved.baseIds === 'object' ? saved.baseIds : {},
  };
}

export function saveCloudSyncState(state: CloudSyncState): void {
  writeJsonAtomic(getCloudSyncStateFile(), state);
}

export function computeTargetFingerprint(config: CloudSyncConfig): string {
  let raw = '';
  switch (config.provider) {
    case 'webdav':
      raw = `webdav|${config.webdav.url.trim().replace(/\/+$/, '').toLowerCase()}|${normalizeRemotePath(config.webdav.remotePath, 'SQLGod/sqlgod-sync.enc.json')}`;
      break;
    case 'sftp':
      raw = `sftp|${config.sftp.host.trim().toLowerCase()}:${config.sftp.port || 22}|${config.sftp.username.trim()}|${normalizeSftpRemotePath(config.sftp.remotePath)}`;
      break;
    case 'git':
      raw = `git|${config.git.platform}|${config.git.owner.trim().toLowerCase()}/${config.git.repo.trim().toLowerCase()}|${config.git.branch.trim()}|${normalizeRemotePath(config.git.filePath, 'sqlgod-sync.enc.json')}`;
      break;
    case 's3':
      raw = `s3|${config.s3.endpoint.trim().replace(/\/+$/, '').toLowerCase()}|${config.s3.bucket.trim()}|${normalizeRemotePath(config.s3.objectKey, 'sqlgod/sqlgod-sync.enc.json')}`;
      break;
    case 'folder': {
      const resolvedDir = config.folder.dirPath.trim()
        ? path.resolve(config.folder.dirPath.trim()).toLowerCase()
        : '';
      const safeFile = path.basename(config.folder.fileName.trim() || 'sqlgod-sync.enc.json');
      raw = `folder|${resolvedDir}|${safeFile}`;
      break;
    }
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function createPreSyncBackup(snapshot: Record<string, unknown>): string {
  const dir = getCloudSyncBackupsDir();
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let fileName = `pre-sync-${stamp}.json`;
  if (fs.existsSync(path.join(dir, fileName))) {
    fileName = `pre-sync-${stamp}-${crypto.randomBytes(2).toString('hex')}.json`;
  }
  writeJsonAtomic(path.join(dir, fileName), snapshot);

  const files = fs
    .readdirSync(dir)
    .filter((f) => /^pre-sync-.+\.json$/.test(f))
    .sort((a, b) => b.localeCompare(a));
  for (const stale of files.slice(MAX_PRE_SYNC_BACKUPS)) {
    fs.rmSync(path.join(dir, stale), { force: true });
  }
  return fileName;
}

export function listPreSyncBackups(): CloudSyncBackupItem[] {
  const dir = getCloudSyncBackupsDir();
  if (!fs.existsSync(dir)) return [];
  const items: CloudSyncBackupItem[] = [];
  for (const fileName of fs.readdirSync(dir)) {
    if (!/^pre-sync-.+\.json$/.test(fileName)) continue;
    const fullPath = path.join(dir, fileName);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;
      items.push({
        fileName,
        createdAt: stat.mtime.toISOString(),
        sizeBytes: stat.size,
      });
    } catch {
      // ignore inaccessible entry
    }
  }
  return items.sort((a, b) => b.fileName.localeCompare(a.fileName));
}

export function readPreSyncBackup(fileName: string): Record<string, unknown> {
  if (
    !fileName ||
    path.basename(fileName) !== fileName ||
    !/^pre-sync-[A-Za-z0-9_-]+\.json$/.test(fileName)
  ) {
    throw new Error('非法的备份文件名');
  }
  const fullPath = path.join(getCloudSyncBackupsDir(), fileName);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`备份文件不存在: ${fileName}`);
  }
  const raw = fs.readFileSync(fullPath, 'utf8');
  return JSON.parse(raw) as Record<string, unknown>;
}
