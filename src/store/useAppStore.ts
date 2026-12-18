import { create } from 'zustand';
import type {
  ConnectionConfig,
  DatabaseEngine,
  DatabaseInfo,
  DatabaseSummary,
  FilterCondition,
  TableStructure,
} from '../../shared/types';
import type {
  AppVersionInfo,
  NativeUpdateStatus,
  UpdateCheckResult,
  UpdaterCapability,
} from '../../shared/update';
import type {
  CloudSyncConfig,
  CloudSyncDirection,
  CloudSyncRunResult,
  CloudSyncScopeKey,
  CloudSyncState,
  CloudSyncStatusResponse,
  CloudSyncTestResult,
  SanitizedCloudSyncConfig,
} from '../../shared/cloudSync';
import type { UserPreferences } from '../../shared/preferences';
import { apiFetch } from '../utils/api';
import { confirmDialog } from '../utils/dialog';
import {
  DEFAULT_FONT_SETTINGS,
  applyFontSettings,
  loadFontSettings,
  normalizeFontSettings,
  saveFontSettings,
  type FontSettings,
} from '../utils/fonts';
import { setSchemaCompletionProvider } from '../utils/sqlCompletionRegistry';
import { applyUiZoom, clampUiZoom, stepUiZoom } from '../utils/zoom';

export type WorkspaceTabType =
  | 'objects'
  | 'table_data'
  | 'query'
  | 'table_design'
  | 'data_sync'
  | 'structure_sync'
  | 'redis'
  | 'es_console'
  | 'er_model'
  | 'query_builder'
  | 'data_transfer'
  | 'data_gen'
  | 'charts'
  | 'monitor'
  | 'backup'
  | 'automation'
  | 'users';

export interface WorkspaceTab {
  id: string;
  type: WorkspaceTabType;
  title: string;
  pinned?: boolean;
  dirty?: boolean;
  connectionId?: string;
  database?: string;
  tableName?: string;
  schema?: string;
  engine?: DatabaseEngine;
  isNewTable?: boolean;
  initialSql?: string;
  initialFilters?: FilterCondition[];
  filterNonce?: number;
  savedQueryId?: string;
  targetConnectionId?: string;
  targetDatabase?: string;
}

export interface TreeSelection {
  type:
    | 'connection'
    | 'database'
    | 'category'
    | 'table'
    | 'view'
    | 'function'
    | 'trigger'
    | 'query';
  connectionId: string;
  database?: string;
  category?: 'tables' | 'views' | 'functions' | 'triggers' | 'queries';
  name?: string;
  schema?: string;
}

export type ActiveModal =
  | null
  | {
      type: 'connection';
      editConn?: ConnectionConfig;
      defaultEngine?: DatabaseEngine;
      initialTab?: 'general' | 'advanced' | 'ssl' | 'ssh' | 'color';
    }
  | { type: 'import'; connectionId: string; database: string; tableName?: string }
  | { type: 'export'; connectionId: string; database: string; tableName?: string }
  | { type: 'dump_sql'; connectionId: string; database: string; tables?: string[] }
  | { type: 'execute_sql'; connectionId: string; database: string }
  | { type: 'new_database'; connectionId: string }
  | { type: 'data_dictionary'; connectionId: string; database: string }
  | { type: 'code_gen'; connectionId: string; database: string; tableName: string; schema?: string }
  | { type: 'preferences' }
  | { type: 'update' }
  | { type: 'cloud_sync' }
  | { type: 'quick_search' };

export interface ToastItem {
  id: string;
  type: 'info' | 'success' | 'error';
  title: string;
  message?: string;
}

interface AppState {
  theme: 'light' | 'dark';
  showSidebar: boolean;
  showInfoPane: boolean;
  sidebarWidth: number;
  infoPaneWidth: number;
  uiZoom: number;
  fontSettings: FontSettings;
  appVersion: string;
  updateInfo: UpdateCheckResult | null;
  updateChecking: boolean;
  updateError: string | null;
  autoCheckUpdates: boolean;
  skippedUpdateVersion: string | null;
  nativeUpdaterCapability: UpdaterCapability;
  nativeUpdateStatus: NativeUpdateStatus;
  cloudSyncConfig: SanitizedCloudSyncConfig | null;
  cloudSyncState: CloudSyncState | null;
  cloudSyncConfigured: boolean;
  cloudSyncing: boolean;
  cloudSyncError: string | null;
  cloudSyncBackupCount: number;

  connections: ConnectionConfig[];
  folders: string[];
  openIds: string[];
  connectionVersions: Record<string, string>;
  databasesByConn: Record<string, DatabaseInfo[]>;
  summaryByConnDb: Record<string, DatabaseSummary>;
  structuresByKey: Record<string, TableStructure>;
  expandedNodes: Record<string, boolean>;
  loadingNodes: Record<string, boolean>;

  selection: TreeSelection | null;
  tabs: WorkspaceTab[];
  recentClosedTabs: WorkspaceTab[];
  activeTabId: string;
  modal: ActiveModal;
  toasts: ToastItem[];
  statusMessage: string;

  setTheme: (theme: 'light' | 'dark') => void;
  toggleTheme: () => void;
  setShowSidebar: (show: boolean) => void;
  toggleSidebar: () => void;
  setShowInfoPane: (show: boolean) => void;
  toggleInfoPane: () => void;
  setSidebarWidth: (w: number) => void;
  setInfoPaneWidth: (w: number) => void;
  setUiZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  updateFontSettings: (patch: Partial<FontSettings>) => void;
  resetFontSettings: () => void;
  loadPreferences: (opts?: { force?: boolean }) => Promise<void>;
  loadAppInfo: () => Promise<void>;
  checkForUpdates: (opts?: {
    manual?: boolean;
    force?: boolean;
    openModal?: boolean;
  }) => Promise<void>;
  skipUpdateVersion: (version: string) => void;
  setAutoCheckUpdates: (enabled: boolean) => void;
  initNativeUpdater: () => () => void;
  startNativeUpdateDownload: () => Promise<void>;
  cancelNativeUpdateDownload: () => Promise<void>;
  installNativeUpdate: () => Promise<void>;
  loadCloudSyncStatus: () => Promise<CloudSyncStatusResponse | null>;
  saveCloudSyncConfig: (patch: Partial<CloudSyncConfig>) => Promise<CloudSyncStatusResponse>;
  testCloudSyncConfig: (draft?: Partial<CloudSyncConfig>) => Promise<CloudSyncTestResult>;
  runCloudSync: (opts?: {
    direction?: CloudSyncDirection;
    manual?: boolean;
  }) => Promise<CloudSyncRunResult | null>;
  restoreCloudSyncBackup: (fileName: string) => Promise<void>;
  resetCloudSyncConfig: () => Promise<void>;
  setModal: (m: ActiveModal) => void;
  setSelection: (sel: TreeSelection | null) => void;
  setStatusMessage: (msg: string) => void;
  toggleExpandNode: (nodeId: string) => void;
  setExpandNode: (nodeId: string, expanded: boolean) => void;

