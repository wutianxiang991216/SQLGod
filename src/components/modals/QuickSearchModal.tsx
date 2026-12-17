import React, { useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowLeftRight,
  BarChart3,
  Database,
  GitCompare,
  Network,
  Search,
  Send,
  Sparkles,
  Table2,
  Terminal,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';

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
  } = useAppStore();

  const [query, setQuery] = useState('');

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
        icon: <Terminal size={13} style={{ color: '#0ea5e9' }} />,
        action: () => openQueryTab(),
      },
      {
        id: 'act-data-sync',
        label: '数据同步 (数据对比)',
        sub: '跨库逐行对比并同步表数据',
        icon: <ArrowLeftRight size={13} style={{ color: '#f59e0b' }} />,
        action: () => openDataSyncTab(),
      },
      {
        id: 'act-struct-sync',
        label: '结构同步 (结构对比)',
        sub: '对比并迁移表、视图、索引与外键',
        icon: <GitCompare size={13} style={{ color: '#8b5cf6' }} />,
        action: () => openStructureSyncTab(),
      },
      {
        id: 'act-er',
        label: 'ER 模型设计器',
        sub: '逆向工程生成实体关系图与 DDL',
        icon: <Network size={13} style={{ color: '#14b8a6' }} />,
        action: () => openErModelTab(),
      },
      {
        id: 'act-qb',
        label: '可视化查询生成器',
        sub: '拖拽表字段与 JOIN 生成 SQL',
        icon: <Workflow size={13} style={{ color: '#0284c7' }} />,
        action: () => openQueryBuilderTab(),
      },
      {
        id: 'act-transfer',
        label: '跨库数据传输',
        sub: '将表结构与全量数据跨库/跨引擎传输',
        icon: <Send size={13} style={{ color: '#3b82f6' }} />,
        action: () => openDataTransferTab(),
      },
      {
        id: 'act-datagen',
        label: '智能测试数据生成',
        sub: '自动识别外键与类型批量造数',
        icon: <Sparkles size={13} style={{ color: '#ec4899' }} />,
        action: () => openDataGenTab(),
      },
      {
        id: 'act-charts',
        label: 'BI 图表与仪表板',
        sub: 'ECharts 柱状图/折线图/饼图分析',
        icon: <BarChart3 size={13} style={{ color: '#f97316' }} />,
        action: () => openChartsTab(),
      },
      {
        id: 'act-monitor',
        label: '服务器实时监控',
        sub: '响应延迟、连接进程与系统变量',
        icon: <Activity size={13} style={{ color: '#ef4444' }} />,
        action: () => openMonitorTab(),
      },
      {
        id: 'act-backup',
        label: '备份与还原管理器',
        sub: '创建快照与一键恢复数据库',
        icon: <Archive size={13} style={{ color: '#059669' }} />,
        action: () => openBackupTab(),
      },
      {
        id: 'act-users',
        label: '用户与权限管理',
        sub: '查看角色、创建用户与 SQL 授权',
        icon: <Users size={13} style={{ color: '#0d9488' }} />,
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
          icon: <Table2 size={13} style={{ color: '#2b7cd3' }} />,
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
  }, [query, connections, summaryByConnDb, openTableTab, openQueryTab, openDataSyncTab, openStructureSyncTab]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/45 flex items-start justify-center pt-20 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--nv-bg-surface)',
          border: '1px solid var(--nv-border)',
        }}
        className="w-full max-w-[520px] rounded shadow-2xl overflow-hidden text-[12px]"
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
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && items[0]) {
                items[0].action();
                onClose();
              }
            }}
            placeholder="搜索表、视图或功能..."
            className="flex-1 bg-transparent outline-none text-[13px]"
          />
          <button onClick={onClose} className="opacity-60 hover:opacity-100 cursor-pointer">
            <X size={14} />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto py-1">
          {items.slice(0, 30).map((it) => (
            <button
              key={it.id}
              onClick={() => {
                it.action();
                onClose();
              }}
              className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer"
            >
              <span>{it.icon}</span>
              <div className="min-w-0 flex-1">
                <div className="font-medium truncate">{it.label}</div>
                <div className="text-[10.5px] truncate" style={{ color: 'var(--nv-text-muted)' }}>
                  {it.sub}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export const NewDatabaseModal: React.FC<{
  connectionId: string;
  onClose: () => void;
}> = ({ connectionId, onClose }) => {
  const { loadDatabases, notify } = useAppStore();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const handleCreate = async () => {
    if (!name.trim()) return;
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
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div
        style={{
          background: 'var(--nv-bg-surface)',
          border: '1px solid var(--nv-border)',
        }}
        className="w-full max-w-[380px] rounded shadow-2xl overflow-hidden text-[12px]"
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
          <button onClick={onClose} className="opacity-70 hover:opacity-100 cursor-pointer">
            <X size={14} />
          </button>
        </div>

        <div className="p-4 space-y-2">
          <label className="block font-medium">数据库名称:</label>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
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
          <button onClick={onClose} className="nv-btn">
            取消
          </button>
          <button
            disabled={busy || !name.trim()}
            onClick={handleCreate}
            className="nv-btn nv-btn-primary"
          >
            确定
          </button>
        </div>
      </div>
    </div>
  );
};
