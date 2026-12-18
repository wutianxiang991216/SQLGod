import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import type { ExportFormat } from '../../../shared/types';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch, saveDownloadedFile } from '../../utils/api';

export const ExportWizardModal: React.FC<{
  connectionId: string;
  database: string;
  initialTable?: string;
  onClose: () => void;
}> = ({ connectionId, database, initialTable, onClose }) => {
  const { summaryByConnDb, notify } = useAppStore(
    useShallow((s) => ({
      summaryByConnDb: s.summaryByConnDb,
      notify: s.notify,
    }))
  );
  const tables = summaryByConnDb[`${connectionId}::${database}`]?.tables || [];

  const [tableName, setTableName] = useState(initialTable || tables[0]?.name || '');
  const [format, setFormat] = useState<ExportFormat>('csv');
  const [includeStructure, setIncludeStructure] = useState(true);
  const [busy, setBusy] = useState(false);

  const handleExport = async () => {
    if (!tableName) return;
    setBusy(true);
    try {
      const res = await apiFetch<{
        filename: string;
        mimeType: string;
        contentBase64: string;
        rowCount: number;
      }>('/api/transfer/export', {
        method: 'POST',
        body: JSON.stringify({
          connectionId,
          database,
          tableName,
          format,
          includeStructure,
        }),
      });
      await saveDownloadedFile(res.filename, res.contentBase64, res.mimeType);
      notify('success', '导出完成', `已导出 ${res.rowCount} 行至 ${res.filename}`);
      onClose();
    } catch (err) {
      notify('error', '导出失败', err instanceof Error ? err.message : String(err));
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
        className="nv-sheet-in w-full max-w-[460px] rounded-[12px] shadow-2xl overflow-hidden flex flex-col text-[12px]"
      >
        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderBottom: '1px solid var(--nv-border)',
          }}
          className="h-9 px-3 flex items-center justify-between font-semibold"
        >
          <span className="flex items-center gap-2">
            <Download size={14} /> 导出向导 ({database})
          </span>
          <button onClick={onClose} className="p-1 opacity-70 hover:opacity-100 cursor-pointer">
            <X size={15} />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div>
            <label className="block mb-1 font-medium">表 / 视图</label>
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
            <label className="block mb-1 font-medium">导出格式</label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['csv', 'CSV 文件 (*.csv)'],
                  ['json', 'JSON 文件 (*.json)'],
                  ['xlsx', 'Excel 表格 (*.xlsx)'],
                  ['sql', 'SQL 脚本 (*.sql)'],
                ] as const
              ).map(([fmt, label]) => (
                <label
                  key={fmt}
                  className="flex items-center gap-2 p-2 rounded cursor-pointer"
                  style={{
                    background:
                      format === fmt ? 'var(--nv-accent-soft)' : 'var(--nv-bg-panel)',
                    border: `1px solid ${format === fmt ? 'var(--nv-accent)' : 'var(--nv-border)'}`,
                  }}
                >
                  <input
                    type="radio"
                    name="exportFmt"
                    checked={format === fmt}
                    onChange={() => setFormat(fmt)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          {format === 'sql' && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeStructure}
                onChange={(e) => setIncludeStructure(e.target.checked)}
              />
              <span>包含 CREATE TABLE 建表语句</span>
            </label>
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
            disabled={busy || !tableName}
            onClick={handleExport}
            className="nv-btn nv-btn-primary"
          >
            {busy ? '导出中...' : '导出'}
          </button>
        </div>
      </div>
    </div>
  );
};
