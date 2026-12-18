import React, { useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  Eye,
  LayoutGrid,
  List,
  Plus,
  RefreshCw,
  Search,
  SquareFunction,
  Table2,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch, formatBytes } from '../../utils/api';
import { confirmDialog } from '../../utils/dialog';
import { EngineIcon } from '../common/EngineIcon';

type ObjectKind = 'table' | 'view' | 'trigger' | 'function';

function getObjectColor(kind: ObjectKind): string {
  switch (kind) {
    case 'view':
      return 'var(--nv-icon-teal)';
    case 'trigger':
      return 'var(--nv-icon-orange)';
    case 'function':
      return 'var(--nv-icon-purple)';
    default:
      return 'var(--nv-icon-blue)';
  }
}

function renderObjectIcon(kind: ObjectKind, size: number) {
  const color = getObjectColor(kind);
  switch (kind) {
    case 'view':
      return <Eye size={size} style={{ color }} />;
    case 'trigger':
      return <Zap size={size} style={{ color }} />;
    case 'function':
      return <SquareFunction size={size} style={{ color }} />;
    default:
      return <Table2 size={size} style={{ color }} />;
  }
}

export const ObjectsView: React.FC = React.memo(() => {
  const {
    connections,
    openIds,
    databasesByConn,
    summaryByConnDb,
    selection,
    openConnection,
    loadDatabases,
    loadDatabaseSummary,
    openTableTab,
    openTableDesignTab,
    openQueryTab,
    openRedisTab,
    openEsConsoleTab,
    setExpandNode,
    setSelection,
    setModal,
    notify,
  } = useAppStore(
    useShallow((s) => ({
      connections: s.connections,
      openIds: s.openIds,
      databasesByConn: s.databasesByConn,
      summaryByConnDb: s.summaryByConnDb,
      selection: s.selection,
      openConnection: s.openConnection,
      loadDatabases: s.loadDatabases,
      loadDatabaseSummary: s.loadDatabaseSummary,
      openTableTab: s.openTableTab,
      openTableDesignTab: s.openTableDesignTab,
      openQueryTab: s.openQueryTab,
      openRedisTab: s.openRedisTab,
      openEsConsoleTab: s.openEsConsoleTab,
      setExpandNode: s.setExpandNode,
      setSelection: s.setSelection,
      setModal: s.setModal,
      notify: s.notify,
    }))
  );

  const [viewMode, setViewMode] = useState<'details' | 'grid'>('details');
  const [search, setSearch] = useState('');
  const [selectedRow, setSelectedRow] = useState<string | null>(null);

  const activeConnId = selection?.connectionId;
  const activeConn = connections.find((c) => c.id === activeConnId);
  const dbs = activeConnId ? databasesByConn[activeConnId] || [] : [];
  const activeDb = selection?.database || '';

  const summary =
    activeConnId && activeDb
      ? summaryByConnDb[`${activeConnId}::${activeDb}`]
      : undefined;

  const category = selection?.category || 'tables';

  const items = useMemo(() => {
    if (!summary) return [];
    const q = search.trim().toLowerCase();
    if (category === 'views') {
      return summary.views
        .filter((v) => !q || v.name.toLowerCase().includes(q))
        .map((v) => ({
          kind: 'view' as const,
          name: v.name,
          schema: v.schema,
          rows: '-',
          engine: 'VIEW',
          size: '-',
          comment: v.definition?.slice(0, 80) || '',
        }));
    }
    if (category === 'triggers') {
      return summary.triggers
        .filter((t) => !q || t.name.toLowerCase().includes(q))
        .map((t) => ({
          kind: 'trigger' as const,
          name: t.name,
          schema: undefined,
          rows: '-',
          engine: `${t.timing} ${t.event}`,
          size: '-',
          comment: `On ${t.tableName}`,
        }));
    }
    if (category === 'functions') {
      return summary.functions
        .filter((f) => !q || f.name.toLowerCase().includes(q))
        .map((f) => ({
          kind: 'function' as const,
          name: f.name,
          schema: f.schema,
          rows: '-',
          engine: f.type,
          size: '-',
          comment: f.returnType || '',
        }));
    }
    return summary.tables
      .filter((t) => !q || t.name.toLowerCase().includes(q))
      .map((t) => ({
        kind: 'table' as const,
        name: t.name,
        schema: t.schema,
        rows: t.rowCount !== undefined ? String(t.rowCount) : '-',
        engine: t.engine || '-',
        size: formatBytes(t.dataLength),
        comment: t.comment || '',
      }));
  }, [summary, category, search]);

  const handleOpenSelected = (name?: string, schema?: string) => {
    if (!activeConnId || !activeDb || !name) return;
    if (activeConn?.engine === 'redis') {
      openRedisTab(activeConnId, activeDb);
      return;
    }
    if (category === 'tables' || category === 'views') {
      openTableTab(activeConnId, activeDb, name, schema);
    }
  };

  const handleDeleteSelected = async () => {
    if (!activeConnId || !activeDb || !selectedRow || category !== 'tables') return;
    const targetTable = selectedRow;
    const ok = await confirmDialog({
      title: '删除表',
      message: `确定永久删除表「${targetTable}」吗？表结构与数据将无法恢复。`,
      confirmLabel: '删除表',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(
        `/api/objects/${activeConnId}/${encodeURIComponent(activeDb)}/tables/${encodeURIComponent(targetTable)}`,
        { method: 'DELETE' }
      );
      await loadDatabaseSummary(activeConnId, activeDb);
      setSelectedRow((prev) => (prev === targetTable ? null : prev));
      notify('success', '表已删除', targetTable);
    } catch (err) {
      notify('error', '删除表失败', err instanceof Error ? err.message : String(err));
    }
  };

  if (!activeConn) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <img
          src="./favicon.png"
          alt="SQLGod"
          className="w-12 h-12 rounded-[11px] mb-3 object-contain opacity-90 shadow-sm"
        />
        <div className="text-[14px] font-semibold mb-1">欢迎使用 SQLGod</div>
        <div className="text-[12px] mb-4" style={{ color: 'var(--nv-text-secondary)' }}>
          请先新建数据库连接，或在左侧连接树中打开已有连接。
        </div>
        <button
          onClick={() => setModal({ type: 'connection' })}
          className="nv-btn nv-btn-primary"
        >
          <Plus size={13} />
          新建连接
        </button>
      </div>
    );
  }

  const isConnOpen = openIds.includes(activeConn.id);

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Sub-toolbar matching Navicat Objects toolbar */}
      <div
        style={{
          background: 'var(--nv-bg-panel)',
          borderBottom: '1px solid var(--nv-border)',
        }}
        className="px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0 flex-wrap"
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            disabled={!selectedRow || (category !== 'tables' && category !== 'views')}
            onClick={() => {
              const found = items.find((i) => i.name === selectedRow);
              handleOpenSelected(found?.name, found?.schema);
            }}
            className="nv-btn"
          >
            <Table2 size={13} />
            打开
          </button>

          <button
            disabled={!selectedRow || category !== 'tables'}
            onClick={() => {
              const found = items.find((i) => i.name === selectedRow);
              if (found && activeConnId) {
                openTableDesignTab(activeConnId, activeDb, found.name, found.schema);
              }
            }}
            className="nv-btn"
          >
            <Edit3 size={13} />
            设计表
          </button>

          <button
            disabled={!isConnOpen || !activeDb}
            onClick={() => activeConnId && activeDb && openTableDesignTab(activeConnId, activeDb)}
            className="nv-btn"
          >
            <Plus size={13} />
            新建表
          </button>

          <button
            disabled={!selectedRow || category !== 'tables'}
            onClick={handleDeleteSelected}
            className="nv-btn"
          >
            <Trash2 size={13} />
            删除
          </button>

          <div className="h-4 mx-0.5" style={{ borderLeft: '1px solid var(--nv-border)' }} />

          <button
            disabled={!isConnOpen || !activeDb}
            onClick={() =>
              activeConnId &&
              activeDb &&
              setModal({
                type: 'import',
                connectionId: activeConnId,
                database: activeDb,
                tableName: selectedRow || undefined,
              })
            }
            className="nv-btn"
          >
            <Upload size={13} />
            导入
          </button>

          <button
            disabled={!isConnOpen || !activeDb || !selectedRow}
            onClick={() =>
              activeConnId &&
              activeDb &&
              setModal({
                type: 'export',
                connectionId: activeConnId,
                database: activeDb,
                tableName: selectedRow || undefined,
              })
            }
            className="nv-btn"
          >
            <Download size={13} />
            导出
          </button>

          <button
            disabled={!isConnOpen}
            onClick={() => {
              if (!activeConnId) return;
              if (activeDb) {
                void loadDatabaseSummary(activeConnId, activeDb);
              } else {
                void loadDatabases(activeConnId);
              }
            }}
            className="nv-btn"
          >
            <RefreshCw size={13} />
            刷新
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search
              size={12}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--nv-text-muted)' }}
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && search) {
                  e.preventDefault();
                  e.stopPropagation();
                  setSearch('');
                }
              }}
              placeholder={`筛选${category === 'views' ? '视图' : category === 'functions' ? '函数' : category === 'triggers' ? '触发器' : '表'}...`}
              className="nv-input !pl-7 !pr-7 w-44"
            />
            {search && (
              <button
                type="button"
                aria-label="清除筛选"
                title="清除筛选 (Esc)"
                onClick={() => setSearch('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer"
                style={{ color: 'var(--nv-text-muted)' }}
              >
                <X size={11} />
              </button>
            )}
          </div>

          <div className="nv-segmented">
            <button
              onClick={() => setViewMode('details')}
              title="详细信息视图"
              className={`nv-segmented-btn ${viewMode === 'details' ? 'active' : ''}`}
            >
              <List size={13} />
            </button>
            <button
              onClick={() => setViewMode('grid')}
              title="图标网格视图"
              className={`nv-segmented-btn ${viewMode === 'grid' ? 'active' : ''}`}
            >
              <LayoutGrid size={13} />
            </button>
          </div>
        </div>
      </div>

      {/* Category segmented strip */}
      <div
        style={{
          background: 'var(--nv-bg-chrome)',
          borderBottom: '1px solid var(--nv-border)',
        }}
        className="px-3 h-8 flex items-center justify-between text-[11.5px] shrink-0"
      >
        <div className="flex items-center gap-1">
          {(
            [
              ['tables', '表'],
              ['views', '视图'],
              ['functions', '函数'],
              ['triggers', '触发器'],
            ] as const
          ).map(([cat, label]) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                disabled={!isConnOpen || !activeDb}
                onClick={() => {
                  if (!activeDb) return;
                  setSelection({
                    type: 'category',
                    connectionId: activeConn.id,
                    database: activeDb,
                    category: cat,
                  });
                }}
                className="px-2.5 py-0.5 rounded-[6px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                style={{
                  background: active ? 'var(--nv-accent-soft)' : 'transparent',
                  color: active ? 'var(--nv-accent)' : 'var(--nv-text-secondary)',
                  fontWeight: active ? 600 : 400,
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          {activeConn.engine === 'elasticsearch' && (
            <button
              data-testid="objects-open-es-console-btn"
              onClick={() => openEsConsoleTab(activeConn.id)}
              className="text-[11px] font-medium hover:underline cursor-pointer"
              style={{ color: 'var(--nv-icon-teal)' }}
            >
              + 打开 ES 控制台 (Dev Tools)
            </button>
          )}
          <button
            onClick={() =>
              openQueryTab({
                connectionId: activeConn.id,
                database: activeDb || undefined,
              })
            }
            className="text-[11px] hover:underline cursor-pointer"
            style={{ color: 'var(--nv-accent)' }}
          >
            + 打开 SQL 查询控制台
          </button>
        </div>
      </div>

      {/* Main Object Listing */}
      {!isConnOpen ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6">
          <EngineIcon engine={activeConn.engine} size={32} className="mb-2.5" />
          <div className="text-[13px] font-medium mb-2">
            连接 "{activeConn.name}" 尚未打开
          </div>
          <button
            onClick={() => openConnection(activeConn.id)}
            className="nv-btn nv-btn-primary"
          >
            打开连接
          </button>
        </div>
      ) : !activeDb ? (
        <div
          data-testid="objects-select-db-prompt"
          className="flex-1 flex flex-col items-center justify-center p-6 text-center"
        >
          <div className="text-[13px] font-medium mb-1.5">
            连接 &quot;{activeConn.name}&quot; 已打开（共 {dbs.length} 个数据库）
          </div>
          <div className="text-[12px]" style={{ color: 'var(--nv-text-secondary)' }}>
            请在左侧连接树中双击需要打开的数据库。
          </div>
        </div>
      ) : activeConn.engine === 'redis' ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6">
          <div className="text-[13px] mb-2">
            Redis 连接 "{activeConn.name}" — 请选择数据库（db0–db15）浏览键值。
          </div>
          <button
            onClick={() => openRedisTab(activeConn.id, activeDb || 'db0')}
            className="nv-btn nv-btn-primary"
          >
            打开 Redis 键值浏览器 ({activeDb || 'db0'})
          </button>
        </div>
      ) : !summary ? (
        <div
          data-testid="objects-open-db-prompt"
          className="flex-1 flex flex-col items-center justify-center p-6 text-center"
        >
          <div className="text-[13px] font-medium mb-2">
            数据库 &quot;{activeDb}&quot; 尚未打开
          </div>
          <button
            data-testid="objects-open-db-btn"
            onClick={async () => {
              setExpandNode(`db:${activeConn.id}:${activeDb}`, true);
              await loadDatabaseSummary(activeConn.id, activeDb);
              setExpandNode(`cat:${activeConn.id}:${activeDb}:tables`, true);
            }}
            className="nv-btn nv-btn-primary"
          >
            打开数据库
          </button>
        </div>
      ) : viewMode === 'details' ? (
        <div
          className="flex-1 overflow-auto"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && selectedRow) {
              const found = items.find((i) => i.name === selectedRow);
              if (found) {
                e.preventDefault();
                handleOpenSelected(found.name, found.schema);
              }
            }
          }}
        >
          <table className="w-full border-collapse text-[12px]">
            <thead
              style={{
                background: 'var(--nv-bg-grid-header)',
                borderBottom: '1px solid var(--nv-border)',
              }}
              className="sticky top-0 z-10 text-left"
            >
              <tr>
                <th className="px-3 py-1.5 font-semibold w-[280px]">名称</th>
                {category === 'tables' && (
                  <th className="px-3 py-1.5 font-semibold w-[90px] text-right">行数</th>
                )}
                <th className="px-3 py-1.5 font-semibold w-[130px]">引擎 / 类型</th>
                <th className="px-3 py-1.5 font-semibold w-[100px]">数据大小</th>
                <th className="px-3 py-1.5 font-semibold">注释 / 定义</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) => {
                const isSel = selectedRow === item.name;
                return (
                  <tr
                    key={item.name}
                    tabIndex={0}
                    aria-selected={isSel}
                    onClick={() => {
                      setSelectedRow(item.name);
                      if (item.kind === 'table' || item.kind === 'view' || item.kind === 'trigger') {
                        setSelection({
                          type: item.kind,
                          connectionId: activeConn.id,
                          database: activeDb,
                          name: item.name,
                          schema: item.schema,
                        });
                      }
                    }}
                    onDoubleClick={() => handleOpenSelected(item.name, item.schema)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        handleOpenSelected(item.name, item.schema);
                      }
                    }}
                    style={{
                      background: isSel
                        ? 'var(--nv-bg-selected)'
                        : idx % 2 === 1
                          ? 'var(--nv-bg-grid-stripe)'
                          : 'var(--nv-bg-surface)',
                      borderBottom: '1px solid var(--nv-border-light)',
                    }}
                    className="cursor-pointer hover:bg-[var(--nv-bg-grid-hover)] focus:outline-none"
                  >
                    <td className="px-3 py-1.5 font-medium flex items-center gap-2">
                      {renderObjectIcon(item.kind, 13)}
                      <span>{item.name}</span>
                    </td>
                    {category === 'tables' && (
                      <td className="px-3 py-1.5 text-right nv-mono">{item.rows}</td>
                    )}
                    <td className="px-3 py-1.5" style={{ color: 'var(--nv-text-secondary)' }}>
                      {item.engine}
                    </td>
                    <td className="px-3 py-1.5 nv-mono" style={{ color: 'var(--nv-text-secondary)' }}>
                      {item.size}
                    </td>
                    <td className="px-3 py-1.5 truncate max-w-[400px]" style={{ color: 'var(--nv-text-muted)' }}>
                      {item.comment}
                    </td>
                  </tr>
                );
              })}
              {items.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center"
                    style={{ color: 'var(--nv-text-muted)' }}
                  >
                    在 {activeDb} 中未找到匹配对象。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-4 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3 content-start">
          {items.map((item) => {
            const isSel = selectedRow === item.name;
            const iconColor = getObjectColor(item.kind);
            return (
              <div
                key={item.name}
                tabIndex={0}
                aria-selected={isSel}
                onClick={() => {
                  setSelectedRow(item.name);
                  if (item.kind === 'table' || item.kind === 'view' || item.kind === 'trigger') {
                    setSelection({
                      type: item.kind,
                      connectionId: activeConn.id,
                      database: activeDb,
                      name: item.name,
                      schema: item.schema,
                    });
                  }
                }}
                onDoubleClick={() => handleOpenSelected(item.name, item.schema)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    handleOpenSelected(item.name, item.schema);
                  }
                }}
                style={{
                  background: isSel ? 'var(--nv-bg-selected)' : 'var(--nv-bg-panel)',
                  border: `1px solid ${isSel ? 'var(--nv-accent)' : 'var(--nv-border-light)'}`,
                  boxShadow: 'var(--nv-shadow-card)',
                }}
                className="rounded-[10px] p-3 flex flex-col items-center gap-1.5 text-center cursor-pointer hover:border-[var(--nv-accent)] transition-all focus:outline-none"
              >
                <div
                  className="w-10 h-10 rounded-[10px] flex items-center justify-center"
                  style={{
                    background: `color-mix(in srgb, ${iconColor} 12%, transparent)`,
                    border: `0.5px solid color-mix(in srgb, ${iconColor} 22%, transparent)`,
                  }}
                >
                  {renderObjectIcon(item.kind, 20)}
                </div>
                <div className="font-medium text-[12px] truncate w-full">{item.name}</div>
                {category === 'tables' && (
                  <div className="text-[10.5px]" style={{ color: 'var(--nv-text-muted)' }}>
                    {item.rows} 行
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});

ObjectsView.displayName = 'ObjectsView';