  notify: (type: ToastItem['type'], title: string, message?: string) => void;
  dismissToast: (id: string) => void;

  loadConnections: () => Promise<void>;
  createFolder: (folderPath: string) => Promise<void>;
  renameFolder: (oldPath: string, newPath: string) => Promise<void>;
  deleteFolder: (folderPath: string) => Promise<void>;
  moveConnectionToFolder: (connId: string, folderPath?: string) => Promise<void>;
  toggleConnectionReadOnly: (connId: string, readOnly: boolean) => Promise<void>;
  setConnectionColor: (
    connId: string,
    color?: string,
    colorLabel?: string | null
  ) => Promise<void>;
  openConnection: (connId: string) => Promise<void>;
  closeConnection: (connId: string) => Promise<void>;
  deleteConnection: (connId: string) => Promise<void>;
  duplicateConnection: (connId: string) => Promise<void>;
  loadDatabases: (connId: string) => Promise<DatabaseInfo[]>;
  loadDatabaseSummary: (connId: string, db: string) => Promise<DatabaseSummary>;
  loadTableStructure: (
    connId: string,
    db: string,
    table: string,
    schema?: string
  ) => Promise<TableStructure>;

  openTableTab: (
    connId: string,
    db: string,
    table: string,
    schema?: string,
    initialFilters?: FilterCondition[]
  ) => void;
  openQueryTab: (opts?: {
    connectionId?: string;
    database?: string;
    title?: string;
    initialSql?: string;
    savedQueryId?: string;
  }) => void;
  openTableDesignTab: (
    connId: string,
    db: string,
    table?: string,
    schema?: string
  ) => void;
  openDataSyncTab: (
    sourceConnId?: string,
    sourceDb?: string,
    targetConnId?: string,
    targetDb?: string
  ) => void;
  openStructureSyncTab: (
    sourceConnId?: string,
    sourceDb?: string,
    targetConnId?: string,
    targetDb?: string
  ) => void;
  openRedisTab: (connId: string, db: string) => void;
  openEsConsoleTab: (connId: string) => void;
  openErModelTab: (connId?: string, db?: string) => void;
  openQueryBuilderTab: (connId?: string, db?: string) => void;
  openDataTransferTab: (
    sourceConnId?: string,
    sourceDb?: string,
    targetConnId?: string,
    targetDb?: string
  ) => void;
  openDataGenTab: (connId?: string, db?: string, table?: string) => void;
  openChartsTab: (connId?: string, db?: string) => void;
  openMonitorTab: (connId?: string, db?: string) => void;
  openBackupTab: (connId?: string, db?: string) => void;
  openAutomationTab: () => void;
  openUserManagerTab: (connId?: string) => void;

  setActiveTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  requestCloseTab: (tabId: string) => Promise<void>;
  reopenClosedTab: () => void;
  closeOtherTabs: (tabId: string) => void;
  closeAllClosableTabs: () => void;
  setTabDirty: (tabId: string, dirty: boolean) => void;
  updateTabTitle: (tabId: string, title: string, tableName?: string) => void;
}

function loadPersistedNumber(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === 'undefined') return fallback;
  const raw = window.localStorage.getItem(key);
  if (!raw) return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

const initialTheme =
  (typeof window !== 'undefined' &&
    (localStorage.getItem('nv_theme') as 'light' | 'dark' | null)) ||
  'light';

const initialUiZoom =
  typeof window !== 'undefined'
    ? clampUiZoom(Number(window.localStorage.getItem('nv_ui_zoom') || '1'))
    : 1;

const initialFontSettings = loadFontSettings();

const initialAutoCheckUpdates =
  typeof window !== 'undefined'
    ? window.localStorage.getItem('nv_update_auto_check') !== 'false'
    : true;

const initialSkippedUpdateVersion =
  typeof window !== 'undefined'
    ? window.localStorage.getItem('nv_update_skipped_version') || null
    : null;

let updateCheckSeq = 0;

const dirtyPrefKeys = new Set<keyof UserPreferences>();
let debouncedPrefPatch: UserPreferences = {};
let debouncedPrefTimer: number | null = null;
let beforeUnloadBound = false;

function sendPreferencesPatch(patch: UserPreferences): void {
  if (typeof fetch !== 'function' || Object.keys(patch).length === 0) return;
  fetch('/api/system/preferences', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
    keepalive: true,
  }).catch(() => {});
}

function flushDebouncedPreferencesPatch(): void {
  if (debouncedPrefTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(debouncedPrefTimer);
    debouncedPrefTimer = null;
  }
  if (Object.keys(debouncedPrefPatch).length === 0) return;
  const payload = debouncedPrefPatch;
  debouncedPrefPatch = {};
  sendPreferencesPatch(payload);
}

function clearPendingPreferencesDirty(): void {
  if (debouncedPrefTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(debouncedPrefTimer);
    debouncedPrefTimer = null;
  }
  debouncedPrefPatch = {};
  dirtyPrefKeys.clear();
}

function ensureBeforeUnloadFlush(): void {
  if (beforeUnloadBound || typeof window === 'undefined') return;
  beforeUnloadBound = true;
  window.addEventListener('beforeunload', flushDebouncedPreferencesPatch);
}

function queueDebouncedPreferencesPatch(patch: UserPreferences): void {
  ensureBeforeUnloadFlush();
  debouncedPrefPatch = {
    ...debouncedPrefPatch,
    ...patch,
    ...(patch.fontSettings
      ? {
          fontSettings: {
            ...(debouncedPrefPatch.fontSettings || {}),
            ...patch.fontSettings,
          },
        }
      : {}),
  };
  if (typeof window === 'undefined') {
    flushDebouncedPreferencesPatch();
    return;
  }
  if (debouncedPrefTimer !== null) {
    window.clearTimeout(debouncedPrefTimer);
  }
  debouncedPrefTimer = window.setTimeout(flushDebouncedPreferencesPatch, 200);
}

function persistPref(patch: UserPreferences, immediate = true): void {
  for (const key of Object.keys(patch) as Array<keyof UserPreferences>) {
    dirtyPrefKeys.add(key);
  }
  if (immediate) {
    sendPreferencesPatch(patch);
  } else {
    queueDebouncedPreferencesPatch(patch);
  }
}

