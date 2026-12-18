import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  DatabaseBackup,
  DatabaseZap,
  GitCompareArrows,
  KeyRound,
  Layers,
  Network,
  Search,
  SlidersHorizontal,
  Sparkles,
  SquareTerminal,
  Table2,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  getConnectionColorStyles,
  resolveConnectionBadgeLabel,
} from '../../../shared/connectionColors';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { ContextMenu } from '../common/ContextMenu';

function getTabIcon(tab: WorkspaceTab) {
  const iconProps = { size: 13, strokeWidth: 1.65 };
  switch (tab.type) {
    case 'objects':
      return <Layers {...iconProps} />;
    case 'table_data':
      return <Table2 {...iconProps} />;
    case 'query':
      return <SquareTerminal {...iconProps} />;
    case 'table_design':
      return <SlidersHorizontal {...iconProps} />;
    case 'data_sync':
      return <ArrowLeftRight {...iconProps} />;
    case 'structure_sync':
      return <GitCompareArrows {...iconProps} />;
    case 'redis':
      return <KeyRound {...iconProps} />;
    case 'es_console':
      return <Search {...iconProps} />;
    case 'er_model':
      return <Network {...iconProps} />;
    case 'query_builder':
      return <Workflow {...iconProps} />;
    case 'data_transfer':
      return <DatabaseZap {...iconProps} />;
    case 'data_gen':
      return <Sparkles {...iconProps} />;
    case 'charts':
      return <BarChart3 {...iconProps} />;
    case 'monitor':
      return <Activity {...iconProps} />;
    case 'backup':
      return <DatabaseBackup {...iconProps} />;
    case 'automation':
      return <Clock {...iconProps} />;
    case 'users':
      return <Users {...iconProps} />;
  }
}

