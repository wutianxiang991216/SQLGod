import type { UserPreferences } from './preferences';
import type {
  AutomationJob,
  ChartConfig,
  ConnectionConfig,
  ErModelDocument,
  FilterPreset,
  QueryHistoryItem,
  SavedQuery,
  SqlSnippetItem,
} from './types';

export const CLOUD_SYNC_SECRET_UNCHANGED = '__UNCHANGED__';

export type CloudSyncProviderType = 'webdav' | 'sftp' | 'git' | 's3' | 'folder';

export type CloudSyncDirection = 'sync' | 'push' | 'pull';

export type CloudSyncScopeKey =
  | 'connections'
  | 'folders'
  | 'savedQueries'
  | 'sqlSnippets'
  | 'filterPresets'
  | 'history'
  | 'preferences'
  | 'erModels'
  | 'charts'
  | 'automationJobs';

export type CloudSyncScopes = Record<CloudSyncScopeKey, boolean>;

export interface WebDavProviderConfig {
  url: string;
  username: string;
  password?: string;
  hasPassword?: boolean;
  remotePath: string;
}

export interface GitProviderConfig {
  platform: 'gitee' | 'github';
  owner: string;
  repo: string;
  branch: string;
  filePath: string;
  token?: string;
  hasToken?: boolean;
}

export interface S3ProviderConfig {
  endpoint: string;
  region: string;
  bucket: string;
  objectKey: string;
  accessKeyId: string;
  secretAccessKey?: string;
  hasSecretAccessKey?: boolean;
  forcePathStyle?: boolean;
}

export interface FolderProviderConfig {
  dirPath: string;
  fileName: string;
}

export interface SftpProviderConfig {
  host: string;
  port: number;
  username: string;
  authMethod: 'password' | 'key';
  password?: string;
  hasPassword?: boolean;
  privateKeyPath?: string;
  passphrase?: string;
  hasPassphrase?: boolean;
  remotePath: string;
}

export interface CloudSyncConfig {
  enabled: boolean;
  provider: CloudSyncProviderType;
  deviceId: string;
  deviceName: string;
  syncPassphrase?: string;
  hasSyncPassphrase?: boolean;
  includeSecrets: boolean;
  autoSyncOnStartup: boolean;
  autoSyncIntervalMinutes: number;
  scopes: CloudSyncScopes;
  webdav: WebDavProviderConfig;
  sftp: SftpProviderConfig;
  git: GitProviderConfig;
  s3: S3ProviderConfig;
  folder: FolderProviderConfig;
}

export type SanitizedCloudSyncConfig = CloudSyncConfig;

export interface CloudSyncEnvelopeMeta {
  updatedAt: string;
  deviceId: string;
  deviceName: string;
  appVersion: string;
  revision: number;
  counts: Partial<Record<CloudSyncScopeKey, number>>;
  includesSecrets: boolean;
  payloadSha256: string;
}

export interface CloudSyncEnvelope {
  format: 'sqlgod-cloud-sync';
  version: 1;
  kdf: 'scrypt';
  kdfParams: {
    N: number;
    r: number;
    p: number;
    keyLen: number;
  };
  cipher: 'aes-256-gcm';
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
  meta: CloudSyncEnvelopeMeta;
}

export interface CloudSyncPayload {
  connections: ConnectionConfig[];
  folders: string[];
  savedQueries: SavedQuery[];
  sqlSnippets: SqlSnippetItem[];
  filterPresets: FilterPreset[];
  history: QueryHistoryItem[];
  preferences: UserPreferences;
  preferencesUpdatedAt?: string;
  erModels: ErModelDocument[];
  charts: ChartConfig[];
  automationJobs: AutomationJob[];
}

export interface CloudSyncScopeDiff {
  added: number;
  updated: number;
  removed: number;
  total: number;
}

export interface CloudSyncRunResult {
  direction: CloudSyncDirection;
  syncedAt: string;
  revision: number;
  uploaded: boolean;
  localChanged: boolean;
  changedScopes: CloudSyncScopeKey[];
  remoteCreated: boolean;
  backupFileName?: string;
  summary: Partial<Record<CloudSyncScopeKey, CloudSyncScopeDiff>>;
  message: string;
}

export interface CloudSyncState {
  targetFingerprint: string | null;
  lastSyncedAt: string | null;
  lastDirection: CloudSyncDirection | null;
  lastRevision: number;
  lastDeviceId: string | null;
  lastDeviceName: string | null;
  lastError: string | null;
  lastSummary: Partial<Record<CloudSyncScopeKey, CloudSyncScopeDiff>> | null;
  baseSyncedAt: string | null;
  baseIds: Partial<Record<CloudSyncScopeKey, string[]>>;
  lastPreferencesHash: string | null;
}

export interface CloudSyncTestResult {
  ok: boolean;
  latencyMs: number;
  remoteExists?: boolean;
  remoteMeta?: CloudSyncEnvelopeMeta;
  message?: string;
  error?: string;
}

export interface CloudSyncBackupItem {
  fileName: string;
  createdAt: string;
  sizeBytes: number;
}

export interface CloudSyncStatusResponse {
  config: SanitizedCloudSyncConfig;
  state: CloudSyncState;
  configured: boolean;
  syncing: boolean;
  backupCount: number;
}

export interface CloudSyncScopeMeta {
  key: CloudSyncScopeKey;
  label: string;
  description: string;
  core: boolean;
}

