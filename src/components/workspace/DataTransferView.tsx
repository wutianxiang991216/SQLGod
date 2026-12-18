import React, { useEffect, useState } from 'react';
import { ArrowRight, DatabaseZap, Play } from 'lucide-react';
import type { DataTransferResponse } from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';

export const DataTransferView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const {
    connections,
    databasesByConn,
    summaryByConnDb,
    openConnection,
    openIds,
    loadDatabaseSummary,
    notify,
  } = useAppStore();

  const [srcConnId, setSrcConnId] = useState(tab.connectionId || connections[0]?.id || '');
  const [tgtConnId, setTgtConnId] = useState(
    tab.targetConnectionId ||
      connections.find((c) => c.id !== srcConnId)?.id ||
      connections[0]?.id ||
      ''
  );
  const srcDbs = databasesByConn[srcConnId] || [];
  const tgtDbs = databasesByConn[tgtConnId] || [];
  const [srcDb, setSrcDb] = useState(tab.database || 'main');
  const [tgtDb, setTgtDb] = useState(tab.targetDatabase || 'main');

  const summary = summaryByConnDb[`${srcConnId}::${srcDb}`];
  const [selectedTables, setSelectedTables] = useState<Record<string, boolean>>({});
  const [selectedViews, setSelectedViews] = useState<Record<string, boolean>>({});

  const [createTable, setCreateTable] = useState(true);
  const [dropBeforeCreate, setDropBeforeCreate] = useState(true);
  const [transferData, setTransferData] = useState(true);
  const [transferIndexes, setTransferIndexes] = useState(true);
  const [transferForeignKeys, setTransferForeignKeys] = useState(true);
  const [continueOnError, setContinueOnError] = useState(true);

  const [running, setRunning] = useState(false);
  const [res, setRes] = useState<DataTransferResponse | null>(null);

  useEffect(() => {
    if (srcConnId && !openIds.includes(srcConnId)) {
      openConnection(srcConnId).catch(() => {});
    } else if (srcConnId && srcDb && !summary) {
      loadDatabaseSummary(srcConnId, srcDb).catch(() => {});
    }
    if (tgtConnId && !openIds.includes(tgtConnId)) {
      openConnection(tgtConnId).catch(() => {});
    }
  }, [srcConnId, tgtConnId, srcDb]);

  useEffect(() => {
    if (!summary) return;
    const tMap: Record<string, boolean> = {};
    summary.tables.forEach((t) => {
      tMap[t.name] = true;
    });
    setSelectedTables(tMap);
  }, [summary]);

  const handleStart = async () => {
    const tables = Object.entries(selectedTables)
      .filter(([, v]) => v)
      .map(([k]) => k);
    const views = Object.entries(selectedViews)
      .filter(([, v]) => v)
      .map(([k]) => k);
    if (tables.length === 0 && views.length === 0) return;

    setRunning(true);
    try {
      const out = await apiFetch<DataTransferResponse>('/api/premium/transfer/execute', {
        method: 'POST',
        body: JSON.stringify({
          source: { connectionId: srcConnId, database: srcDb },
          target: { connectionId: tgtConnId, database: tgtDb },
          tables,
          views,
          options: {
            createTable,
            dropBeforeCreate,
            transferData,
            transferIndexes,
            transferForeignKeys,
            continueOnError,
            useTransaction: true,
          },
        }),
      });
      setRes(out);
      await loadDatabaseSummary(tgtConnId, tgtDb).catch(() => {});
      notify(
        'success',
        '数据传输完成',
        `成功传输 ${out.succeededTables}/${out.totalTables} 张表，共 ${out.totalRows} 行`
      );
    } catch (err) {
      notify('error', '传输失败', String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div data-testid="data-transfer-view" className="flex-1 flex flex-col h-full overflow-hidden p-4 gap-3">
      <div
        className="p-3 rounded flex items-center justify-between gap-3 flex-wrap"
        style={{
          background: 'var(--nv-bg-panel)',
          border: '1px solid var(--nv-border)',
        }}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold">源库:</span>
          <select value={srcConnId} onChange={(e) => setSrcConnId(e.target.value)} className="nv-select">
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select value={srcDb} onChange={(e) => setSrcDb(e.target.value)} className="nv-select">
            {(srcDbs.length > 0 ? srcDbs : [{ name: srcDb }]).map((d) => (
              <option key={d.name} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>

          <ArrowRight size={15} />

          <span className="font-semibold">目标库:</span>
          <select value={tgtConnId} onChange={(e) => setTgtConnId(e.target.value)} className="nv-select">
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select value={tgtDb} onChange={(e) => setTgtDb(e.target.value)} className="nv-select">
            {(tgtDbs.length > 0 ? tgtDbs : [{ name: tgtDb }]).map((d) => (
              <option key={d.name} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <button
          data-testid="transfer-start-btn"
          disabled={running}
          onClick={handleStart}
          className="nv-btn nv-btn-primary"
        >
          <Play size={12} /> {running ? '传输中...' : '开始传输'}
        </button>
      </div>

      <div className="flex-1 grid grid-cols-[1fr_320px] gap-3 min-h-0 overflow-hidden">
        <div
          className="rounded flex flex-col overflow-hidden"
          style={{
            background: 'var(--nv-bg-surface)',
            border: '1px solid var(--nv-border)',
          }}
        >
          <div
            style={{
              background: 'var(--nv-bg-grid-header)',
              borderBottom: '1px solid var(--nv-border)',
            }}
            className="px-3 py-1.5 flex items-center justify-between font-semibold"
          >
            <span>选择传输对象 ({summary?.tables.length || 0} 张表)</span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const next: Record<string, boolean> = {};
                  (summary?.tables || []).forEach((t) => {
                    next[t.name] = true;
                  });
                  setSelectedTables(next);
                }}
                className="nv-btn h-5 text-[11px]"
              >
                全选
              </button>
              <button
                onClick={() => setSelectedTables({})}
                className="nv-btn h-5 text-[11px]"
              >
                全不选
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
            {(summary?.tables || []).map((t) => (
              <label
                key={t.name}
                className="flex items-center justify-between px-2 py-1 rounded cursor-pointer hover:bg-[var(--nv-bg-grid-hover)]"
              >
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedTables[t.name])}
                    onChange={(e) =>
                      setSelectedTables((p) => ({ ...p, [t.name]: e.target.checked }))
                    }
                  />
                  <span>{t.name}</span>
                </span>
                <span className="text-[11px] nv-mono" style={{ color: 'var(--nv-text-muted)' }}>
                  {t.rowCount ?? 0} 行
                </span>
              </label>
            ))}

            {(summary?.views || []).map((v) => (
              <label
                key={v.name}
                className="flex items-center justify-between px-2 py-1 rounded cursor-pointer hover:bg-[var(--nv-bg-grid-hover)]"
              >
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedViews[v.name])}
                    onChange={(e) =>
                      setSelectedViews((p) => ({ ...p, [v.name]: e.target.checked }))
                    }
                  />
                  <span>[视图] {v.name}</span>
                </span>
              </label>
            ))}
          </div>
        </div>

        <div
          className="rounded p-3 space-y-2.5 overflow-y-auto"
          style={{
            background: 'var(--nv-bg-panel)',
            border: '1px solid var(--nv-border)',
          }}
        >
          <div className="font-semibold flex items-center gap-1.5">
            <DatabaseZap size={13} /> 传输选项
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={createTable} onChange={(e) => setCreateTable(e.target.checked)} />
            <span>创建表结构 (CREATE TABLE)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={dropBeforeCreate}
              onChange={(e) => setDropBeforeCreate(e.target.checked)}
            />
            <span>建表前先删除目标同名表 (DROP IF EXISTS)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={transferData} onChange={(e) => setTransferData(e.target.checked)} />
            <span>传输所有表记录数据</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={transferIndexes} onChange={(e) => setTransferIndexes(e.target.checked)} />
            <span>传输索引定义</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={transferForeignKeys}
              onChange={(e) => setTransferForeignKeys(e.target.checked)}
            />
            <span>传输外键约束</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={continueOnError}
              onChange={(e) => setContinueOnError(e.target.checked)}
            />
            <span>遇到单表错误时继续传输其余对象</span>
          </label>
        </div>
      </div>

      {res && (
        <div
          className="h-36 rounded p-2.5 overflow-y-auto nv-mono text-[11.5px] space-y-1 shrink-0"
          style={{
            background: 'var(--nv-bg-panel)',
            border: '1px solid var(--nv-border)',
          }}
        >
          <div className="font-semibold">
            传输汇总：成功 {res.succeededTables}/{res.totalTables} 张表，共写入 {res.totalRows} 行，耗时 {res.durationMs}ms
          </div>
          {res.logs.map((l, i) => (
            <div
              key={i}
              style={{
                color: l.status === 'success' ? 'var(--nv-green)' : 'var(--nv-red)',
              }}
            >
              [{l.objectType}] {l.objectName} — {l.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
