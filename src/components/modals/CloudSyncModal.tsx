import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  GitBranch,
  HardDrive,
  History,
  KeyRound,
  Lock,
  RefreshCw,
  Server,
  Sliders,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CLOUD_SYNC_SCOPE_META,
  CLOUD_SYNC_SECRET_UNCHANGED,
  DEFAULT_CLOUD_SYNC_SCOPES,
  createDefaultCloudSyncConfig,
  getCloudSyncProviderLabel,
  isCloudSyncProviderConfigured,
  type CloudSyncBackupItem,
  type CloudSyncConfig,
  type CloudSyncProviderType,
  type CloudSyncScopeKey,
  type CloudSyncTestResult,
} from '../../../shared/cloudSync';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch, formatBytes } from '../../utils/api';
import { confirmDialog, hasOpenDialog } from '../../utils/dialog';

interface CloudSyncModalProps {
  onClose: () => void;
}

type ModalTab = 'config' | 'scopes' | 'backups';

function cloneConfig(cfg: CloudSyncConfig): CloudSyncConfig {
  return {
    ...cfg,
    scopes: { ...cfg.scopes },
    webdav: { ...cfg.webdav },
    sftp: { ...cfg.sftp },
    git: { ...cfg.git },
    s3: { ...cfg.s3 },
    folder: { ...cfg.folder },
  };
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '尚未同步';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {
    hour12: false,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function isSecretEntered(val?: string, hasSaved?: boolean): boolean {
  if (hasSaved) return true;
  return Boolean(val && val.trim().length > 0 && val !== CLOUD_SYNC_SECRET_UNCHANGED);
}

export const CloudSyncModal: React.FC<CloudSyncModalProps> = ({ onClose }) => {
  const {
    cloudSyncConfig,
    cloudSyncState,
    cloudSyncConfigured,
    cloudSyncing,
    cloudSyncError,
    cloudSyncBackupCount,
    loadCloudSyncStatus,
    saveCloudSyncConfig,
    testCloudSyncConfig,
    runCloudSync,
    restoreCloudSyncBackup,
    resetCloudSyncConfig,
    notify,
  } = useAppStore(
    useShallow((s) => ({
      cloudSyncConfig: s.cloudSyncConfig,
      cloudSyncState: s.cloudSyncState,
      cloudSyncConfigured: s.cloudSyncConfigured,
      cloudSyncing: s.cloudSyncing,
      cloudSyncError: s.cloudSyncError,
      cloudSyncBackupCount: s.cloudSyncBackupCount,
      loadCloudSyncStatus: s.loadCloudSyncStatus,
      saveCloudSyncConfig: s.saveCloudSyncConfig,
      testCloudSyncConfig: s.testCloudSyncConfig,
      runCloudSync: s.runCloudSync,
      restoreCloudSyncBackup: s.restoreCloudSyncBackup,
      resetCloudSyncConfig: s.resetCloudSyncConfig,
      notify: s.notify,
    }))
  );

  const [tab, setTab] = useState<ModalTab>('config');
  const [draft, setDraft] = useState<CloudSyncConfig>(() => {
    const base = cloudSyncConfig ? cloneConfig(cloudSyncConfig) : createDefaultCloudSyncConfig();
    if (!cloudSyncConfigured) base.enabled = true;
    return base;
  });
  const dirtyRef = useRef(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<CloudSyncTestResult | null>(null);
  const [backups, setBackups] = useState<CloudSyncBackupItem[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [restoringFile, setRestoringFile] = useState<string | null>(null);

  const [showPassphrase, setShowPassphrase] = useState(false);
  const [showWebDavPwd, setShowWebDavPwd] = useState(false);
  const [showSftpPwd, setShowSftpPwd] = useState(false);
  const [showSftpPassphrase, setShowSftpPassphrase] = useState(false);
  const [showGitToken, setShowGitToken] = useState(false);
  const [showS3Secret, setShowS3Secret] = useState(false);

  const loadBackupsList = useCallback(async () => {
    setLoadingBackups(true);
    try {
      const res = await apiFetch<{ backups: CloudSyncBackupItem[] }>('/api/cloud-sync/backups');
      setBackups(res.backups || []);
    } catch {
      setBackups([]);
    } finally {
      setLoadingBackups(false);
    }
  }, []);

  useEffect(() => {
    void loadCloudSyncStatus();
  }, [loadCloudSyncStatus]);

  useEffect(() => {
    if (cloudSyncConfig && !dirtyRef.current) {
      const next = cloneConfig(cloudSyncConfig);
      if (!cloudSyncConfigured) {
        next.enabled = true;
      }
      setDraft(next);
    }
  }, [cloudSyncConfig, cloudSyncConfigured]);

  useEffect(() => {
    if (tab === 'backups') {
      void loadBackupsList();
    }
  }, [tab, loadBackupsList]);

  const isModalBusy = saving || testing || cloudSyncing || Boolean(restoringFile);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented || hasOpenDialog()) return;
        if (isModalBusy) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, isModalBusy]);

  const updateDraft = (updater: (prev: CloudSyncConfig) => CloudSyncConfig) => {
    dirtyRef.current = true;
    setTestResult(null);
    setDraft((prev) => updater(prev));
  };

  const handleSave = async () => {
    if (!isCloudSyncProviderConfigured(draft)) {
      notify('error', '配置不完整', '请先完整填写当前云存储的连接参数');
      return;
    }
    if (!isSecretEntered(draft.syncPassphrase, draft.hasSyncPassphrase)) {
      notify('error', '缺少同步加密密码', '请设置端到端同步密码，用于加密上传的所有配置与凭证');
      return;
    }
    setSaving(true);
    try {
      const status = await saveCloudSyncConfig(draft);
      dirtyRef.current = false;
      setDraft(cloneConfig(status.config));
      notify('success', '云同步配置已保存', `当前后端：${getCloudSyncProviderLabel(status.config.provider)}`);
    } catch (err) {
      notify('error', '保存配置失败', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testCloudSyncConfig(draft);
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSyncAction = async (direction: 'sync' | 'push' | 'pull') => {
    if (dirtyRef.current) {
      if (!isCloudSyncProviderConfigured(draft) || !isSecretEntered(draft.syncPassphrase, draft.hasSyncPassphrase)) {
        notify('error', '请先补全并保存配置', '检测到有未保存的配置更改，请先补全必填参数并保存');
        return;
      }
      setSaving(true);
      try {
        const status = await saveCloudSyncConfig(draft);
        dirtyRef.current = false;
        setDraft(cloneConfig(status.config));
      } catch (err) {
        setSaving(false);
        notify('error', '自动保存配置失败', err instanceof Error ? err.message : String(err));
        return;
      } finally {
        setSaving(false);
      }
    }

    if (direction === 'push') {
      const ok = await confirmDialog({
        title: '上传覆盖云端？',
        message: '当前启用的本机配置将覆盖云端已保存的同项配置。',
        confirmLabel: '上传覆盖',
        cancelLabel: '取消',
        destructive: true,
      });
      if (!ok) return;
    }
    if (direction === 'pull') {
      const ok = await confirmDialog({
        title: '下载覆盖本机？',
        message:
          '覆盖前会自动在本机创建一份恢复点备份，但本机未上传的新修改将被云端替换。',
        confirmLabel: '下载覆盖',
        cancelLabel: '取消',
        destructive: true,
      });
      if (!ok) return;
    }

    const res = await runCloudSync({ direction, manual: true });
    if (res && tab === 'backups') {
      void loadBackupsList();
    }
  };

  const handlePickDirectory = async () => {
    const picker = window.electronAPI?.openDirectoryDialog;
    if (!picker) return;
    const chosen = await picker({
      title: '选择用于同步 SQLGod 配置的文件夹',
      defaultPath: draft.folder.dirPath || undefined,
    });
    if (chosen) {
      updateDraft((prev) => ({
        ...prev,
        folder: { ...prev.folder, dirPath: chosen },
      }));
    }
  };

  const handleRestoreBackup = async (fileName: string) => {
    const ok = await confirmDialog({
      title: '恢复本地备份？',
      message: `确定要将本地配置恢复到 ${fileName} 的状态吗？当前未备份的本地变更将被覆盖。`,
      confirmLabel: '恢复备份',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!ok) return;
    setRestoringFile(fileName);
    try {
      await restoreCloudSyncBackup(fileName);
      await loadBackupsList();
    } catch (err) {
      notify('error', '恢复失败', err instanceof Error ? err.message : String(err));
    } finally {
      setRestoringFile(null);
    }
  };

  const handleReset = async () => {
    const ok = await confirmDialog({
      title: '断开并清除云同步配置？',
      message: '仅清除本机的云同步设置与密钥引用，云端文件和本机数据库配置不会被删除。',
      confirmLabel: '断开并清除',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!ok) return;
    await resetCloudSyncConfig();
    dirtyRef.current = false;
    setTestResult(null);
    const fresh = createDefaultCloudSyncConfig();
    fresh.enabled = true;
    setDraft(fresh);
  };

  const providerCards: {
    id: CloudSyncProviderType;
    name: string;
    subtitle: string;
    badge?: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'webdav',
      name: 'WebDAV 网盘',
      subtitle: '坚果云 / 群晖 / 飞牛 NAS / Alist',
      badge: '推荐',
      icon: <Cloud size={15} />,
    },
    {
      id: 'sftp',
      name: 'SSH / SFTP 云服务器',
      subtitle: '直连 Linux 云服务器，免装网盘或 MinIO',
      badge: '免部署',
      icon: <Terminal size={15} />,
    },
    {
      id: 'git',
      name: 'Git 私有仓库',
      subtitle: 'Gitee 码云（国内直连）/ GitHub',
      icon: <GitBranch size={15} />,
    },
    {
      id: 's3',
      name: 'S3 对象存储',
      subtitle: '阿里云 OSS / 腾讯云 COS / R2 / MinIO',
      icon: <Server size={15} />,
    },
    {
      id: 'folder',
      name: '同步盘文件夹',
      subtitle: 'OneDrive / iCloud / 百度网盘同步目录',
      icon: <HardDrive size={15} />,
    },
  ];

  const hasSavedError = Boolean(cloudSyncError || cloudSyncState?.lastError);
  const statusBadge = cloudSyncing
    ? { text: '同步中...', bg: 'var(--nv-accent-soft)', color: 'var(--nv-accent)' }
    : hasSavedError
      ? {
          text: '同步异常',
          bg: 'color-mix(in srgb, var(--nv-red) 14%, transparent)',
          color: 'var(--nv-red)',
        }
      : cloudSyncConfigured && cloudSyncConfig?.enabled
        ? {
            text: `已启用 · ${getCloudSyncProviderLabel(cloudSyncConfig.provider)}`,
            bg: 'color-mix(in srgb, var(--nv-green) 14%, transparent)',
            color: 'var(--nv-green)',
          }
        : cloudSyncConfigured
          ? {
              text: '已保存 · 未开启自动同步',
              bg: 'var(--nv-bg-toolbar-hover)',
              color: 'var(--nv-text-secondary)',
            }
          : {
              text: '未配置',
              bg: 'var(--nv-bg-toolbar-hover)',
              color: 'var(--nv-text-muted)',
            };

  const toggleAllScopes = (coreOnly: boolean) => {
    updateDraft((prev) => {
      const next = { ...prev.scopes };
      for (const item of CLOUD_SYNC_SCOPE_META) {
        next[item.key] = coreOnly ? item.core : true;
      }
      return { ...prev, scopes: next };
    });
  };

  const enabledScopeCount = (Object.keys(DEFAULT_CLOUD_SYNC_SCOPES) as CloudSyncScopeKey[]).filter(
    (k) => draft.scopes[k]
  ).length;

  return (
    <div
      data-modal-busy={isModalBusy ? 'true' : undefined}
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isModalBusy) onClose();
      }}
    >
      <div
        data-testid="cloud-sync-modal"
        className="nv-glass nv-sheet-in max-w-[740px] w-[94vw] max-h-[88vh] flex flex-col overflow-hidden rounded-[12px]"
        style={{ color: 'var(--nv-text)' }}
      >
        {/* Header */}
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-3 shrink-0"
          style={{
            background: 'var(--nv-bg-toolbar)',
            borderColor: 'var(--nv-border)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Cloud size={16} style={{ color: 'var(--nv-accent)' }} className="shrink-0" />
            <span className="font-semibold text-[13.5px] whitespace-nowrap">
              云同步（端到端加密）
            </span>
            <span
              className="text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap shrink-0"
              style={{ background: statusBadge.bg, color: statusBadge.color }}
            >
              {statusBadge.text}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-6 h-6 rounded-[6px] flex items-center justify-center hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer shrink-0"
            title="关闭 (Esc)"
          >
            <X size={14} />
          </button>
        </div>

        {/* Status & Quick Sync Actions Bar */}
        {(cloudSyncConfigured || hasSavedError) && (
          <div
            className="px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2.5 shrink-0"
            style={{
              background: 'var(--nv-bg-panel)',
              borderColor: 'var(--nv-border-light)',
            }}
          >
            <div className="text-[11.5px] space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span style={{ color: 'var(--nv-text-secondary)' }}>
                  最近同步：<strong>{formatDateTime(cloudSyncState?.lastSyncedAt)}</strong>
                </span>
                {cloudSyncState?.lastRevision ? (
                  <span
                    className="nv-mono text-[10.5px] px-1.5 py-0.5 rounded"
                    style={{
                      background: 'var(--nv-bg-toolbar-hover)',
                      color: 'var(--nv-text-secondary)',
                    }}
                  >
                    修订 #{cloudSyncState.lastRevision}
                  </span>
                ) : null}
                {cloudSyncState?.lastDeviceName ? (
                  <span style={{ color: 'var(--nv-text-muted)' }}>
                    来源设备：{cloudSyncState.lastDeviceName}
                  </span>
                ) : null}
              </div>
              {hasSavedError && (
                <div
                  className="flex items-center gap-1 text-[11px]"
                  style={{ color: 'var(--nv-red)' }}
                >
                  <AlertCircle size={12} className="shrink-0" />
                  <span className="truncate">{cloudSyncError || cloudSyncState?.lastError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="cloud-sync-run-btn"
                disabled={cloudSyncing || saving}
                onClick={() => void handleSyncAction('sync')}
                className="nv-btn nv-btn-primary !h-7 whitespace-nowrap shrink-0"
              >
                <RefreshCw size={12} className={cloudSyncing ? 'animate-spin' : ''} />
                <span>{cloudSyncing ? '同步中...' : '立即同步'}</span>
              </button>
              <button
                type="button"
                data-testid="cloud-sync-push-btn"
                disabled={cloudSyncing || saving}
                onClick={() => void handleSyncAction('push')}
                className="nv-btn !h-7 whitespace-nowrap shrink-0"
                title="用本机配置覆盖云端同项数据"
              >
                <Upload size={12} />
                <span>上传覆盖云端</span>
              </button>
              <button
                type="button"
                data-testid="cloud-sync-pull-btn"
                disabled={cloudSyncing || saving}
                onClick={() => void handleSyncAction('pull')}
                className="nv-btn !h-7 whitespace-nowrap shrink-0"
                title="从云端拉取并覆盖本机（会自动备份本机当前数据）"
              >
                <Download size={12} />
                <span>下载覆盖本机</span>
              </button>
            </div>
          </div>
        )}

        {/* Segmented Sub-navigation */}
        <div
          className="px-4 py-2 border-b flex items-center justify-between gap-2 shrink-0"
          style={{ borderColor: 'var(--nv-border-light)' }}
        >
          <div className="nv-segmented">
            <button
              type="button"
              data-testid="cloud-sync-tab-config"
              onClick={() => setTab('config')}
              className={`nv-segmented-btn ${tab === 'config' ? 'active' : ''}`}
            >
              <Cloud size={12} /> 连接配置
            </button>
            <button
              type="button"
              data-testid="cloud-sync-tab-scopes"
              onClick={() => setTab('scopes')}
              className={`nv-segmented-btn ${tab === 'scopes' ? 'active' : ''}`}
            >
              <Sliders size={12} /> 同步内容与策略 ({enabledScopeCount}/10)
            </button>
            <button
              type="button"
              data-testid="cloud-sync-tab-backups"
              onClick={() => setTab('backups')}
              className={`nv-segmented-btn ${tab === 'backups' ? 'active' : ''}`}
            >
              <History size={12} /> 本地恢复点
              {cloudSyncBackupCount > 0 ? ` (${cloudSyncBackupCount})` : ''}
            </button>
          </div>
          <span
            className="text-[11px] flex items-center gap-1 whitespace-nowrap"
            style={{ color: 'var(--nv-text-muted)' }}
          >
            <Lock size={11} /> AES-256-GCM 端到端加密
          </span>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {tab === 'config' && (
            <>
              {/* Device & Enable Row */}
              <div
                className="p-3 rounded-[10px] border flex flex-wrap items-center justify-between gap-3"
                style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
              >
                <label className="flex items-center gap-2 text-[12px] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(e) =>
                      updateDraft((p) => ({ ...p, enabled: e.target.checked }))
                    }
                    className="accent-[var(--nv-accent)] w-3.5 h-3.5"
                  />
                  <span className="font-medium">启用自动云同步</span>
                  <span className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                    （开启后支持启动/定时同步，手动「立即同步」随时可用）
                  </span>
                </label>

                <div className="flex items-center gap-2">
                  <span className="text-[11.5px] whitespace-nowrap" style={{ color: 'var(--nv-text-secondary)' }}>
                    本机名称
                  </span>
                  <input
                    type="text"
                    value={draft.deviceName}
                    onChange={(e) =>
                      updateDraft((p) => ({ ...p, deviceName: e.target.value }))
                    }
                    placeholder="例如：公司台式机 / 家里 Mac"
                    className="nv-input w-44 text-[12px]"
                  />
                </div>
              </div>

              {/* Provider Selector */}
              <div className="space-y-2">
                <div className="text-[12px] font-semibold">1. 选择云存储后端</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {providerCards.map((card) => {
                    const active = draft.provider === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        data-testid={`cloud-provider-${card.id}`}
                        onClick={() => updateDraft((p) => ({ ...p, provider: card.id }))}
                        className={`p-2.5 rounded-[10px] border text-left cursor-pointer transition-all flex items-start gap-2.5 ${
                          card.id === 'folder' ? 'sm:col-span-2' : ''
                        }`}
                        style={{
                          background: active ? 'var(--nv-accent-soft)' : 'var(--nv-bg-panel)',
                          borderColor: active ? 'var(--nv-accent)' : 'var(--nv-border)',
                        }}
                      >
                        <div
                          className="mt-0.5 shrink-0"
                          style={{ color: active ? 'var(--nv-accent)' : 'var(--nv-text-muted)' }}
                        >
                          {card.icon}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[12.5px] font-semibold">{card.name}</span>
                            {card.badge && (
                              <span
                                className="text-[10px] px-1.5 py-0.2 rounded-full font-medium"
                                style={{
                                  background: 'var(--nv-accent)',
                                  color: '#fff',
                                }}
                              >
                                {card.badge}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] truncate" style={{ color: 'var(--nv-text-muted)' }}>
                            {card.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Provider-Specific Form */}
              <div
                className="p-3.5 rounded-[10px] border space-y-3"
                style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
              >
                {draft.provider === 'webdav' && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold">WebDAV 连接参数</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((p) => ({
                              ...p,
                              webdav: { ...p.webdav, url: 'https://dav.jianguoyun.com/dav/' },
                            }))
                          }
                          className="nv-btn !h-6 text-[11px] whitespace-nowrap"
                        >
                          填入坚果云地址
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((p) => ({
                              ...p,
                              webdav: { ...p.webdav, url: 'http://127.0.0.1:5244/dav/' },
                            }))
                          }
                          className="nv-btn !h-6 text-[11px] whitespace-nowrap"
                        >
                          Alist 本机
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11.5px] font-medium">WebDAV 服务器地址</label>
                        <input
                          type="text"
                          value={draft.webdav.url}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              webdav: { ...p.webdav, url: e.target.value },
                            }))
                          }
                          placeholder="例如：https://dav.jianguoyun.com/dav/ 或 http://nas:5005/"
                          className="nv-input w-full text-[12px]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">账号（邮箱/用户名）</label>
                        <input
                          type="text"
                          value={draft.webdav.username}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              webdav: { ...p.webdav, username: e.target.value },
                            }))
                          }
                          placeholder="your-account@example.com"
                          className="nv-input w-full text-[12px]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">应用密码 / 授权码</label>
                        <div className="relative">
                          <input
                            type={showWebDavPwd ? 'text' : 'password'}
                            value={
                              draft.webdav.password === CLOUD_SYNC_SECRET_UNCHANGED
                                ? ''
                                : draft.webdav.password || ''
                            }
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                webdav: {
                                  ...p.webdav,
                                  password:
                                    e.target.value ||
                                    (p.webdav.hasPassword ? CLOUD_SYNC_SECRET_UNCHANGED : ''),
                                },
                              }))
                            }
                            placeholder={
                              draft.webdav.hasPassword ? '已保存（留空保持不变）' : '输入 WebDAV 密码'
                            }
                            className="nv-input w-full pr-8 text-[12px]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowWebDavPwd((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 opacity-65 hover:opacity-100 cursor-pointer"
                          >
                            {showWebDavPwd ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                        </div>
                      </div>

                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11.5px] font-medium">远程同步文件路径</label>
                        <input
                          type="text"
                          value={draft.webdav.remotePath}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              webdav: { ...p.webdav, remotePath: e.target.value },
                            }))
                          }
                          placeholder="SQLGod/sqlgod-sync.enc.json"
                          className="nv-input w-full nv-mono text-[12px]"
                        />
                      </div>
                    </div>

                    <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                      提示：使用坚果云时请勿填写登录密码，需在坚果云网页版「账户信息 → 安全选项 → 第三方应用管理」中生成专用应用密码。
                    </div>
                  </>
                )}

                {draft.provider === 'sftp' && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold">SSH / SFTP 云服务器参数</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((p) => ({
                              ...p,
                              sftp: {
                                ...p.sftp,
                                remotePath: '~/sqlgod-sync/sqlgod-sync.enc.json',
                              },
                            }))
                          }
                          className="nv-btn !h-6 text-[11px] whitespace-nowrap"
                        >
                          默认用户目录
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((p) => ({
                              ...p,
                              sftp: {
                                ...p.sftp,
                                remotePath: '/opt/sqlgod-sync/sqlgod-sync.enc.json',
                              },
                            }))
                          }
                          className="nv-btn !h-6 text-[11px] whitespace-nowrap"
                        >
                          /opt 目录
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11.5px] font-medium">服务器地址 (IP / 域名)</label>
                        <input
                          type="text"
                          data-testid="cloud-sync-sftp-host"
                          value={draft.sftp.host}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              sftp: { ...p.sftp, host: e.target.value },
                            }))
                          }
                          placeholder="例如：120.79.xx.xx 或 server.example.com"
                          className="nv-input w-full text-[12px]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">SSH 端口</label>
                        <input
                          type="number"
                          min={1}
                          max={65535}
                          data-testid="cloud-sync-sftp-port"
                          value={draft.sftp.port}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              sftp: { ...p.sftp, port: Number(e.target.value) || 22 },
                            }))
                          }
                          className="nv-input w-full nv-mono text-[12px]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">SSH 用户名</label>
                        <input
                          type="text"
                          data-testid="cloud-sync-sftp-username"
                          value={draft.sftp.username}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              sftp: { ...p.sftp, username: e.target.value },
                            }))
                          }
                          placeholder="root / ubuntu / ecs-user"
                          className="nv-input w-full text-[12px]"
                        />
                      </div>

                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11.5px] font-medium block">认证方式</label>
                        <div className="nv-segmented inline-flex">
                          <button
                            type="button"
                            data-testid="cloud-sync-sftp-auth-password"
                            onClick={() =>
                              updateDraft((p) => ({
                                ...p,
                                sftp: { ...p.sftp, authMethod: 'password' },
                              }))
                            }
                            className={`nv-segmented-btn ${
                              draft.sftp.authMethod === 'password' ? 'active' : ''
                            }`}
                          >
                            密码认证
                          </button>
                          <button
                            type="button"
                            data-testid="cloud-sync-sftp-auth-key"
                            onClick={() =>
                              updateDraft((p) => ({
                                ...p,
                                sftp: { ...p.sftp, authMethod: 'key' },
                              }))
                            }
                            className={`nv-segmented-btn ${
                              draft.sftp.authMethod === 'key' ? 'active' : ''
                            }`}
                          >
                            私钥文件
                          </button>
                        </div>
                      </div>

                      {draft.sftp.authMethod === 'password' ? (
                        <div className="sm:col-span-3 space-y-1">
                          <label className="text-[11.5px] font-medium">SSH 登录密码</label>
                          <div className="relative">
                            <input
                              type={showSftpPwd ? 'text' : 'password'}
                              value={
                                draft.sftp.password === CLOUD_SYNC_SECRET_UNCHANGED
                                  ? ''
                                  : draft.sftp.password || ''
                              }
                              onChange={(e) =>
                                updateDraft((p) => ({
                                  ...p,
                                  sftp: {
                                    ...p.sftp,
                                    password:
                                      e.target.value ||
                                      (p.sftp.hasPassword ? CLOUD_SYNC_SECRET_UNCHANGED : ''),
                                  },
                                }))
                              }
                              placeholder={
                                draft.sftp.hasPassword ? '已保存（留空保持不变）' : '输入 SSH 登录密码'
                              }
                              className="nv-input w-full pr-8 text-[12px]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowSftpPwd((v) => !v)}
                              className="absolute right-2 top-1/2 -translate-y-1/2 opacity-65 hover:opacity-100 cursor-pointer"
                            >
                              {showSftpPwd ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="sm:col-span-2 space-y-1">
                            <label className="text-[11.5px] font-medium">私钥文件路径</label>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={draft.sftp.privateKeyPath || ''}
                                onChange={(e) =>
                                  updateDraft((p) => ({
                                    ...p,
                                    sftp: { ...p.sftp, privateKeyPath: e.target.value },
                                  }))
                                }
                                placeholder="例如：C:\Users\你\.ssh\id_ed25519"
                                className="nv-input flex-1 nv-mono text-[12px]"
                              />
                              {typeof window !== 'undefined' &&
                                window.electronAPI?.openFileDialog && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const res = await window.electronAPI?.openFileDialog({
                                        title: '选择 SSH 私钥文件',
                                      });
                                      if (res?.filePath) {
                                        updateDraft((p) => ({
                                          ...p,
                                          sftp: { ...p.sftp, privateKeyPath: res.filePath },
                                        }));
                                      }
                                    }}
                                    className="nv-btn whitespace-nowrap shrink-0"
                                  >
                                    <FolderOpen size={12} /> 选择私钥...
                                  </button>
                                )}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11.5px] font-medium">私钥口令（可选）</label>
                            <div className="relative">
                              <input
                                type={showSftpPassphrase ? 'text' : 'password'}
                                value={
                                  draft.sftp.passphrase === CLOUD_SYNC_SECRET_UNCHANGED
                                    ? ''
                                    : draft.sftp.passphrase || ''
                                }
                                onChange={(e) =>
                                  updateDraft((p) => ({
                                    ...p,
                                    sftp: {
                                      ...p.sftp,
                                      passphrase:
                                        e.target.value ||
                                        (p.sftp.hasPassphrase ? CLOUD_SYNC_SECRET_UNCHANGED : ''),
                                    },
                                  }))
                                }
                                placeholder={
                                  draft.sftp.hasPassphrase ? '已保存（留空保持不变）' : '无口令可留空'
                                }
                                className="nv-input w-full pr-8 text-[12px]"
                              />
                              <button
                                type="button"
                                onClick={() => setShowSftpPassphrase((v) => !v)}
                                className="absolute right-2 top-1/2 -translate-y-1/2 opacity-65 hover:opacity-100 cursor-pointer"
                              >
                                {showSftpPassphrase ? <EyeOff size={13} /> : <Eye size={13} />}
                              </button>
                            </div>
                          </div>
                        </>
                      )}

                      <div className="sm:col-span-3 space-y-1">
                        <label className="text-[11.5px] font-medium">远程密文文件路径</label>
                        <input
                          type="text"
                          value={draft.sftp.remotePath}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              sftp: { ...p.sftp, remotePath: e.target.value },
                            }))
                          }
                          placeholder="~/sqlgod-sync/sqlgod-sync.enc.json"
                          className="nv-input w-full nv-mono text-[12px]"
                        />
                      </div>
                    </div>

                    <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                      提示：云服务器无需安装任何额外网盘或对象存储服务，只需开通 SSH（默认 22 端口）；<code className="nv-mono">~/</code> 会自动展开为当前 SSH 用户主目录并自动创建缺失目录。
                    </div>
                  </>
                )}

                {draft.provider === 'git' && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold">Git 私有仓库参数</span>
                      <div className="nv-segmented">
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((p) => ({
                              ...p,
                              git: { ...p.git, platform: 'gitee' },
                            }))
                          }
                          className={`nv-segmented-btn ${draft.git.platform === 'gitee' ? 'active' : ''}`}
                        >
                          Gitee 码云（推荐）
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((p) => ({
                              ...p,
                              git: { ...p.git, platform: 'github' },
                            }))
                          }
                          className={`nv-segmented-btn ${draft.git.platform === 'github' ? 'active' : ''}`}
                        >
                          GitHub
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">用户名 / 组织名 (Owner)</label>
                        <input
                          type="text"
                          value={draft.git.owner}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              git: { ...p.git, owner: e.target.value },
                            }))
                          }
                          placeholder="例如：your-username"
                          className="nv-input w-full text-[12px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">私有仓库名 (Repo)</label>
                        <input
                          type="text"
                          value={draft.git.repo}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              git: { ...p.git, repo: e.target.value },
                            }))
                          }
                          placeholder="例如：sqlgod-sync-vault"
                          className="nv-input w-full text-[12px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">分支 (Branch)</label>
                        <input
                          type="text"
                          value={draft.git.branch}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              git: { ...p.git, branch: e.target.value },
                            }))
                          }
                          placeholder="main / master"
                          className="nv-input w-full text-[12px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">仓库内文件路径</label>
                        <input
                          type="text"
                          value={draft.git.filePath}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              git: { ...p.git, filePath: e.target.value },
                            }))
                          }
                          placeholder="sqlgod-sync.enc.json"
                          className="nv-input w-full nv-mono text-[12px]"
                        />
                      </div>
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11.5px] font-medium">
                          私人令牌 / Personal Access Token
                        </label>
                        <div className="relative">
                          <input
                            type={showGitToken ? 'text' : 'password'}
                            value={
                              draft.git.token === CLOUD_SYNC_SECRET_UNCHANGED
                                ? ''
                                : draft.git.token || ''
                            }
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                git: {
                                  ...p.git,
                                  token:
                                    e.target.value ||
                                    (p.git.hasToken ? CLOUD_SYNC_SECRET_UNCHANGED : ''),
                                },
                              }))
                            }
                            placeholder={
                              draft.git.hasToken
                                ? '已保存（留空保持不变）'
                                : '需要具有 projects / repo 读写权限的令牌'
                            }
                            className="nv-input w-full pr-8 text-[12px]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowGitToken((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 opacity-65 hover:opacity-100 cursor-pointer"
                          >
                            {showGitToken ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                      建议新建一个仅自己可见的<strong>私有仓库</strong>；所有同步内容在本地加密后再提交到仓库。
                    </div>
                  </>
                )}

                {draft.provider === 's3' && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold">S3 兼容对象存储参数</span>
                      <div className="flex flex-wrap items-center gap-1">
                        {[
                          {
                            label: '阿里云 OSS',
                            endpoint: 'https://oss-cn-hangzhou.aliyuncs.com',
                            region: 'cn-hangzhou',
                            pathStyle: false,
                          },
                          {
                            label: '腾讯云 COS',
                            endpoint: 'https://cos.ap-guangzhou.myqcloud.com',
                            region: 'ap-guangzhou',
                            pathStyle: false,
                          },
                          {
                            label: 'Cloudflare R2',
                            endpoint: 'https://<accountid>.r2.cloudflarestorage.com',
                            region: 'auto',
                            pathStyle: true,
                          },
                          {
                            label: 'MinIO',
                            endpoint: 'http://127.0.0.1:9000',
                            region: 'us-east-1',
                            pathStyle: true,
                          },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() =>
                              updateDraft((p) => ({
                                ...p,
                                s3: {
                                  ...p.s3,
                                  endpoint: preset.endpoint,
                                  region: preset.region,
                                  forcePathStyle: preset.pathStyle,
                                },
                              }))
                            }
                            className="nv-btn !h-6 text-[11px] whitespace-nowrap"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11.5px] font-medium">Endpoint 地址</label>
                        <input
                          type="text"
                          value={draft.s3.endpoint}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              s3: { ...p.s3, endpoint: e.target.value },
                            }))
                          }
                          placeholder="例如：https://oss-cn-hangzhou.aliyuncs.com"
                          className="nv-input w-full text-[12px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">Bucket 名称</label>
                        <input
                          type="text"
                          value={draft.s3.bucket}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              s3: { ...p.s3, bucket: e.target.value },
                            }))
                          }
                          placeholder="例如：my-sqlgod-sync"
                          className="nv-input w-full text-[12px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">Region 区域</label>
                        <input
                          type="text"
                          value={draft.s3.region}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              s3: { ...p.s3, region: e.target.value },
                            }))
                          }
                          placeholder="us-east-1 / cn-hangzhou / auto"
                          className="nv-input w-full text-[12px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">AccessKey ID</label>
                        <input
                          type="text"
                          value={draft.s3.accessKeyId}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              s3: { ...p.s3, accessKeyId: e.target.value },
                            }))
                          }
                          className="nv-input w-full nv-mono text-[12px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">SecretAccessKey</label>
                        <div className="relative">
                          <input
                            type={showS3Secret ? 'text' : 'password'}
                            value={
                              draft.s3.secretAccessKey === CLOUD_SYNC_SECRET_UNCHANGED
                                ? ''
                                : draft.s3.secretAccessKey || ''
                            }
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                s3: {
                                  ...p.s3,
                                  secretAccessKey:
                                    e.target.value ||
                                    (p.s3.hasSecretAccessKey ? CLOUD_SYNC_SECRET_UNCHANGED : ''),
                                },
                              }))
                            }
                            placeholder={
                              draft.s3.hasSecretAccessKey ? '已保存（留空保持不变）' : '输入 SecretKey'
                            }
                            className="nv-input w-full pr-8 text-[12px]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowS3Secret((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 opacity-65 hover:opacity-100 cursor-pointer"
                          >
                            {showS3Secret ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">对象 Key 路径</label>
                        <input
                          type="text"
                          value={draft.s3.objectKey}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              s3: { ...p.s3, objectKey: e.target.value },
                            }))
                          }
                          placeholder="sqlgod/sqlgod-sync.enc.json"
                          className="nv-input w-full nv-mono text-[12px]"
                        />
                      </div>
                      <div className="flex items-end pb-1">
                        <label className="flex items-center gap-2 text-[11.5px] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(draft.s3.forcePathStyle)}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                s3: { ...p.s3, forcePathStyle: e.target.checked },
                              }))
                            }
                            className="accent-[var(--nv-accent)] w-3.5 h-3.5"
                          />
                          <span>强制 Path-Style 路径风格（MinIO / R2 常用）</span>
                        </label>
                      </div>
                    </div>
                  </>
                )}

                {draft.provider === 'folder' && (
                  <>
                    <div className="text-[12px] font-semibold">同步盘文件夹参数</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11.5px] font-medium">本地同步目录路径</label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            data-testid="cloud-sync-folder-path"
                            value={draft.folder.dirPath}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                folder: { ...p.folder, dirPath: e.target.value },
                              }))
                            }
                            placeholder="例如：C:\Users\你\OneDrive\SQLGodSync"
                            className="nv-input flex-1 text-[12px]"
                          />
                          {typeof window !== 'undefined' &&
                            window.electronAPI?.openDirectoryDialog && (
                              <button
                                type="button"
                                onClick={() => void handlePickDirectory()}
                                className="nv-btn whitespace-nowrap shrink-0"
                              >
                                <FolderOpen size={12} /> 选择文件夹...
                              </button>
                            )}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11.5px] font-medium">快照文件名</label>
                        <input
                          type="text"
                          value={draft.folder.fileName}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              folder: { ...p.folder, fileName: e.target.value },
                            }))
                          }
                          placeholder="sqlgod-sync.enc.json"
                          className="nv-input w-full nv-mono text-[12px]"
                        />
                      </div>
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                      将目录指向公司与家里都会自动同步的 OneDrive、iCloud Drive、百度网盘同步盘或局域网共享目录即可。
                    </div>
                  </>
                )}
              </div>

              {/* E2EE Passphrase Section */}
              <div
                className="p-3.5 rounded-[10px] border space-y-2"
                style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                    <KeyRound size={13} style={{ color: 'var(--nv-accent)' }} />
                    <span>2. 端到端加密同步密码（两台电脑必须一致）</span>
                  </div>
                  {draft.hasSyncPassphrase && (
                    <span
                      className="text-[11px] flex items-center gap-1"
                      style={{ color: 'var(--nv-green)' }}
                    >
                      <CheckCircle2 size={11} /> 已设置
                    </span>
                  )}
                </div>

                <div className="relative">
                  <input
                    type={showPassphrase ? 'text' : 'password'}
                    data-testid="cloud-sync-passphrase-input"
                    value={
                      draft.syncPassphrase === CLOUD_SYNC_SECRET_UNCHANGED
                        ? ''
                        : draft.syncPassphrase || ''
                    }
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        syncPassphrase:
                          e.target.value ||
                          (p.hasSyncPassphrase ? CLOUD_SYNC_SECRET_UNCHANGED : ''),
                      }))
                    }
                    placeholder={
                      draft.hasSyncPassphrase
                        ? '已设置同步密码（留空保持不变，输入新值可修改）'
                        : '请输入一个强密码，用于加密/解密云端配置快照'
                    }
                    className="nv-input w-full pr-8 text-[12px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassphrase((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 opacity-65 hover:opacity-100 cursor-pointer"
                  >
                    {showPassphrase ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>

                <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                  安全说明：数据先在本地使用此密码通过 <code className="nv-mono">scrypt + AES-256-GCM</code> 加密后再上传，云服务商无法查看您的主机地址、SQL 或密码；请妥善保管同步密码，遗忘后无法找回。
                </div>
              </div>

              {/* Test Connection Result Banner */}
              {testResult && (
                <div
                  data-testid="cloud-sync-test-result"
                  className="p-3 rounded-[10px] border text-[12px] flex items-start gap-2"
                  style={{
                    background: testResult.ok
                      ? 'color-mix(in srgb, var(--nv-green) 10%, var(--nv-bg-panel))'
                      : 'color-mix(in srgb, var(--nv-red) 10%, var(--nv-bg-panel))',
                    borderColor: testResult.ok
                      ? 'color-mix(in srgb, var(--nv-green) 35%, transparent)'
                      : 'color-mix(in srgb, var(--nv-red) 35%, transparent)',
                  }}
                >
                  {testResult.ok ? (
                    <CheckCircle2
                      size={15}
                      className="shrink-0 mt-0.5"
                      style={{ color: 'var(--nv-green)' }}
                    />
                  ) : (
                    <AlertCircle
                      size={15}
                      className="shrink-0 mt-0.5"
                      style={{ color: 'var(--nv-red)' }}
                    />
                  )}
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-medium">
                      {testResult.ok
                        ? `${testResult.message || '连接测试成功'}（${testResult.latencyMs} ms）`
                        : testResult.error || '连接测试失败'}
                    </div>
                    {testResult.ok && testResult.remoteMeta && (
                      <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                        最近上传设备：{testResult.remoteMeta.deviceName || '未知'} · 时间：
                        {formatDateTime(testResult.remoteMeta.updatedAt)} · 连接数：
                        {testResult.remoteMeta.counts?.connections ?? 0}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'scopes' && (
            <>
              <div
                className="p-3.5 rounded-[10px] border space-y-2.5"
                style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
              >
                <div className="text-[12px] font-semibold">同步安全与自动触发策略</div>

                <label className="flex items-start gap-2 text-[12px] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={draft.includeSecrets}
                    onChange={(e) =>
                      updateDraft((p) => ({ ...p, includeSecrets: e.target.checked }))
                    }
                    className="accent-[var(--nv-accent)] w-3.5 h-3.5 mt-0.5"
                  />
                  <div>
                    <div className="font-medium">同步数据库密码、API Key 与 SSH 口令</div>
                    <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                      关闭后仅同步主机/端口/用户名，两台电脑各自保留本地数据库密码；开启后将用您的同步密码端到端加密后共享。
                    </div>
                  </div>
                </label>

                <label className="flex items-center gap-2 text-[12px] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={draft.autoSyncOnStartup}
                    onChange={(e) =>
                      updateDraft((p) => ({ ...p, autoSyncOnStartup: e.target.checked }))
                    }
                    className="accent-[var(--nv-accent)] w-3.5 h-3.5"
                  />
                  <span>启动 SQLGod 后自动执行一次双向云同步</span>
                </label>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-[12px]">定时后台自动同步频率</span>
                  <select
                    value={draft.autoSyncIntervalMinutes}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        autoSyncIntervalMinutes: Number(e.target.value),
                      }))
                    }
                    className="nv-select text-[12px]"
                  >
                    <option value={0}>关闭定时同步（仅手动/启动同步）</option>
                    <option value={5}>每 5 分钟自动同步</option>
                    <option value={15}>每 15 分钟自动同步</option>
                    <option value={30}>每 30 分钟自动同步</option>
                    <option value={60}>每 60 分钟自动同步</option>
                  </select>
                </div>
              </div>

              <div
                className="p-3.5 rounded-[10px] border space-y-2.5"
                style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold">选择需要同步的数据范围</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleAllScopes(false)}
                      className="nv-btn !h-6 text-[11px]"
                    >
                      全选
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleAllScopes(true)}
                      className="nv-btn !h-6 text-[11px]"
                    >
                      仅核心配置
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {CLOUD_SYNC_SCOPE_META.map((item) => (
                    <label
                      key={item.key}
                      className="p-2.5 rounded-[8px] border flex items-start gap-2 cursor-pointer select-none"
                      style={{
                        background: draft.scopes[item.key]
                          ? 'color-mix(in srgb, var(--nv-accent) 6%, var(--nv-bg))'
                          : 'var(--nv-bg)',
                        borderColor: 'var(--nv-border-light)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={draft.scopes[item.key]}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            scopes: { ...p.scopes, [item.key]: e.target.checked },
                          }))
                        }
                        className="accent-[var(--nv-accent)] w-3.5 h-3.5 mt-0.5 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium">{item.label}</div>
                        <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                          {item.description}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>

                <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                  注：大体积数据库备份文件、自动化执行日志与本机加密私钥 <code className="nv-mono">secret.key</code> 仅保留在当前电脑；内置 SQLite 示例库路径会在另一台电脑自动重映射，自定义本地 SQLite 路径请自行确保对应路径可用。
                </div>
              </div>
            </>
          )}

          {tab === 'backups' && (
            <div
              className="p-3.5 rounded-[10px] border space-y-3"
              style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[12px] font-semibold">本机同步前自动备份（保留最近 5 份）</div>
                  <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                    每次从云端拉取或双向合并且修改本机文件前，都会先生成一份本地快照，方便随时回滚。
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void loadBackupsList()}
                  disabled={loadingBackups}
                  className="nv-btn !h-7 whitespace-nowrap shrink-0"
                >
                  <RefreshCw size={12} className={loadingBackups ? 'animate-spin' : ''} /> 刷新
                </button>
              </div>

              {loadingBackups ? (
                <div className="py-8 text-center text-[12px]" style={{ color: 'var(--nv-text-muted)' }}>
                  正在加载恢复点列表...
                </div>
              ) : backups.length === 0 ? (
                <div className="py-8 text-center space-y-1">
                  <CloudOff size={24} className="mx-auto opacity-45" />
                  <div className="text-[12px]" style={{ color: 'var(--nv-text-muted)' }}>
                    暂无本地恢复点（当云端更新写入本机时会自动生成）
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {backups.map((b) => (
                    <div
                      key={b.fileName}
                      className="px-3 py-2 rounded-[8px] border flex items-center justify-between gap-3"
                      style={{
                        background: 'var(--nv-bg)',
                        borderColor: 'var(--nv-border-light)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="nv-mono text-[11.5px] font-medium truncate">
                          {b.fileName}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                          {formatDateTime(b.createdAt)} · {formatBytes(b.sizeBytes)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={restoringFile === b.fileName || cloudSyncing}
                        onClick={() => void handleRestoreBackup(b.fileName)}
                        className="nv-btn !h-7 whitespace-nowrap shrink-0"
                      >
                        {restoringFile === b.fileName ? '恢复中...' : '恢复此备份'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-4 py-2.5 border-t flex items-center justify-between gap-2 shrink-0"
          style={{
            background: 'var(--nv-bg-toolbar)',
            borderColor: 'var(--nv-border)',
          }}
        >
          <div>
            {cloudSyncConfigured && (
              <button
                type="button"
                onClick={() => void handleReset()}
                className="nv-btn whitespace-nowrap shrink-0"
                style={{ color: 'var(--nv-red)' }}
              >
                <Trash2 size={12} /> 断开并清除配置
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {tab === 'config' && (
              <button
                type="button"
                data-testid="cloud-sync-test-btn"
                disabled={testing || saving}
                onClick={() => void handleTest()}
                className="nv-btn whitespace-nowrap shrink-0"
              >
                <RefreshCw size={12} className={testing ? 'animate-spin' : ''} />
                <span>{testing ? '测试中...' : '测试连接'}</span>
              </button>
            )}
            {tab !== 'backups' && (
              <button
                type="button"
                data-testid="cloud-sync-save-btn"
                disabled={saving || testing}
                onClick={() => void handleSave()}
                className="nv-btn nv-btn-primary whitespace-nowrap shrink-0"
              >
                <span>{saving ? '保存中...' : tab === 'scopes' ? '保存策略' : '保存配置'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="nv-btn whitespace-nowrap shrink-0"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
