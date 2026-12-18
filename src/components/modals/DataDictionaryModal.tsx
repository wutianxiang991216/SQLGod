import React, { useState } from 'react';
import { BookOpen, Download, Eye, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch, saveTextFile } from '../../utils/api';

export const DataDictionaryModal: React.FC<{
  connectionId: string;
  database: string;
  onClose: () => void;
}> = ({ connectionId, database, onClose }) => {
  const { notify } = useAppStore(useShallow((s) => ({ notify: s.notify })));
  const [format, setFormat] = useState<'html' | 'markdown'>('html');
  const [includeIndexes, setIncludeIndexes] = useState(true);
  const [includeForeignKeys, setIncludeForeignKeys] = useState(true);
  const [includeDdl, setIncludeDdl] = useState(true);
  const [includeRowCounts, setIncludeRowCounts] = useState(true);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{
    filename: string;
    content: string;
    tableCount: number;
  } | null>(null);

  const generate = async (downloadAfter: boolean) => {
    setBusy(true);
    try {
      const res = await apiFetch<{
        filename: string;
        mimeType: string;
        content: string;
        tableCount: number;
      }>('/api/premium/dictionary/generate', {
        method: 'POST',
        body: JSON.stringify({
          connectionId,
          database,
          format,
          includeIndexes,
          includeForeignKeys,
          includeDdl,
          includeRowCounts,
        }),
      });
      setPreview(res);
      if (downloadAfter) {
        await saveTextFile(res.filename, res.content);
        notify('success', '数据字典已导出', `${res.filename} (共 ${res.tableCount} 张表)`);
      }
    } catch (err) {
      notify('error', '生成失败', String(err));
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
        data-testid="data-dictionary-modal"
        style={{
          background: 'var(--nv-bg-surface)',
          border: '1px solid var(--nv-border)',
        }}
        className="nv-sheet-in w-full max-w-[740px] rounded-[12px] shadow-2xl overflow-hidden flex flex-col max-h-[85vh] text-[12px]"
      >
        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderBottom: '1px solid var(--nv-border)',
          }}
          className="h-9 px-3 flex items-center justify-between font-semibold shrink-0"
        >
          <span className="flex items-center gap-2">
            <BookOpen size={14} /> 数据字典文档生成 ({database})
          </span>
          <button onClick={onClose} className="opacity-70 hover:opacity-100 cursor-pointer">
            <X size={15} />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          <div className="flex items-center gap-4 flex-wrap">
            <span className="font-medium">导出格式:</span>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                checked={format === 'html'}
                onChange={() => setFormat('html')}
              />
              <span>HTML 精美网页报告 (*.html)</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                checked={format === 'markdown'}
                onChange={() => setFormat('markdown')}
              />
              <span>Markdown 文档 (*.md)</span>
            </label>
          </div>

          <div className="flex items-center gap-4 flex-wrap">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeRowCounts}
                onChange={(e) => setIncludeRowCounts(e.target.checked)}
              />
              <span>包含表行数统计</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeIndexes}
                onChange={(e) => setIncludeIndexes(e.target.checked)}
              />
              <span>包含索引列表</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeForeignKeys}
                onChange={(e) => setIncludeForeignKeys(e.target.checked)}
              />
              <span>包含外键关系</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeDdl}
                onChange={(e) => setIncludeDdl(e.target.checked)}
              />
              <span>包含建表 DDL</span>
            </label>
          </div>

          {preview && (
            <div
              className="rounded overflow-hidden"
              style={{ border: '1px solid var(--nv-border)' }}
            >
              {format === 'html' ? (
                <iframe
                  title="Data Dictionary Preview"
                  srcDoc={preview.content}
                  className="w-full h-80 bg-white border-0"
                />
              ) : (
                <pre className="p-3 m-0 h-80 overflow-auto nv-mono text-[11.5px] whitespace-pre-wrap">
                  {preview.content}
                </pre>
              )}
            </div>
          )}
        </div>

        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderTop: '1px solid var(--nv-border)',
          }}
          className="px-4 py-2.5 flex items-center justify-end gap-2 shrink-0"
        >
          <button onClick={onClose} className="nv-btn">
            关闭
          </button>
          <button
            data-testid="dict-preview-btn"
            disabled={busy}
            onClick={() => generate(false)}
            className="nv-btn"
          >
            <Eye size={12} /> 在线预览
          </button>
          <button
            data-testid="dict-export-btn"
            disabled={busy}
            onClick={() => generate(true)}
            className="nv-btn nv-btn-primary"
          >
            <Download size={12} /> {busy ? '生成中...' : '生成并导出文件'}
          </button>
        </div>
      </div>
    </div>
  );
};
