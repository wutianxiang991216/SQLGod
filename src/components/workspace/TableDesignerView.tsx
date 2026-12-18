import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Key,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type {
  ColumnInfo,
  ForeignKeyInfo,
  IndexInfo,
  TableStructure,
} from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';
import { promptDialog } from '../../utils/dialog';

const SQL_TYPES_COMMON = [
  'INTEGER',
  'BIGINT',
  'VARCHAR',
  'TEXT',
  'REAL',
  'DECIMAL',
  'BOOLEAN',
  'DATETIME',
  'DATE',
  'BLOB',
  'JSON',
];

export const TableDesignerView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const { loadDatabaseSummary, updateTabTitle, setTabDirty, notify } = useAppStore(
    useShallow((s) => ({
      loadDatabaseSummary: s.loadDatabaseSummary,
      updateTabTitle: s.updateTabTitle,
      setTabDirty: s.setTabDirty,
      notify: s.notify,
    }))
  );
  const connId = tab.connectionId!;
  const db = tab.database || 'main';
  const isNew = Boolean(tab.isNewTable);

  const [activeSection, setActiveSection] = useState<
    'fields' | 'indexes' | 'fks' | 'triggers' | 'options' | 'preview'
  >('fields');

  const [original, setOriginal] = useState<TableStructure | null>(null);
  const [draft, setDraft] = useState<TableStructure>({
    tableName: tab.tableName || 'new_table',
    engine: 'SQLite',
    columns: [
      {
        name: 'id',
        type: 'INTEGER',
        rawType: 'INTEGER',
        nullable: false,
        primaryKey: true,
        autoIncrement: true,
        ordinalPosition: 1,
      },
    ],
    indexes: [],
    foreignKeys: [],
    triggers: [],
    ddl: '',
  });
  const [selectedFieldIdx, setSelectedFieldIdx] = useState(0);
  const [previewSql, setPreviewSql] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isNew && tab.tableName) {
      apiFetch<TableStructure>(
        `/api/objects/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(tab.tableName)}/structure`
      )
        .then((s) => {
          setOriginal(structuredClone(s));
          setDraft(structuredClone(s));
          setTabDirty(tab.id, false);
        })
        .catch((err) => {
          notify('error', '加载表结构失败', String(err));
        });
    }
  }, [connId, db, isNew, tab.tableName]);

  const refreshPreview = async (nextDraft = draft) => {
    try {
      const res = await apiFetch<{ sql: string; statements: string[] }>(
        `/api/data/${connId}/${encodeURIComponent(db)}/design/preview`,
        {
          method: 'POST',
          body: JSON.stringify({
            original,
            draft: nextDraft,
            isNew: isNew && !original,
          }),
        }
      );
      setPreviewSql(res.sql || '-- 未检测到结构变更');
    } catch (err) {
      setPreviewSql(`-- 生成 DDL 出错: ${String(err)}`);
    }
  };

  useEffect(() => {
    if (activeSection === 'preview') {
      refreshPreview();
    }
  }, [activeSection, draft]);

  const updateDraft = (updater: (prev: TableStructure) => TableStructure) => {
    setDraft((prev) => {
      const next = updater(prev);
      setTabDirty(tab.id, true);
      return next;
    });
  };

  const addField = () => {
    updateDraft((prev) => ({
      ...prev,
      columns: [
        ...prev.columns,
        {
          name: `col_${prev.columns.length + 1}`,
          type: 'TEXT',
          rawType: 'TEXT',
          nullable: true,
          primaryKey: false,
          autoIncrement: false,
          ordinalPosition: prev.columns.length + 1,
        },
      ],
    }));
    setSelectedFieldIdx(draft.columns.length);
  };

  const updateColumn = (idx: number, patch: Partial<ColumnInfo>) => {
    updateDraft((prev) => ({
      ...prev,
      columns: prev.columns.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    }));
  };

  const moveField = (delta: number) => {
    const target = selectedFieldIdx + delta;
    if (target < 0 || target >= draft.columns.length) return;
    updateDraft((prev) => {
      const cols = [...prev.columns];
      const [item] = cols.splice(selectedFieldIdx, 1);
      cols.splice(target, 0, item);
      return { ...prev, columns: cols };
    });
    setSelectedFieldIdx(target);
  };

  const handleSave = async () => {
    let targetName = draft.tableName.trim();
    let nextDraft = draft;
    if (!targetName) {
      const prompted = await promptDialog({
        title: '保存表结构',
        message: '请输入要创建或保存的数据表名称',
        defaultValue: 'new_table',
        placeholder: '输入表名',
        confirmLabel: '保存',
        cancelLabel: '取消',
        validate: (val) => (!val.trim() ? '表名不能为空' : null),
      });
      if (!prompted || !prompted.trim()) return;
      targetName = prompted.trim();
      nextDraft = { ...draft, tableName: targetName };
      setDraft(nextDraft);
    }
    setSaving(true);
    try {
      await apiFetch(`/api/data/${connId}/${encodeURIComponent(db)}/design/apply`, {
        method: 'POST',
        body: JSON.stringify({
          original,
          draft: nextDraft,
          isNew: isNew && !original,
        }),
      });
      const fresh = await apiFetch<TableStructure>(
        `/api/objects/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(targetName)}/structure`
      );
      setOriginal(structuredClone(fresh));
      setDraft(structuredClone(fresh));
      setTabDirty(tab.id, false);
      updateTabTitle(tab.id, `设计表: ${targetName}`, targetName);
      await loadDatabaseSummary(connId, db);
      notify('success', '表结构已保存', targetName);
    } catch (err) {
      notify('error', '保存失败', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const selectedCol = draft.columns[selectedFieldIdx];

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Designer Toolbar */}
      <div
        style={{
          background: 'var(--nv-bg-panel)',
          borderBottom: '1px solid var(--nv-border)',
        }}
        className="px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0 flex-wrap"
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            data-testid="designer-save-btn"
            disabled={saving}
            onClick={handleSave}
            className="nv-btn nv-btn-primary"
          >
            <Save size={12} />
            {saving ? '保存中...' : '保存'}
          </button>

          <button onClick={addField} className="nv-btn">
            <Plus size={12} />
            添加字段
          </button>

          <button
            disabled={!selectedCol || draft.columns.length <= 1}
            onClick={() => {
              updateDraft((prev) => ({
                ...prev,
                columns: prev.columns.filter((_, i) => i !== selectedFieldIdx),
              }));
              setSelectedFieldIdx((i) => Math.max(0, i - 1));
            }}
            className="nv-btn"
          >
            <Trash2 size={12} />
            删除字段
          </button>

          <button
            disabled={selectedFieldIdx <= 0}
            onClick={() => moveField(-1)}
            className="nv-btn"
          >
            <ArrowUp size={12} />
          </button>

          <button
            disabled={selectedFieldIdx >= draft.columns.length - 1}
            onClick={() => moveField(1)}
            className="nv-btn"
          >
            <ArrowDown size={12} />
          </button>

          <button
            disabled={!selectedCol}
            onClick={() =>
              selectedCol &&
              updateColumn(selectedFieldIdx, {
                primaryKey: !selectedCol.primaryKey,
                nullable: !selectedCol.primaryKey ? false : selectedCol.nullable,
              })
            }
            className="nv-btn"
          >
            <Key size={12} style={{ color: 'var(--nv-amber)' }} />
            主键
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11.5px]" style={{ color: 'var(--nv-text-secondary)' }}>
            表名:
          </span>
          <input
            data-testid="designer-table-name"
            value={draft.tableName}
            onChange={(e) =>
              updateDraft((prev) => ({ ...prev, tableName: e.target.value }))
            }
            className="nv-input w-44 font-semibold"
          />
        </div>
      </div>

      {/* Section Tabs */}
      <div
        style={{
          background: 'var(--nv-bg-chrome)',
          borderBottom: '1px solid var(--nv-border)',
        }}
        className="px-3 h-7 flex items-center gap-1 text-[12px] shrink-0"
      >
        {(
          [
            ['fields', `字段 (${draft.columns.length})`],
            ['indexes', `索引 (${draft.indexes.length})`],
            ['fks', `外键 (${draft.foreignKeys.length})`],
            ['triggers', `触发器 (${draft.triggers.length})`],
            ['options', '选项'],
            ['preview', 'SQL 预览'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            data-testid={`designer-tab-${id}`}
            onClick={() => setActiveSection(id)}
            className="px-3 h-6 rounded text-[11.5px] cursor-pointer"
            style={{
              background:
                activeSection === id ? 'var(--nv-bg-surface)' : 'transparent',
              color:
                activeSection === id ? 'var(--nv-accent)' : 'var(--nv-text-secondary)',
              fontWeight: activeSection === id ? 600 : 400,
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Main Designer Body */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {activeSection === 'fields' && (
          <>
            <div className="flex-1 overflow-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead
                  style={{
                    background: 'var(--nv-bg-grid-header)',
                    borderBottom: '1px solid var(--nv-border)',
                  }}
                  className="sticky top-0 z-10 text-left"
                >
                  <tr>
                    <th className="px-2 py-1.5 w-8">#</th>
                    <th className="px-2 py-1.5">名称</th>
                    <th className="px-2 py-1.5 w-36">类型</th>
                    <th className="px-2 py-1.5 w-20">长度</th>
                    <th className="px-2 py-1.5 w-20">小数点</th>
                    <th className="px-2 py-1.5 w-20 text-center">不是 NULL</th>
                    <th className="px-2 py-1.5 w-16 text-center">主键</th>
                    <th className="px-2 py-1.5 w-16 text-center">自增</th>
                    <th className="px-2 py-1.5 w-36">默认值</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.columns.map((col, idx) => {
                    const isSel = selectedFieldIdx === idx;
                    return (
                      <tr
                        key={idx}
                        onClick={() => setSelectedFieldIdx(idx)}
                        style={{
                          background: isSel
                            ? 'var(--nv-bg-selected)'
                            : idx % 2 === 1
                              ? 'var(--nv-bg-grid-stripe)'
                              : 'var(--nv-bg-surface)',
                          borderBottom: '1px solid var(--nv-border-light)',
                        }}
                      >
                        <td className="px-2 py-1 text-center nv-mono text-[10.5px]">
                          {idx + 1}
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            value={col.name}
                            onChange={(e) =>
                              updateColumn(idx, { name: e.target.value })
                            }
                            className="nv-input w-full h-6 nv-mono"
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            list="nv-sql-types"
                            value={col.rawType || col.type}
                            onChange={(e) =>
                              updateColumn(idx, {
                                type: e.target.value.toUpperCase(),
                                rawType: e.target.value.toUpperCase(),
                              })
                            }
                            className="nv-input w-full h-6 nv-mono"
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="number"
                            value={col.length ?? ''}
                            onChange={(e) =>
                              updateColumn(idx, {
                                length: e.target.value ? Number(e.target.value) : undefined,
                              })
                            }
                            className="nv-input w-full h-6 nv-mono"
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            type="number"
                            value={col.decimals ?? ''}
                            onChange={(e) =>
                              updateColumn(idx, {
                                decimals: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              })
                            }
                            className="nv-input w-full h-6 nv-mono"
                          />
                        </td>
                        <td className="px-2 py-1 text-center">
                          <input
                            type="checkbox"
                            checked={!col.nullable}
                            onChange={(e) =>
                              updateColumn(idx, { nullable: !e.target.checked })
                            }
                          />
                        </td>
                        <td className="px-2 py-1 text-center">
                          <input
                            type="checkbox"
                            checked={col.primaryKey}
                            onChange={(e) =>
                              updateColumn(idx, {
                                primaryKey: e.target.checked,
                                nullable: e.target.checked ? false : col.nullable,
                              })
                            }
                          />
                        </td>
                        <td className="px-2 py-1 text-center">
                          <input
                            type="checkbox"
                            checked={col.autoIncrement}
                            onChange={(e) =>
                              updateColumn(idx, { autoIncrement: e.target.checked })
                            }
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          <input
                            value={col.defaultValue ?? ''}
                            onChange={(e) =>
                              updateColumn(idx, {
                                defaultValue: e.target.value || null,
                              })
                            }
                            placeholder="NULL"
                            className="nv-input w-full h-6 nv-mono"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <datalist id="nv-sql-types">
                {SQL_TYPES_COMMON.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>

            {selectedCol && (
              <div
                style={{
                  background: 'var(--nv-bg-panel)',
                  borderTop: '1px solid var(--nv-border)',
                }}
                className="p-3 grid grid-cols-2 gap-3 text-[12px] shrink-0"
              >
                <div className="flex items-center gap-2">
                  <span className="w-24" style={{ color: 'var(--nv-text-secondary)' }}>
                    注释:
                  </span>
                  <input
                    value={selectedCol.comment || ''}
                    onChange={(e) =>
                      updateColumn(selectedFieldIdx, { comment: e.target.value })
                    }
                    className="nv-input flex-1"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-24" style={{ color: 'var(--nv-text-secondary)' }}>
                    默认表达式:
                  </span>
                  <input
                    value={selectedCol.defaultValue ?? ''}
                    onChange={(e) =>
                      updateColumn(selectedFieldIdx, {
                        defaultValue: e.target.value || null,
                      })
                    }
                    className="nv-input flex-1 nv-mono"
                  />
                </div>
              </div>
            )}
          </>
        )}

        {activeSection === 'indexes' && (
          <div className="flex-1 overflow-auto p-3 space-y-2">
            <button
              onClick={() =>
                updateDraft((prev) => ({
                  ...prev,
                  indexes: [
                    ...prev.indexes,
                    {
                      name: `idx_${prev.tableName}_${prev.indexes.length + 1}`,
                      columns: [prev.columns[0]?.name || 'id'],
                      unique: false,
                      type: 'BTREE',
                    },
                  ],
                }))
              }
              className="nv-btn"
            >
              <Plus size={12} /> 添加索引
            </button>

            <table className="w-full border-collapse text-[12px]">
              <thead style={{ background: 'var(--nv-bg-grid-header)' }}>
                <tr className="text-left">
                  <th className="p-2">索引名</th>
                  <th className="p-2">字段 (逗号分隔)</th>
                  <th className="p-2 w-24 text-center">唯一</th>
                  <th className="p-2 w-16">操作</th>
                </tr>
              </thead>
              <tbody>
                {draft.indexes.map((idx, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid var(--nv-border-light)' }}>
                    <td className="p-1.5">
                      <input
                        value={idx.name}
                        disabled={idx.primary}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            indexes: prev.indexes.map((x, xi) =>
                              xi === i ? { ...x, name: e.target.value } : x
                            ),
                          }))
                        }
                        className="nv-input w-full nv-mono"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        value={idx.columns.join(', ')}
                        disabled={idx.primary}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            indexes: prev.indexes.map((x, xi) =>
                              xi === i
                                ? {
                                    ...x,
                                    columns: e.target.value
                                      .split(',')
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  }
                                : x
                            ),
                          }))
                        }
                        className="nv-input w-full nv-mono"
                      />
                    </td>
                    <td className="p-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={idx.unique}
                        disabled={idx.primary}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            indexes: prev.indexes.map((x, xi) =>
                              xi === i ? { ...x, unique: e.target.checked } : x
                            ),
                          }))
                        }
                      />
                    </td>
                    <td className="p-1.5 text-center">
                      {!idx.primary && (
                        <button
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              indexes: prev.indexes.filter((_, xi) => xi !== i),
                            }))
                          }
                          className="nv-btn px-2"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeSection === 'fks' && (
          <div className="flex-1 overflow-auto p-3 space-y-2">
            <button
              onClick={() =>
                updateDraft((prev) => ({
                  ...prev,
                  foreignKeys: [
                    ...prev.foreignKeys,
                    {
                      name: `fk_${prev.tableName}_${prev.foreignKeys.length + 1}`,
                      columns: [prev.columns[0]?.name || ''],
                      referencedTable: '',
                      referencedColumns: ['id'],
                      onDelete: 'RESTRICT',
                      onUpdate: 'CASCADE',
                    } as ForeignKeyInfo,
                  ],
                }))
              }
              className="nv-btn"
            >
              <Plus size={12} /> 添加外键
            </button>
            {draft.foreignKeys.map((fk, i) => (
              <div
                key={i}
                className="p-2 rounded grid grid-cols-5 gap-2 items-center"
                style={{
                  background: 'var(--nv-bg-panel)',
                  border: '1px solid var(--nv-border)',
                }}
              >
                <input
                  value={fk.name}
                  placeholder="外键名"
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      foreignKeys: p.foreignKeys.map((x, xi) =>
                        xi === i ? { ...x, name: e.target.value } : x
                      ),
                    }))
                  }
                  className="nv-input"
                />
                <input
                  value={fk.columns.join(', ')}
                  placeholder="本表字段"
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      foreignKeys: p.foreignKeys.map((x, xi) =>
                        xi === i
                          ? { ...x, columns: e.target.value.split(',').map((s) => s.trim()) }
                          : x
                      ),
                    }))
                  }
                  className="nv-input"
                />
                <input
                  value={fk.referencedTable}
                  placeholder="引用表"
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      foreignKeys: p.foreignKeys.map((x, xi) =>
                        xi === i ? { ...x, referencedTable: e.target.value } : x
                      ),
                    }))
                  }
                  className="nv-input"
                />
                <input
                  value={fk.referencedColumns.join(', ')}
                  placeholder="引用字段"
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      foreignKeys: p.foreignKeys.map((x, xi) =>
                        xi === i
                          ? {
                              ...x,
                              referencedColumns: e.target.value
                                .split(',')
                                .map((s) => s.trim()),
                            }
                          : x
                      ),
                    }))
                  }
                  className="nv-input"
                />
                <button
                  onClick={() =>
                    updateDraft((p) => ({
                      ...p,
                      foreignKeys: p.foreignKeys.filter((_, xi) => xi !== i),
                    }))
                  }
                  className="nv-btn"
                >
                  <Trash2 size={12} /> 移除
                </button>
              </div>
            ))}
          </div>
        )}

        {activeSection === 'triggers' && (
          <div className="flex-1 overflow-auto p-3 space-y-2">
            {draft.triggers.length === 0 ? (
              <div style={{ color: 'var(--nv-text-muted)' }}>
                当前表暂无触发器。
              </div>
            ) : (
              draft.triggers.map((t) => (
                <div
                  key={t.name}
                  className="p-2.5 rounded space-y-1"
                  style={{
                    background: 'var(--nv-bg-panel)',
                    border: '1px solid var(--nv-border)',
                  }}
                >
                  <div className="font-semibold">
                    {t.name} ({t.timing} {t.event})
                  </div>
                  <pre className="nv-mono text-[11px] whitespace-pre-wrap">
                    {t.ddl || t.statement}
                  </pre>
                </div>
              ))
            )}
          </div>
        )}

        {activeSection === 'options' && (
          <div className="p-4 space-y-3 max-w-lg text-[12px]">
            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label>存储引擎:</label>
              <input
                value={draft.engine || ''}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, engine: e.target.value }))
                }
                className="nv-input"
              />
            </div>
            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label>表注释:</label>
              <input
                value={draft.comment || ''}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, comment: e.target.value }))
                }
                className="nv-input"
              />
            </div>
          </div>
        )}

        {activeSection === 'preview' && (
          <div className="flex-1 overflow-auto p-3">
            <pre
              data-testid="designer-sql-preview"
              className="nv-mono nv-selectable p-3 rounded text-[12px] whitespace-pre-wrap"
              style={{
                background: 'var(--nv-bg-panel)',
                border: '1px solid var(--nv-border)',
              }}
            >
              {previewSql}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