export const CLOUD_SYNC_SCOPE_META: CloudSyncScopeMeta[] = [
  {
    key: 'connections',
    label: '数据库连接与颜色',
    description: '主机、端口、SSL/SSH 与分组颜色（凭证可选）',
    core: true,
  },
  {
    key: 'folders',
    label: '连接文件夹分类',
    description: '左侧多级文件夹目录结构',
    core: true,
  },
  {
    key: 'savedQueries',
    label: '保存的 SQL 查询',
    description: '个人收藏与常用查询脚本',
    core: true,
  },
  {
    key: 'sqlSnippets',
    label: '自定义 SQL 片段',
    description: '自建代码片段（自动排除内置模板）',
    core: true,
  },
  {
    key: 'filterPresets',
    label: '可视化筛选预设',
    description: '表数据筛选条件与排序方案',
    core: true,
  },
  {
    key: 'preferences',
    label: '主题、字体与界面偏好',
    description: '浅深色外观、字体字号、缩放与布局宽度',
    core: true,
  },
  {
    key: 'history',
    label: 'SQL 执行历史',
    description: '最近 250 条执行记录',
    core: false,
  },
  {
    key: 'erModels',
    label: 'ER 模型设计文档',
    description: '建模画布、表节点与关系连线',
    core: false,
  },
  {
    key: 'charts',
    label: 'BI 图表配置',
    description: '柱状/折线/饼图查询与维度配置',
    core: false,
  },
  {
    key: 'automationJobs',
    label: '自动化批处理作业',
    description: '定时任务步骤与触发配置（不含本机执行日志）',
    core: false,
  },
];

export const DEFAULT_CLOUD_SYNC_SCOPES: CloudSyncScopes = {
  connections: true,
  folders: true,
  savedQueries: true,
  sqlSnippets: true,
  filterPresets: true,
  history: true,
  preferences: true,
  erModels: true,
  charts: true,
  automationJobs: true,
};

export function createDefaultCloudSyncConfig(
  deviceId = '',
  deviceName = ''
): CloudSyncConfig {
  return {
    enabled: false,
    provider: 'webdav',
    deviceId,
    deviceName,
    syncPassphrase: undefined,
    hasSyncPassphrase: false,
    includeSecrets: true,
    autoSyncOnStartup: true,
    autoSyncIntervalMinutes: 0,
    scopes: { ...DEFAULT_CLOUD_SYNC_SCOPES },
    webdav: {
      url: '',
      username: '',
      password: undefined,
      hasPassword: false,
      remotePath: 'SQLGod/sqlgod-sync.enc.json',
    },
    sftp: {
      host: '',
      port: 22,
      username: 'root',
      authMethod: 'password',
      password: undefined,
      hasPassword: false,
      privateKeyPath: '',
      passphrase: undefined,
      hasPassphrase: false,
      remotePath: '~/sqlgod-sync/sqlgod-sync.enc.json',
    },
    git: {
      platform: 'gitee',
      owner: '',
      repo: '',
      branch: 'main',
      filePath: 'sqlgod-sync.enc.json',
      token: undefined,
      hasToken: false,
    },
    s3: {
      endpoint: '',
      region: 'us-east-1',
      bucket: '',
      objectKey: 'sqlgod/sqlgod-sync.enc.json',
      accessKeyId: '',
      secretAccessKey: undefined,
      hasSecretAccessKey: false,
      forcePathStyle: false,
    },
    folder: {
      dirPath: '',
      fileName: 'sqlgod-sync.enc.json',
    },
  };
}

export function getCloudSyncProviderLabel(provider: CloudSyncProviderType): string {
  switch (provider) {
    case 'webdav':
      return 'WebDAV';
    case 'sftp':
      return 'SSH / SFTP 云服务器';
    case 'git':
      return 'Git 私有仓库';
    case 's3':
      return 'S3 对象存储';
    case 'folder':
      return '同步盘文件夹';
  }
}

export function normalizeRemotePath(raw: string | undefined, fallback: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/{2,}/g, '/');
  return cleaned || fallback;
}

function hasSecretValue(val?: string, hasFlag?: boolean): boolean {
  if (hasFlag) return true;
  return Boolean(val && val.trim().length > 0 && val !== CLOUD_SYNC_SECRET_UNCHANGED);
}

export function isCloudSyncProviderConfigured(config: CloudSyncConfig): boolean {
  switch (config.provider) {
    case 'webdav':
      return Boolean(
        config.webdav.url.trim() &&
          config.webdav.username.trim() &&
          hasSecretValue(config.webdav.password, config.webdav.hasPassword)
      );
    case 'sftp':
      return Boolean(
        config.sftp.host.trim() &&
          config.sftp.username.trim() &&
          (config.sftp.authMethod === 'key'
            ? Boolean(config.sftp.privateKeyPath?.trim())
            : hasSecretValue(config.sftp.password, config.sftp.hasPassword))
      );
    case 'git':
      return Boolean(
        config.git.owner.trim() &&
          config.git.repo.trim() &&
          config.git.branch.trim() &&
          config.git.filePath.trim() &&
          hasSecretValue(config.git.token, config.git.hasToken)
      );
    case 's3':
      return Boolean(
        config.s3.endpoint.trim() &&
          config.s3.bucket.trim() &&
          config.s3.objectKey.trim() &&
          config.s3.accessKeyId.trim() &&
          hasSecretValue(config.s3.secretAccessKey, config.s3.hasSecretAccessKey)
      );
    case 'folder':
      return Boolean(config.folder.dirPath.trim());
  }
}

export function isCloudSyncConfigured(config: CloudSyncConfig): boolean {
  return (
    isCloudSyncProviderConfigured(config) &&
    hasSecretValue(config.syncPassphrase, config.hasSyncPassphrase)
  );
}
