import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AlertDialog } from './components/common/AlertDialog';
import { ToastOverlay } from './components/common/ToastOverlay';
import { InfoPane } from './components/layout/InfoPane';
import { SidebarTree } from './components/layout/SidebarTree';
import { StatusBar } from './components/layout/StatusBar';
import { TabBar } from './components/layout/TabBar';
import { TopChrome } from './components/layout/TopChrome';
import { ObjectsView } from './components/workspace/ObjectsView';
import { useAppStore } from './store/useAppStore';
import { hasOpenDialog } from './utils/dialog';
import { isMacPlatform } from './utils/platform';
import { computeResponsivePanelWidths, getCssZoomFactor } from './utils/zoom';

const ConnectionModal = lazy(() =>
  import('./components/modals/ConnectionModal').then((m) => ({
    default: m.ConnectionModal,
  }))
);
const NewDatabaseModal = lazy(() =>
  import('./components/modals/QuickSearchModal').then((m) => ({
    default: m.NewDatabaseModal,
  }))
);
const QuickSearchModal = lazy(() =>
  import('./components/modals/QuickSearchModal').then((m) => ({
    default: m.QuickSearchModal,
  }))
);
const TableDataView = lazy(() =>
  import('./components/workspace/TableDataView').then((m) => ({
    default: m.TableDataView,
  }))
);

const ImportWizardModal = lazy(() =>
  import('./components/modals/ImportWizardModal').then((m) => ({
    default: m.ImportWizardModal,
  }))
);
const ExportWizardModal = lazy(() =>
  import('./components/modals/ExportWizardModal').then((m) => ({
    default: m.ExportWizardModal,
  }))
);
const DataDictionaryModal = lazy(() =>
  import('./components/modals/DataDictionaryModal').then((m) => ({
    default: m.DataDictionaryModal,
  }))
);
const SqlScriptModal = lazy(() =>
  import('./components/modals/SqlScriptModal').then((m) => ({
    default: m.SqlScriptModal,
  }))
);
const EntityCodeGenModal = lazy(() =>
  import('./components/modals/EntityCodeGenModal').then((m) => ({
    default: m.EntityCodeGenModal,
  }))
);
const PreferencesModal = lazy(() =>
  import('./components/modals/PreferencesModal').then((m) => ({
    default: m.PreferencesModal,
  }))
);
const UpdateModal = lazy(() =>
  import('./components/modals/UpdateModal').then((m) => ({
    default: m.UpdateModal,
  }))
);
const CloudSyncModal = lazy(() =>
  import('./components/modals/CloudSyncModal').then((m) => ({
    default: m.CloudSyncModal,
  }))
);

const QueryEditorView = lazy(() =>
  import('./components/workspace/QueryEditorView').then((m) => ({
    default: m.QueryEditorView,
  }))
);
const TableDesignerView = lazy(() =>
  import('./components/workspace/TableDesignerView').then((m) => ({
    default: m.TableDesignerView,
  }))
);
const DataSyncView = lazy(() =>
  import('./components/workspace/DataSyncView').then((m) => ({
    default: m.DataSyncView,
  }))
);
const StructureSyncView = lazy(() =>
  import('./components/workspace/StructureSyncView').then((m) => ({
    default: m.StructureSyncView,
  }))
);
const RedisBrowserView = lazy(() =>
  import('./components/workspace/RedisBrowserView').then((m) => ({
    default: m.RedisBrowserView,
  }))
);
const EsConsoleView = lazy(() =>
  import('./components/workspace/EsConsoleView').then((m) => ({
    default: m.EsConsoleView,
  }))
);
const ErModelerView = lazy(() =>
  import('./components/workspace/ErModelerView').then((m) => ({
    default: m.ErModelerView,
  }))
);
const QueryBuilderView = lazy(() =>
  import('./components/workspace/QueryBuilderView').then((m) => ({
    default: m.QueryBuilderView,
  }))
);
const DataTransferView = lazy(() =>
  import('./components/workspace/DataTransferView').then((m) => ({
    default: m.DataTransferView,
  }))
);
const DataGeneratorView = lazy(() =>
  import('./components/workspace/DataGeneratorView').then((m) => ({
    default: m.DataGeneratorView,
  }))
);
const ChartsView = lazy(() =>
  import('./components/workspace/ChartsView').then((m) => ({
    default: m.ChartsView,
  }))
);
const ServerMonitorView = lazy(() =>
  import('./components/workspace/ServerMonitorView').then((m) => ({
    default: m.ServerMonitorView,
  }))
);
const BackupManagerView = lazy(() =>
  import('./components/workspace/BackupManagerView').then((m) => ({
    default: m.BackupManagerView,
  }))
);
const AutomationView = lazy(() =>
  import('./components/workspace/AutomationView').then((m) => ({
    default: m.AutomationView,
  }))
);
const UserManagerView = lazy(() =>
  import('./components/workspace/UserManagerView').then((m) => ({
    default: m.UserManagerView,
  }))
);

