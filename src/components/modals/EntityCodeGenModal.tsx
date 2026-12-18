import React, { useEffect, useState } from 'react';
import { Code2, Copy, Download, X } from 'lucide-react';
import type { EntityCodeLang, EntityCodeResponse } from '../../../shared/types';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch, saveTextFile } from '../../utils/api';

const LANG_OPTIONS: { value: EntityCodeLang; label: string }[] = [
  { value: 'typescript', label: 'TypeScript' },
  { value: 'java', label: 'Java POJO' },
  { value: 'go', label: 'Go Struct' },
  { value: 'python', label: 'Python Dataclass' },
  { value: 'prisma', label: 'Prisma Model' },
];

export const EntityCodeGenModal: React.FC<{
  connectionId: string;
  database: string;
  tableName: string;
  schema?: string;
  onClose: () => void;
}> = ({ connectionId, database, tableName, schema, onClose }) => {
  const { notify } = useAppStore(useShallow((s) => ({ notify: s.notify })));
  const [lang, setLang] = useState<EntityCodeLang>('typescript');
  const [camelCase, setCamelCase] = useState(true);
  const [includeComments, setIncludeComments] = useState(true);
  const [packageName, setPackageName] = useState('com.example.domain');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<EntityCodeResponse | null>(null);

  const generate = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<EntityCodeResponse>('/api/premium/codegen', {
        method: 'POST',
        body: JSON.stringify({
          connectionId,
          database,
          tableName,
          schema,
          lang,
          camelCase,
          packageName,
          includeComments,
        }),
      });
      setResult(res);
    } catch (err) {
      notify('error', '代码生成失败', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    generate();
  }, [lang, camelCase, includeComments, packageName]);

  const handleCopy = async () => {
    if (!result?.code) return;
    try {
      await navigator.clipboard.writeText(result.code);
      notify('success', '实体代码已复制到剪贴板', result.filename);
    } catch {
      notify('info', '请在下方文本框中全选复制');
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div
        data-testid="entity-codegen-modal"
        className="nv-sheet-in w-full max-w-3xl rounded-[12px] shadow-2xl flex flex-col max-h-[86vh] overflow-hidden"
        style={{
          background: 'var(--nv-bg-surface)',
          border: '1px solid var(--nv-border)',
          color: 'var(--nv-text)',
        }}
      >
        <div
          className="px-4 py-2.5 flex items-center justify-between border-b"
          style={{ background: 'var(--nv-bg-chrome)', borderColor: 'var(--nv-border)' }}
        >
          <div className="flex items-center gap-2 font-semibold text-[13px]">
            <Code2 size={15} style={{ color: 'var(--nv-accent)' }} />
            <span>
              实体代码生成器 — <span className="nv-mono">{tableName}</span>
            </span>
          </div>
          <button onClick={onClose} className="nv-btn !h-6 !px-1.5" title="关闭">
            <X size={13} />
          </button>
        </div>

        {/* Language tabs & options */}
        <div
          className="px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2"
          style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
        >
          <div className="flex items-center gap-1 flex-wrap">
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                data-testid={`codegen-lang-${opt.value}`}
                onClick={() => setLang(opt.value)}
                className={`nv-btn !h-6 text-[11.5px] ${lang === opt.value ? 'nv-btn-primary' : ''}`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-[11.5px]">
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={camelCase}
                onChange={(e) => setCamelCase(e.target.checked)}
              />
              <span>驼峰命名</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={includeComments}
                onChange={(e) => setIncludeComments(e.target.checked)}
              />
              <span>含注释</span>
            </label>
            {lang === 'java' && (
              <input
                className="nv-input w-40 nv-mono"
                value={packageName}
                onChange={(e) => setPackageName(e.target.value)}
                placeholder="Java 包名"
              />
            )}
          </div>
        </div>

        {/* Code Preview */}
        <div className="flex-1 min-h-0 overflow-auto p-4">
          {result && (
            <div className="text-[11px] mb-1.5 flex items-center justify-between" style={{ color: 'var(--nv-text-muted)' }}>
              <span className="nv-mono">{result.filename}</span>
              <span>{loading ? '生成中...' : `${result.code.split('\n').length} 行`}</span>
            </div>
          )}
          <pre
            data-testid="codegen-output-pre"
            className="nv-mono nv-selectable text-[12px] p-3 rounded border whitespace-pre overflow-x-auto min-h-[260px]"
            style={{
              background: 'var(--nv-bg-input)',
              borderColor: 'var(--nv-border)',
            }}
          >
            {result?.code || (loading ? '正在从表结构生成实体代码...' : '')}
          </pre>
        </div>

        <div
          className="px-4 py-2.5 border-t flex items-center justify-end gap-2"
          style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
        >
          <button
            className="nv-btn"
            onClick={handleCopy}
            disabled={!result?.code}
            data-testid="codegen-copy-btn"
          >
            <Copy size={13} /> 复制代码
          </button>
          <button
            className="nv-btn nv-btn-primary"
            onClick={() => result && saveTextFile(result.filename, result.code)}
            disabled={!result?.code}
          >
            <Download size={13} /> 下载 {result?.filename || '文件'}
          </button>
          <button className="nv-btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
