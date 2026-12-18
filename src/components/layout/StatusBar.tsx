import React from 'react';
import { Lock, Minus, Plus } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { getConnectionColorStyles } from '../../../shared/connectionColors';
import { useAppStore } from '../../store/useAppStore';
import { getModifierLabel } from '../../utils/platform';

export const StatusBar: React.FC = React.memo(() => {
  const {
    theme,
    connections,
    openIds,
    selection,
    statusMessage,
    tabs,
    activeTabId,
    uiZoom,
    zoomIn,
    zoomOut,
    resetZoom,
  } = useAppStore(
    useShallow((s) => ({
      theme: s.theme,
      connections: s.connections,
      openIds: s.openIds,
      selection: s.selection,
      statusMessage: s.statusMessage,
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      uiZoom: s.uiZoom,
      zoomIn: s.zoomIn,
      zoomOut: s.zoomOut,
      resetZoom: s.resetZoom,
    }))
  );

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const connId = activeTab?.connectionId || selection?.connectionId;
  const conn = connections.find((c) => c.id === connId);
  const isOpen = conn ? openIds.includes(conn.id) : false;
  const connColor = getConnectionColorStyles(conn?.color, theme);
  const mod = getModifierLabel();

  return (
    <footer
      style={{
        background: connColor
          ? `linear-gradient(${connColor.barBg}, ${connColor.barBg}), var(--nv-bg-statusbar)`
          : 'var(--nv-bg-statusbar)',
        borderTop: connColor ? `2px solid ${connColor.hex}` : '1px solid var(--nv-border)',
        color: 'var(--nv-text-secondary)',
      }}
      className="h-[26px] px-3 flex items-center justify-between gap-2 text-[11px] shrink-0 select-none"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="flex items-center gap-1.5 shrink-0 font-medium">
          <span
            className="w-2 h-2 rounded-full"
            style={{
              background: isOpen ? 'var(--nv-green)' : 'var(--nv-text-muted)',
            }}
          />
          {connColor && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ background: connColor.hex }}
            />
          )}
          <span>{conn ? `${conn.name} (${conn.engine.toUpperCase()})` : '未选择连接'}</span>
        </span>
        {conn?.readOnly && (
          <span
            className="inline-flex items-center gap-0.5 px-1.5 rounded text-[10px] font-semibold shrink-0"
            style={{
              background: 'rgba(217, 119, 6, 0.14)',
              color: 'var(--nv-amber)',
              border: '1px solid var(--nv-amber)',
            }}
          >
            <Lock size={9} /> 只读保护
          </span>
        )}
        {(activeTab?.database || selection?.database) && (
          <span
            className="shrink-0 pl-2"
            style={{ borderLeft: '1px solid var(--nv-border)' }}
          >
            数据库: <strong>{activeTab?.database || selection?.database}</strong>
          </span>
        )}
        <span
          className="truncate opacity-85 pl-2"
          style={{ borderLeft: '1px solid var(--nv-border)' }}
        >
          {statusMessage}
        </span>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <span className="hidden lg:inline opacity-75">{mod}R: 运行 / 应用筛选</span>
        <span className="hidden lg:inline opacity-75">{mod}K: 快速搜索</span>
        <div
          className="inline-flex items-center rounded-[5px] h-[18px] px-0.5 gap-0.5"
          style={{
            background: 'var(--nv-bg-tab-inactive)',
            border: '0.5px solid var(--nv-border)',
          }}
        >
          <button
            type="button"
            data-testid="statusbar-zoom-out"
            onClick={zoomOut}
            disabled={uiZoom <= 0.75}
            title={`缩小界面 (${mod}-)`}
            className="w-4 h-4 rounded-[3px] flex items-center justify-center hover:bg-[var(--nv-bg-toolbar-hover)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <Minus size={10} />
          </button>
          <button
            type="button"
            data-testid="statusbar-zoom-reset"
            onClick={resetZoom}
            title={`重置界面缩放为 100% (${mod}0)`}
            className="px-1 h-4 rounded-[3px] nv-mono text-[10.5px] leading-none flex items-center justify-center hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer"
          >
            {Math.round(uiZoom * 100)}%
          </button>
          <button
            type="button"
            data-testid="statusbar-zoom-in"
            onClick={zoomIn}
            disabled={uiZoom >= 1.5}
            title={`放大界面 (${mod}=)`}
            className="w-4 h-4 rounded-[3px] flex items-center justify-center hover:bg-[var(--nv-bg-toolbar-hover)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <Plus size={10} />
          </button>
        </div>
      </div>
    </footer>
  );
});