const ModuleLoadingFallback: React.FC = () => (
  <div
    className="flex-1 flex items-center justify-center text-[12px]"
    style={{ color: 'var(--nv-text-muted)' }}
  >
    正在按需加载模块...
  </div>
);

export const App: React.FC = () => {
  const {
    loadConnections,
    tabs,
    activeTabId,
    modal,
    setModal,
    showSidebar,
    showInfoPane,
    sidebarWidth,
    setSidebarWidth,
    infoPaneWidth,
    setInfoPaneWidth,
    uiZoom,
    zoomIn,
    zoomOut,
    cloudSyncEnabled,
    cloudSyncConfigured,
    cloudSyncIntervalMinutes,
  } = useAppStore(
    useShallow((s) => ({
      loadConnections: s.loadConnections,
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      modal: s.modal,
      setModal: s.setModal,
      showSidebar: s.showSidebar,
      showInfoPane: s.showInfoPane,
      sidebarWidth: s.sidebarWidth,
      setSidebarWidth: s.setSidebarWidth,
      infoPaneWidth: s.infoPaneWidth,
      setInfoPaneWidth: s.setInfoPaneWidth,
      uiZoom: s.uiZoom,
      zoomIn: s.zoomIn,
      zoomOut: s.zoomOut,
      cloudSyncEnabled: Boolean(s.cloudSyncConfig?.enabled),
      cloudSyncConfigured: s.cloudSyncConfigured,
      cloudSyncIntervalMinutes: s.cloudSyncConfig?.autoSyncIntervalMinutes ?? 0,
    }))
  );

  const [resizingPane, setResizingPane] = useState<'sidebar' | 'infopane' | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window === 'undefined' ? 1440 : Math.round(window.innerWidth / getCssZoomFactor(uiZoom))
  );
  const autoCollapsedInfoRef = useRef(false);
  const autoCollapsedSidebarRef = useRef(false);
  const prevViewportWidthRef = useRef<number | null>(null);
  const prevShowInfoRef = useRef(showInfoPane);
  const prevShowSidebarRef = useRef(showSidebar);
  const lastWheelZoomAtRef = useRef(0);
  const resizeRafRef = useRef<number | null>(null);
  const resizeCleanupRef = useRef<((unmount?: boolean) => void) | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('nv-lite-effects', !isMacPlatform());
  }, []);

  useEffect(() => {
    return () => {
      resizeCleanupRef.current?.(true);
    };
  }, []);

  useEffect(() => {
    loadConnections().catch(() => {});
  }, [loadConnections]);

  useEffect(() => {
    let cancelled = false;
    let startupTimer: number | null = null;
    let cloudStartupTimer: number | null = null;

    void useAppStore.getState().loadAppInfo();
    void useAppStore
      .getState()
      .loadPreferences()
      .finally(() => {
        if (cancelled) return;
        startupTimer = window.setTimeout(() => {
          if (!cancelled && useAppStore.getState().autoCheckUpdates) {
            void useAppStore.getState().checkForUpdates({ manual: false });
          }
        }, 3000);
      });

    void useAppStore
      .getState()
      .loadCloudSyncStatus()
      .then((status) => {
        if (
          !cancelled &&
          status?.configured &&
          status.config.enabled &&
          status.config.autoSyncOnStartup
        ) {
          cloudStartupTimer = window.setTimeout(() => {
            if (!cancelled) {
              void useAppStore.getState().runCloudSync({ direction: 'sync', manual: false });
            }
          }, 2000);
        }
      });

    const periodicTimer = window.setInterval(() => {
      if (useAppStore.getState().autoCheckUpdates) {
        void useAppStore.getState().checkForUpdates({ manual: false });
      }
    }, 6 * 60 * 60 * 1000);
    const offMenuCheck = window.electronAPI?.onCheckForUpdates?.(() => {
      void useAppStore.getState().checkForUpdates({ manual: true, force: true, openModal: true });
    });
    const offUpdater = useAppStore.getState().initNativeUpdater();

    return () => {
      cancelled = true;
      if (startupTimer !== null) window.clearTimeout(startupTimer);
      if (cloudStartupTimer !== null) window.clearTimeout(cloudStartupTimer);
      window.clearInterval(periodicTimer);
      offMenuCheck?.();
      offUpdater();
    };
  }, []);

  useEffect(() => {
    if (!cloudSyncEnabled || !cloudSyncConfigured || cloudSyncIntervalMinutes <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      void useAppStore.getState().runCloudSync({ direction: 'sync', manual: false });
    }, cloudSyncIntervalMinutes * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [cloudSyncEnabled, cloudSyncConfigured, cloudSyncIntervalMinutes]);

  useEffect(() => {
    const updateViewport = () => {
      setViewportWidth(Math.round(window.innerWidth / getCssZoomFactor(useAppStore.getState().uiZoom)));
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, [uiZoom]);

  useEffect(() => {
    const prev = prevViewportWidthRef.current;
    prevViewportWidthRef.current = viewportWidth;
    const state = useAppStore.getState();

    if (viewportWidth < 1120 && (prev === null || prev >= 1120) && state.showInfoPane) {
      autoCollapsedInfoRef.current = true;
      state.setShowInfoPane(false);
    } else if (
      viewportWidth >= 1180 &&
      (prev === null || prev < 1180) &&
      autoCollapsedInfoRef.current
    ) {
      autoCollapsedInfoRef.current = false;
      if (!state.showInfoPane) state.setShowInfoPane(true);
    }

    if (viewportWidth < 820 && (prev === null || prev >= 820) && state.showSidebar) {
      autoCollapsedSidebarRef.current = true;
      state.setShowSidebar(false);
    } else if (
      viewportWidth >= 860 &&
      (prev === null || prev < 860) &&
      autoCollapsedSidebarRef.current
    ) {
      autoCollapsedSidebarRef.current = false;
      if (!state.showSidebar) state.setShowSidebar(true);
    }
  }, [viewportWidth]);

  useEffect(() => {
    const prevShow = prevShowInfoRef.current;
    prevShowInfoRef.current = showInfoPane;
    if (!prevShow && showInfoPane && viewportWidth < 1180) {
      autoCollapsedInfoRef.current = false;
    }
  }, [showInfoPane, viewportWidth]);

  useEffect(() => {
    const prevShow = prevShowSidebarRef.current;
    prevShowSidebarRef.current = showSidebar;
    if (!prevShow && showSidebar && viewportWidth < 860) {
      autoCollapsedSidebarRef.current = false;
    }
  }, [showSidebar, viewportWidth]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || hasOpenDialog()) return;

      const state = useAppStore.getState();
      if (e.key === 'Escape') {
        if (
          !e.defaultPrevented &&
          !hasOpenDialog() &&
          state.modal !== null &&
          !document.querySelector('[data-modal-busy="true"]')
        ) {
          e.preventDefault();
          state.setModal(null);
        }
        return;
      }

      const isMod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (isMod && !e.shiftKey && !e.altKey && key === 'k') {
        e.preventDefault();
        state.setModal(state.modal?.type === 'quick_search' ? null : { type: 'quick_search' });
      } else if (isMod && !e.shiftKey && !e.altKey && key === 'n') {
        e.preventDefault();
        state.setModal({ type: 'connection' });
      } else if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && key === 'q') {
        e.preventDefault();
        state.openQueryTab();
      } else if (isMod && e.shiftKey && !e.altKey && key === 't') {
        e.preventDefault();
        state.reopenClosedTab();
      } else if (isMod && !e.shiftKey && !e.altKey && key === 'w') {
        e.preventDefault();
        void state.requestCloseTab(state.activeTabId);
      } else if (
        isMod &&
        (e.shiftKey || e.altKey) &&
        !(e.shiftKey && e.altKey) &&
        (key === 'b' || e.code === 'KeyB')
      ) {
        e.preventDefault();
        state.toggleInfoPane();
      } else if (isMod && !e.shiftKey && !e.altKey && (key === 'b' || e.code === 'KeyB')) {
        e.preventDefault();
        state.toggleSidebar();
      } else if (
        e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key === 'Tab' &&
        state.modal === null
      ) {
        e.preventDefault();
        if (state.tabs.length > 1) {
          const idx = state.tabs.findIndex((t) => t.id === state.activeTabId);
          const baseIdx = idx >= 0 ? idx : 0;
          const step = e.shiftKey ? -1 : 1;
          const nextIdx = (baseIdx + step + state.tabs.length) % state.tabs.length;
          state.setActiveTab(state.tabs[nextIdx].id);
        }
      } else if (isMod && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key) && state.modal === null) {
        e.preventDefault();
        const num = Number(e.key);
        const targetTab =
          num === 9 ? state.tabs[state.tabs.length - 1] : state.tabs[num - 1];
        if (targetTab) {
          state.setActiveTab(targetTab.id);
        }
      } else if (isMod && (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd')) {
        e.preventDefault();
        state.zoomIn();
      } else if (isMod && (e.key === '-' || e.code === 'NumpadSubtract')) {
        e.preventDefault();
        state.zoomOut();
      } else if (isMod && (e.key === '0' || e.code === 'Numpad0')) {
        e.preventDefault();
        state.resetZoom();
      } else if (isMod && e.key === ',') {
        e.preventDefault();
        state.setModal({ type: 'preferences' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onCtrlWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-testid="er-canvas-viewport"]')) return;
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheelZoomAtRef.current < 120) return;
      lastWheelZoomAtRef.current = now;
      if (e.deltaY < 0) zoomIn();
      else zoomOut();
    };
    window.addEventListener('wheel', onCtrlWheel, { passive: false });
    return () => window.removeEventListener('wheel', onCtrlWheel);
  }, [zoomIn, zoomOut]);

  const { effectiveSidebarWidth, effectiveInfoPaneWidth } = computeResponsivePanelWidths({
    viewportWidth,
    showSidebar,
    showInfoPane,
    preferredSidebarWidth: sidebarWidth,
    preferredInfoPaneWidth: infoPaneWidth,
  });

  const startPanelResize = (
    pane: 'sidebar' | 'infopane',
    e: React.MouseEvent,
    computeWidth: (deltaX: number) => number,
    applyWidth: (w: number) => void
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    resizeCleanupRef.current?.(true);

    const startX = e.clientX;
    let dragging = false;
    let latestClientX = startX;

    const flushResize = () => {
      resizeRafRef.current = null;
      applyWidth(computeWidth(latestClientX - startX));
    };

    const onMove = (me: MouseEvent) => {
      latestClientX = me.clientX;
      if (!dragging) {
        if (Math.abs(me.clientX - startX) <= 2) return;
        dragging = true;
        setResizingPane(pane);
      }
      if (resizeRafRef.current === null) {
        resizeRafRef.current = window.requestAnimationFrame(flushResize);
      }
    };

    const cleanup = (unmount?: boolean | MouseEvent) => {
      const isUnmount = unmount === true;
      if (resizeRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRafRef.current);
        resizeRafRef.current = null;
        if (!isUnmount && dragging) {
          applyWidth(computeWidth(latestClientX - startX));
        }
      }
      if (!isUnmount && dragging) {
        setResizingPane(null);
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', cleanup);
      if (resizeCleanupRef.current === cleanup) {
        resizeCleanupRef.current = null;
      }
    };

    resizeCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', cleanup);
  };

  const startResizeSidebar = (e: React.MouseEvent) => {
    const startW = effectiveSidebarWidth || sidebarWidth;
    const cssZoom = getCssZoomFactor(useAppStore.getState().uiZoom);
    const maxW = Math.min(
      460,
      Math.max(220, viewportWidth - (showInfoPane ? effectiveInfoPaneWidth : 0) - 380)
    );
    startPanelResize(
      'sidebar',
      e,
      (deltaX) => Math.max(176, Math.min(maxW, startW + deltaX / cssZoom)),
      setSidebarWidth
    );
  };

  const startResizeInfoPane = (e: React.MouseEvent) => {
    const startW = effectiveInfoPaneWidth || infoPaneWidth;
    const cssZoom = getCssZoomFactor(useAppStore.getState().uiZoom);
    const maxW = Math.min(
      420,
      Math.max(200, viewportWidth - (showSidebar ? effectiveSidebarWidth : 0) - 380)
    );
    startPanelResize(
      'infopane',
      e,
      (deltaX) => Math.max(176, Math.min(maxW, startW - deltaX / cssZoom)),
      setInfoPaneWidth
    );
  };

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  return (
    <div className="w-full h-full flex flex-col overflow-hidden">
      <TopChrome />

      {resizingPane && <div className="fixed inset-0 z-50 cursor-col-resize select-none" />}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <SidebarTree effectiveWidth={effectiveSidebarWidth} />

        {/* Sidebar Resizer */}
        {showSidebar && (
          <div
            data-testid="sidebar-resizer"
            onMouseDown={startResizeSidebar}
            onDoubleClick={() => setSidebarWidth(248)}
            title="拖动调整侧栏宽度，双击重置"
            className="w-1 cursor-col-resize hover:bg-[var(--nv-accent)] transition-colors shrink-0"
          />
        )}

        {/* Center Workspace */}
        <main className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          <TabBar />

          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {activeTab?.type === 'objects' && <ObjectsView />}
            <Suspense fallback={<ModuleLoadingFallback />}>
              {activeTab?.type === 'table_data' && (
                <TableDataView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'query' && (
                <QueryEditorView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'table_design' && (
                <TableDesignerView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'data_sync' && (
                <DataSyncView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'structure_sync' && (
                <StructureSyncView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'redis' && (
                <RedisBrowserView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'es_console' && (
                <EsConsoleView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'er_model' && (
                <ErModelerView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'query_builder' && (
                <QueryBuilderView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'data_transfer' && (
                <DataTransferView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'data_gen' && (
                <DataGeneratorView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'charts' && (
                <ChartsView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'monitor' && (
                <ServerMonitorView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'backup' && (
                <BackupManagerView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'automation' && (
                <AutomationView key={activeTab.id} tab={activeTab} />
              )}
              {activeTab?.type === 'users' && (
                <UserManagerView key={activeTab.id} tab={activeTab} />
              )}
            </Suspense>
          </div>
        </main>

        {/* InfoPane Resizer */}
        {showInfoPane && (
          <div
            data-testid="infopane-resizer"
            onMouseDown={startResizeInfoPane}
            onDoubleClick={() => setInfoPaneWidth(240)}
            title="拖动调整检查器宽度，双击重置"
            className="w-1 cursor-col-resize hover:bg-[var(--nv-accent)] transition-colors shrink-0"
          />
        )}

        <InfoPane effectiveWidth={effectiveInfoPaneWidth} />
      </div>

      <StatusBar />
      <AlertDialog />
      <ToastOverlay />

      <Suspense fallback={null}>
        {modal?.type === 'connection' && (
          <ConnectionModal
            editConn={modal.editConn}
            defaultEngine={modal.defaultEngine}
            initialTab={modal.initialTab}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.type === 'import' && (
          <ImportWizardModal
            connectionId={modal.connectionId}
            database={modal.database}
            initialTable={modal.tableName}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.type === 'export' && (
          <ExportWizardModal
            connectionId={modal.connectionId}
            database={modal.database}
            initialTable={modal.tableName}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.type === 'dump_sql' && (
          <SqlScriptModal
            mode="dump"
            connectionId={modal.connectionId}
            database={modal.database}
            tables={modal.tables}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.type === 'execute_sql' && (
          <SqlScriptModal
            mode="execute"
            connectionId={modal.connectionId}
            database={modal.database}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.type === 'data_dictionary' && (
          <DataDictionaryModal
            connectionId={modal.connectionId}
            database={modal.database}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.type === 'code_gen' && (
          <EntityCodeGenModal
            connectionId={modal.connectionId}
            database={modal.database}
            tableName={modal.tableName}
            schema={modal.schema}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.type === 'preferences' && (
          <PreferencesModal onClose={() => setModal(null)} />
        )}
        {modal?.type === 'update' && (
          <UpdateModal onClose={() => setModal(null)} />
        )}
        {modal?.type === 'cloud_sync' && (
          <CloudSyncModal onClose={() => setModal(null)} />
        )}
        {modal?.type === 'new_database' && (
          <NewDatabaseModal
            connectionId={modal.connectionId}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.type === 'quick_search' && (
          <QuickSearchModal onClose={() => setModal(null)} />
        )}
      </Suspense>
    </div>
  );
};

export default App;
