import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Database,
  Edit3,
  Eye,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  Search,
  SquareFunction,
  Table2,
  Terminal,
  Trash2,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  CONNECTION_COLOR_PRESETS,
  getConnectionColorStyles,
  normalizeConnectionColor,
  resolveConnectionBadgeLabel,
} from '../../../shared/connectionColors';
import type { ConnectionConfig } from '../../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';
import { confirmDialog, promptDialog } from '../../utils/dialog';
import { ContextMenu, type ContextMenuItem } from '../common/ContextMenu';
import { EngineIcon } from '../common/EngineIcon';

export const SidebarTree: React.FC<{ effectiveWidth?: number }> = React.memo(({ effectiveWidth }) => {
  const {
    theme,
    showSidebar,
    connections,
    folders,
    openIds,
    databasesByConn,
    summaryByConnDb,
    expandedNodes,
    loadingNodes,
    selection,
    sidebarWidth,
    setSelection,
    toggleExpandNode,
    setExpandNode,
    createFolder,
    renameFolder,
    deleteFolder,
    moveConnectionToFolder,
    toggleConnectionReadOnly,
    setConnectionColor,
    openConnection,
    closeConnection,
    deleteConnection,
    duplicateConnection,
    loadDatabases,
    loadDatabaseSummary,
    openTableTab,
    openQueryTab,
    openTableDesignTab,
    openRedisTab,
    openEsConsoleTab,
    openDataSyncTab,
    openStructureSyncTab,
    openErModelTab,
    openDataTransferTab,
    openDataGenTab,
    openBackupTab,
    openMonitorTab,
    openUserManagerTab,
    setModal,
    notify,
  } = useAppStore(
    useShallow((s) => ({
      theme: s.theme,
      showSidebar: s.showSidebar,
      connections: s.connections,
      folders: s.folders,
      openIds: s.openIds,
      databasesByConn: s.databasesByConn,
      summaryByConnDb: s.summaryByConnDb,
      expandedNodes: s.expandedNodes,
      loadingNodes: s.loadingNodes,
      selection: s.selection,
      sidebarWidth: s.sidebarWidth,
      setSelection: s.setSelection,
      toggleExpandNode: s.toggleExpandNode,
      setExpandNode: s.setExpandNode,
      createFolder: s.createFolder,
      renameFolder: s.renameFolder,
      deleteFolder: s.deleteFolder,
      moveConnectionToFolder: s.moveConnectionToFolder,
      toggleConnectionReadOnly: s.toggleConnectionReadOnly,
      setConnectionColor: s.setConnectionColor,
      openConnection: s.openConnection,
      closeConnection: s.closeConnection,
      deleteConnection: s.deleteConnection,
      duplicateConnection: s.duplicateConnection,
      loadDatabases: s.loadDatabases,
      loadDatabaseSummary: s.loadDatabaseSummary,
      openTableTab: s.openTableTab,
      openQueryTab: s.openQueryTab,
      openTableDesignTab: s.openTableDesignTab,
      openRedisTab: s.openRedisTab,
      openEsConsoleTab: s.openEsConsoleTab,
      openDataSyncTab: s.openDataSyncTab,
      openStructureSyncTab: s.openStructureSyncTab,
      openErModelTab: s.openErModelTab,
      openDataTransferTab: s.openDataTransferTab,
      openDataGenTab: s.openDataGenTab,
      openBackupTab: s.openBackupTab,
      openMonitorTab: s.openMonitorTab,
      openUserManagerTab: s.openUserManagerTab,
      setModal: s.setModal,
      notify: s.notify,
    }))
  );

  const [filterText, setFilterText] = useState('');
  const [draggingConnId, setDraggingConnId] = useState<string | null>(null);
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null);
  const [folderModal, setFolderModal] = useState<
    | null
    | { mode: 'create'; parentPath?: string }
    | { mode: 'rename'; oldPath: string }
    | { mode: 'move'; conn: ConnectionConfig }
    | { mode: 'delete'; folderPath: string }
  >(null);
  const [folderInput, setFolderInput] = useState('');
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);

  useEffect(() => {
    if (!folderModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFolderModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [folderModal]);

  interface FolderTreeNode {
    name: string;
    fullPath: string;
    children: Map<string, FolderTreeNode>;
    connections: ConnectionConfig[];
  }

  const folderTree = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const root: FolderTreeNode = {
      name: '',
      fullPath: '',
      children: new Map(),
      connections: [],
    };

    const ensureFolder = (rawPath: string): FolderTreeNode => {
      const parts = rawPath
        .replace(/\\/g, '/')
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      let curr = root;
      let acc = '';
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        let child = curr.children.get(part);
        if (!child) {
          child = { name: part, fullPath: acc, children: new Map(), connections: [] };
          curr.children.set(part, child);
        }
        curr = child;
      }
      return curr;
    };

    if (!q) {
      for (const f of folders) ensureFolder(f);
    }

    for (const conn of connections) {
      if (q) {
        const matchConn =
          conn.name.toLowerCase().includes(q) ||
          (conn.group || '').toLowerCase().includes(q);
        const summaryMatch = Object.entries(summaryByConnDb).some(
          ([key, sum]) =>
            key.startsWith(`${conn.id}::`) &&
            (sum.tables.some((t) => t.name.toLowerCase().includes(q)) ||
              sum.views.some((v) => v.name.toLowerCase().includes(q)))
        );
        if (!matchConn && !summaryMatch) continue;
      }
      const target = conn.group ? ensureFolder(conn.group) : root;
      target.connections.push(conn);
    }

    return root;
  }, [connections, folders, filterText, summaryByConnDb]);

  const handleToggleConnection = async (conn: ConnectionConfig) => {
    const nodeId = `conn:${conn.id}`;
    const isOpen = openIds.includes(conn.id);
    if (!isOpen) {
      setSelection({ type: 'connection', connectionId: conn.id });
      await openConnection(conn.id);
      return;
    }
    toggleExpandNode(nodeId);
  };

  const handleToggleDatabase = async (conn: ConnectionConfig, dbName: string) => {
    const nodeId = `db:${conn.id}:${dbName}`;
    const nextExpanded = !expandedNodes[nodeId];
    setSelection({ type: 'database', connectionId: conn.id, database: dbName });
    setExpandNode(nodeId, nextExpanded);
    if (nextExpanded) {
      if (conn.engine === 'redis') {
        openRedisTab(conn.id, dbName);
      } else if (!summaryByConnDb[`${conn.id}::${dbName}`]) {
        await loadDatabaseSummary(conn.id, dbName);
      }
      setExpandNode(`cat:${conn.id}:${dbName}:tables`, true);
    }
  };

  const openConnectionMenu = (e: React.MouseEvent, conn: ConnectionConfig) => {
    e.preventDefault();
    e.stopPropagation();
    const isOpen = openIds.includes(conn.id);
    const normalizedColor = normalizeConnectionColor(conn.color) || 'none';
    const isCustomColor =
      normalizedColor !== 'none' &&
      !CONNECTION_COLOR_PRESETS.some((p) => p.id === normalizedColor);
    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'open-close',
          label: isOpen ? '关闭连接' : '打开连接',
          icon: <Database size={13} />,
          onClick: () => {
            if (isOpen) {
              void closeConnection(conn.id);
            } else {
              setSelection({ type: 'connection', connectionId: conn.id });
              void openConnection(conn.id);
            }
          },
        },
        {
          id: 'query',
          label: '新建查询',
          icon: <Terminal size={13} />,
          onClick: () => openQueryTab({ connectionId: conn.id }),
        },
        ...(conn.engine === 'elasticsearch'
          ? [
              {
                id: 'es-console',
                label: '打开 ES 控制台 (Dev Tools)',
                icon: <Search size={13} />,
                onClick: () => openEsConsoleTab(conn.id),
              },
            ]
          : []),
        {
          id: 'new-db',
          label: '新建数据库...',
          icon: <Plus size={13} />,
          onClick: () => setModal({ type: 'new_database', connectionId: conn.id }),
        },
        { id: 'd1', divider: true },
        {
          id: 'edit',
          label: '编辑连接...',
          icon: <Edit3 size={13} />,
          onClick: () => setModal({ type: 'connection', editConn: conn }),
        },
        {
          id: 'conn-color',
          label: '颜色',
          icon: <Palette size={13} />,
          children: [
            ...CONNECTION_COLOR_PRESETS.map((p) => ({
              id: `conn-color-${p.id}`,
              label: p.label,
              shortcut: p.hint,
              checked: normalizedColor === p.id,
              icon:
                p.id === 'none' ? (
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-dashed inline-block"
                    style={{ borderColor: 'var(--nv-text-muted)' }}
                  />
                ) : (
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block"
                    style={{
                      background: p.hex,
                      boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.18)',
                    }}
                  />
                ),
              onClick: () => {
                void setConnectionColor(conn.id, p.id);
              },
            })),
            { id: 'd-conn-color', divider: true },
            ...(normalizedColor !== 'none'
              ? [
                  (() => {
                    const currentBadge = resolveConnectionBadgeLabel(
                      conn.color,
                      conn.colorLabel
                    );
                    const isHiddenLabel = currentBadge === null;
                    return {
                      id: 'conn-color-toggle-label',
                      label: '仅显示色柱 (隐藏标签)',
                      checked: isHiddenLabel,
                      onClick: () => {
                        if (isHiddenLabel && isCustomColor) {
                          setModal({
                            type: 'connection',
                            editConn: conn,
                            initialTab: 'color',
                          });
                          return;
                        }
                        void setConnectionColor(
                          conn.id,
                          undefined,
                          isHiddenLabel ? null : ''
                        );
                      },
                    };
                  })(),
                ]
              : []),
            {
              id: 'conn-color-more',
              label: '自定义颜色与标签...',
              checked: isCustomColor,
              icon: isCustomColor ? (
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block"
                  style={{
                    background: normalizedColor,
                    boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.18)',
                  }}
                />
              ) : (
                <Palette size={12} />
              ),
              onClick: () =>
                setModal({ type: 'connection', editConn: conn, initialTab: 'color' }),
            },
          ],
        },
        {
          id: 'move-folder',
          label: '移动到文件夹...',
          icon: <FolderInput size={13} />,
          onClick: () => {
            setFolderInput(conn.group || '');
            setFolderModal({ mode: 'move', conn });
          },
        },
        {
          id: 'toggle-readonly',
          label: conn.readOnly ? '解除只读保护锁' : '开启只读保护锁 (防误写)',
          icon: conn.readOnly ? <Unlock size={13} /> : <Lock size={13} />,
          onClick: () => toggleConnectionReadOnly(conn.id, !conn.readOnly),
        },
        {
          id: 'dup',
          label: '复制连接',
          icon: <Copy size={13} />,
          onClick: () => duplicateConnection(conn.id),
        },
        {
          id: 'refresh',
          label: '刷新',
          icon: <RefreshCw size={13} />,
          disabled: !isOpen,
          onClick: () => loadDatabases(conn.id),
        },
        {
          id: 'monitor',
          label: '服务器监控',
          disabled: !isOpen,
          onClick: () => openMonitorTab(conn.id),
        },
        {
          id: 'users',
          label: '用户与权限管理',
          disabled: !isOpen,
          onClick: () => openUserManagerTab(conn.id),
        },
        { id: 'd2', divider: true },
        {
          id: 'del',
          label: '删除连接',
          danger: true,
          icon: <Trash2 size={13} />,
          onClick: () => deleteConnection(conn.id),
        },
      ],
    });
  };

  const openDatabaseMenu = (
    e: React.MouseEvent,
    conn: ConnectionConfig,
    dbName: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'open-db',
          label: '打开 / 刷新数据库',
          icon: <RefreshCw size={13} />,
          onClick: async () => {
            setSelection({ type: 'database', connectionId: conn.id, database: dbName });
            setExpandNode(`db:${conn.id}:${dbName}`, true);
            await loadDatabaseSummary(conn.id, dbName);
            setExpandNode(`cat:${conn.id}:${dbName}:tables`, true);
          },
        },
        {
          id: 'query',
          label: '新建查询',
          icon: <Terminal size={13} />,
          onClick: () => openQueryTab({ connectionId: conn.id, database: dbName }),
        },
        {
          id: 'new-table',
          label: '新建表',
          icon: <Table2 size={13} />,
          onClick: () => openTableDesignTab(conn.id, dbName),
        },
        { id: 'd1', divider: true },
        {
          id: 'data-sync',
          label: '数据同步 (设为源库)',
          onClick: () => openDataSyncTab(conn.id, dbName),
        },
        {
          id: 'struct-sync',
          label: '结构同步 (设为源库)',
          onClick: () => openStructureSyncTab(conn.id, dbName),
        },
        {
          id: 'data-transfer',
          label: '跨库数据传输 (设为源库)',
          onClick: () => openDataTransferTab(conn.id, dbName),
        },
        {
          id: 'er-model',
          label: '逆向表到模型 (ER 图)',
          onClick: () => openErModelTab(conn.id, dbName),
        },
        {
          id: 'dict',
          label: '生成数据字典报告...',
          onClick: () =>
            setModal({ type: 'data_dictionary', connectionId: conn.id, database: dbName }),
        },
        {
          id: 'backup-now',
          label: '备份管理器...',
          onClick: () => openBackupTab(conn.id, dbName),
        },
        { id: 'd2', divider: true },
        {
          id: 'dump',
          label: '转储 SQL 文件...',
          onClick: () => setModal({ type: 'dump_sql', connectionId: conn.id, database: dbName }),
        },
        {
          id: 'exec',
          label: '运行 SQL 文件...',
          onClick: () => setModal({ type: 'execute_sql', connectionId: conn.id, database: dbName }),
        },
      ],
    });
  };

  const openTableMenu = (
    e: React.MouseEvent,
    conn: ConnectionConfig,
    dbName: string,
    tableName: string,
    schema?: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'open',
          label: '打开表',
          icon: <Table2 size={13} />,
          onClick: () => openTableTab(conn.id, dbName, tableName, schema),
        },
        {
          id: 'design',
          label: '设计表',
          icon: <Edit3 size={13} />,
          onClick: () => openTableDesignTab(conn.id, dbName, tableName, schema),
        },
        {
          id: 'new',
          label: '新建表',
          icon: <Plus size={13} />,
          onClick: () => openTableDesignTab(conn.id, dbName),
        },
        { id: 'd1', divider: true },
        {
          id: 'export',
          label: '导出向导...',
          onClick: () =>
            setModal({ type: 'export', connectionId: conn.id, database: dbName, tableName }),
        },
        {
          id: 'import',
          label: '导入向导...',
          onClick: () =>
            setModal({ type: 'import', connectionId: conn.id, database: dbName, tableName }),
        },
        {
          id: 'datagen',
          label: '生成测试数据...',
          onClick: () => openDataGenTab(conn.id, dbName, tableName),
        },
        {
          id: 'codegen',
          label: '生成实体代码 (TS/Java/Go/Py)...',
          icon: <Code2 size={13} />,
          onClick: () =>
            setModal({
              type: 'code_gen',
              connectionId: conn.id,
              database: dbName,
              tableName,
              schema,
            }),
        },
        {
          id: 'dump',
          label: '转储 SQL 文件...',
          onClick: () =>
            setModal({
              type: 'dump_sql',
              connectionId: conn.id,
              database: dbName,
              tables: [tableName],
            }),
        },
        { id: 'd2', divider: true },
        {
          id: 'dup',
          label: '复制表...',
          icon: <Copy size={13} />,
          onClick: async () => {
            const copyName = await promptDialog({
              title: '复制表',
              message: `为「${tableName}」的副本输入新表名`,
              defaultValue: `${tableName}_copy`,
              placeholder: '输入新表名',
              confirmLabel: '复制',
              cancelLabel: '取消',
              validate: (v) => (!v.trim() ? '表名不能为空' : null),
            });
            if (!copyName || !copyName.trim()) return;
            const trimmedCopyName = copyName.trim();
            try {
              await apiFetch(
                `/api/objects/${conn.id}/${encodeURIComponent(dbName)}/tables/${encodeURIComponent(tableName)}/duplicate`,
                {
                  method: 'POST',
                  body: JSON.stringify({ newTableName: trimmedCopyName, withData: true, schema }),
                }
              );
              await loadDatabaseSummary(conn.id, dbName);
              notify('success', '表已复制', trimmedCopyName);
            } catch (err) {
              notify('error', '复制表失败', err instanceof Error ? err.message : String(err));
            }
          },
        },
        {
          id: 'truncate',
          label: '清空表',
          danger: true,
          onClick: async () => {
            const ok = await confirmDialog({
              title: '清空表数据',
              message: `确定清空表「${tableName}」中的所有记录吗？此操作不可撤销。`,
              confirmLabel: '清空表',
              cancelLabel: '取消',
              destructive: true,
            });
            if (!ok) return;
            try {
              await apiFetch(
                `/api/objects/${conn.id}/${encodeURIComponent(dbName)}/tables/${encodeURIComponent(tableName)}/truncate`,
                { method: 'POST', body: JSON.stringify({ schema }) }
              );
              await loadDatabaseSummary(conn.id, dbName);
              notify('success', '表已清空', tableName);
            } catch (err) {
              notify('error', '清空表失败', err instanceof Error ? err.message : String(err));
            }
          },
        },
        {
          id: 'drop',
          label: '删除表',
          danger: true,
          icon: <Trash2 size={13} />,
          onClick: async () => {
            const ok = await confirmDialog({
              title: '删除表',
              message: `确定永久删除表「${tableName}」吗？表结构与数据将无法恢复。`,
              confirmLabel: '删除表',
              cancelLabel: '取消',
              destructive: true,
            });
            if (!ok) return;
            try {
              const qs = schema ? `?schema=${encodeURIComponent(schema)}` : '';
              await apiFetch(
                `/api/objects/${conn.id}/${encodeURIComponent(dbName)}/tables/${encodeURIComponent(tableName)}${qs}`,
                { method: 'DELETE' }
              );
              await loadDatabaseSummary(conn.id, dbName);
              notify('success', '表已删除', tableName);
            } catch (err) {
              notify('error', '删除表失败', err instanceof Error ? err.message : String(err));
            }
          },
        },
      ],
    });
  };

  const q = filterText.trim().toLowerCase();

  if (!showSidebar) return null;

  return (
    <aside
      data-testid="sidebar-tree"
      style={{
        width: effectiveWidth ?? sidebarWidth,
        background: 'var(--nv-bg-sidebar)',
        borderRight: '1px solid var(--nv-border)',
      }}
      className="shrink-0 flex flex-col h-full overflow-hidden"
    >
      {/* Finder-style Sidebar Header (h-[38px] aligned with TabBar & InfoPane) */}
      <div
        style={{ borderBottom: '1px solid var(--nv-border)' }}
        className="h-[38px] px-2 flex items-center justify-between gap-1.5 shrink-0"
      >
        <div className="relative flex-1">
          <Search
            size={12}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--nv-text-muted)' }}
          />
          <input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && filterText) {
                e.preventDefault();
                e.stopPropagation();
                setFilterText('');
              }
            }}
            placeholder="筛选连接与对象..."
            className="nv-input w-full !pl-7 !pr-7 !h-[26px] !rounded-[7px] text-[11.5px]"
          />
          {filterText && (
            <button
              type="button"
              aria-label="清除筛选"
              title="清除筛选 (Esc)"
              onClick={() => setFilterText('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer"
              style={{ color: 'var(--nv-text-muted)' }}
            >
              <X size={11} />
            </button>
          )}
        </div>
        <button
          data-testid="sidebar-new-folder-btn"
          title="新建连接文件夹"
          onClick={() => {
            setFolderInput('');
            setFolderModal({ mode: 'create' });
          }}
          className="nv-btn !px-1.5 !h-[26px]"
        >
          <FolderPlus size={13} />
        </button>
        <button
          title="新建连接"
          onClick={() => setModal({ type: 'connection' })}
          className="nv-btn !px-1.5 !h-[26px]"
        >
          <Plus size={13} />
        </button>
      </div>

      {/* Tree Content */}
      <div className="flex-1 overflow-y-auto py-1 text-[12px]">
        {(() => {
          const openFolderMenu = (e: React.MouseEvent, folderPath: string) => {
            e.preventDefault();
            e.stopPropagation();
            setCtxMenu({
              x: e.clientX,
              y: e.clientY,
              items: [
                {
                  id: 'new-sub',
                  label: '新建子文件夹...',
                  icon: <FolderPlus size={13} />,
                  onClick: () => {
                    setFolderInput('');
                    setFolderModal({ mode: 'create', parentPath: folderPath });
                  },
                },
                {
                  id: 'rename-folder',
                  label: '重命名文件夹...',
                  icon: <Edit3 size={13} />,
                  onClick: () => {
                    setFolderInput(folderPath);
                    setFolderModal({ mode: 'rename', oldPath: folderPath });
                  },
                },
                { id: 'd-f', divider: true },
                {
                  id: 'del-folder',
                  label: '移除文件夹 (保留连接)',
                  danger: true,
                  icon: <Trash2 size={13} />,
                  onClick: () => setFolderModal({ mode: 'delete', folderPath }),
                },
              ],
            });
          };

          const renderConnItem = (conn: ConnectionConfig) => {
            const isOpen = openIds.includes(conn.id);
            const isExpanded = Boolean(expandedNodes[`conn:${conn.id}`]);
            const isLoading = Boolean(loadingNodes[`conn:${conn.id}`]);
            const dbs = databasesByConn[conn.id] || [];
            const isConnSelected =
              selection?.type === 'connection' && selection.connectionId === conn.id;
            const cs = getConnectionColorStyles(conn.color, theme);

            return (
              <div key={conn.id}>
                <div
                  data-testid={`tree-conn-${conn.id}`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/navicat-conn-id', conn.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setDraggingConnId(conn.id);
                  }}
                  onDragEnd={() => {
                    setDraggingConnId(null);
                    setDropTargetPath(null);
                  }}
                  onClick={() =>
                    setSelection({ type: 'connection', connectionId: conn.id })
                  }
                  onDoubleClick={() => handleToggleConnection(conn)}
                  onContextMenu={(e) => openConnectionMenu(e, conn)}
                  style={{
                    ['--nv-row-bg' as string]: cs
                      ? isConnSelected
                        ? cs.rowBgSelected
                        : cs.rowBg
                      : isConnSelected
                        ? 'var(--nv-bg-selected)'
                        : 'transparent',
                    ['--nv-row-bg-hover' as string]: cs
                      ? isConnSelected
                        ? cs.rowBgSelected
                        : cs.rowBgHover
                      : isConnSelected
                        ? 'var(--nv-bg-selected)'
                        : 'var(--nv-bg-grid-hover)',
                    border: cs
                      ? `1px solid ${isConnSelected ? cs.rowBorderSelected : cs.rowBorder}`
                      : '1px solid transparent',
                    borderLeft: cs ? `4px solid ${cs.hex}` : '4px solid transparent',
                    color: cs ? cs.rowText : undefined,
                  }}
                  className="nv-conn-row flex items-center gap-1.5 px-1.5 py-[5px] mx-1.5 my-[3px] rounded-[6px] cursor-pointer transition-colors"
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleConnection(conn);
                    }}
                    className="w-4 h-4 flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  </button>

                  <div className="relative shrink-0">
                    <EngineIcon engine={conn.engine} size={17} />
                    {isOpen && (
                      <span
                        className="absolute -bottom-0.5 -right-0.5 w-[7px] h-[7px] rounded-full"
                        style={{
                          background: 'var(--nv-green)',
                          boxShadow: '0 0 0 1.5px var(--nv-bg-sidebar)',
                        }}
                      />
                    )}
                  </div>

                  <span title={conn.name} className="truncate flex-1 font-medium">{conn.name}</span>

                  {cs && (
                    <span
                      data-testid={`conn-color-dot-${conn.id}`}
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        background: cs.hex,
                        boxShadow:
                          theme === 'dark'
                            ? '0 0 0 1.5px rgba(0, 0, 0, 0.45)'
                            : '0 0 0 1.5px rgba(255, 255, 255, 0.85)',
                      }}
                    />
                  )}

                  {conn.readOnly && (
                    <span
                      data-testid={`conn-readonly-badge-${conn.id}`}
                      title="已开启只读保护模式"
                      className="shrink-0"
                      style={{ color: 'var(--nv-amber)' }}
                    >
                      <Lock size={11} />
                    </span>
                  )}

                  {isLoading && (
                    <RefreshCw size={11} className="animate-spin opacity-60" />
                  )}
                </div>

                {isExpanded && isOpen && (
                  <div
                    className={cs ? 'ml-[15px] pl-2 mt-0.5 mb-1' : 'pl-3'}
                    style={cs ? { borderLeft: `2px solid ${cs.guideBorder}` } : undefined}
                  >
                    {dbs.map((db) => {
                      const dbNodeId = `db:${conn.id}:${db.name}`;
                      const dbExpanded = Boolean(expandedNodes[dbNodeId]);
                      const summary = summaryByConnDb[`${conn.id}::${db.name}`];
                      const isDbSelected =
                        selection?.type === 'database' &&
                        selection.connectionId === conn.id &&
                        selection.database === db.name;

                      const filteredTables = (summary?.tables || []).filter(
                        (t) => !q || t.name.toLowerCase().includes(q)
                      );
                      const filteredViews = (summary?.views || []).filter(
                        (v) => !q || v.name.toLowerCase().includes(q)
                      );

                      return (
                        <div key={db.name}>
                          <div
                            data-testid={`tree-db-${conn.id}-${db.name}`}
                            onClick={() =>
                              setSelection({
                                type: 'database',
                                connectionId: conn.id,
                                database: db.name,
                              })
                            }
                            onDoubleClick={() => handleToggleDatabase(conn, db.name)}
                            onContextMenu={(e) => openDatabaseMenu(e, conn, db.name)}
                            style={{
                              background: isDbSelected
                                ? 'var(--nv-bg-selected)'
                                : 'transparent',
                            }}
                            className="flex items-center gap-1.5 px-1.5 py-1 mx-1 rounded-[6px] cursor-pointer hover:bg-[var(--nv-bg-grid-hover)] transition-colors"
                          >
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleDatabase(conn, db.name);
                              }}
                              className="w-4 h-4 flex items-center justify-center opacity-70 cursor-pointer"
                            >
                              {dbExpanded ? (
                                <ChevronDown size={12} />
                              ) : (
                                <ChevronRight size={12} />
                              )}
                            </button>
                            <Database
                              size={13}
                              fill={summary ? 'currentColor' : 'none'}
                              fillOpacity={summary ? 0.14 : 0}
                              style={{
                                color: summary
                                  ? 'var(--nv-icon-green)'
                                  : 'var(--nv-text-muted)',
                              }}
                            />
                            <span title={db.name} className="truncate flex-1">{db.name}</span>
                            {db.tableCount !== undefined && (
                              <span
                                className="text-[10px] px-1 rounded"
                                style={{ color: 'var(--nv-text-muted)' }}
                              >
                                {db.tableCount}
                              </span>
                            )}
                          </div>

                          {dbExpanded && conn.engine !== 'redis' && summary && (
                            <div className="pl-3">
                              {/* Tables folder */}
                              <div>
                                <div
                                  onClick={() => {
                                    toggleExpandNode(`cat:${conn.id}:${db.name}:tables`);
                                    setSelection({
                                      type: 'category',
                                      connectionId: conn.id,
                                      database: db.name,
                                      category: 'tables',
                                    });
                                  }}
                                  className="flex items-center gap-1.5 px-1.5 py-0.5 mx-1 rounded-[6px] cursor-pointer hover:bg-[var(--nv-bg-grid-hover)] transition-colors"
                                >
                                  {expandedNodes[`cat:${conn.id}:${db.name}:tables`] ? (
                                    <ChevronDown size={11} className="opacity-70" />
                                  ) : (
                                    <ChevronRight size={11} className="opacity-70" />
                                  )}
                                  {expandedNodes[`cat:${conn.id}:${db.name}:tables`] ? (
                                    <FolderOpen
                                      size={13}
                                      fill="currentColor"
                                      fillOpacity={0.15}
                                      style={{ color: 'var(--nv-icon-blue)' }}
                                    />
                                  ) : (
                                    <Folder
                                      size={13}
                                      fill="currentColor"
                                      fillOpacity={0.15}
                                      style={{ color: 'var(--nv-icon-blue)' }}
                                    />
                                  )}
                                  <span>
                                    {conn.engine === 'elasticsearch' ? '索引' : '表'} ({filteredTables.length})
                                  </span>
                                </div>

                                {expandedNodes[`cat:${conn.id}:${db.name}:tables`] && (
                                  <div className="pl-4">
                                    {filteredTables.map((tbl) => {
                                      const isTblSel =
                                        selection?.type === 'table' &&
                                        selection.connectionId === conn.id &&
                                        selection.database === db.name &&
                                        selection.name === tbl.name;
                                      return (
                                        <div
                                          key={tbl.name}
                                          data-testid={`tree-table-${conn.id}-${tbl.name}`}
                                          onClick={() =>
                                            setSelection({
                                              type: 'table',
                                              connectionId: conn.id,
                                              database: db.name,
                                              name: tbl.name,
                                              schema: tbl.schema,
                                            })
                                          }
                                          onDoubleClick={() =>
                                            openTableTab(conn.id, db.name, tbl.name, tbl.schema)
                                          }
                                          onContextMenu={(e) =>
                                            openTableMenu(e, conn, db.name, tbl.name, tbl.schema)
                                          }
                                          style={{
                                            background: isTblSel
                                              ? 'var(--nv-bg-selected)'
                                              : 'transparent',
                                          }}
                                          className="flex items-center justify-between gap-1.5 px-1.5 py-0.5 mx-1 rounded-[6px] cursor-pointer hover:bg-[var(--nv-bg-grid-hover)] transition-colors"
                                        >
                                          <span className="flex items-center gap-1.5 min-w-0">
                                            <Table2
                                              size={12}
                                              className="shrink-0"
                                              style={{ color: 'var(--nv-icon-blue)' }}
                                            />
                                            <span title={tbl.name} className="truncate">{tbl.name}</span>
                                          </span>
                                          {tbl.rowCount !== undefined && (
                                            <span
                                              className="text-[10px] shrink-0"
                                              style={{ color: 'var(--nv-text-muted)' }}
                                            >
                                              {tbl.rowCount}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              {/* Views folder */}
                              <div>
                                <div
                                  onClick={() => {
                                    toggleExpandNode(`cat:${conn.id}:${db.name}:views`);
                                    setSelection({
                                      type: 'category',
                                      connectionId: conn.id,
                                      database: db.name,
                                      category: 'views',
                                    });
                                  }}
                                  className="flex items-center gap-1.5 px-1.5 py-0.5 mx-1 rounded-[6px] cursor-pointer hover:bg-[var(--nv-bg-grid-hover)] transition-colors"
                                >
                                  {expandedNodes[`cat:${conn.id}:${db.name}:views`] ? (
                                    <ChevronDown size={11} className="opacity-70" />
                                  ) : (
                                    <ChevronRight size={11} className="opacity-70" />
                                  )}
                                  <Eye size={13} style={{ color: 'var(--nv-icon-teal)' }} />
                                  <span>
                                    {conn.engine === 'elasticsearch' ? '别名' : '视图'} ({filteredViews.length})
                                  </span>
                                </div>

                                {expandedNodes[`cat:${conn.id}:${db.name}:views`] && (
                                  <div className="pl-4">
                                    {filteredViews.map((v) => {
                                      const isViewSel =
                                        selection?.type === 'view' &&
                                        selection.connectionId === conn.id &&
                                        selection.database === db.name &&
                                        selection.name === v.name;
                                      return (
                                        <div
                                          key={v.name}
                                          onClick={() =>
                                            setSelection({
                                              type: 'view',
                                              connectionId: conn.id,
                                              database: db.name,
                                              name: v.name,
                                              schema: v.schema,
                                            })
                                          }
                                          onDoubleClick={() =>
                                            openTableTab(conn.id, db.name, v.name, v.schema)
                                          }
                                          style={{
                                            background: isViewSel
                                              ? 'var(--nv-bg-selected)'
                                              : 'transparent',
                                          }}
                                          className="flex items-center gap-1.5 px-1.5 py-0.5 mx-1 rounded-[6px] cursor-pointer hover:bg-[var(--nv-bg-grid-hover)] transition-colors"
                                        >
                                          <Eye size={12} className="shrink-0" style={{ color: 'var(--nv-icon-teal)' }} />
                                          <span title={v.name} className="truncate">{v.name}</span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              {/* Functions */}
                              <div
                                onClick={() => {
                                  toggleExpandNode(`cat:${conn.id}:${db.name}:functions`);
                                  setSelection({
                                    type: 'category',
                                    connectionId: conn.id,
                                    database: db.name,
                                    category: 'functions',
                                  });
                                }}
                                className="flex items-center gap-1.5 px-1.5 py-0.5 mx-1 rounded-[6px] cursor-pointer hover:bg-[var(--nv-bg-grid-hover)] transition-colors"
                              >
                                <ChevronRight size={11} className="opacity-50" />
                                <SquareFunction size={13} style={{ color: 'var(--nv-icon-purple)' }} />
                                <span>函数 ({summary.functions.length})</span>
                              </div>

                              {/* Triggers */}
                              <div>
                                <div
                                  onClick={() => {
                                    toggleExpandNode(`cat:${conn.id}:${db.name}:triggers`);
                                    setSelection({
                                      type: 'category',
                                      connectionId: conn.id,
                                      database: db.name,
                                      category: 'triggers',
                                    });
                                  }}
                                  className="flex items-center gap-1.5 px-1.5 py-0.5 mx-1 rounded-[6px] cursor-pointer hover:bg-[var(--nv-bg-grid-hover)] transition-colors"
                                >
                                  {expandedNodes[`cat:${conn.id}:${db.name}:triggers`] ? (
                                    <ChevronDown size={11} className="opacity-70" />
                                  ) : (
                                    <ChevronRight size={11} className="opacity-70" />
                                  )}
                                  <Zap size={13} style={{ color: 'var(--nv-icon-orange)' }} />
                                  <span>触发器 ({summary.triggers.length})</span>
                                </div>
                                {expandedNodes[`cat:${conn.id}:${db.name}:triggers`] && (
                                  <div className="pl-4">
                                    {summary.triggers.map((tr) => {
                                      const isTrigSel =
                                        selection?.type === 'trigger' &&
                                        selection.connectionId === conn.id &&
                                        selection.database === db.name &&
                                        selection.name === tr.name;
                                      return (
                                        <div
                                          key={tr.name}
                                          onClick={() =>
                                            setSelection({
                                              type: 'trigger',
                                              connectionId: conn.id,
                                              database: db.name,
                                              name: tr.name,
                                            })
                                          }
                                          style={{
                                            background: isTrigSel
                                              ? 'var(--nv-bg-selected)'
                                              : 'transparent',
                                          }}
                                          className="flex items-center gap-1.5 px-1.5 py-0.5 mx-1 rounded-[6px] cursor-pointer hover:bg-[var(--nv-bg-grid-hover)] transition-colors"
                                        >
                                          <Zap size={12} className="shrink-0" style={{ color: 'var(--nv-icon-orange)' }} />
                                          <span title={tr.name} className="truncate">{tr.name}</span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          };

          const countAllConns = (node: FolderTreeNode): number => {
            let total = node.connections.length;
            node.children.forEach((child) => {
              total += countAllConns(child);
            });
            return total;
          };

          const renderFolderBranch = (node: FolderTreeNode, depth = 0): React.ReactNode => {
            const folderKey = `folder:${node.fullPath}`;
            const isCollapsed = expandedNodes[folderKey] === false;
            const isDropTarget = dropTargetPath === node.fullPath;
            const childFolders = Array.from(node.children.values()).sort((a, b) =>
              a.name.localeCompare(b.name, 'zh-CN')
            );
            const totalCount = countAllConns(node);

            return (
              <div key={node.fullPath} style={{ paddingLeft: depth > 0 ? 10 : 0 }}>
                <div
                  data-testid={`tree-folder-${node.fullPath}`}
                  onClick={() => setExpandNode(folderKey, isCollapsed)}
                  onContextMenu={(e) => openFolderMenu(e, node.fullPath)}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('text/navicat-conn-id')) {
                      e.preventDefault();
                      setDropTargetPath(node.fullPath);
                    }
                  }}
                  onDragLeave={() => {
                    if (dropTargetPath === node.fullPath) setDropTargetPath(null);
                  }}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setDropTargetPath(null);
                    const cid = e.dataTransfer.getData('text/navicat-conn-id');
                    if (cid) {
                      await moveConnectionToFolder(cid, node.fullPath);
                      setExpandNode(folderKey, true);
                    }
                  }}
                  style={{
                    background: isDropTarget ? 'var(--nv-accent-soft)' : 'transparent',
                    outline: isDropTarget ? '1px dashed var(--nv-accent)' : 'none',
                    color: 'var(--nv-text-secondary)',
                  }}
                  className="flex items-center gap-1 px-2 py-1 mx-1 rounded-[6px] cursor-pointer hover:bg-[var(--nv-bg-grid-hover)] select-none transition-colors"
                >
                  {isCollapsed ? (
                    <ChevronRight size={12} className="shrink-0 opacity-75" />
                  ) : (
                    <ChevronDown size={12} className="shrink-0 opacity-75" />
                  )}
                  {isCollapsed ? (
                    <Folder
                      size={14}
                      className="shrink-0"
                      fill="currentColor"
                      fillOpacity={0.18}
                      style={{ color: 'var(--nv-icon-blue)' }}
                    />
                  ) : (
                    <FolderOpen
                      size={14}
                      className="shrink-0"
                      fill="currentColor"
                      fillOpacity={0.16}
                      style={{ color: 'var(--nv-icon-blue)' }}
                    />
                  )}
                  <span title={node.fullPath} className="truncate flex-1 font-semibold text-[11.5px]">
                    {node.name}
                  </span>
                  <span
                    className="text-[10px] px-1 rounded"
                    style={{ color: 'var(--nv-text-muted)' }}
                  >
                    {totalCount}
                  </span>
                </div>

                {!isCollapsed && (
                  <div className="pl-2">
                    {childFolders.map((cf) => renderFolderBranch(cf, depth + 1))}
                    {node.connections.map((c) => renderConnItem(c))}
                  </div>
                )}
              </div>
            );
          };

          const topFolders = Array.from(folderTree.children.values()).sort((a, b) =>
            a.name.localeCompare(b.name, 'zh-CN')
          );

          return (
            <>
              {topFolders.map((fn) => renderFolderBranch(fn, 0))}
              {folderTree.connections.map((c) => renderConnItem(c))}

              {draggingConnId && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropTargetPath('__ROOT__');
                  }}
                  onDragLeave={() => {
                    if (dropTargetPath === '__ROOT__') setDropTargetPath(null);
                  }}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setDropTargetPath(null);
                    const cid = e.dataTransfer.getData('text/navicat-conn-id');
                    if (cid) await moveConnectionToFolder(cid, '');
                  }}
                  className="mx-2 mt-2 py-2 px-2 text-center text-[11px] rounded border border-dashed"
                  style={{
                    borderColor:
                      dropTargetPath === '__ROOT__'
                        ? 'var(--nv-accent)'
                        : 'var(--nv-border)',
                    background:
                      dropTargetPath === '__ROOT__'
                        ? 'var(--nv-accent-soft)'
                        : 'transparent',
                    color: 'var(--nv-text-secondary)',
                  }}
                >
                  拖放至此移出文件夹（根目录）
                </div>
              )}
            </>
          );
        })()}
      </div>

      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={() => setCtxMenu(null)}
        />
      )}

      {/* In-app Folder Management Dialog (macOS Frosted Glass Sheet, Electron safe) */}
      {folderModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-3"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setFolderModal(null);
          }}
        >
          <div
            data-testid="folder-action-modal"
            className="nv-glass nv-sheet-in w-full max-w-sm rounded-[12px] p-4 space-y-3"
            style={{ color: 'var(--nv-text)' }}
          >
            <div className="font-semibold text-[13px]">
              {folderModal.mode === 'create' &&
                (folderModal.parentPath
                  ? `在「${folderModal.parentPath}」下新建子文件夹`
                  : '新建连接文件夹')}
              {folderModal.mode === 'rename' && `重命名文件夹: ${folderModal.oldPath}`}
              {folderModal.mode === 'move' && `移动连接「${folderModal.conn.name}」到文件夹`}
              {folderModal.mode === 'delete' && `移除文件夹「${folderModal.folderPath}」`}
            </div>

            {folderModal.mode === 'delete' ? (
              <div className="text-[12px]" style={{ color: 'var(--nv-text-secondary)' }}>
                将删除此目录分类，目录下的所有连接会自动上移并完整保留，不会被删除。
              </div>
            ) : (
              <div className="space-y-1.5">
                <input
                  data-testid="folder-modal-input"
                  autoFocus
                  list="nv-folder-suggestions"
                  value={folderInput}
                  onChange={(e) => setFolderInput(e.target.value)}
                  onKeyDown={async (e) => {
                    if (e.key !== 'Enter') return;
                    if (folderModal.mode === 'create' && folderInput.trim()) {
                      const target = folderModal.parentPath
                        ? `${folderModal.parentPath}/${folderInput.trim()}`
                        : folderInput.trim();
                      await createFolder(target);
                      setFolderModal(null);
                    } else if (folderModal.mode === 'rename' && folderInput.trim()) {
                      await renameFolder(folderModal.oldPath, folderInput.trim());
                      setFolderModal(null);
                    } else if (folderModal.mode === 'move') {
                      await moveConnectionToFolder(folderModal.conn.id, folderInput.trim());
                      setFolderModal(null);
                    }
                  }}
                  placeholder={
                    folderModal.mode === 'move'
                      ? '输入目录路径，或留空移回根目录'
                      : '输入文件夹名称（支持多级如 生产环境/核心库）'
                  }
                  className="nv-input w-full"
                />
                <datalist id="nv-folder-suggestions">
                  {folders.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button className="nv-btn" onClick={() => setFolderModal(null)}>
                取消
              </button>
              <button
                data-testid="folder-modal-confirm-btn"
                className="nv-btn nv-btn-primary"
                onClick={async () => {
                  if (folderModal.mode === 'create') {
                    if (!folderInput.trim()) return;
                    const target = folderModal.parentPath
                      ? `${folderModal.parentPath}/${folderInput.trim()}`
                      : folderInput.trim();
                    await createFolder(target);
                  } else if (folderModal.mode === 'rename') {
                    if (!folderInput.trim()) return;
                    await renameFolder(folderModal.oldPath, folderInput.trim());
                  } else if (folderModal.mode === 'move') {
                    await moveConnectionToFolder(folderModal.conn.id, folderInput.trim());
                  } else if (folderModal.mode === 'delete') {
                    await deleteFolder(folderModal.folderPath);
                  }
                  setFolderModal(null);
                }}
              >
                {folderModal.mode === 'delete' ? '确认移除' : '确定'}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
});

SidebarTree.displayName = 'SidebarTree';