function collectLegacyLocalStoragePreferences(): UserPreferences {
  if (typeof window === 'undefined') return {};
  const seed: UserPreferences = {};
  const themeRaw = window.localStorage.getItem('nv_theme');
  if ((themeRaw === 'light' || themeRaw === 'dark') && !dirtyPrefKeys.has('theme')) {
    seed.theme = themeRaw;
  }
  const zoomRaw = window.localStorage.getItem('nv_ui_zoom');
  if (zoomRaw !== null && !dirtyPrefKeys.has('uiZoom')) {
    const z = Number(zoomRaw);
    if (Number.isFinite(z)) seed.uiZoom = clampUiZoom(z);
  }
  const sideRaw = window.localStorage.getItem('nv_sidebar_width');
  if (sideRaw !== null && !dirtyPrefKeys.has('sidebarWidth')) {
    const w = Number(sideRaw);
    if (Number.isFinite(w)) seed.sidebarWidth = Math.round(Math.max(176, Math.min(460, w)));
  }
  const infoRaw = window.localStorage.getItem('nv_infopane_width');
  if (infoRaw !== null && !dirtyPrefKeys.has('infoPaneWidth')) {
    const w = Number(infoRaw);
    if (Number.isFinite(w)) seed.infoPaneWidth = Math.round(Math.max(176, Math.min(420, w)));
  }
  const fontRaw = window.localStorage.getItem('nv_font_settings');
  if (fontRaw !== null && !dirtyPrefKeys.has('fontSettings')) {
    try {
      seed.fontSettings = normalizeFontSettings(JSON.parse(fontRaw) as Partial<FontSettings>);
    } catch {
      // ignore corrupted legacy JSON
    }
  }
  const autoRaw = window.localStorage.getItem('nv_update_auto_check');
  if (autoRaw !== null && !dirtyPrefKeys.has('autoCheckUpdates')) {
    seed.autoCheckUpdates = autoRaw !== 'false';
  }
  const skipRaw = window.localStorage.getItem('nv_update_skipped_version');
  if (skipRaw && !dirtyPrefKeys.has('skippedUpdateVersion')) {
    seed.skippedUpdateVersion = skipRaw;
  }
  return seed;
}

if (typeof document !== 'undefined') {
  document.documentElement.setAttribute('data-theme', initialTheme);
  applyUiZoom(initialUiZoom);
  applyFontSettings(initialFontSettings);
}

