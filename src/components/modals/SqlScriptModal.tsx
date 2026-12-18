import React, { useState } from 'react';
import { FileCode2, Play, Save, X } from 'lucide-react';
import type { SyncDeployResponse } from '../../../shared/types';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch, saveTextFile } from '../../utils/api';

export const SqlScriptModal: React.FC<{
  mode: 'dump' | 'execute';
  connectionId: string;
  database: string;
  tables?: string[];
  onClose: () => void;
}> = ({ mode, connectionId, database, tables, onClose }) => {
  const { loadDatabaseSummary, notify } = useAppStore(
    useShallow((s) => ({
      loadDatabaseSummary: s.loadDatabaseSummary,
      notify: s.notify,
    }))
  );
  const [includeStructure, setIncludeStructure] = useState(true);
  const [includeData, setIncludeData] = useState(true);
  const [dumpSql, setDumpSql] = useState('');
  const [execSql, setExecSql] = useState('');
  const [useTx, setUseTx] = useState(true);
  const [execResult, setExecResult] = useState<SyncDeployResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const handleDump = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ filename: string; sql: string }>(
        '/api/transfer/dump-sql',
        {
          method: 'POST',
          body: JSON.stringify({
            connectionId,
            database,
            tables,
            includeStructure,
            includeData,
          }),
        }
      );
      setDumpSql(res.sql);
      await saveTextFile(res.filename, res.sql);
      notify('success', 'SQL 转储已保存', res.filename);
    } catch (err) {
      notify('error', '转储失败', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExecute = async () => {
    if (!execSql.trim()) return;
    setBusy(true);
    try {
      const res = await apiFetch<SyncDeployResponse>('/api/transfer/execute-sql', {
        method: 'POST',
        body: JSON.stringify({
          connectionId,
          database,
          sql: execSql,
          useTransaction: useTx,
        }),
      });
      setExecResult(res);
      await loadDatabaseSummary(connectionId, database);
      notify(
        res.failed === 0 ? 'success' : 'error',
        'SQL 脚本执行完成',
        `成功 ${res.succeeded} / ${res.total} 条`
      );
    } catch (err) {
      notify('error', '执行失败', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-modal-busy={busy ? 'true' : undefined}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
    >
      <div
        style={{
          background: 'var(--nv-bg-surface)',
          border: '1px solid var(--nv-border)',
        }}
        className="nv-sheet-in w-full max-w-[660px] rounded-[12px] shadow-2xl overflow-hidden flex flex-col text-[12px]"
      >
        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderBottom: '1px solid var(--nv-border)',
          }}
          className="h-9 px-3 flex items-center justify-between font-semibold"
        >
          <span className="flex items-center gap-2">
            <FileCode2 size={14} />
            {mode === 'dump'
              ? `转储 SQL 文件 (${database})`
              : `运行 SQL 文件 (${database})`}
          </span>
          <button onClick={onClose} className="p-1 opacity-70 hover:opacity-100 cursor-pointer">
            <X size={15} />
          </button>
        </div>

        <div className="p-4 space-y-3 max-h-[70vh] overflow-y-auto">
          {mode === 'dump' ? (
            <>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeStructure}
                    onChange={(e) => setIncludeStructure(e.target.checked)}
                  />
                  <span>结构 (DDL)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeData}
                    onChange={(e) => setIncludeData(e.target.checked)}
                  />
                  <span>数据 (INSERT 语句)</span>
                </label>
              </div>
              {dumpSql && (
                <pre
                  className="nv-mono nv-selectable p-2.5 rounded text-[11px] max-h-64 overflow-auto whitespace-pre-wrap"
                  style={{
                    background: 'var(--nv-bg-panel)',
                    border: '1px solid var(--nv-border)',
                  }}
                >
                  {dumpSql}
                </pre>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <input
                  type="file"
                  accept=".sql,.txt"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setExecSql(await f.text());
                  }}
                />
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useTx}
                    onChange={(e) => setUseTx(e.target.checked)}
                  />
                  <span>启用事务执行</span>
                </label>
              </div>
              <textarea
                value={execSql}
                onChange={(e) => setExecSql(e.target.value)}
                rows={8}
                placeholder="在此粘贴 SQL 脚本，或点击上方选择 .sql 文件..."
                className="w-full p-2 rounded nv-mono text-[11.5px] outline-none"
                style={{
                  background: 'var(--nv-bg-input)',
                  border: '1px solid var(--nv-border)',
                  color: 'var(--nv-text)',
                }}
              />
              {execResult && (
                <div
                  className="p-2 rounded max-h-36 overflow-y-auto nv-mono text-[11px] space-y-0.5"
                  style={{
                    background: 'var(--nv-bg-panel)',
                    border: '1px solid var(--nv-border)',
                  }}
                >
                  {execResult.logs.map((l) => (
                    <div
                      key={l.index}
                      style={{
                        color:
                          l.status === 'success' ? 'var(--nv-green)' : 'var(--nv-red)',
                      }}
                    >
                      [{l.index}] {l.status.toUpperCase()} - {l.message}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderTop: '1px solid var(--nv-border)',
          }}
          className="px-4 py-2.5 flex items-center justify-end gap-2"
        >
          <button onClick={onClose} className="nv-btn">
            关闭
          </button>
          {mode === 'dump' ? (
            <button
              disabled={busy}
              onClick={handleDump}
              className="nv-btn nv-btn-primary"
            >
              <Save size={12} /> {busy ? '生成中...' : '生成并保存 .sql'}
            </button>
          ) : (
            <button
              disabled={busy || !execSql.trim()}
              onClick={handleExecute}
              className="nv-btn nv-btn-primary"
            >
              <Play size={12} /> {busy ? '执行中...' : '开始执行'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
