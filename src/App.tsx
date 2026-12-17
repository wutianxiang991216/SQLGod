import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { ToastOverlay } from './components/common/ToastOverlay';
import { InfoPane } from './components/layout/InfoPane';
import { SidebarTree } from './components/layout/SidebarTree';
import { StatusBar } from './components/layout/StatusBar';
import { TabBar } from './components/layout/TabBar';
import { TopChrome } from './components/layout/TopChrome';
import { ConnectionModal } from './components/modals/ConnectionModal';
import { NewDatabaseModal, QuickSearchModal } from './components/modals/QuickSearchModal';
import { ObjectsView } from './components/workspace/ObjectsView';
import { TableDataView } from './components/workspace/TableDataView';
import { useAppStore } from './store/useAppStore';
import { computeResponsivePanelWidths, getCssZoomFactor } from './utils/zoom';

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
    setShowSidebar,
    toggleSidebar,
    showInfoPane,
    setShowInfoPane,
    sidebarWidth,
    setSidebarWidth,
    infoPaneWidth,
    setInfoPaneWidth,
    uiZoom,
    zoomIn,
    zoomOut,
    resetZoom,
    openQueryTab,
    closeTab,
  } = useAppStore();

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

  useEffect(() => {
    loadConnections().catch(() => {});
  }, [loadConnections]);

  useEffect(() => {
    let cancelled = false;
    let startupTimer: number | null = null;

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
      window.clearInterval(periodicTimer);
      offMenuCheck?.();
      offUpdater();
    };
  }, []);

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
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setModal({ type: 'quick_search' });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setModal({ type: 'connection' });
      } else if (e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'q') {
        e.preventDefault();
        openQueryTab();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        closeTab(activeTabId);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd')
      ) {
        e.preventDefault();
        zoomIn();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === '-' || e.code === 'NumpadSubtract')) {
        e.preventDefault();
        zoomOut();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === '0' || e.code === 'Numpad0')) {
        e.preventDefault();
        resetZoom();
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setModal({ type: 'preferences' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setModal, openQueryTab, closeTab, activeTabId, toggleSidebar, zoomIn, zoomOut, resetZoom]);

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

  const startResizeSidebar = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = effectiveSidebarWidth || sidebarWidth;
    const cssZoom = getCssZoomFactor(useAppStore.getState().uiZoom);
    const maxW = Math.min(
      460,
      Math.max(220, viewportWidth - (showInfoPane ? effectiveInfoPaneWidth : 0) - 380)
    );
    let dragging = false;
    const onMove = (me: MouseEvent) => {
      if (!dragging) {
        if (Math.abs(me.clientX - startX) <= 2) return;
        dragging = true;
        setResizingPane('sidebar');
      }
      const next = startW + (me.clientX - startX) / cssZoom;
      setSidebarWidth(Math.max(176, Math.min(maxW, next)));
    };
    const onUp = () => {
      if (dragging) setResizingPane(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResizeInfoPane = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = effectiveInfoPaneWidth || infoPaneWidth;
    const cssZoom = getCssZoomFactor(useAppStore.getState().uiZoom);
    const maxW = Math.min(
      420,
      Math.max(200, viewportWidth - (showSidebar ? effectiveSidebarWidth : 0) - 380)
    );
    let dragging = false;
    const onMove = (me: MouseEvent) => {
      if (!dragging) {
        if (Math.abs(me.clientX - startX) <= 2) return;
        dragging = true;
        setResizingPane('infopane');
      }
      const next = startW - (me.clientX - startX) / cssZoom;
      setInfoPaneWidth(Math.max(176, Math.min(maxW, next)));
    };
    const onUp = () => {
      if (dragging) setResizingPane(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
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
            {activeTab?.type === 'table_data' && (
              <TableDataView key={activeTab.id} tab={activeTab} />
            )}
            <Suspense fallback={<ModuleLoadingFallback />}>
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
      <ToastOverlay />

      {modal?.type === 'connection' && (
        <ConnectionModal
          editConn={modal.editConn}
          defaultEngine={modal.defaultEngine}
          initialTab={modal.initialTab}
          onClose={() => setModal(null)}
        />
      )}
      <Suspense fallback={null}>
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
      </Suspense>
      {modal?.type === 'new_database' && (
        <NewDatabaseModal
          connectionId={modal.connectionId}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'quick_search' && (
        <QuickSearchModal onClose={() => setModal(null)} />
      )}
    </div>
  );
};

export default App;
