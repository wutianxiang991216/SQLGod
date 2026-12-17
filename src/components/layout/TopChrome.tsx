import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  Download,
  FileCode2,
  FileSpreadsheet,
  GitCompare,
  Layers,
  Lock,
  Minus,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  Sun,
  Table2,
  Terminal,
  Upload,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { getConnectionColorStyles } from '../../../shared/connectionColors';
import { DOMESTIC_ENGINES, STANDARD_ENGINES } from '../../../shared/engines';
import { useAppStore } from '../../store/useAppStore';
import { getModifierLabel, isMacElectron, isMacPlatform } from '../../utils/platform';
import { ENGINE_META, EngineIcon } from '../common/EngineIcon';

export const TopChrome: React.FC = () => {
  const {
    theme,
    toggleTheme,
    showSidebar,
    toggleSidebar,
    showInfoPane,
    toggleInfoPane,
    uiZoom,
    zoomIn,
    zoomOut,
    resetZoom,
    connections,
    selection,
    tabs,
    activeTabId,
    setActiveTab,
    setModal,
    openQueryTab,
    openTableDesignTab,
    openDataSyncTab,
    openStructureSyncTab,
    openErModelTab,
    openQueryBuilderTab,
    openDataTransferTab,
    openDataGenTab,
    openChartsTab,
    openMonitorTab,
    openBackupTab,
    openAutomationTab,
    openUserManagerTab,
    closeTab,
    closeAllClosableTabs,
    notify,
    appVersion,
    updateInfo,
    nativeUpdateStatus,
    skippedUpdateVersion,
    checkForUpdates,
  } = useAppStore();

  const [connDropdownOpen, setConnDropdownOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const connMenuRef = useRef<HTMLDivElement>(null);
  const toolbarScrollRef = useRef<HTMLDivElement>(null);

  const updateToolbarScroll = useCallback(() => {
    const el = toolbarScrollRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    updateToolbarScroll();
    const el = toolbarScrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateToolbarScroll);
    ro.observe(el);
    window.addEventListener('resize', updateToolbarScroll);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateToolbarScroll);
    };
  }, [updateToolbarScroll]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
      if (connMenuRef.current && !connMenuRef.current.contains(e.target as Node)) {
        setConnDropdownOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeConnId = activeTab?.connectionId || selection?.connectionId;
  const activeDb = activeTab?.database || selection?.database;
  const activeConn = connections.find((c) => c.id === activeConnId);
  const activeConnColor = getConnectionColorStyles(activeConn?.color, theme);
  const isElectron = Boolean(window.electronAPI?.isElectron);
  const isMac = isMacPlatform();
  const macElectron = isMacElectron();
  const mod = getModifierLabel();
  const newQueryShortcut = isMac ? '⌃Q' : 'Ctrl+Q';

  const ensureConnDb = (): { connId: string; db: string } | null => {
    if (!activeConnId) {
      notify('info', '未选择连接', '请先新建或选择一个数据库连接。');
      return null;
    }
    if (!activeDb) {
      notify('info', '未选择数据库', '请先在左侧连接树中展开并选择一个数据库。');
      return null;
    }
    return { connId: activeConnId, db: activeDb };
  };

  const navMenus: {
    id: string;
    label: string;
    items: { label: string; shortcut?: string; action: () => void }[];
  }[] = [
    {
      id: 'file',
      label: '文件',
      items: [
        {
          label: '新建连接...',
          shortcut: `${mod}N`,
          action: () => setModal({ type: 'connection' }),
        },
        {
          label: '新建查询',
          shortcut: newQueryShortcut,
          action: () => openQueryTab(),
        },
        {
          label: '新建数据库...',
          action: () => {
            const ctx = ensureConnDb();
            if (ctx) setModal({ type: 'new_database', connectionId: ctx.connId });
          },
        },
        {
          label: '运行 SQL 文件...',
          action: () => {
            const ctx = ensureConnDb();
            if (ctx) setModal({ type: 'execute_sql', connectionId: ctx.connId, database: ctx.db });
          },
        },
        {
          label: '关闭标签页',
          shortcut: `${mod}W`,
          action: () => closeTab(activeTabId),
        },
      ],
    },
    {
      id: 'view',
      label: '查看',
      items: [
        {
          label: '对象工作区',
          action: () => setActiveTab('objects'),
        },
        {
          label: showSidebar ? '隐藏左侧边栏' : '显示左侧边栏',
          shortcut: `${mod}B`,
          action: toggleSidebar,
        },
        {
          label: showInfoPane ? '隐藏信息窗格' : '显示信息窗格',
          action: toggleInfoPane,
        },
        {
          label: `放大界面 (${Math.round(uiZoom * 100)}%)`,
          shortcut: `${mod}=`,
          action: zoomIn,
        },
        {
          label: '缩小界面',
          shortcut: `${mod}-`,
          action: zoomOut,
        },
        {
          label: '重置界面缩放 (100%)',
          shortcut: `${mod}0`,
          action: resetZoom,
        },
        {
          label: '外观与字体设置...',
          shortcut: `${mod},`,
          action: () => setModal({ type: 'preferences' }),
        },
        {
          label: theme === 'light' ? '切换到深色主题' : '切换到浅色主题',
          action: toggleTheme,
        },
      ],
    },
    {
      id: 'tools',
      label: '工具',
      items: [
        {
          label: '数据同步...',
          action: () => openDataSyncTab(),
        },
        {
          label: '结构同步...',
          action: () => openStructureSyncTab(),
        },
        {
          label: '导入向导...',
          action: () => {
            const ctx = ensureConnDb();
            if (ctx)
              setModal({
                type: 'import',
                connectionId: ctx.connId,
                database: ctx.db,
                tableName: selection?.name,
              });
          },
        },
        {
          label: '导出向导...',
          action: () => {
            const ctx = ensureConnDb();
            if (ctx)
              setModal({
                type: 'export',
                connectionId: ctx.connId,
                database: ctx.db,
                tableName: selection?.name,
              });
          },
        },
        {
          label: '转储 SQL 文件...',
          action: () => {
            const ctx = ensureConnDb();
            if (ctx) setModal({ type: 'dump_sql', connectionId: ctx.connId, database: ctx.db });
          },
        },
        {
          label: '生成数据字典报告...',
          action: () => {
            const ctx = ensureConnDb();
            if (ctx) setModal({ type: 'data_dictionary', connectionId: ctx.connId, database: ctx.db });
          },
        },
        {
          label: '选项 / 字体偏好设置...',
          shortcut: `${mod},`,
          action: () => setModal({ type: 'preferences' }),
        },
      ],
    },
    {
      id: 'premium',
      label: '高级功能',
      items: [
        { label: 'ER 模型设计器', action: () => openErModelTab() },
        { label: '可视化查询生成器', action: () => openQueryBuilderTab() },
        { label: '跨库数据传输', action: () => openDataTransferTab() },
        { label: '智能测试数据生成', action: () => openDataGenTab() },
        { label: 'BI 图表与仪表板', action: () => openChartsTab() },
        { label: '服务器实时监控', action: () => openMonitorTab() },
        { label: '备份与还原管理', action: () => openBackupTab() },
        { label: '自动化批处理作业', action: () => openAutomationTab() },
        { label: '用户与权限管理', action: () => openUserManagerTab() },
      ],
    },
    {
      id: 'window',
      label: '窗口',
      items: [
        { label: `快速搜索 (${mod}K)`, action: () => setModal({ type: 'quick_search' }) },
        { label: '关闭所有标签页', action: closeAllClosableTabs },
      ],
    },
    {
      id: 'help',
      label: '帮助',
      items: [
        {
          label: '检查更新...',
          action: () => {
            void checkForUpdates({ manual: true, force: true, openModal: true });
          },
        },
        {
          label: appVersion ? `关于 SQLGod (v${appVersion})` : '关于 SQLGod',
          action: () =>
            notify('info', 'SQLGod', `当前版本：v${appVersion || '1.3.0'} · 多引擎数据库管理工具`),
        },
        {
          label: '快捷键说明',
          action: () =>
            notify(
              'info',
              '快捷键说明',
              `${mod}R: 运行查询 / 应用筛选 | ${mod}K: 快速搜索 | ${mod}N: 新建连接 | ${newQueryShortcut}: 新建查询`
            ),
        },
      ],
    },
  ];

  const ToolbarBtn: React.FC<{
    icon: React.ReactNode;
    label: string;
    onClick: () => void;
    active?: boolean;
    title?: string;
    testId?: string;
  }> = ({ icon, label, onClick, active, title, testId }) => (
    <button
      data-testid={testId}
      title={title || label}
      onClick={onClick}
      className="flex flex-col items-center justify-center gap-1 px-2.5 h-[46px] rounded-[8px] transition-all cursor-pointer shrink-0"
      style={{
        background: active ? 'var(--nv-accent-soft)' : 'transparent',
        boxShadow: active ? 'inset 0 0 0 1px color-mix(in srgb, var(--nv-accent) 28%, transparent)' : 'none',
        color: active ? 'var(--nv-accent)' : 'var(--nv-text)',
      }}
      onMouseEnter={(e) => {
        if (!active) e.currentTarget.style.background = 'var(--nv-bg-toolbar-hover)';
      }}
      onMouseLeave={(e) => {
        if (!active) e.currentTarget.style.background = 'transparent';
      }}
    >
      <span className="flex items-center justify-center">{icon}</span>
      <span className="text-[10.5px] font-medium leading-tight whitespace-nowrap">{label}</span>
    </button>
  );

  return (
    <header
      style={{
        background: 'var(--nv-bg-chrome)',
        borderBottom: '1px solid var(--nv-border)',
      }}
      className="relative z-30 shrink-0 select-none"
    >
      {/* Row 1: macOS Unified Menu Bar */}
      <div
        style={{
          background: 'var(--nv-bg-menubar)',
          borderBottom: '1px solid var(--nv-border-light)',
          paddingLeft: macElectron ? `${Math.ceil(78 / Math.max(0.75, uiZoom))}px` : undefined,
        }}
        className="nv-drag-region h-8 flex items-center justify-between px-3"
      >
        <div ref={menuRef} className="nv-no-drag flex items-center gap-0.5">
          <div className="flex items-center gap-2 pr-2.5 mr-1">
            <img
              src="./favicon.png"
              alt="SQLGod"
              className="w-[18px] h-[18px] rounded-[4px] object-contain shrink-0"
            />
            <span className="font-semibold text-[12.5px] tracking-tight">SQLGod</span>
          </div>

          {navMenus.map((m) => (
            <div key={m.id} className="relative">
              <button
                onClick={() => setOpenMenu(openMenu === m.id ? null : m.id)}
                className="px-2.5 py-0.5 rounded-[6px] text-[12px] font-medium cursor-pointer hover:bg-[var(--nv-bg-toolbar-hover)] transition-colors"
                style={{
                  background: openMenu === m.id ? 'var(--nv-bg-toolbar-hover)' : 'transparent',
                }}
              >
                {m.label}
              </button>
              {openMenu === m.id && (
                <div className="nv-glass absolute left-0 top-full mt-1 z-50 min-w-[216px] rounded-[10px] p-1">
                  {m.items.map((item) => (
                    <button
                      key={item.label}
                      onClick={() => {
                        setOpenMenu(null);
                        item.action();
                      }}
                      className="nv-menu-item"
                      style={{ color: 'var(--nv-text)' }}
                    >
                      <span>{item.label}</span>
                      {item.shortcut && (
                        <span className="text-[10.5px] opacity-65">{item.shortcut}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div
          className="text-[11px] truncate px-3 py-0.5 rounded-full pointer-events-none flex items-center gap-1.5"
          style={{
            background: activeConnColor
              ? activeConnColor.barBg
              : activeConn
                ? 'var(--nv-bg-toolbar-hover)'
                : 'transparent',
            border: activeConnColor
              ? `1px solid ${activeConnColor.barBorder}`
              : '1px solid transparent',
            color: activeConnColor ? activeConnColor.rowText : 'var(--nv-text-secondary)',
          }}
        >
          {activeConnColor && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ background: activeConnColor.hex }}
            />
          )}
          <span className="truncate font-medium">
            {activeConn ? `${activeConn.name}${activeDb ? ` — ${activeDb}` : ''}` : 'SQLGod'}
          </span>
          {activeConn?.readOnly && (
            <span
              className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-semibold shrink-0"
              style={{
                background: 'rgba(255, 149, 0, 0.16)',
                color: 'var(--nv-amber)',
                border: '1px solid var(--nv-amber)',
              }}
            >
              <Lock size={9} /> 只读
            </span>
          )}
        </div>

        <div className="nv-no-drag flex items-center gap-1.5">
          {(nativeUpdateStatus.phase === 'downloaded' ||
            nativeUpdateStatus.phase === 'downloading' ||
            nativeUpdateStatus.phase === 'checking' ||
            (updateInfo?.hasUpdate && updateInfo.latestVersion !== skippedUpdateVersion)) && (
            <button
              data-testid="update-available-badge"
              onClick={() => setModal({ type: 'update' })}
              title={
                nativeUpdateStatus.phase === 'downloaded'
                  ? '新版本已下载完成，点击立即重启并更新'
                  : nativeUpdateStatus.phase === 'downloading'
                    ? '正在后台下载更新包，点击查看进度'
                    : `发现新版本 v${updateInfo?.latestVersion || ''}，点击查看更新说明`
              }
              className="flex items-center gap-1 px-2.5 h-6 rounded-full text-[11px] font-medium cursor-pointer transition-all hover:brightness-95"
              style={
                nativeUpdateStatus.phase === 'downloaded'
                  ? {
                      background: 'color-mix(in srgb, var(--nv-green) 16%, transparent)',
                      color: 'var(--nv-green)',
                      border: '1px solid color-mix(in srgb, var(--nv-green) 42%, transparent)',
                    }
                  : {
                      background: 'var(--nv-accent-soft)',
                      color: 'var(--nv-accent)',
                      border: '1px solid color-mix(in srgb, var(--nv-accent) 30%, transparent)',
                    }
              }
            >
              <Download size={12} />
              <span>
                {nativeUpdateStatus.phase === 'downloaded'
                  ? `重启更新 v${nativeUpdateStatus.version || updateInfo?.latestVersion || ''}`
                  : nativeUpdateStatus.phase === 'downloading'
                    ? `下载中 ${Math.round(nativeUpdateStatus.percent || 0)}%`
                    : nativeUpdateStatus.phase === 'checking'
                      ? '准备更新...'
                      : `新版本 v${updateInfo?.latestVersion || ''}`}
              </span>
            </button>
          )}

          <button
            data-testid="open-preferences-btn"
            onClick={() => setModal({ type: 'preferences' })}
            title={`外观与字体偏好设置 (${mod},)`}
            className="flex items-center gap-1 px-2.5 h-6 rounded-full text-[11px] font-medium hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-colors"
            style={{
              background: 'var(--nv-bg-toolbar-hover)',
              color: 'var(--nv-text-secondary)',
            }}
          >
            <Settings size={12} />
            <span>设置</span>
          </button>

          <button
            data-testid="theme-toggle-btn"
            onClick={toggleTheme}
            title={theme === 'light' ? '切换为深色外观' : '切换为浅色外观'}
            className="flex items-center gap-1 px-2.5 h-6 rounded-full text-[11px] font-medium hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-colors"
            style={{
              background: 'var(--nv-bg-toolbar-hover)',
              color: 'var(--nv-text-secondary)',
            }}
          >
            {theme === 'light' ? <Moon size={12} /> : <Sun size={12} />}
            <span>{theme === 'light' ? '深色' : '浅色'}</span>
          </button>

          {isElectron && !macElectron && (
            <div className="flex items-center ml-1">
              <button
                onClick={() => window.electronAPI?.minimizeWindow()}
                className="w-7 h-6 rounded-[5px] flex items-center justify-center hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-colors"
                title="最小化"
              >
                <Minus size={12} />
              </button>
              <button
                onClick={() => window.electronAPI?.toggleMaximizeWindow()}
                className="w-7 h-6 rounded-[5px] flex items-center justify-center hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-colors"
                title="最大化"
              >
                <Square size={10} />
              </button>
              <button
                onClick={() => window.electronAPI?.closeWindow()}
                className="w-7 h-6 rounded-[5px] flex items-center justify-center hover:bg-[#ff3b30] hover:text-white cursor-pointer transition-colors"
                title="关闭"
              >
                <X size={13} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: macOS Unified Toolbar */}
      <div
        style={{ background: 'var(--nv-bg-toolbar)' }}
        className="h-[58px] flex items-center justify-between px-3 gap-2 overflow-visible"
      >
        {/* Fixed Left: Connection Dropdown */}
        <div ref={connMenuRef} className="relative shrink-0">
          <button
            data-testid="toolbar-connection-btn"
            onClick={() => setConnDropdownOpen((v) => !v)}
            className="flex flex-col items-center justify-center gap-1 px-2.5 h-[46px] rounded-[8px] hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-0.5">
              <Database size={18} style={{ color: 'var(--nv-accent)' }} strokeWidth={1.75} />
              <ChevronDown size={11} className="opacity-70" />
            </div>
            <span className="text-[10.5px] font-medium leading-tight whitespace-nowrap">连接</span>
          </button>

          {connDropdownOpen && (
            <div className="nv-glass absolute left-0 top-full mt-1 z-50 w-[236px] max-h-[70vh] overflow-y-auto rounded-[10px] p-1">
              <div
                className="px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
                style={{ color: 'var(--nv-text-muted)' }}
              >
                常用数据库
              </div>
              {STANDARD_ENGINES.map((eng) => (
                <button
                  key={eng}
                  onClick={() => {
                    setConnDropdownOpen(false);
                    setModal({ type: 'connection', defaultEngine: eng });
                  }}
                  className="nv-menu-item"
                  style={{ color: 'var(--nv-text)' }}
                >
                  <span className="flex items-center gap-2.5">
                    <EngineIcon engine={eng} size={16} />
                    <span>{ENGINE_META[eng].label}</span>
                  </span>
                </button>
              ))}
              <div
                className="my-1 mx-2"
                style={{ borderTop: '1px solid var(--nv-border-light)' }}
              />
              <div
                className="px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
                style={{ color: 'var(--nv-text-muted)' }}
              >
                国产数据库
              </div>
              {DOMESTIC_ENGINES.map((eng) => (
                <button
                  key={eng}
                  onClick={() => {
                    setConnDropdownOpen(false);
                    setModal({ type: 'connection', defaultEngine: eng });
                  }}
                  className="nv-menu-item"
                  style={{ color: 'var(--nv-text)' }}
                >
                  <span className="flex items-center gap-2.5">
                    <EngineIcon engine={eng} size={16} />
                    <span>{ENGINE_META[eng].label}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Middle Scrollable Action Strip (with adaptive scroll chevrons) */}
        <div className="flex-1 min-w-0 flex items-center gap-0.5 h-full">
          {canScrollLeft && (
            <button
              type="button"
              data-testid="toolbar-scroll-left"
              onClick={() => toolbarScrollRef.current?.scrollBy({ left: -200, behavior: 'smooth' })}
              title="向左滚动工具栏"
              className="w-5 h-8 rounded-[5px] flex items-center justify-center shrink-0 hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-colors"
              style={{ color: 'var(--nv-text-secondary)' }}
            >
              <ChevronLeft size={13} />
            </button>
          )}
          <div
            ref={toolbarScrollRef}
            onScroll={updateToolbarScroll}
            onWheel={(e) => {
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.currentTarget.scrollLeft += e.deltaY;
              }
            }}
            className="nv-no-scrollbar flex-1 min-w-0 flex items-center gap-0.5 overflow-x-auto overflow-y-hidden h-full py-1"
          >

          <ToolbarBtn
            testId="toolbar-new-query-btn"
            icon={<Terminal size={17} style={{ color: '#0ea5e9' }} />}
            label="新建查询"
            onClick={() => openQueryTab()}
          />

          <ToolbarBtn
            testId="toolbar-query-builder-btn"
            icon={<Workflow size={17} style={{ color: '#0284c7' }} />}
            label="查询构建"
            active={activeTab?.type === 'query_builder'}
            onClick={() => openQueryBuilderTab()}
          />

          <ToolbarBtn
            testId="toolbar-new-table-btn"
            icon={<Table2 size={17} style={{ color: '#10b981' }} />}
            label="新建表"
            onClick={() => {
              const ctx = ensureConnDb();
              if (ctx) openTableDesignTab(ctx.connId, ctx.db);
            }}
          />

          <ToolbarBtn
            testId="toolbar-er-model-btn"
            icon={<Network size={17} style={{ color: '#14b8a6' }} />}
            label="模型(ER)"
            active={activeTab?.type === 'er_model'}
            onClick={() => openErModelTab()}
          />

          <ToolbarBtn
            testId="toolbar-charts-btn"
            icon={<BarChart3 size={17} style={{ color: '#f97316' }} />}
            label="图表(BI)"
            active={activeTab?.type === 'charts'}
            onClick={() => openChartsTab()}
          />

          <div
            className="h-7 mx-1"
            style={{ borderLeft: '1px solid var(--nv-border)' }}
          />

          <ToolbarBtn
            testId="toolbar-data-sync-btn"
            icon={<ArrowLeftRight size={17} style={{ color: '#f59e0b' }} />}
            label="数据同步"
            active={activeTab?.type === 'data_sync'}
            onClick={() => openDataSyncTab()}
          />

          <ToolbarBtn
            testId="toolbar-structure-sync-btn"
            icon={<GitCompare size={17} style={{ color: '#8b5cf6' }} />}
            label="结构同步"
            active={activeTab?.type === 'structure_sync'}
            onClick={() => openStructureSyncTab()}
          />

          <ToolbarBtn
            testId="toolbar-data-transfer-btn"
            icon={<Send size={17} style={{ color: '#3b82f6' }} />}
            label="数据传输"
            active={activeTab?.type === 'data_transfer'}
            onClick={() => openDataTransferTab()}
          />

          <ToolbarBtn
            testId="toolbar-data-gen-btn"
            icon={<Sparkles size={17} style={{ color: '#ec4899' }} />}
            label="数据生成"
            active={activeTab?.type === 'data_gen'}
            onClick={() => openDataGenTab()}
          />

          <div
            className="h-7 mx-1"
            style={{ borderLeft: '1px solid var(--nv-border)' }}
          />

          <ToolbarBtn
            testId="toolbar-backup-btn"
            icon={<Archive size={17} style={{ color: '#059669' }} />}
            label="备份"
            active={activeTab?.type === 'backup'}
            onClick={() => openBackupTab()}
          />

          <ToolbarBtn
            testId="toolbar-automation-btn"
            icon={<Clock size={17} style={{ color: '#6366f1' }} />}
            label="自动运行"
            active={activeTab?.type === 'automation'}
            onClick={() => openAutomationTab()}
          />

          <ToolbarBtn
            testId="toolbar-monitor-btn"
            icon={<Activity size={17} style={{ color: '#ef4444' }} />}
            label="监控"
            active={activeTab?.type === 'monitor'}
            onClick={() => openMonitorTab()}
          />

          <ToolbarBtn
            testId="toolbar-users-btn"
            icon={<Users size={17} style={{ color: '#0d9488' }} />}
            label="用户"
            active={activeTab?.type === 'users'}
            onClick={() => openUserManagerTab()}
          />

          <ToolbarBtn
            testId="toolbar-dictionary-btn"
            icon={<BookOpen size={17} style={{ color: '#eab308' }} />}
            label="数据字典"
            onClick={() => {
              const ctx = ensureConnDb();
              if (ctx) setModal({ type: 'data_dictionary', connectionId: ctx.connId, database: ctx.db });
            }}
          />

          <ToolbarBtn
            icon={<Upload size={17} style={{ color: '#059669' }} />}
            label="导入"
            onClick={() => {
              const ctx = ensureConnDb();
              if (ctx) {
                setModal({
                  type: 'import',
                  connectionId: ctx.connId,
                  database: ctx.db,
                  tableName: activeTab?.tableName || selection?.name,
                });
              }
            }}
          />

          <ToolbarBtn
            icon={<Download size={17} style={{ color: '#2563eb' }} />}
            label="导出"
            onClick={() => {
              const ctx = ensureConnDb();
              if (ctx) {
                setModal({
                  type: 'export',
                  connectionId: ctx.connId,
                  database: ctx.db,
                  tableName: activeTab?.tableName || selection?.name,
                });
              }
            }}
          />

          <ToolbarBtn
            icon={<FileCode2 size={17} style={{ color: '#d97706' }} />}
            label="转储 SQL"
            onClick={() => {
              const ctx = ensureConnDb();
              if (ctx) {
                setModal({ type: 'dump_sql', connectionId: ctx.connId, database: ctx.db });
              }
            }}
          />

          <ToolbarBtn
            icon={<FileSpreadsheet size={17} style={{ color: '#ec4899' }} />}
            label="运行 SQL"
            onClick={() => {
              const ctx = ensureConnDb();
              if (ctx) {
                setModal({ type: 'execute_sql', connectionId: ctx.connId, database: ctx.db });
              }
            }}
          />
          </div>
          {canScrollRight && (
            <button
              type="button"
              data-testid="toolbar-scroll-right"
              onClick={() => toolbarScrollRef.current?.scrollBy({ left: 200, behavior: 'smooth' })}
              title="向右滚动工具栏"
              className="w-5 h-8 rounded-[5px] flex items-center justify-center shrink-0 hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-colors"
              style={{ color: 'var(--nv-text-secondary)' }}
            >
              <ChevronRight size={13} />
            </button>
          )}
        </div>

        {/* Fixed Right: Spotlight Search + Sidebar + Objects + Info Pane */}
        <div
          className="flex items-center gap-1 shrink-0 pl-2"
          style={{ borderLeft: '1px solid var(--nv-border-light)' }}
        >
          <button
            data-testid="toolbar-quick-search-btn"
            onClick={() => setModal({ type: 'quick_search' })}
            className="flex items-center gap-1.5 px-2.5 h-7 rounded-[7px] text-[11.5px] cursor-pointer hover:border-[var(--nv-border-focus)] transition-colors"
            style={{
              background: 'var(--nv-bg-input)',
              border: '1px solid var(--nv-border)',
              color: 'var(--nv-text-muted)',
            }}
          >
            <Search size={12} />
            <span className="hidden xl:inline">快速搜索</span>
            <kbd
              className="text-[10px] px-1.5 py-0.2 rounded-[4px] nv-mono"
              style={{
                background: 'var(--nv-bg-tab-inactive)',
                border: '0.5px solid var(--nv-border-light)',
              }}
            >
              {`${mod}K`}
            </kbd>
          </button>

          <ToolbarBtn
            testId="toggle-sidebar-btn"
            icon={<PanelLeft size={16} />}
            label="侧栏"
            active={showSidebar}
            onClick={toggleSidebar}
          />

          <ToolbarBtn
            icon={<Layers size={16} />}
            label="对象"
            active={activeTabId === 'objects'}
            onClick={() => setActiveTab('objects')}
          />

          <ToolbarBtn
            testId="toggle-info-pane-btn"
            icon={<PanelRight size={16} />}
            label="信息"
            active={showInfoPane}
            onClick={toggleInfoPane}
          />
        </div>
      </div>
    </header>
  );
};
