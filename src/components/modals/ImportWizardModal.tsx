import React, { useEffect, useState } from 'react';
import { Upload, X } from 'lucide-react';
import type { ImportFormat, ImportPreviewResult, TableStructure } from '../../../shared/types';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';

export const ImportWizardModal: React.FC<{
  connectionId: string;
  database: string;
  initialTable?: string;
  onClose: () => void;
}> = ({ connectionId, database, initialTable, onClose }) => {
  const { summaryByConnDb, loadDatabaseSummary, notify } = useAppStore(
    useShallow((s) => ({
      summaryByConnDb: s.summaryByConnDb,
      loadDatabaseSummary: s.loadDatabaseSummary,
      notify: s.notify,
    }))
  );
  const summary = summaryByConnDb[`${connectionId}::${database}`];
  const tables = summary?.tables || [];

  const [format, setFormat] = useState<ImportFormat>('csv');
  const [tableName, setTableName] = useState(initialTable || tables[0]?.name || '');
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const [contentBase64, setContentBase64] = useState('');
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [targetCols, setTargetCols] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!tableName) return;
    apiFetch<TableStructure>(
      `/api/objects/${connectionId}/${encodeURIComponent(database)}/tables/${encodeURIComponent(tableName)}/structure`
    )
      .then((s) => setTargetCols(s.columns.map((c) => c.name)))
      .catch(() => {});
  }, [connectionId, database, tableName]);

  const handleFileChange = async (file: File) => {
    setFileName(file.name);
    const ext = file.name.split('.').pop()?.toLowerCase();
    const detectedFmt: ImportFormat =
      ext === 'json' ? 'json' : ext === 'xlsx' || ext === 'xls' ? 'xlsx' : 'csv';
    setFormat(detectedFmt);

    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const b64 = btoa(binary);
    setContentBase64(b64);

    const prev = await apiFetch<ImportPreviewResult>('/api/transfer/import/preview', {
      method: 'POST',
      body: JSON.stringify({ format: detectedFmt, contentBase64: b64 }),
    });
    setPreview(prev);
    const autoMap: Record<string, string> = {};
    for (const h of prev.headers) {
      const exact = targetCols.find((c) => c.toLowerCase() === h.toLowerCase());
      if (exact) autoMap[h] = exact;
    }
    setMapping(autoMap);
  };

  const handleImport = async () => {
    if (!contentBase64 || !tableName) return;
    setBusy(true);
    try {
      const res = await apiFetch<{
        totalRows: number;
        imported: number;
        failed: number;
        errors: string[];
      }>('/api/transfer/import/execute', {
        method: 'POST',
        body: JSON.stringify({
          connectionId,
          database,
          tableName,
          format,
          contentBase64,
          columnMapping: mapping,
          mode,
        }),
      });
      await loadDatabaseSummary(connectionId, database);
      notify(
        res.failed === 0 ? 'success' : 'error',
        '导入完成',
        `已成功导入 ${res.imported} / ${res.totalRows} 行`
      );
      onClose();
    } catch (err) {
      notify('error', '导入失败', err instanceof Error ? err.message : String(err));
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
        className="nv-sheet-in w-full max-w-[640px] rounded-[12px] shadow-2xl overflow-hidden flex flex-col text-[12px]"
      >
        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderBottom: '1px solid var(--nv-border)',
          }}
          className="h-9 px-3 flex items-center justify-between font-semibold"
        >
          <span className="flex items-center gap-2">
            <Upload size={14} /> 导入向导 ({database})
          </span>
          <button onClick={onClose} className="p-1 opacity-70 hover:opacity-100 cursor-pointer">
            <X size={15} />
          </button>
        </div>

        <div className="p-4 space-y-3 max-h-[70vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block mb-1 font-medium">目标表</label>
              <select
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                className="nv-select w-full"
              >
                {tables.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block mb-1 font-medium">导入模式</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as 'append' | 'replace')}
                className="nv-select w-full"
              >
                <option value="append">追加记录</option>
                <option value="replace">清空目标表并替换</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block mb-1 font-medium">
              源文件 (CSV、JSON 或 Excel .xlsx)
            </label>
            <input
              type="file"
              accept=".csv,.json,.xlsx,.xls"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileChange(f);
              }}
              className="text-[12px]"
            />
            {fileName && (
              <span className="ml-2 text-[11px]" style={{ color: 'var(--nv-text-secondary)' }}>
                {fileName} (共检测到 {preview?.totalRows ?? 0} 行)
              </span>
            )}
          </div>

          {preview && (
            <div className="space-y-2">
              <div className="font-semibold">字段映射</div>
              <div
                className="rounded p-2 space-y-1.5 max-h-48 overflow-y-auto"
                style={{
                  background: 'var(--nv-bg-panel)',
                  border: '1px solid var(--nv-border)',
                }}
              >
                {preview.headers.map((h) => (
                  <div key={h} className="grid grid-cols-[1fr_24px_1fr] items-center gap-2">
                    <span className="nv-mono truncate">{h}</span>
                    <span className="text-center">→</span>
                    <select
                      value={mapping[h] || ''}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [h]: e.target.value }))
                      }
                      className="nv-select"
                    >
                      <option value="">(跳过)</option>
                      {targetCols.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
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
            取消
          </button>
          <button
            disabled={busy || !contentBase64 || !tableName}
            onClick={handleImport}
            className="nv-btn nv-btn-primary"
          >
            {busy ? '导入中...' : '开始导入'}
          </button>
        </div>
      </div>
    </div>
  );
};
