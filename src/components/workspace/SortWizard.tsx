import React from 'react';
import { ArrowDown, ArrowUp, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { GridColumnMeta, SortRule } from '../../../shared/types';

export const SortWizard: React.FC<{
  columns: GridColumnMeta[];
  sorts: SortRule[];
  onChange: (next: SortRule[]) => void;
  onApply: () => void;
  onClear: () => void;
}> = ({ columns, sorts, onChange, onApply, onClear }) => {
  const addSort = () => {
    const first = columns[0]?.name || '';
    if (!first) return;
    onChange([...sorts, { field: first, direction: 'ASC' }]);
  };

  return (
    <div
      style={{
        background: 'var(--nv-bg-panel)',
        borderBottom: '1px solid var(--nv-border)',
      }}
      className="px-3 py-2 space-y-2 text-[12px] shrink-0"
    >
      <div className="flex items-center gap-1.5">
        <button onClick={addSort} className="nv-btn">
          <Plus size={12} />
          添加排序字段
        </button>
        <button onClick={onApply} className="nv-btn nv-btn-primary">
          <Play size={12} />
          应用排序
        </button>
        <button onClick={onClear} className="nv-btn">
          <RotateCcw size={12} />
          清除
        </button>
      </div>

      {sorts.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          {sorts.map((s, idx) => (
            <div
              key={`${s.field}-${idx}`}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded"
              style={{
                background: 'var(--nv-bg-surface)',
                border: '1px solid var(--nv-border)',
              }}
            >
              <select
                value={s.field}
                onChange={(e) =>
                  onChange(
                    sorts.map((r, i) => (i === idx ? { ...r, field: e.target.value } : r))
                  )
                }
                className="nv-select h-5 text-[11.5px] border-0"
              >
                {columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>

              <button
                onClick={() =>
                  onChange(
                    sorts.map((r, i) =>
                      i === idx
                        ? { ...r, direction: r.direction === 'ASC' ? 'DESC' : 'ASC' }
                        : r
                    )
                  )
                }
                className="flex items-center gap-0.5 px-1.5 h-5 rounded text-[11px] font-semibold cursor-pointer"
                style={{
                  background: 'var(--nv-accent-soft)',
                  color: 'var(--nv-accent)',
                }}
              >
                {s.direction === 'ASC' ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
                <span>{s.direction}</span>
              </button>

              <button
                onClick={() => onChange(sorts.filter((_, i) => i !== idx))}
                className="p-0.5 opacity-60 hover:opacity-100 hover:text-red-500 cursor-pointer"
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