export const TabBar: React.FC = React.memo(() => {
  const {
    theme,
    connections,
    tabs,
    activeTabId,
    setActiveTab,
    requestCloseTab,
    closeOtherTabs,
    closeAllClosableTabs,
    openQueryTab,
  } = useAppStore(
    useShallow((s) => ({
      theme: s.theme,
      connections: s.connections,
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      setActiveTab: s.setActiveTab,
      requestCloseTab: s.requestCloseTab,
      closeOtherTabs: s.closeOtherTabs,
      closeAllClosableTabs: s.closeAllClosableTabs,
      openQueryTab: s.openQueryTab,
    }))
  );

  const [menu, setMenu] = useState<{ x: number; y: number; tabId: string } | null>(null);
  const [allTabsOpen, setAllTabsOpen] = useState(false);
  const [tabSearch, setTabSearch] = useState('');
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const allTabsRef = useRef<HTMLDivElement>(null);

  const updateScrollButtons = useCallback(() => {
    const el = scrollRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateScrollButtons);
    ro.observe(el);
    window.addEventListener('resize', updateScrollButtons);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateScrollButtons);
    };
  }, [tabs.length, updateScrollButtons]);

  useEffect(() => {
    const el = tabRefs.current[activeTabId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
      const timer = setTimeout(updateScrollButtons, 180);
      return () => clearTimeout(timer);
    }
  }, [activeTabId, tabs.length, updateScrollButtons]);

  useEffect(() => {
    if (!allTabsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (allTabsRef.current && !allTabsRef.current.contains(e.target as Node)) {
        setAllTabsOpen(false);
        setTabSearch('');
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAllTabsOpen(false);
        setTabSearch('');
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [allTabsOpen]);

  const scrollByAmount = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const closableCount = tabs.filter((t) => !t.pinned).length;
  const filteredAllTabs = tabs.filter((t) =>
    !tabSearch.trim() ? true : t.title.toLowerCase().includes(tabSearch.trim().toLowerCase())
  );

  return (
    <div
      data-testid="workspace-tabbar"
      style={{
        background: 'var(--nv-bg-tab-inactive)',
        borderBottom: '1px solid var(--nv-border)',
      }}
      className="h-[38px] flex items-center shrink-0 select-none relative"
    >
      {/* Left scroll chevron */}
      {canScrollLeft && (
        <button
          data-testid="tabbar-scroll-left-btn"
          type="button"
          title="向左滚动标签页"
          onClick={() => scrollByAmount(-220)}
          style={{
            background: 'var(--nv-bg-tab-inactive)',
            borderRight: '1px solid var(--nv-border-light)',
            color: 'var(--nv-text-secondary)',
          }}
          className="w-7 h-full shrink-0 flex items-center justify-center hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-colors"
        >
          <ChevronLeft size={14} />
        </button>
      )}

      {/* macOS Safari / Xcode floating pill tab strip */}
      <div
        ref={scrollRef}
        role="tablist"
        onScroll={updateScrollButtons}
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget) {
            openQueryTab();
          }
        }}
        onWheel={(e) => {
          if (scrollRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            scrollRef.current.scrollLeft += e.deltaY;
          }
        }}
        className="nv-no-scrollbar flex-1 min-w-0 flex items-center overflow-x-auto overflow-y-hidden px-2 py-1 gap-1.5 h-full"
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const tabConn =
            tab.type !== 'objects' && tab.connectionId
              ? connections.find((c) => c.id === tab.connectionId)
              : undefined;
          const cs = getConnectionColorStyles(tabConn?.color, theme);
          const badgeLabel = cs
            ? resolveConnectionBadgeLabel(tabConn?.color, tabConn?.colorLabel)
            : null;
          return (
            <div
              key={tab.id}
              ref={(node) => {
                tabRefs.current[tab.id] = node;
              }}
              role="tab"
              aria-selected={isActive}
              data-testid={`tab-${tab.type}`}
              title={tab.title}
              onClick={() => setActiveTab(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1 && !tab.pinned) {
                  void requestCloseTab(tab.id);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, tabId: tab.id });
              }}
              style={{
                background: isActive ? 'var(--nv-bg-tab-active)' : 'transparent',
                boxShadow: isActive ? 'var(--nv-shadow-tab)' : 'none',
                color: isActive ? 'var(--nv-text)' : 'var(--nv-text-secondary)',
              }}
              className={`group relative h-[28px] flex items-center gap-1.5 px-2 rounded-[7px] cursor-pointer text-[12px] max-w-[240px] shrink-0 transition-all ${
                isActive
                  ? 'font-medium'
                  : 'hover:bg-[var(--nv-bg-toolbar-hover)] hover:text-[var(--nv-text)]'
              }`}
            >
              {cs && (
                <span
                  data-testid={`tab-color-pillar-${tab.id}`}
                  aria-hidden="true"
                  className="rounded-full shrink-0"
                  style={{
                    width: badgeLabel ? '3px' : '3.5px',
                    height: badgeLabel ? '14px' : '15px',
                    background: cs.hex,
                    opacity: isActive || !badgeLabel ? 1 : 0.82,
                  }}
                />
              )}
              <span
                className={`shrink-0 flex items-center ${isActive ? 'opacity-85' : 'opacity-55'}`}
              >
                {getTabIcon(tab)}
              </span>
              <span className="truncate">{tab.title}</span>
              {cs && badgeLabel && (
                <span
                  data-testid={`tab-color-badge-${tab.id}`}
                  className="px-1.5 h-[17px] rounded-[4px] text-[10.5px] leading-none font-medium inline-flex items-center shrink-0"
                  style={{
                    background: cs.badgeBg,
                    border: `1px solid ${cs.badgeBorder}`,
                    color: cs.badgeText,
                    opacity: isActive ? 1 : 0.88,
                  }}
                >
                  {badgeLabel}
                </span>
              )}
              {tab.dirty && (
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ background: 'var(--nv-amber)' }}
                  title="有未保存的更改"
                />
              )}
              {!tab.pinned && (
                <button
                  type="button"
                  title="关闭标签页"
                  onClick={(e) => {
                    e.stopPropagation();
                    void requestCloseTab(tab.id);
                  }}
                  className={`ml-0.5 p-0.5 rounded-full hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-opacity shrink-0 ${
                    isActive ? 'opacity-70 hover:opacity-100' : 'opacity-0 group-hover:opacity-80 hover:!opacity-100'
                  }`}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Right scroll chevron */}
      {canScrollRight && (
        <button
          data-testid="tabbar-scroll-right-btn"
          type="button"
          title="向右滚动标签页"
          onClick={() => scrollByAmount(220)}
          style={{
            background: 'var(--nv-bg-tab-inactive)',
            borderLeft: '1px solid var(--nv-border-light)',
            color: 'var(--nv-text-secondary)',
          }}
          className="w-7 h-full shrink-0 flex items-center justify-center hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-colors"
        >
          <ChevronRight size={14} />
        </button>
      )}

      {/* Pinned All-Tabs Picker Dropdown (macOS Frosted Glass) */}
      <div
        ref={allTabsRef}
        className="relative shrink-0 h-full flex items-center px-1.5 z-20"
        style={{
          borderLeft: '1px solid var(--nv-border-light)',
        }}
      >
        <button
          data-testid="tabbar-all-tabs-btn"
          type="button"
          title={`查看全部已打开标签页 (${tabs.length})`}
          onClick={() => setAllTabsOpen((v) => !v)}
          className="h-[26px] px-2 rounded-[6px] flex items-center gap-1 hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer text-[11px] transition-colors"
          style={{
            background: allTabsOpen ? 'var(--nv-bg-toolbar-hover)' : 'transparent',
            color: 'var(--nv-text-secondary)',
          }}
        >
          <span className="nv-mono font-semibold">{tabs.length}</span>
          <ChevronDown size={12} />
        </button>

        {allTabsOpen && (
          <div
            data-testid="tabbar-all-tabs-menu"
            style={{ color: 'var(--nv-text)' }}
            className="nv-menu-glass nv-popover-in absolute right-1.5 top-full mt-1.5 w-64 max-h-80 rounded-[10px] flex flex-col overflow-hidden z-50"
          >
            {tabs.length > 5 && (
              <div className="p-2 border-b" style={{ borderColor: 'var(--nv-border-light)' }}>
                <div className="relative">
                  <Search
                    size={11}
                    className="absolute left-2.5 top-2 pointer-events-none"
                    style={{ color: 'var(--nv-text-muted)' }}
                  />
                  <input
                    autoFocus
                    value={tabSearch}
                    onChange={(e) => setTabSearch(e.target.value)}
                    placeholder="筛选已打开标签页..."
                    className="nv-input w-full !pl-7 !h-6 text-[11px]"
                  />
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-1 space-y-0.5">
              {filteredAllTabs.map((t) => {
                const isAct = t.id === activeTabId;
                const tabConn =
                  t.type !== 'objects' && t.connectionId
                    ? connections.find((c) => c.id === t.connectionId)
                    : undefined;
                const cs = getConnectionColorStyles(tabConn?.color, theme);
                const badgeLabel = cs
                  ? resolveConnectionBadgeLabel(tabConn?.color, tabConn?.colorLabel)
                  : null;
                return (
                  <div
                    key={t.id}
                    onClick={() => {
                      setActiveTab(t.id);
                      setAllTabsOpen(false);
                      setTabSearch('');
                    }}
                    style={{
                      background: isAct ? 'var(--nv-accent-soft)' : 'transparent',
                    }}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] text-[12px] cursor-pointer hover:bg-[var(--nv-bg-toolbar-hover)] transition-colors"
                  >
                    <span className="flex items-center gap-1.5 min-w-0 flex-1">
                      {cs && (
                        <span
                          aria-hidden="true"
                          className="w-[3px] h-[14px] rounded-full shrink-0"
                          style={{ background: cs.hex, opacity: 0.9 }}
                        />
                      )}
                      <span className="shrink-0 opacity-70">{getTabIcon(t)}</span>
                      <span className={`truncate ${isAct ? 'font-semibold' : ''}`}>
                        {t.title}
                      </span>
                      {cs && badgeLabel && (
                        <span
                          className="px-1.5 h-[16px] rounded-[4px] text-[10px] leading-none font-medium inline-flex items-center shrink-0"
                          style={{
                            background: cs.badgeBg,
                            border: `1px solid ${cs.badgeBorder}`,
                            color: cs.badgeText,
                          }}
                        >
                          {badgeLabel}
                        </span>
                      )}
                      {t.dirty && (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ background: 'var(--nv-amber)' }}
                        />
                      )}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {isAct && <Check size={12} style={{ color: 'var(--nv-accent)' }} />}
                      {!t.pinned && (
                        <button
                          type="button"
                          title="关闭"
                          onClick={(e) => {
                            e.stopPropagation();
                            void requestCloseTab(t.id);
                          }}
                          className="p-0.5 rounded-full opacity-55 hover:opacity-100 hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
                        >
                          <X size={11} />
                        </button>
                      )}
                    </span>
                  </div>
                );
              })}
              {filteredAllTabs.length === 0 && (
                <div className="py-4 text-center text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                  无匹配标签页
                </div>
              )}
            </div>

            <div
              className="p-1.5 border-t flex items-center justify-between gap-1.5 text-[11px]"
              style={{ borderColor: 'var(--nv-border-light)' }}
            >
              <button
                type="button"
                disabled={closableCount <= 1}
                onClick={() => {
                  closeOtherTabs(activeTabId);
                  setAllTabsOpen(false);
                }}
                className="nv-btn !h-6 text-[11px] flex-1"
              >
                关闭其他
              </button>
              <button
                type="button"
                disabled={closableCount === 0}
                onClick={() => {
                  closeAllClosableTabs();
                  setAllTabsOpen(false);
                }}
                className="nv-btn !h-6 text-[11px] flex-1"
              >
                关闭全部 ({closableCount})
              </button>
            </div>
          </div>
        )}
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            {
              id: 'close',
              label: '关闭',
              disabled: tabs.find((t) => t.id === menu.tabId)?.pinned,
              onClick: () => {
                void requestCloseTab(menu.tabId);
              },
            },
            {
              id: 'close-others',
              label: '关闭其他标签页',
              onClick: () => closeOtherTabs(menu.tabId),
            },
            {
              id: 'close-all',
              label: '关闭所有标签页',
              onClick: closeAllClosableTabs,
            },
          ]}
        />
      )}
    </div>
  );
});
