import React, { useEffect, useState } from 'react';
import { Bookmark, Check, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type {
  FilterCondition,
  FilterOperator,
  FilterPreset,
  GridColumnMeta,
} from '../../../shared/types';
import { apiFetch } from '../../utils/api';
import { getModifierLabel } from '../../utils/platform';

const OPERATORS: { value: FilterOperator; label: string; arity: 0 | 1 | 2 }[] = [
  { value: '=', label: '等于 (=)', arity: 1 },
  { value: '!=', label: '不等于 (!=)', arity: 1 },
  { value: '<', label: '小于 (<)', arity: 1 },
  { value: '<=', label: '小于等于 (<=)', arity: 1 },
  { value: '>', label: '大于 (>)', arity: 1 },
  { value: '>=', label: '大于等于 (>=)', arity: 1 },
  { value: 'contains', label: '包含', arity: 1 },
  { value: 'not_contains', label: '不包含', arity: 1 },
  { value: 'starts_with', label: '开头是', arity: 1 },
  { value: 'not_starts_with', label: '开头不是', arity: 1 },
  { value: 'ends_with', label: '结尾是', arity: 1 },
  { value: 'not_ends_with', label: '结尾不是', arity: 1 },
  { value: 'is_null', label: '是 NULL', arity: 0 },
  { value: 'is_not_null', label: '不是 NULL', arity: 0 },
  { value: 'is_empty', label: '为空', arity: 0 },
  { value: 'is_not_empty', label: '不为空', arity: 0 },
  { value: 'between', label: '介于', arity: 2 },
  { value: 'not_between', label: '不介于', arity: 2 },
  { value: 'in', label: '在列表中 (a, b)', arity: 1 },
  { value: 'not_in', label: '不在列表中', arity: 1 },
  { value: 'custom', label: '[自定义 SQL]', arity: 1 },
];

export const FilterWizard: React.FC<{
  columns: GridColumnMeta[];
  conditions: FilterCondition[];
  onChange: (next: FilterCondition[]) => void;
  onApply: () => void;
  onClear: () => void;
  sqlPreview: string;
  connectionId?: string;
  database?: string;
  tableName?: string;
}> = ({
  columns,
  conditions,
  onChange,
  onApply,
  onClear,
  sqlPreview,
  connectionId,
  database,
  tableName,
}) => {
  const [presets, setPresets] = useState<FilterPreset[]>([]);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState('');
  const mod = getModifierLabel();

  useEffect(() => {
    apiFetch<{ presets: FilterPreset[] }>('/api/query/filter-presets')
      .then((res) => setPresets(res.presets))
      .catch(() => {});
  }, []);

  const addCondition = () => {
    const defaultField = columns[0]?.name || '';
    onChange([
      ...conditions,
      {
        id: `flt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        enabled: true,
        logic: 'AND',
        openParens: 0,
        closeParens: 0,
        field: defaultField,
        operator: '=',
        value: '',
        value2: '',
      },
    ]);
  };

  const updateRow = (id: string, patch: Partial<FilterCondition>) => {
    onChange(conditions.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const removeRow = (id: string) => {
    onChange(conditions.filter((c) => c.id !== id));
  };

  const handleSavePreset = async () => {
    if (!presetName.trim()) return;
    const saved = await apiFetch<FilterPreset>('/api/query/filter-presets', {
      method: 'POST',
      body: JSON.stringify({
        name: presetName.trim(),
        connectionId,
        database,
        tableName,
        conditions,
      }),
    });
    setPresets((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
    setPresetName('');
    setSavingPreset(false);
  };

  return (
    <div
      data-testid="filter-wizard-panel"
      style={{
        background: 'var(--nv-bg-panel)',
        borderBottom: '1px solid var(--nv-border)',
      }}
      className="px-3 py-2 space-y-2 text-[12px] shrink-0"
    >
      {/* Wizard Top Actions */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5">
          <button
            data-testid="filter-add-condition-btn"
            onClick={addCondition}
            className="nv-btn"
          >
            <Plus size={12} />
            点击此处添加筛选条件
          </button>

          <button
            data-testid="filter-apply-btn"
            onClick={onApply}
            className="nv-btn nv-btn-primary"
          >
            <Play size={12} />
            {`应用 (${mod}R)`}
          </button>

          <button onClick={onClear} className="nv-btn">
            <RotateCcw size={12} />
            清除
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {presets.length > 0 && (
            <select
              className="nv-select text-[11.5px]"
              defaultValue=""
              onChange={(e) => {
                const found = presets.find((p) => p.id === e.target.value);
                if (found) onChange(found.conditions);
              }}
            >
              <option value="">加载筛选预设...</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          {savingPreset ? (
            <div className="flex items-center gap-1">
              <input
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="预设名称..."
                className="nv-input w-32"
              />
              <button onClick={handleSavePreset} className="nv-btn nv-btn-primary">
                <Check size={12} />
              </button>
            </div>
          ) : (
            <button
              onClick={() => setSavingPreset(true)}
              disabled={conditions.length === 0}
              className="nv-btn"
            >
              <Bookmark size={12} />
              保存预设
            </button>
          )}
        </div>
      </div>

      {/* Condition Rows */}
      {conditions.length > 0 && (
        <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
          {conditions.map((cond, idx) => {
            const opMeta =
              OPERATORS.find((o) => o.value === cond.operator) || OPERATORS[0];
            return (
              <div
                key={cond.id}
                data-testid={`filter-row-${idx}`}
                className="flex items-center gap-2 flex-wrap"
              >
                <input
                  type="checkbox"
                  checked={cond.enabled}
                  onChange={(e) => updateRow(cond.id, { enabled: e.target.checked })}
                  title="启用 / 禁用此条件"
                />

                {idx === 0 ? (
                  <span
                    className="w-[56px] shrink-0 whitespace-nowrap text-center text-[11px] font-semibold"
                    style={{ color: 'var(--nv-text-muted)' }}
                  >
                    WHERE
                  </span>
                ) : (
                  <button
                    type="button"
                    title="点击切换 AND / OR 逻辑关系"
                    onClick={() =>
                      updateRow(cond.id, {
                        logic: cond.logic === 'AND' ? 'OR' : 'AND',
                      })
                    }
                    className="w-[56px] shrink-0 whitespace-nowrap h-6 rounded text-[11px] font-semibold cursor-pointer"
                    style={{
                      background: 'var(--nv-accent-soft)',
                      color: 'var(--nv-accent)',
                      border: '1px solid var(--nv-border)',
                    }}
                  >
                    {cond.logic}
                  </button>
                )}

                <button
                  type="button"
                  data-testid={`filter-open-paren-${idx}`}
                  title={
                    (cond.openParens || 0) > 0
                      ? '点击移除左括号 (（条件分组）'
                      : '可选：点击添加左括号 (（用于 AND/OR 条件分组优先级）'
                  }
                  onClick={() =>
                    updateRow(cond.id, {
                      openParens: (cond.openParens || 0) > 0 ? 0 : 1,
                    })
                  }
                  className={`w-6 h-6 shrink-0 rounded text-[11.5px] nv-mono flex items-center justify-center cursor-pointer transition-all ${
                    (cond.openParens || 0) > 0
                      ? 'font-bold'
                      : 'opacity-65 hover:opacity-100 hover:border-[var(--nv-accent)]'
                  }`}
                  style={{
                    background:
                      (cond.openParens || 0) > 0 ? 'var(--nv-accent-soft)' : 'transparent',
                    color:
                      (cond.openParens || 0) > 0 ? 'var(--nv-accent)' : 'var(--nv-text-muted)',
                    border:
                      (cond.openParens || 0) > 0
                        ? '1px solid var(--nv-accent)'
                        : '1px dashed var(--nv-border)',
                  }}
                >
                  (
                </button>

                <select
                  data-testid={`filter-field-${idx}`}
                  value={cond.field}
                  onChange={(e) => updateRow(cond.id, { field: e.target.value })}
                  className="nv-select min-w-[140px]"
                >
                  {columns.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.type})
                    </option>
                  ))}
                  <option value="__CUSTOM__">[原始表达式]</option>
                </select>

                <select
                  data-testid={`filter-op-${idx}`}
                  value={cond.operator}
                  onChange={(e) =>
                    updateRow(cond.id, {
                      operator: e.target.value as FilterOperator,
                    })
                  }
                  className="nv-select min-w-[165px]"
                >
                  {OPERATORS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>

                {opMeta.arity >= 1 && (
                  <input
                    data-testid={`filter-val-${idx}`}
                    value={cond.value || ''}
                    onChange={(e) => updateRow(cond.id, { value: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onApply();
                    }}
                    placeholder={
                      cond.operator === 'in' || cond.operator === 'not_in'
                        ? '值1, 值2, 值3'
                        : cond.operator === 'custom'
                          ? "如 LIKE '%Pro%'"
                          : '输入值...'
                    }
                    className="nv-input min-w-[150px] flex-1 max-w-[260px]"
                  />
                )}

                {opMeta.arity === 2 && (
                  <>
                    <span className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                      至
                    </span>
                    <input
                      data-testid={`filter-val2-${idx}`}
                      value={cond.value2 || ''}
                      onChange={(e) => updateRow(cond.id, { value2: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') onApply();
                      }}
                      placeholder="上限值..."
                      className="nv-input min-w-[120px] max-w-[180px]"
                    />
                  </>
                )}

                <button
                  type="button"
                  data-testid={`filter-close-paren-${idx}`}
                  title={
                    (cond.closeParens || 0) > 0
                      ? '点击移除右括号 )（条件分组）'
                      : '可选：点击添加右括号 )（用于 AND/OR 条件分组优先级）'
                  }
                  onClick={() =>
                    updateRow(cond.id, {
                      closeParens: (cond.closeParens || 0) > 0 ? 0 : 1,
                    })
                  }
                  className={`w-6 h-6 shrink-0 rounded text-[11.5px] nv-mono flex items-center justify-center cursor-pointer transition-all ${
                    (cond.closeParens || 0) > 0
                      ? 'font-bold'
                      : 'opacity-65 hover:opacity-100 hover:border-[var(--nv-accent)]'
                  }`}
                  style={{
                    background:
                      (cond.closeParens || 0) > 0 ? 'var(--nv-accent-soft)' : 'transparent',
                    color:
                      (cond.closeParens || 0) > 0 ? 'var(--nv-accent)' : 'var(--nv-text-muted)',
                    border:
                      (cond.closeParens || 0) > 0
                        ? '1px solid var(--nv-accent)'
                        : '1px dashed var(--nv-border)',
                  }}
                >
                  )
                </button>

                <button
                  onClick={() => removeRow(cond.id)}
                  title="移除条件"
                  className="p-1 rounded opacity-65 hover:opacity-100 hover:text-red-500 cursor-pointer"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Live Generated SQL WHERE Preview */}
      {sqlPreview && (
        <div
          className="px-2 py-1 rounded text-[11px] nv-mono nv-selectable truncate"
          style={{
            background: 'var(--nv-bg-surface)',
            border: '1px solid var(--nv-border-light)',
            color: 'var(--nv-text-secondary)',
          }}
        >
          {sqlPreview}
        </div>
      )}
    </div>
  );
};
