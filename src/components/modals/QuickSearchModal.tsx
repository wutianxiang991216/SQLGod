import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Database,
  DatabaseBackup,
  DatabaseZap,
  GitCompareArrows,
  Network,
  Search,
  Sparkles,
  SquareTerminal,
  Table2,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';
import { hasOpenDialog } from '../../utils/dialog';

export const QuickSearchModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const {
    connections,
    summaryByConnDb,
    openTableTab,
    openQueryTab,
    openDataSyncTab,
    openStructureSyncTab,
    openErModelTab,
    openQueryBuilderTab,
    openDataTransferTab,
    openDataGenTab,
    openChartsTab,
    openMonitorTab,
    openBackupTab,
    openUserManagerTab,
  } = useAppStore(
    useShallow((s) => ({
      connections: s.connections,
      summaryByConnDb: s.summaryByConnDb,
      openTableTab: s.openTableTab,
      openQueryTab: s.openQueryTab,
      openDataSyncTab: s.openDataSyncTab,
      openStructureSyncTab: s.openStructureSyncTab,
      openErModelTab: s.openErModelTab,
      openQueryBuilderTab: s.openQueryBuilderTab,
      openDataTransferTab: s.openDataTransferTab,
      openDataGenTab: s.openDataGenTab,
      openChartsTab: s.openChartsTab,
      openMonitorTab: s.openMonitorTab,
      openBackupTab: s.openBackupTab,
      openUserManagerTab: s.openUserManagerTab,
    }))
  );

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const items = useMemo(() => {
    const out: {
      id: string;
      label: string;
      sub: string;
      icon: React.ReactNode;
      action: () => void;
    }[] = [
      {
        id: 'act-query',
        label: '新建 SQL 查询',
        sub: '打开新的查询编辑器标签页',
        icon: <SquareTerminal size={13} style={{ color: 'var(--nv-accent)' }} />,
        action: () => openQueryTab(),
      },
      {
        id: 'act-data-sync',
        label: '数据同步 (数据对比)',
        sub: '跨库逐行对比并同步表数据',
        icon: <ArrowLeftRight size={13} style={{ color: 'var(--nv-text-secondary)' }} />,
        action: () => openDataSyncTab(),
      },
      {
        id: 'act-struct-sync',
        label: '结构同步 (结构对比)',
        sub: '对比并迁移表、视图、索引与外键',
        icon: <GitCompareArrows size={13} style={{ color: 'var(--nv-text-secondary)' }} />,
        action: () => openStructureSyncTab(),
      },
      {
        id: 'act-er',
        label: 'ER 模型设计器',
        sub: '逆向工程生成实体关系图与 DDL',
        icon: <Network size={13} style={{ color: 'var(--nv-text-secondary)' }} />,
        action: () => openErModelTab(),
      },
      {
        id: 'act-qb',
        label: '可视化查询生成器',
        sub: '拖拽表字段与 JOIN 生成 SQL',
        icon: <Workflow size={13} style={{ color: 'var(--nv-text-secondary)' }} />,
        action: () => openQueryBuilderTab(),
      },
      {
        id: 'act-transfer',
        label: '跨库数据传输',
        sub: '将表结构与全量数据跨库/跨引擎传输',
        icon: <DatabaseZap size={13} style={{ color: 'var(--nv-text-secondary)' }} />,
        action: () => openDataTransferTab(),
      },
      {
        id: 'act-datagen',
        label: '智能测试数据生成',
        sub: '自动识别外键与类型批量造数',
        icon: <Sparkles size={13} style={{ color: 'var(--nv-text-secondary)' }} />,
        action: () => openDataGenTab(),
      },
      {
        id: 'act-charts',
        label: 'BI 图表与仪表板',
        sub: 'ECharts 柱状图/折线图/饼图分析',
        icon: <BarChart3 size={13} style={{ color: 'var(--nv-text-secondary)' }} />,
        action: () => openChartsTab(),
      },
      {
        id: 'act-monitor',
        label: '服务器实时监控',
        sub: '响应延迟、连接进程与系统变量',
        icon: <Activity size={13} style={{ color: 'var(--nv-text-secondary)' }} />,
        action: () => openMonitorTab(),
      },
      {
        id: 'act-backup',
        label: '备份与还原管理器',
        sub: '创建快照与一键恢复数据库',
        icon: <DatabaseBackup size={13} style={{ color: 'var(--nv-text-secondary)' }} />,
        action: () => openBackupTab(),
      },
      {
        id: 'act-users',
        label: '用户与权限管理',
        sub: '查看角色、创建用户与 SQL 授权',
        icon: <Users size={13} style={{ color: 'var(--nv-text-secondary)' }} />,
        action: () => openUserManagerTab(),
      },
    ];

    for (const [key, sum] of Object.entries(summaryByConnDb)) {
      const [connId, db] = key.split('::');
      const conn = connections.find((c) => c.id === connId);
      for (const tbl of sum.tables) {
        out.push({
          id: `tbl:${key}:${tbl.name}`,
          label: tbl.name,
          sub: `${conn?.name || connId} • ${db} (${tbl.rowCount ?? 0} 行)`,
          icon: <Table2 size={13} style={{ color: 'var(--nv-icon-blue)' }} />,
          action: () => openTableTab(connId, db, tbl.name, tbl.schema),
        });
      }
    }

    const q = query.trim().toLowerCase();
    return q
      ? out.filter(
          (i) =>
            i.label.toLowerCase().includes(q) || i.sub.toLowerCase().includes(q)
        )
      : out;
  }, [
    query,
    connections,
    summaryByConnDb,
    openTableTab,
    openQueryTab,
    openDataSyncTab,
    openStructureSyncTab,
    openErModelTab,
    openQueryBuilderTab,
    openDataTransferTab,
    openDataGenTab,
    openChartsTab,
    openMonitorTab,
    openBackupTab,
    openUserManagerTab,
  ]);

  const visibleItems = useMemo(() => items.slice(0, 30), [items]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (visibleItems.length > 0 && activeIndex >= visibleItems.length) {
      setActiveIndex(visibleItems.length - 1);
    }
  }, [visibleItems.length, activeIndex]);

  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, visibleItems.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented || hasOpenDialog()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (visibleItems.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % visibleItems.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + visibleItems.length) % visibleItems.length);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setActiveIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setActiveIndex(visibleItems.length - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const target = visibleItems[activeIndex];
        if (target) {
          target.action();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visibleItems, activeIndex, onClose]);

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-20 p-4"
    >
      <div
        data-testid="quick-search-modal"
        style={{ color: 'var(--nv-text)' }}
        className="nv-glass nv-sheet-in w-full max-w-[520px] rounded-[12px] overflow-hidden text-[12px]"
      >
        <div
          style={{ borderBottom: '1px solid var(--nv-border)' }}
          className="px-3 py-2 flex items-center gap-2"
        >
          <Search size={14} style={{ color: 'var(--nv-text-muted)' }} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索表、视图或功能..."
            className="flex-1 bg-transparent outline-none text-[13px]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="opacity-60 hover:opacity-100 cursor-pointer text-[11px] px-1"
              title="清空搜索"
            >
              清空
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="opacity-60 hover:opacity-100 cursor-pointer"
            title="关闭 (Esc)"
          >
            <X size={14} />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto py-1">
          {visibleItems.length === 0 ? (
            <div className="py-8 text-center text-[12px]" style={{ color: 'var(--nv-text-muted)' }}>
              未找到匹配的表、视图或功能
            </div>
          ) : (
            visibleItems.map((it, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={it.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  tabIndex={-1}
                  aria-selected={isActive}
                  data-active={isActive ? 'true' : 'false'}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    it.action();
                    onClose();
                  }}
                  style={{
                    background: isActive ? 'var(--nv-accent-soft)' : 'transparent',
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left cursor-pointer transition-colors"
                >
                  <span
                    className="w-6 h-6 rounded-[6px] flex items-center justify-center shrink-0"
                    style={{
                      background: 'var(--nv-bg-panel)',
                      border: `0.5px solid ${
                        isActive
                          ? 'color-mix(in srgb, var(--nv-accent) 34%, transparent)'
                          : 'var(--nv-border-light)'
                      }`,
                    }}
                  >
                    {it.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{it.label}</div>
                    <div className="text-[10.5px] truncate" style={{ color: 'var(--nv-text-muted)' }}>
                      {it.sub}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div
          style={{
            background: 'var(--nv-bg-panel)',
            borderTop: '1px solid var(--nv-border)',
            color: 'var(--nv-text-muted)',
          }}
          className="px-3 py-1.5 flex items-center justify-between text-[11px]"
        >
          <span>↑↓ 选择 · ↵ 打开 · Esc 关闭</span>
          <span>
            {visibleItems.length} 项{items.length > 30 ? ` / 共 ${items.length} 项` : ''}
          </span>
        </div>
      </div>
    </div>
  );
};

export const NewDatabaseModal: React.FC<{
  connectionId: string;
  onClose: () => void;
}> = ({ connectionId, onClose }) => {
  const { loadDatabases, notify } = useAppStore(
    useShallow((s) => ({
      loadDatabases: s.loadDatabases,
      notify: s.notify,
    }))
  );
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        if (e.defaultPrevented || hasOpenDialog()) return;
        if (busy) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  const handleCreate = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await apiFetch(`/api/objects/${connectionId}/databases`, {
        method: 'POST',
        body: JSON.stringify({ name: name.trim() }),
      });
      await loadDatabases(connectionId);
      notify('success', '数据库已创建', name.trim());
      onClose();
    } catch (err) {
      notify('error', '创建失败', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-modal-busy={busy ? 'true' : undefined}
      onClick={() => {
        if (!busy) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--nv-bg-surface)',
          border: '1px solid var(--nv-border)',
        }}
        className="nv-sheet-in w-full max-w-[380px] rounded-[12px] shadow-2xl overflow-hidden text-[12px]"
      >
        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderBottom: '1px solid var(--nv-border)',
          }}
          className="h-9 px-3 flex items-center justify-between font-semibold"
        >
          <span className="flex items-center gap-2">
            <Database size={14} /> 新建数据库
          </span>
          <button
            type="button"
            onClick={onClose}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>

        <div className="p-4 space-y-2">
          <label className="block font-medium">数据库名称:</label>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleCreate();
              }
            }}
            placeholder="my_new_database"
            className="nv-input w-full"
          />
        </div>

        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderTop: '1px solid var(--nv-border)',
          }}
          className="px-4 py-2.5 flex justify-end gap-2"
        >
          <button type="button" onClick={onClose} className="nv-btn">
            取消
          </button>
          <button
            type="button"
            disabled={busy || !name.trim()}
            onClick={() => void handleCreate()}
            className="nv-btn nv-btn-primary"
          >
            确定
          </button>
        </div>
      </div>
    </div>
  );
};