export const useAppStore = create<AppState>((set, get) => {
  setSchemaCompletionProvider(() => {
    const state = get();
    const sel = state.selection;
    const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
    const connId = activeTab?.connectionId || sel?.connectionId;
    const db = activeTab?.database || sel?.database;
    if (!connId || !db) return { tables: [], views: [] };

    const summary = state.summaryByConnDb[`${connId}::${db}`];
    if (!summary) return { tables: [], views: [] };

    return {
      tables: summary.tables.map((t) => {
        const struct = state.structuresByKey[`${connId}::${db}::${t.name}`];
        return {
          name: t.name,
          columns: struct ? struct.columns.map((c) => c.name) : [],
        };
      }),
      views: summary.views.map((v) => v.name),
    };
  });

  return {
    theme: initialTheme,
    showSidebar: true,
    showInfoPane: true,
    sidebarWidth: loadPersistedNumber('nv_sidebar_width', 248, 176, 460),
    infoPaneWidth: loadPersistedNumber('nv_infopane_width', 240, 176, 420),
    uiZoom: initialUiZoom,
    fontSettings: initialFontSettings,
    appVersion: '',
    updateInfo: null,
    updateChecking: false,
    updateError: null,
    autoCheckUpdates: initialAutoCheckUpdates,
    skippedUpdateVersion: initialSkippedUpdateVersion,
    nativeUpdaterCapability: { supported: false, reason: 'web' },
    nativeUpdateStatus: { phase: 'idle' },
    cloudSyncConfig: null,
    cloudSyncState: null,
    cloudSyncConfigured: false,
    cloudSyncing: false,
    cloudSyncError: null,
    cloudSyncBackupCount: 0,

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
    tabs: [
      {
        id: 'objects',
        type: 'objects',
        title: '对象',
        pinned: true,
      },
    ],
    recentClosedTabs: [],
    activeTabId: 'objects',
    modal: null,
    toasts: [],
    statusMessage: '就绪',

    setTheme: (theme) => {
      localStorage.setItem('nv_theme', theme);
      document.documentElement.setAttribute('data-theme', theme);
      set({ theme });
      persistPref({ theme }, true);
    },

    toggleTheme: () => {
      const next = get().theme === 'light' ? 'dark' : 'light';
      get().setTheme(next);
    },

    setShowSidebar: (showSidebar) => set({ showSidebar }),
    toggleSidebar: () => set((s) => ({ showSidebar: !s.showSidebar })),
    setShowInfoPane: (showInfoPane) => set({ showInfoPane }),
    toggleInfoPane: () => set((s) => ({ showInfoPane: !s.showInfoPane })),
    setSidebarWidth: (w) => {
      const clamped = Math.round(Math.max(176, Math.min(460, w)));
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('nv_sidebar_width', String(clamped));
      }
      set({ sidebarWidth: clamped });
      persistPref({ sidebarWidth: clamped }, false);
    },
    setInfoPaneWidth: (w) => {
      const clamped = Math.round(Math.max(176, Math.min(420, w)));
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('nv_infopane_width', String(clamped));
      }
      set({ infoPaneWidth: clamped });
      persistPref({ infoPaneWidth: clamped }, false);
    },
    setUiZoom: (zoom) => {
      const z = clampUiZoom(zoom);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('nv_ui_zoom', String(z));
      }
      applyUiZoom(z);
      set({ uiZoom: z });
      persistPref({ uiZoom: z }, true);
    },
    zoomIn: () => get().setUiZoom(stepUiZoom(get().uiZoom, 'in')),
    zoomOut: () => get().setUiZoom(stepUiZoom(get().uiZoom, 'out')),
    resetZoom: () => get().setUiZoom(1),
    updateFontSettings: (patch) => {
      const next = normalizeFontSettings({ ...get().fontSettings, ...patch });
      saveFontSettings(next);
      applyFontSettings(next);
      set({ fontSettings: next });
      persistPref({ fontSettings: next }, true);
    },
    resetFontSettings: () => {
      const next = { ...DEFAULT_FONT_SETTINGS };
      saveFontSettings(next);
      applyFontSettings(next);
      set({ fontSettings: next });
      persistPref({ fontSettings: next }, true);
    },
    setModal: (modal) => set({ modal }),
    setSelection: (selection) => set({ selection }),
    setStatusMessage: (statusMessage) => set({ statusMessage }),

    toggleExpandNode: (nodeId) =>
      set((s) => ({
        expandedNodes: {
          ...s.expandedNodes,
          [nodeId]: !s.expandedNodes[nodeId],
        },
      })),

    setExpandNode: (nodeId, expanded) =>
      set((s) => ({
        expandedNodes: {
          ...s.expandedNodes,
          [nodeId]: expanded,
        },
      })),

    notify: (type, title, message) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      set((s) => ({ toasts: [...s.toasts, { id, type, title, message }].slice(-5) }));
      setTimeout(() => {
        get().dismissToast(id);
      }, 4500);
    },

    dismissToast: (id) =>
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    loadConnections: async () => {
      const data = await apiFetch<{
        connections: ConnectionConfig[];
        folders?: string[];
        openIds: string[];
      }>('/api/connections');
      set({
        connections: data.connections,
        folders: data.folders || [],
        openIds: data.openIds,
      });
    },

    createFolder: async (folderPath) => {
      const res = await apiFetch<{ folders: string[] }>('/api/connections/folders', {
        method: 'POST',
        body: JSON.stringify({ path: folderPath }),
      });
      set({ folders: res.folders });
      get().notify('success', '文件夹已创建', folderPath);
    },

    renameFolder: async (oldPath, newPath) => {
      const res = await apiFetch<{ folders: string[]; connections: ConnectionConfig[] }>(
        '/api/connections/folders/rename',
        {
          method: 'PUT',
          body: JSON.stringify({ oldPath, newPath }),
        }
      );
      set({ folders: res.folders, connections: res.connections });
      get().notify('success', '文件夹已重命名', `${oldPath} → ${newPath}`);
    },

    deleteFolder: async (folderPath) => {
      const res = await apiFetch<{ folders: string[]; connections: ConnectionConfig[] }>(
        '/api/connections/folders',
        {
          method: 'DELETE',
          body: JSON.stringify({ path: folderPath }),
        }
      );
      set({ folders: res.folders, connections: res.connections });
      get().notify('info', '文件夹已移除（旗下连接已保留）');
    },

    moveConnectionToFolder: async (connId, folderPath) => {
      const res = await apiFetch<{ connection: ConnectionConfig; folders: string[] }>(
        `/api/connections/${connId}/folder`,
        {
          method: 'PATCH',
          body: JSON.stringify({ group: folderPath || '' }),
        }
      );
      set((s) => ({
        connections: s.connections.map((c) => (c.id === connId ? res.connection : c)),
        folders: res.folders,
      }));
      get().notify(
        'success',
        '已更新连接所属目录',
        folderPath ? `移入：${folderPath}` : '已移至根目录'
      );
    },

    toggleConnectionReadOnly: async (connId, readOnly) => {
      const updated = await apiFetch<ConnectionConfig>(
        `/api/connections/${connId}/readonly`,
        {
          method: 'PATCH',
          body: JSON.stringify({ readOnly }),
        }
      );
      set((s) => ({
        connections: s.connections.map((c) => (c.id === connId ? updated : c)),
      }));
      get().notify(
        readOnly ? 'info' : 'success',
        readOnly ? '已开启只读保护模式' : '已解除只读保护模式',
        updated.name
      );
    },

    setConnectionColor: async (connId, color, colorLabel) => {
      const payload: { color?: string; colorLabel?: string | null } = {};
      if (color !== undefined) payload.color = color;
      if (colorLabel !== undefined) payload.colorLabel = colorLabel;
      const updated = await apiFetch<ConnectionConfig>(
        `/api/connections/${connId}/color`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      );
      set((s) => ({
        connections: s.connections.map((c) => (c.id === connId ? updated : c)),
      }));
      get().setStatusMessage(`已更新连接颜色：${updated.name}`);
    },

    openConnection: async (connId) => {
      set((s) => ({
        loadingNodes: { ...s.loadingNodes, [`conn:${connId}`]: true },
      }));
      try {
        const res = await apiFetch<{ ok: boolean; version: string; latencyMs: number }>(
          `/api/connections/${connId}/open`,
          { method: 'POST' }
        );
        const dbs = await get().loadDatabases(connId);
        const conn = get().connections.find((c) => c.id === connId);

        set((s) => ({
          openIds: s.openIds.includes(connId) ? s.openIds : [...s.openIds, connId],
          connectionVersions: {
            ...s.connectionVersions,
            [connId]: res.version,
          },
          expandedNodes: {
            ...s.expandedNodes,
            [`conn:${connId}`]: true,
          },
          selection: s.selection ?? { type: 'connection', connectionId: connId },
          statusMessage: `已连接到 ${conn?.name || connId} (${res.version}, ${res.latencyMs}ms，共 ${dbs.length} 个数据库)`,
        }));
      } catch (err) {
        get().notify(
          'error',
          '连接失败',
          err instanceof Error ? err.message : String(err)
        );
        throw err;
      } finally {
        set((s) => ({
          loadingNodes: { ...s.loadingNodes, [`conn:${connId}`]: false },
        }));
      }
    },

    closeConnection: async (connId) => {
      await apiFetch(`/api/connections/${connId}/close`, { method: 'POST' });
      set((s) => {
        const nextExpanded: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(s.expandedNodes)) {
          if (
            k === `conn:${connId}` ||
            k.startsWith(`db:${connId}:`) ||
            k.startsWith(`cat:${connId}:`)
          ) {
            continue;
          }
          nextExpanded[k] = v;
        }
        nextExpanded[`conn:${connId}`] = false;

        const nextSummaries: Record<string, DatabaseSummary> = {};
        for (const [k, v] of Object.entries(s.summaryByConnDb)) {
          if (!k.startsWith(`${connId}::`)) {
            nextSummaries[k] = v;
          }
        }

        return {
          openIds: s.openIds.filter((id) => id !== connId),
          expandedNodes: nextExpanded,
          summaryByConnDb: nextSummaries,
          selection:
            s.selection?.connectionId === connId
              ? { type: 'connection', connectionId: connId }
              : s.selection,
          statusMessage: '连接已关闭',
        };
      });
    },

    deleteConnection: async (connId) => {
      await apiFetch(`/api/connections/${connId}`, { method: 'DELETE' });
      set((s) => ({
        connections: s.connections.filter((c) => c.id !== connId),
        openIds: s.openIds.filter((id) => id !== connId),
        selection:
          s.selection?.connectionId === connId ? null : s.selection,
      }));
      get().notify('success', '连接已删除');
    },

    duplicateConnection: async (connId) => {
      const copy = await apiFetch<ConnectionConfig>(
        `/api/connections/${connId}/duplicate`,
        { method: 'POST' }
      );
      set((s) => ({ connections: [...s.connections, copy] }));
      get().notify('success', '连接已复制', copy.name);
    },

    loadDatabases: async (connId) => {
      const res = await apiFetch<{ databases: DatabaseInfo[] }>(
        `/api/objects/${connId}/databases`
      );
      set((s) => ({
        databasesByConn: { ...s.databasesByConn, [connId]: res.databases },
      }));
      return res.databases;
    },

    loadDatabaseSummary: async (connId, db) => {
      const key = `${connId}::${db}`;
      set((s) => ({
        loadingNodes: { ...s.loadingNodes, [`db:${connId}:${db}`]: true },
      }));
      try {
        const summary = await apiFetch<DatabaseSummary>(
          `/api/objects/${connId}/${encodeURIComponent(db)}/summary`
        );
        set((s) => ({
          summaryByConnDb: { ...s.summaryByConnDb, [key]: summary },
        }));
        return summary;
      } finally {
        set((s) => ({
          loadingNodes: { ...s.loadingNodes, [`db:${connId}:${db}`]: false },
        }));
      }
    },

    loadTableStructure: async (connId, db, table, schema) => {
      const key = `${connId}::${db}::${table}`;
      const qs = schema ? `?schema=${encodeURIComponent(schema)}` : '';
      const struct = await apiFetch<TableStructure>(
        `/api/objects/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/structure${qs}`
      );
      set((s) => ({
        structuresByKey: { ...s.structuresByKey, [key]: struct },
      }));
      return struct;
    },

    openTableTab: (connId, db, table, schema, initialFilters) => {
      const conn = get().connections.find((c) => c.id === connId);
      if (conn?.engine === 'redis') {
        get().openRedisTab(connId, db);
        return;
      }
      const tabId = `table:${connId}:${db}:${table}`;
      const existing = get().tabs.find((t) => t.id === tabId);
      if (existing) {
        if (initialFilters) {
          set((s) => ({
            tabs: s.tabs.map((t) =>
              t.id === tabId
                ? { ...t, initialFilters, filterNonce: Date.now() }
                : t
            ),
            activeTabId: tabId,
          }));
        } else {
          set({ activeTabId: tabId });
        }
        return;
      }
      set((s) => ({
        tabs: [
          ...s.tabs,
          {
            id: tabId,
            type: 'table_data',
            title: `${table} @ ${conn?.name || db}`,
            connectionId: connId,
            database: db,
            tableName: table,
            schema,
            engine: conn?.engine,
            initialFilters,
            filterNonce: initialFilters ? Date.now() : undefined,
          },
        ],
        activeTabId: tabId,
      }));
    },

    openQueryTab: (opts) => {
      const state = get();
      const connId =
        opts?.connectionId ||
        state.selection?.connectionId ||
        state.connections[0]?.id;
      const conn = state.connections.find((c) => c.id === connId);
      const db =
        opts?.database ||
        state.selection?.database ||
        (conn?.engine === 'sqlite' ? 'main' : conn?.database || state.databasesByConn[connId || '']?.[0]?.name || 'main');

      const tabId = `query:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      set((s) => ({
        tabs: [
          ...s.tabs,
          {
            id: tabId,
            type: 'query',
            title: opts?.title || `查询 (${conn?.name || 'SQL'})`,
            connectionId: connId,
            database: db,
            engine: conn?.engine,
            initialSql: opts?.initialSql,
            savedQueryId: opts?.savedQueryId,
          },
        ],
        activeTabId: tabId,
      }));
    },

    openTableDesignTab: (connId, db, table, schema) => {
      const conn = get().connections.find((c) => c.id === connId);
      const isNew = !table;
      const tabId = isNew
        ? `design:new:${connId}:${db}:${Date.now()}`
        : `design:${connId}:${db}:${table}`;
      const existing = get().tabs.find((t) => t.id === tabId);
      if (existing) {
        set({ activeTabId: tabId });
        return;
      }
      set((s) => ({
        tabs: [
          ...s.tabs,
          {
            id: tabId,
            type: 'table_design',
            title: isNew ? `新建表 @ ${db}` : `设计表: ${table}`,
            connectionId: connId,
            database: db,
            tableName: table,
            schema,
            engine: conn?.engine,
            isNewTable: isNew,
          },
        ],
        activeTabId: tabId,
      }));
    },

    openDataSyncTab: (sourceConnId, sourceDb, targetConnId, targetDb) => {
      const existing = get().tabs.find((t) => t.type === 'data_sync');
      if (existing && !sourceConnId) {
        set({ activeTabId: existing.id });
        return;
      }
      const tabId = `data_sync:${Date.now()}`;
      set((s) => {
        const srcId =
          sourceConnId || s.selection?.connectionId || s.connections[0]?.id;
        const tgtId =
          targetConnId ||
          s.connections.find((c) => c.id !== srcId)?.id ||
          srcId;
        return {
          tabs: [
            ...s.tabs,
            {
              id: tabId,
              type: 'data_sync',
              title: '数据同步',
              connectionId: srcId,
              database: sourceDb || s.selection?.database,
              targetConnectionId: tgtId,
              targetDatabase: targetDb,
            },
          ],
          activeTabId: tabId,
        };
      });
    },

    openStructureSyncTab: (sourceConnId, sourceDb, targetConnId, targetDb) => {
      const existing = get().tabs.find((t) => t.type === 'structure_sync');
      if (existing && !sourceConnId) {
        set({ activeTabId: existing.id });
        return;
      }
      const tabId = `structure_sync:${Date.now()}`;
      set((s) => {
        const srcId =
          sourceConnId || s.selection?.connectionId || s.connections[0]?.id;
        const tgtId =
          targetConnId ||
          s.connections.find((c) => c.id !== srcId)?.id ||
          srcId;
        return {
          tabs: [
            ...s.tabs,
            {
              id: tabId,
              type: 'structure_sync',
              title: '结构同步',
              connectionId: srcId,
              database: sourceDb || s.selection?.database,
              targetConnectionId: tgtId,
              targetDatabase: targetDb,
            },
          ],
          activeTabId: tabId,
        };
      });
    },

    openRedisTab: (connId, db) => {
      const conn = get().connections.find((c) => c.id === connId);
      const tabId = `redis:${connId}:${db}`;
      const existing = get().tabs.find((t) => t.id === tabId);
      if (existing) {
        set({ activeTabId: tabId });
        return;
      }
      set((s) => ({
        tabs: [
          ...s.tabs,
          {
            id: tabId,
            type: 'redis',
            title: `${db} @ ${conn?.name || 'Redis'}`,
            connectionId: connId,
            database: db,
            engine: 'redis',
          },
        ],
        activeTabId: tabId,
      }));
    },

    openEsConsoleTab: (connId) => {
      const conn = get().connections.find((c) => c.id === connId);
      const tabId = `es:${connId}`;
      const existing = get().tabs.find((t) => t.id === tabId);
      if (existing) {
        set({ activeTabId: tabId });
        return;
      }
      set((s) => ({
        tabs: [
          ...s.tabs,
          {
            id: tabId,
            type: 'es_console',
            title: `ES 控制台 @ ${conn?.name || 'Elasticsearch'}`,
            connectionId: connId,
            database: 'indices',
            engine: 'elasticsearch',
          },
        ],
        activeTabId: tabId,
      }));
    },

    openErModelTab: (connId, db) => {
      const s = get();
      const cid = connId || s.selection?.connectionId || s.connections[0]?.id;
      const d = db || s.selection?.database || 'main';
      const tabId = `er_model:${cid || 'none'}:${d}`;
      const existing = s.tabs.find((t) => t.id === tabId);
      if (existing) {
        set({ activeTabId: tabId });
        return;
      }
      set((st) => ({
        tabs: [
          ...st.tabs,
          {
            id: tabId,
            type: 'er_model',
            title: `ER 模型 (${d})`,
            connectionId: cid,
            database: d,
          },
        ],
        activeTabId: tabId,
      }));
    },

    openQueryBuilderTab: (connId, db) => {
      const s = get();
      const cid = connId || s.selection?.connectionId || s.connections[0]?.id;
      const d = db || s.selection?.database || 'main';
      const tabId = `query_builder:${Date.now()}`;
      set((st) => ({
        tabs: [
          ...st.tabs,
          {
            id: tabId,
            type: 'query_builder',
            title: `查询生成器 (${d})`,
            connectionId: cid,
            database: d,
          },
        ],
        activeTabId: tabId,
      }));
    },

    openDataTransferTab: (sourceConnId, sourceDb, targetConnId, targetDb) => {
      const s = get();
      const existing = s.tabs.find((t) => t.type === 'data_transfer' && !sourceConnId);
      if (existing) {
        set({ activeTabId: existing.id });
        return;
      }
      const srcId = sourceConnId || s.selection?.connectionId || s.connections[0]?.id;
      const tgtId =
        targetConnId || s.connections.find((c) => c.id !== srcId)?.id || srcId;
      const tabId = `data_transfer:${Date.now()}`;
      set((st) => ({
        tabs: [
          ...st.tabs,
          {
            id: tabId,
            type: 'data_transfer',
            title: '数据传输',
            connectionId: srcId,
            database: sourceDb || s.selection?.database || 'main',
            targetConnectionId: tgtId,
            targetDatabase: targetDb || 'main',
          },
        ],
        activeTabId: tabId,
      }));
    },

    openDataGenTab: (connId, db, table) => {
      const s = get();
      const cid = connId || s.selection?.connectionId || s.connections[0]?.id;
      const d = db || s.selection?.database || 'main';
      const tbl = table || (s.selection?.type === 'table' ? s.selection.name : undefined);
      const tabId = `data_gen:${cid}:${d}:${tbl || 'pick'}`;
      const existing = s.tabs.find((t) => t.id === tabId);
      if (existing) {
        set({ activeTabId: tabId });
        return;
      }
      set((st) => ({
        tabs: [
          ...st.tabs,
          {
            id: tabId,
            type: 'data_gen',
            title: tbl ? `数据生成 (${tbl})` : '数据生成',
            connectionId: cid,
            database: d,
            tableName: tbl,
          },
        ],
        activeTabId: tabId,
      }));
    },

    openChartsTab: (connId, db) => {
      const s = get();
      const existing = s.tabs.find((t) => t.type === 'charts');
      if (existing) {
        set({ activeTabId: existing.id });
        return;
      }
      const cid = connId || s.selection?.connectionId || s.connections[0]?.id;
      const d = db || s.selection?.database || 'main';
      const tabId = 'charts:workspace';
      set((st) => ({
        tabs: [
          ...st.tabs,
          {
            id: tabId,
            type: 'charts',
            title: 'BI 图表与仪表板',
            connectionId: cid,
            database: d,
          },
        ],
        activeTabId: tabId,
      }));
    },

    openMonitorTab: (connId, db) => {
      const s = get();
      const cid = connId || s.selection?.connectionId || s.connections[0]?.id;
      const conn = s.connections.find((c) => c.id === cid);
      const d = db || s.selection?.database || 'main';
      const tabId = `monitor:${cid || 'none'}`;
      const existing = s.tabs.find((t) => t.id === tabId);
      if (existing) {
        set({ activeTabId: tabId });
        return;
      }
      set((st) => ({
        tabs: [
          ...st.tabs,
          {
            id: tabId,
            type: 'monitor',
            title: `服务器监控 (${conn?.name || 'DB'})`,
            connectionId: cid,
            database: d,
          },
        ],
        activeTabId: tabId,
      }));
    },

    openBackupTab: (connId, db) => {
      const s = get();
      const existing = s.tabs.find((t) => t.type === 'backup');
      if (existing) {
        set({ activeTabId: existing.id });
        return;
      }
      const cid = connId || s.selection?.connectionId || s.connections[0]?.id;
      const d = db || s.selection?.database || 'main';
      set((st) => ({
        tabs: [
          ...st.tabs,
          {
            id: 'backup:manager',
            type: 'backup',
            title: '备份与还原',
            connectionId: cid,
            database: d,
          },
        ],
        activeTabId: 'backup:manager',
      }));
    },

    openAutomationTab: () => {
      const s = get();
      const existing = s.tabs.find((t) => t.type === 'automation');
      if (existing) {
        set({ activeTabId: existing.id });
        return;
      }
      set((st) => ({
        tabs: [
          ...st.tabs,
          {
            id: 'automation:jobs',
            type: 'automation',
            title: '自动化批处理',
          },
        ],
        activeTabId: 'automation:jobs',
      }));
    },

    openUserManagerTab: (connId) => {
      const s = get();
      const cid = connId || s.selection?.connectionId || s.connections[0]?.id;
      const conn = s.connections.find((c) => c.id === cid);
      const tabId = `users:${cid || 'none'}`;
      const existing = s.tabs.find((t) => t.id === tabId);
      if (existing) {
        set({ activeTabId: tabId });
        return;
      }
      set((st) => ({
        tabs: [
          ...st.tabs,
          {
            id: tabId,
            type: 'users',
            title: `用户与权限 (${conn?.name || 'DB'})`,
            connectionId: cid,
          },
        ],
        activeTabId: tabId,
      }));
    },

    setActiveTab: (activeTabId) => set({ activeTabId }),

    closeTab: (tabId) =>
      set((s) => {
        const target = s.tabs.find((t) => t.id === tabId);
        if (!target || target.pinned) return s;
        const idx = s.tabs.findIndex((t) => t.id === tabId);
        const nextTabs = s.tabs.filter((t) => t.id !== tabId);
        let nextActive = s.activeTabId;
        if (s.activeTabId === tabId) {
          nextActive = nextTabs[Math.min(idx, nextTabs.length - 1)]?.id || 'objects';
        }
        const nextRecent = [
          { ...target, dirty: false },
          ...s.recentClosedTabs.filter((t) => t.id !== target.id),
        ].slice(0, 10);
        return {
          tabs: nextTabs,
          activeTabId: nextActive,
          recentClosedTabs: nextRecent,
        };
      }),

    requestCloseTab: async (tabId) => {
      const target = get().tabs.find((t) => t.id === tabId);
      if (!target || target.pinned) return;
      if (target.dirty) {
        const confirmed = await confirmDialog({
          title: '关闭未保存的标签页？',
          message: `标签页「${target.title}」有未保存的更改，关闭后将丢失这些更改。`,
          confirmLabel: '不保存并关闭',
          cancelLabel: '取消',
          destructive: true,
        });
        if (!confirmed) return;
      }
      get().closeTab(tabId);
    },

    reopenClosedTab: () =>
      set((s) => {
        if (s.recentClosedTabs.length === 0) return s;
        const [latest, ...rest] = s.recentClosedTabs;
        const existing = s.tabs.find((t) => t.id === latest.id);
        if (existing) {
          return {
            activeTabId: existing.id,
            recentClosedTabs: rest,
          };
        }
        return {
          tabs: [...s.tabs, latest],
          activeTabId: latest.id,
          recentClosedTabs: rest,
        };
      }),

    closeOtherTabs: (tabId) =>
      set((s) => {
        const closed = s.tabs.filter((t) => !t.pinned && t.id !== tabId);
        const closedIds = new Set(closed.map((t) => t.id));
        const nextRecent = [
          ...closed.reverse().map((t) => ({ ...t, dirty: false })),
          ...s.recentClosedTabs.filter((t) => !closedIds.has(t.id)),
        ].slice(0, 10);
        return {
          tabs: s.tabs.filter((t) => t.pinned || t.id === tabId),
          activeTabId: tabId,
          recentClosedTabs: nextRecent,
        };
      }),

    closeAllClosableTabs: () =>
      set((s) => {
        const closed = s.tabs.filter((t) => !t.pinned);
        const closedIds = new Set(closed.map((t) => t.id));
        const nextRecent = [
          ...closed.reverse().map((t) => ({ ...t, dirty: false })),
          ...s.recentClosedTabs.filter((t) => !closedIds.has(t.id)),
        ].slice(0, 10);
        return {
          tabs: s.tabs.filter((t) => t.pinned),
          activeTabId: 'objects',
          recentClosedTabs: nextRecent,
        };
      }),

    setTabDirty: (tabId, dirty) =>
      set((s) => ({
        tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, dirty } : t)),
      })),

    updateTabTitle: (tabId, title, tableName) =>
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId ? { ...t, title, tableName: tableName ?? t.tableName } : t
        ),
      })),

    loadPreferences: async (opts) => {
      try {
        if (opts?.force) {
          clearPendingPreferencesDirty();
        }
        const res = await apiFetch<{ preferences?: UserPreferences }>('/api/system/preferences');
        const prefs = res?.preferences;
        if (!prefs || typeof prefs !== 'object') return;

        if (Object.keys(prefs).length === 0) {
          const seed = collectLegacyLocalStoragePreferences();
          if (Object.keys(seed).length > 0) {
            sendPreferencesPatch(seed);
          }
          return;
        }

        const patch: Partial<AppState> = {};

        if ((prefs.theme === 'light' || prefs.theme === 'dark') && !dirtyPrefKeys.has('theme')) {
          if (typeof window !== 'undefined') {
            window.localStorage.setItem('nv_theme', prefs.theme);
          }
          if (typeof document !== 'undefined') {
            document.documentElement.setAttribute('data-theme', prefs.theme);
          }
          patch.theme = prefs.theme;
        }

        if (typeof prefs.uiZoom === 'number' && !dirtyPrefKeys.has('uiZoom')) {
          const z = clampUiZoom(prefs.uiZoom);
          if (typeof window !== 'undefined') {
            window.localStorage.setItem('nv_ui_zoom', String(z));
          }
          applyUiZoom(z);
          patch.uiZoom = z;
        }

        if (typeof prefs.sidebarWidth === 'number' && !dirtyPrefKeys.has('sidebarWidth')) {
          const w = Math.round(Math.max(176, Math.min(460, prefs.sidebarWidth)));
          if (typeof window !== 'undefined') {
            window.localStorage.setItem('nv_sidebar_width', String(w));
          }
          patch.sidebarWidth = w;
        }

        if (typeof prefs.infoPaneWidth === 'number' && !dirtyPrefKeys.has('infoPaneWidth')) {
          const w = Math.round(Math.max(176, Math.min(420, prefs.infoPaneWidth)));
          if (typeof window !== 'undefined') {
            window.localStorage.setItem('nv_infopane_width', String(w));
          }
          patch.infoPaneWidth = w;
        }

        if (prefs.fontSettings && !dirtyPrefKeys.has('fontSettings')) {
          const nextFonts = normalizeFontSettings({
            ...get().fontSettings,
            ...prefs.fontSettings,
          });
          saveFontSettings(nextFonts);
          applyFontSettings(nextFonts);
          patch.fontSettings = nextFonts;
        }

        if (typeof prefs.autoCheckUpdates === 'boolean' && !dirtyPrefKeys.has('autoCheckUpdates')) {
          if (typeof window !== 'undefined') {
            window.localStorage.setItem('nv_update_auto_check', String(prefs.autoCheckUpdates));
          }
          patch.autoCheckUpdates = prefs.autoCheckUpdates;
        }

        if (
          'skippedUpdateVersion' in prefs &&
          prefs.skippedUpdateVersion !== undefined &&
          !dirtyPrefKeys.has('skippedUpdateVersion')
        ) {
          const skipped = prefs.skippedUpdateVersion;
          if (typeof window !== 'undefined') {
            if (skipped) {
              window.localStorage.setItem('nv_update_skipped_version', skipped);
            } else {
              window.localStorage.removeItem('nv_update_skipped_version');
            }
          }
          patch.skippedUpdateVersion = skipped;
        }

        if (Object.keys(patch).length > 0) {
          set(patch);
        }
      } catch {
        // Ignore preference load failures silently
      }
    },

    loadAppInfo: async () => {
      try {
        const info = await apiFetch<AppVersionInfo>('/api/system/info');
        if (info.version) {
          set({ appVersion: info.version });
        }
      } catch {
        // Ignore version lookup failures silently
      }
    },

    checkForUpdates: async (opts) => {
      const seq = ++updateCheckSeq;
      const manual = Boolean(opts?.manual);
      const force = Boolean(opts?.force);
      const shouldOpenModal = Boolean(opts?.openModal);

      set((s) => ({
        updateChecking: true,
        ...(manual ? { updateError: null } : {}),
        ...(shouldOpenModal ? { modal: { type: 'update' } } : s.modal ? {} : {}),
      }));

      try {
        const data = await apiFetch<UpdateCheckResult>(
          `/api/system/update-check${force ? '?force=1' : ''}`
        );
        if (seq !== updateCheckSeq) return;

        set((s) => {
          const nextModal =
            manual
              ? opts?.openModal === false
                ? s.modal
                : { type: 'update' as const }
              : data.hasUpdate &&
                  data.latestVersion !== s.skippedUpdateVersion &&
                  s.modal === null
                ? { type: 'update' as const }
                : s.modal;

          return {
            updateInfo: data,
            appVersion: data.currentVersion || s.appVersion,
            updateChecking: false,
            updateError: null,
            modal: nextModal,
          };
        });
      } catch (err) {
        if (seq !== updateCheckSeq) return;
        set({
          updateChecking: false,
          ...(manual
            ? { updateError: err instanceof Error ? err.message : String(err) }
            : {}),
        });
      }
    },

    skipUpdateVersion: (version) => {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('nv_update_skipped_version', version);
      }
      set((s) => ({
        skippedUpdateVersion: version,
        modal: s.modal?.type === 'update' ? null : s.modal,
      }));
      persistPref({ skippedUpdateVersion: version }, true);
    },

    setAutoCheckUpdates: (enabled) => {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('nv_update_auto_check', String(enabled));
      }
      set({ autoCheckUpdates: enabled });
      persistPref({ autoCheckUpdates: enabled }, true);
    },

    initNativeUpdater: () => {
      const updater = typeof window !== 'undefined' ? window.electronAPI?.updater : undefined;
      if (!updater) return () => {};

      let unmounted = false;
      updater
        .getCapability()
        .then((cap) => {
          if (!unmounted) set({ nativeUpdaterCapability: cap });
        })
        .catch(() => {});

      updater
        .getStatus()
        .then((status) => {
          if (!unmounted) set({ nativeUpdateStatus: status });
        })
        .catch(() => {});

      const offStatus = updater.onStatus((status) => {
        if (unmounted) return;
        const prevPhase = get().nativeUpdateStatus.phase;
        set({ nativeUpdateStatus: status });
        if (
          prevPhase !== 'downloaded' &&
          status.phase === 'downloaded' &&
          get().modal?.type !== 'update'
        ) {
          get().notify(
            'success',
            '更新已下载完成',
            '点击右上角「重启更新」即可安装新版本。'
          );
        }
      });

      return () => {
        unmounted = true;
        offStatus();
      };
    },

    startNativeUpdateDownload: async () => {
      await window.electronAPI?.updater?.download();
    },

    cancelNativeUpdateDownload: async () => {
      await window.electronAPI?.updater?.cancel();
    },

    installNativeUpdate: async () => {
      await window.electronAPI?.updater?.install();
    },

    loadCloudSyncStatus: async () => {
      try {
        const status = await apiFetch<CloudSyncStatusResponse>('/api/cloud-sync/status');
        set({
          cloudSyncConfig: status.config,
          cloudSyncState: status.state,
          cloudSyncConfigured: status.configured,
          cloudSyncBackupCount: status.backupCount,
          cloudSyncError: status.state.lastError,
        });
        return status;
      } catch {
        return null;
      }
    },

    saveCloudSyncConfig: async (patch) => {
      const status = await apiFetch<CloudSyncStatusResponse>('/api/cloud-sync/config', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      set({
        cloudSyncConfig: status.config,
        cloudSyncState: status.state,
        cloudSyncConfigured: status.configured,
        cloudSyncBackupCount: status.backupCount,
        cloudSyncError: status.state.lastError,
      });
      return status;
    },

    testCloudSyncConfig: async (draft) => {
      return apiFetch<CloudSyncTestResult>('/api/cloud-sync/test', {
        method: 'POST',
        body: JSON.stringify(draft || {}),
      });
    },

    runCloudSync: async (opts) => {
      const direction: CloudSyncDirection = opts?.direction || 'sync';
      const manual = Boolean(opts?.manual);
      if (get().cloudSyncing) return null;

      set({ cloudSyncing: true, cloudSyncError: null });
      try {
        const data = await apiFetch<{
          result: CloudSyncRunResult;
          state: CloudSyncState;
          backupCount: number;
        }>('/api/cloud-sync/run', {
          method: 'POST',
          body: JSON.stringify({ direction }),
        });

        set({
          cloudSyncState: data.state,
          cloudSyncing: false,
          cloudSyncBackupCount: data.backupCount,
          cloudSyncError: null,
        });

        if (data.result.localChanged) {
          await get().loadConnections();
          if (data.result.changedScopes.includes('preferences')) {
            await get().loadPreferences({ force: true });
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('sqlgod:cloud-synced', { detail: data.result })
            );
          }
        }

        if (manual) {
          get().notify('success', '云同步完成', data.result.message);
        } else if (data.result.localChanged) {
          get().notify('info', '云配置已自动同步到本机', data.result.message);
        }

        return data.result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ cloudSyncing: false, cloudSyncError: msg });
        await get().loadCloudSyncStatus();
        get().notify('error', manual ? '云同步失败' : '自动云同步失败', msg);
        return null;
      }
    },

    restoreCloudSyncBackup: async (fileName) => {
      const res = await apiFetch<{ restoredScopes: CloudSyncScopeKey[] }>(
        '/api/cloud-sync/backups/restore',
        {
          method: 'POST',
          body: JSON.stringify({ fileName }),
        }
      );
      await get().loadConnections();
      if (res.restoredScopes.includes('preferences')) {
        await get().loadPreferences({ force: true });
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('sqlgod:cloud-synced', { detail: res })
        );
      }
      await get().loadCloudSyncStatus();
      get().notify('success', '已从恢复点还原', `已恢复 ${res.restoredScopes.length} 项本地配置`);
    },

    resetCloudSyncConfig: async () => {
      const status = await apiFetch<CloudSyncStatusResponse>('/api/cloud-sync/config', {
        method: 'DELETE',
      });
      set({
        cloudSyncConfig: status.config,
        cloudSyncState: status.state,
        cloudSyncConfigured: status.configured,
        cloudSyncBackupCount: status.backupCount,
        cloudSyncError: null,
      });
      get().notify('info', '已断开云同步', '已清除本机云连接参数（本地数据库配置与历史备份未受影响）');
    },
  };
});
