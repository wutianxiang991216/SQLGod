import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { formatBytes, openExternalUrl } from '../../utils/api';
import { hasOpenDialog } from '../../utils/dialog';

const FALLBACK_RELEASES_URL = 'https://github.com/wutianxiang991216/SQLGod/releases';

function formatPublishedDate(raw: string | null | undefined): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatCheckTime(raw: string | null | undefined): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRx = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRx.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="nv-mono px-1 py-0.5 rounded-[4px] text-[11px]"
          style={{
            background: 'var(--nv-bg-toolbar-hover)',
            border: '0.5px solid var(--nv-border-light)',
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = tokenRx.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

const ReleaseNotesView: React.FC<{ notes: string }> = ({ notes }) => {
  const lines = notes.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ text: string; nested: boolean }> = [];
  let keyIdx = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${keyIdx++}`} className="space-y-1 pl-4 my-1.5 list-disc">
        {listItems.map((item, idx) => (
          <li
            key={idx}
            className={item.nested ? 'ml-4 text-[11.5px] opacity-90' : 'text-[12px] leading-relaxed'}
          >
            {renderInlineMarkdown(item.text)}
          </li>
        ))}
      </ul>
    );
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      const content = headingMatch[2];
      blocks.push(
        <div
          key={`h-${keyIdx++}`}
          className={
            level === 1
              ? 'text-[13px] font-bold mt-2.5 mb-1'
              : level === 2
                ? 'text-[12.5px] font-semibold mt-2.5 mb-1'
                : 'text-[12px] font-semibold mt-2 mb-0.5'
          }
          style={{ color: 'var(--nv-text)' }}
        >
          {renderInlineMarkdown(content)}
        </div>
      );
      continue;
    }

    const bulletMatch = /^(\s*)[-*]\s+(.+)$/.exec(rawLine);
    if (bulletMatch) {
      listItems.push({
        nested: bulletMatch[1].length >= 2,
        text: bulletMatch[2].trim(),
      });
      continue;
    }

    flushList();
    blocks.push(
      <p key={`p-${keyIdx++}`} className="text-[12px] leading-relaxed my-1">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
  }

  flushList();

  if (blocks.length === 0) {
    return (
      <p className="text-[12px]" style={{ color: 'var(--nv-text-muted)' }}>
        暂无详细更新说明，可前往 GitHub Releases 查看。
      </p>
    );
  }

  return <div className="space-y-0.5">{blocks}</div>;
};

export const UpdateModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const {
    appVersion,
    updateInfo,
    updateChecking,
    updateError,
    autoCheckUpdates,
    nativeUpdaterCapability,
    nativeUpdateStatus,
    checkForUpdates,
    skipUpdateVersion,
    setAutoCheckUpdates,
    startNativeUpdateDownload,
    cancelNativeUpdateDownload,
    installNativeUpdate,
  } = useAppStore(
    useShallow((s) => ({
      appVersion: s.appVersion,
      updateInfo: s.updateInfo,
      updateChecking: s.updateChecking,
      updateError: s.updateError,
      autoCheckUpdates: s.autoCheckUpdates,
      nativeUpdaterCapability: s.nativeUpdaterCapability,
      nativeUpdateStatus: s.nativeUpdateStatus,
      checkForUpdates: s.checkForUpdates,
      skipUpdateVersion: s.skipUpdateVersion,
      setAutoCheckUpdates: s.setAutoCheckUpdates,
      startNativeUpdateDownload: s.startNativeUpdateDownload,
      cancelNativeUpdateDownload: s.cancelNativeUpdateDownload,
      installNativeUpdate: s.installNativeUpdate,
    }))
  );

  const [showAllAssets, setShowAllAssets] = useState(false);
  const [showCurrentNotes, setShowCurrentNotes] = useState(false);

  const currentVer = updateInfo?.currentVersion || appVersion || '1.4.1';
  const nativePhase = nativeUpdateStatus.phase;
  const isNativeActive =
    nativePhase === 'checking' || nativePhase === 'downloading' || nativePhase === 'downloaded';
  const isModalBusy =
    updateChecking || nativePhase === 'checking' || nativePhase === 'downloading';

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
  const nativeVer = nativeUpdateStatus.version || updateInfo?.latestVersion || '';
  const hasUpdate = Boolean(!updateChecking && !updateError && updateInfo?.hasUpdate);
  const isUpToDate = Boolean(!updateChecking && !updateError && updateInfo && !updateInfo.hasUpdate);
  const publishedDate = formatPublishedDate(updateInfo?.publishedAt);
  const checkedAtLabel = formatCheckTime(updateInfo?.checkedAt);
  const primaryDownloadUrl =
    updateInfo?.recommendedAsset?.downloadUrl || updateInfo?.releaseUrl || FALLBACK_RELEASES_URL;

  const fallbackDownloadNote = (() => {
    switch (nativeUpdaterCapability.reason) {
      case 'macos-unsigned':
        return 'macOS 未签名版不支持原地静默替换，请点击下载 .dmg 后手动拖入「应用程序」覆盖。';
      case 'portable':
        return '便携版不支持自动覆盖安装，请点击在浏览器下载新版替换。';
      case 'linux-package':
        return '当前 Linux 系统包（.deb/.rpm）请点击下载后覆盖安装。';
      default:
        return '点击下载后将在默认浏览器中打开对应安装包，安装覆盖不会丢失本地连接与配置。';
    }
  })();

  return (
    <div
      data-modal-busy={isModalBusy ? 'true' : undefined}
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isModalBusy) onClose();
      }}
    >
      <div
        data-testid="update-modal"
        className="nv-glass nv-sheet-in max-w-[560px] w-[92vw] max-h-[82vh] flex flex-col overflow-hidden rounded-[12px]"
        style={{ color: 'var(--nv-text)' }}
      >
        {/* Header */}
        <div
          className="px-4 py-3 border-b flex items-center justify-between shrink-0"
          style={{
            background: 'var(--nv-bg-toolbar)',
            borderColor: 'var(--nv-border)',
          }}
        >
          <span className="font-semibold text-[13.5px] flex items-center gap-2">
            <img
              src="./favicon.png"
              alt="SQLGod"
              className="w-[18px] h-[18px] rounded-[4px] object-contain"
            />
            <span>软件更新</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-6 h-6 rounded-[6px] flex items-center justify-center hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer"
            title="关闭 (Esc)"
          >
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {isNativeActive && (
            <div className="space-y-3">
              {nativePhase === 'checking' && (
                <div
                  className="p-4 rounded-[10px] border flex items-center gap-3"
                  style={{
                    background: 'var(--nv-bg-panel)',
                    borderColor: 'var(--nv-border)',
                  }}
                >
                  <Loader2 size={20} className="animate-spin shrink-0" style={{ color: 'var(--nv-accent)' }} />
                  <div>
                    <div className="text-[13px] font-semibold">正在获取更新清单与校验信息...</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--nv-text-muted)' }}>
                      准备从 GitHub 下载 SQLGod {nativeVer ? `v${nativeVer}` : '最新版本'}
                    </div>
                  </div>
                </div>
              )}

              {nativePhase === 'downloading' && (
                <div
                  data-testid="update-download-progress"
                  className="p-3.5 rounded-[10px] border space-y-2.5"
                  style={{
                    background: 'var(--nv-bg-panel)',
                    borderColor: 'color-mix(in srgb, var(--nv-accent) 36%, var(--nv-border))',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-semibold flex items-center gap-1.5">
                      <Loader2 size={14} className="animate-spin" style={{ color: 'var(--nv-accent)' }} />
                      <span>正在下载 SQLGod {nativeVer ? `v${nativeVer}` : ''}</span>
                    </div>
                    <span className="nv-mono text-[12px] font-semibold" style={{ color: 'var(--nv-accent)' }}>
                      {(nativeUpdateStatus.percent || 0).toFixed(1)}%
                    </span>
                  </div>

                  <div
                    className="w-full h-2 rounded-full overflow-hidden"
                    style={{ background: 'var(--nv-bg-toolbar-hover)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-150"
                      style={{
                        width: `${Math.max(0, Math.min(100, nativeUpdateStatus.percent || 0))}%`,
                        background: 'var(--nv-accent)',
                      }}
                    />
                  </div>

                  <div
                    className="flex items-center justify-between text-[11px] nv-mono"
                    style={{ color: 'var(--nv-text-muted)' }}
                  >
                    <span>
                      {nativeUpdateStatus.total && nativeUpdateStatus.total > 0
                        ? `${formatBytes(nativeUpdateStatus.transferred)} / ${formatBytes(nativeUpdateStatus.total)}`
                        : '正在连接下载节点...'}
                    </span>
                    <span>
                      {nativeUpdateStatus.bytesPerSecond && nativeUpdateStatus.bytesPerSecond > 0
                        ? `${formatBytes(nativeUpdateStatus.bytesPerSecond)}/s`
                        : ''}
                    </span>
                  </div>
                </div>
              )}

              {nativePhase === 'downloaded' && (
                <div
                  data-testid="update-downloaded-banner"
                  className="p-3.5 rounded-[10px] border space-y-1.5"
                  style={{
                    background: 'color-mix(in srgb, var(--nv-green) 12%, var(--nv-bg-panel))',
                    borderColor: 'color-mix(in srgb, var(--nv-green) 45%, transparent)',
                  }}
                >
                  <div className="text-[13.5px] font-semibold flex items-center gap-2">
                    <CheckCircle2 size={16} style={{ color: 'var(--nv-green)' }} />
                    <span>SQLGod {nativeVer ? `v${nativeVer}` : ''} 已下载完成并校验通过</span>
                  </div>
                  <div className="text-[12px] leading-relaxed" style={{ color: 'var(--nv-text-secondary)' }}>
                    点击下方「立即重启并更新」将自动关闭软件、静默安装新版本并重新启动（保留连接与字体设置）。
                  </div>
                </div>
              )}

              {updateInfo?.releaseNotes.trim() && (
                <div
                  className="p-3 rounded-[10px] border space-y-1.5"
                  style={{
                    background: 'var(--nv-bg-panel)',
                    borderColor: 'var(--nv-border)',
                  }}
                >
                  <div className="text-[11.5px] font-semibold" style={{ color: 'var(--nv-text-secondary)' }}>
                    更新内容说明
                  </div>
                  <div className="max-h-[200px] overflow-y-auto pr-1">
                    <ReleaseNotesView notes={updateInfo.releaseNotes} />
                  </div>
                </div>
              )}
            </div>
          )}

          {!isNativeActive && updateChecking && (
            <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-center">
              <Loader2 size={24} className="animate-spin" style={{ color: 'var(--nv-accent)' }} />
              <div className="text-[13px] font-medium">正在检查 GitHub 最新版本...</div>
              <div className="text-[11.5px]" style={{ color: 'var(--nv-text-muted)' }}>
                当前本地版本：v{currentVer}
              </div>
            </div>
          )}

          {!isNativeActive && !updateChecking && updateError && (
            <div
              className="p-3.5 rounded-[10px] border space-y-3"
              style={{
                background: 'var(--nv-bg-panel)',
                borderColor: 'var(--nv-border)',
              }}
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle
                  size={18}
                  className="shrink-0 mt-0.5"
                  style={{ color: 'var(--nv-amber)' }}
                />
                <div className="space-y-1 min-w-0">
                  <div className="text-[13px] font-semibold">检查更新失败</div>
                  <div className="text-[12px] leading-relaxed" style={{ color: 'var(--nv-text-secondary)' }}>
                    {updateError}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    void checkForUpdates({ manual: true, force: true, openModal: true });
                  }}
                  className="nv-btn nv-btn-primary"
                >
                  <RefreshCw size={12} /> 重试检查
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void openExternalUrl(FALLBACK_RELEASES_URL);
                  }}
                  className="nv-btn"
                >
                  <ExternalLink size={12} /> 前往 GitHub Releases
                </button>
              </div>
            </div>
          )}

          {!isNativeActive && hasUpdate && updateInfo && (
            <>
              <div
                className="p-3.5 rounded-[10px] border flex flex-wrap items-center justify-between gap-2"
                style={{
                  background: 'var(--nv-accent-soft)',
                  borderColor: 'color-mix(in srgb, var(--nv-accent) 32%, transparent)',
                }}
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
                    style={{
                      background: 'var(--nv-accent)',
                      color: '#ffffff',
                    }}
                  >
                    <Sparkles size={16} />
                  </div>
                  <div>
                    <div className="text-[13.5px] font-semibold">
                      发现新版本 v{updateInfo.latestVersion}
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--nv-text-secondary)' }}>
                      当前版本 v{updateInfo.currentVersion}
                      {publishedDate ? ` · 发布于 ${publishedDate}` : ''}
                    </div>
                  </div>
                </div>
              </div>

              {/* Release notes */}
              <div
                className="p-3 rounded-[10px] border space-y-1.5"
                style={{
                  background: 'var(--nv-bg-panel)',
                  borderColor: 'var(--nv-border)',
                }}
              >
                <div className="text-[11.5px] font-semibold" style={{ color: 'var(--nv-text-secondary)' }}>
                  更新内容说明
                </div>
                <div className="max-h-[260px] overflow-y-auto pr-1">
                  {updateInfo.releaseNotes.trim() ? (
                    <ReleaseNotesView notes={updateInfo.releaseNotes} />
                  ) : (
                    <p className="text-[12px]" style={{ color: 'var(--nv-text-muted)' }}>
                      暂无详细更新说明，可前往 GitHub Releases 查看。
                    </p>
                  )}
                </div>
              </div>

              {/* Native download fallback error or Plan A notice */}
              {nativeUpdaterCapability.supported && nativePhase === 'error' ? (
                <div
                  className="p-3 rounded-[10px] border space-y-2"
                  style={{
                    background: 'var(--nv-bg-panel)',
                    borderColor: 'color-mix(in srgb, var(--nv-amber) 45%, var(--nv-border))',
                  }}
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle size={15} className="shrink-0 mt-0.5" style={{ color: 'var(--nv-amber)' }} />
                    <div className="text-[12px] leading-relaxed" style={{ color: 'var(--nv-text-secondary)' }}>
                      {nativeUpdateStatus.message || '软件内下载更新失败，请重试或改用浏览器下载。'}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void startNativeUpdateDownload();
                      }}
                      className="nv-btn"
                    >
                      <RefreshCw size={12} /> 重试应用内下载
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void openExternalUrl(primaryDownloadUrl);
                      }}
                      className="nv-btn nv-btn-primary"
                    >
                      <ExternalLink size={12} /> 改用浏览器下载
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-[11.5px] leading-relaxed" style={{ color: 'var(--nv-text-muted)' }}>
                  {nativeUpdaterCapability.supported
                    ? '将在软件内自动下载并校验安装包，下载完成后点击「立即重启并更新」即可静默安装并重启（不会丢失本地连接与配置）。'
                    : fallbackDownloadNote}
                </div>
              )}

              {/* Recommended asset download card */}
              {updateInfo.recommendedAsset && (
                <button
                  type="button"
                  data-testid="update-download-primary"
                  onClick={() => {
                    void openExternalUrl(updateInfo.recommendedAsset!.downloadUrl);
                  }}
                  className="w-full p-3 rounded-[10px] border flex items-center justify-between gap-3 text-left cursor-pointer hover:brightness-95 transition-all"
                  style={{
                    background: 'var(--nv-bg-panel)',
                    borderColor: 'color-mix(in srgb, var(--nv-accent) 40%, var(--nv-border))',
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold flex items-center gap-1.5">
                      <Download size={13} style={{ color: 'var(--nv-accent)' }} />
                      <span>推荐下载：{updateInfo.recommendedAsset.label}</span>
                    </div>
                    <div className="nv-mono text-[11px] truncate mt-0.5" style={{ color: 'var(--nv-text-muted)' }}>
                      {updateInfo.recommendedAsset.name}
                    </div>
                  </div>
                  <span
                    className="nv-mono text-[11px] px-2 py-1 rounded-[6px] shrink-0 font-medium"
                    style={{
                      background: 'var(--nv-bg-toolbar-hover)',
                      color: 'var(--nv-text-secondary)',
                    }}
                  >
                    {formatBytes(updateInfo.recommendedAsset.size)}
                  </span>
                </button>
              )}

              {/* All assets collapsible */}
              <div
                className="rounded-[10px] border overflow-hidden"
                style={{
                  background: 'var(--nv-bg-panel)',
                  borderColor: 'var(--nv-border)',
                }}
              >
                <div className="px-3 py-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="update-toggle-all-assets"
                    onClick={() => setShowAllAssets((v) => !v)}
                    className="flex items-center gap-1.5 text-[11.5px] font-medium cursor-pointer"
                    style={{ color: 'var(--nv-text-secondary)' }}
                  >
                    {showAllAssets ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <span>查看全部平台安装包 ({updateInfo.assets.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void openExternalUrl(updateInfo.releaseUrl);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] cursor-pointer hover:underline"
                    style={{ color: 'var(--nv-accent)' }}
                  >
                    <span>打开 Release 页面</span>
                    <ExternalLink size={11} />
                  </button>
                </div>

                {showAllAssets && (
                  <div
                    className="border-t divide-y max-h-[180px] overflow-y-auto"
                    style={{ borderColor: 'var(--nv-border-light)' }}
                  >
                    {updateInfo.assets.length === 0 ? (
                      <div className="px-3 py-2.5 text-[11.5px]" style={{ color: 'var(--nv-text-muted)' }}>
                        该版本暂未上传安装包附件，请点击「打开 Release 页面」查看。
                      </div>
                    ) : (
                      updateInfo.assets.map((asset) => (
                        <button
                          key={asset.name}
                          type="button"
                          onClick={() => {
                            void openExternalUrl(asset.downloadUrl);
                          }}
                          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-colors"
                          style={{ borderColor: 'var(--nv-border-light)' }}
                        >
                          <div className="min-w-0">
                            <div className="text-[12px] font-medium truncate">
                              {asset.label}
                              {asset.recommended ? '（推荐）' : ''}
                            </div>
                            <div className="nv-mono text-[10.5px] truncate" style={{ color: 'var(--nv-text-muted)' }}>
                              {asset.name}
                            </div>
                          </div>
                          <span className="nv-mono text-[11px] shrink-0" style={{ color: 'var(--nv-text-secondary)' }}>
                            {formatBytes(asset.size)}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {!isNativeActive && isUpToDate && updateInfo && (
            <div className="space-y-3">
              <div
                className="p-4 rounded-[10px] border flex flex-col items-center text-center gap-2"
                style={{
                  background: 'var(--nv-bg-panel)',
                  borderColor: 'var(--nv-border)',
                }}
              >
                <CheckCircle2 size={28} style={{ color: 'var(--nv-green)' }} />
                <div className="text-[13.5px] font-semibold">当前已是最新版本</div>
                <div className="text-[12px]" style={{ color: 'var(--nv-text-secondary)' }}>
                  SQLGod v{updateInfo.currentVersion}
                  {checkedAtLabel ? ` · 上次检查：${checkedAtLabel}` : ''}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void openExternalUrl(updateInfo.releaseUrl || FALLBACK_RELEASES_URL);
                  }}
                  className="nv-btn mt-1"
                >
                  <ExternalLink size={12} /> 查看 GitHub Releases
                </button>
              </div>

              {updateInfo.releaseNotes.trim() && (
                <div
                  className="rounded-[10px] border overflow-hidden"
                  style={{
                    background: 'var(--nv-bg-panel)',
                    borderColor: 'var(--nv-border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setShowCurrentNotes((v) => !v)}
                    className="w-full px-3 py-2 flex items-center gap-1.5 text-[11.5px] font-medium cursor-pointer"
                    style={{ color: 'var(--nv-text-secondary)' }}
                  >
                    {showCurrentNotes ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <span>查看当前版本更新说明</span>
                  </button>
                  {showCurrentNotes && (
                    <div
                      className="px-3 pb-3 pt-1.5 border-t max-h-[200px] overflow-y-auto"
                      style={{ borderColor: 'var(--nv-border-light)' }}
                    >
                      <ReleaseNotesView notes={updateInfo.releaseNotes} />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-4 py-2.5 border-t flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{
            background: 'var(--nv-bg-toolbar)',
            borderColor: 'var(--nv-border)',
          }}
        >
          <label className="inline-flex items-center gap-1.5 text-[11.5px] cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="update-auto-check-toggle"
              checked={autoCheckUpdates}
              onChange={(e) => setAutoCheckUpdates(e.target.checked)}
              className="accent-[var(--nv-accent)] cursor-pointer"
            />
            <span style={{ color: 'var(--nv-text-secondary)' }}>启动时自动检查更新</span>
          </label>

          <div className="flex items-center gap-2">
            {nativePhase === 'downloaded' ? (
              <>
                <button type="button" onClick={onClose} className="nv-btn">
                  稍后重启
                </button>
                <button
                  type="button"
                  data-testid="update-install-restart-btn"
                  onClick={() => {
                    void installNativeUpdate();
                  }}
                  className="nv-btn nv-btn-primary"
                >
                  <RefreshCw size={12} /> 立即重启并更新
                </button>
              </>
            ) : nativePhase === 'downloading' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void cancelNativeUpdateDownload();
                  }}
                  className="nv-btn"
                >
                  取消下载
                </button>
                <button type="button" onClick={onClose} className="nv-btn nv-btn-primary">
                  后台下载
                </button>
              </>
            ) : nativePhase === 'checking' ? (
              <button
                type="button"
                onClick={() => {
                  void cancelNativeUpdateDownload();
                }}
                className="nv-btn"
              >
                取消
              </button>
            ) : hasUpdate && updateInfo ? (
              <>
                <button
                  type="button"
                  data-testid="update-skip-btn"
                  onClick={() => skipUpdateVersion(updateInfo.latestVersion)}
                  className="nv-btn"
                >
                  忽略此版本
                </button>
                <button
                  type="button"
                  data-testid="update-later-btn"
                  onClick={onClose}
                  className="nv-btn"
                >
                  稍后提醒
                </button>
                {nativeUpdaterCapability.supported && nativePhase !== 'error' ? (
                  <button
                    type="button"
                    data-testid="update-native-download-btn"
                    onClick={() => {
                      void startNativeUpdateDownload();
                    }}
                    className="nv-btn nv-btn-primary"
                  >
                    <Download size={12} /> 软件内下载更新
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      void openExternalUrl(primaryDownloadUrl);
                    }}
                    className="nv-btn nv-btn-primary"
                  >
                    <Download size={12} />{' '}
                    {nativeUpdaterCapability.supported && nativePhase === 'error'
                      ? '改用浏览器下载'
                      : '立即下载'}
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="update-recheck-btn"
                  disabled={updateChecking}
                  onClick={() => {
                    void checkForUpdates({ manual: true, force: true, openModal: true });
                  }}
                  className="nv-btn disabled:opacity-50"
                >
                  <RefreshCw size={12} className={updateChecking ? 'animate-spin' : ''} /> 重新检查
                </button>
                <button
                  type="button"
                  data-testid="update-close-btn"
                  onClick={onClose}
                  className="nv-btn nv-btn-primary"
                >
                  完成
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
