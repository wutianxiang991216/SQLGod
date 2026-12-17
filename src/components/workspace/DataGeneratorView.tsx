import React, { useEffect, useState } from 'react';
import { Eye, Play, RefreshCw } from 'lucide-react';
import type {
  ColumnGeneratorRule,
  DataGenMethod,
  DataGenResult,
} from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';

const GEN_OPTIONS: { value: DataGenMethod; label: string }[] = [
  { value: 'auto_inc', label: '数据库自增 (跳过)' },
  { value: 'sequence', label: '自增序号' },
  { value: 'fk_sample', label: '外键关联表采样' },
  { value: 'full_name', label: '中文姓名' },
  { value: 'username', label: '随机用户名' },
  { value: 'email', label: '电子邮箱' },
  { value: 'phone', label: '手机号码' },
  { value: 'city', label: '城市名称' },
  { value: 'int_range', label: '随机整数区间' },
  { value: 'float_range', label: '随机小数区间' },
  { value: 'datetime_range', label: '随机日期时间' },
  { value: 'enum', label: '枚举候选值' },
  { value: 'pattern', label: '模板 (#数字/*字母)' },
  { value: 'uuid', label: 'UUID' },
  { value: 'boolean', label: '布尔值 (0/1)' },
  { value: 'fixed', label: '固定常量' },
  { value: 'lorem', label: '随机文本词组' },
];

export const DataGeneratorView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const {
    connections,
    databasesByConn,
    summaryByConnDb,
    openConnection,
    openIds,
    loadDatabaseSummary,
    notify,
  } = useAppStore();

  const [connId, setConnId] = useState(tab.connectionId || connections[0]?.id || '');
  const dbs = databasesByConn[connId] || [];
  const [database, setDatabase] = useState(tab.database || dbs[0]?.name || 'main');
  const summary = summaryByConnDb[`${connId}::${database}`];
  const [tableName, setTableName] = useState(
    tab.tableName || summary?.tables[0]?.name || 'users'
  );
  const [rowCount, setRowCount] = useState(20);
  const [truncateFirst, setTruncateFirst] = useState(false);

  const [rules, setRules] = useState<ColumnGeneratorRule[]>([]);
  const [previewRows, setPreviewRows] = useState<Record<string, unknown>[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (connId && !openIds.includes(connId)) {
      openConnection(connId).catch(() => {});
    } else if (connId && database && !summary) {
      loadDatabaseSummary(connId, database).catch(() => {});
    }
  }, [connId, database]);

  const inferRules = async (tbl = tableName) => {
    if (!connId || !tbl) return;
    try {
      const res = await apiFetch<{ rules: ColumnGeneratorRule[] }>(
        `/api/premium/datagen/${connId}/${encodeURIComponent(database)}/${encodeURIComponent(tbl)}/infer`
      );
      setRules(res.rules);
      const prev = await apiFetch<{ rows: Record<string, unknown>[] }>(
        '/api/premium/datagen/preview',
        {
          method: 'POST',
          body: JSON.stringify({
            connectionId: connId,
            database,
            tableName: tbl,
            rules: res.rules,
            rowCount: 10,
          }),
        }
      );
      setPreviewRows(prev.rows);
    } catch (err) {
      notify('error', '推导规则失败', String(err));
    }
  };

  useEffect(() => {
    if (tableName) inferRules(tableName);
  }, [connId, database, tableName]);

  const handlePreview = async () => {
    const prev = await apiFetch<{ rows: Record<string, unknown>[] }>(
      '/api/premium/datagen/preview',
      {
        method: 'POST',
        body: JSON.stringify({
          connectionId: connId,
          database,
          tableName,
          rules,
          rowCount: 12,
        }),
      }
    );
    setPreviewRows(prev.rows);
  };

  const handleGenerate = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<DataGenResult>('/api/premium/datagen/execute', {
        method: 'POST',
        body: JSON.stringify({
          connectionId: connId,
          database,
          tableName,
          rowCount,
          truncateFirst,
          rules,
        }),
      });
      await loadDatabaseSummary(connId, database);
      setPreviewRows(res.previewRows);
      notify(
        'success',
        '测试数据生成成功',
        `已向 ${tableName} 插入 ${res.inserted} 行记录 (${res.durationMs}ms)`
      );
    } catch (err) {
      notify('error', '生成失败', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="data-generator-view" className="flex-1 flex flex-col h-full overflow-hidden">
      <div
        style={{
          background: 'var(--nv-bg-panel)',
          borderBottom: '1px solid var(--nv-border)',
        }}
        className="px-3 py-1.5 flex items-center justify-between gap-2 flex-wrap shrink-0"
      >
        <div className="flex items-center gap-2 flex-wrap">
          <select value={connId} onChange={(e) => setConnId(e.target.value)} className="nv-select">
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={tableName}
            onChange={(e) => setTableName(e.target.value)}
            className="nv-select font-semibold"
          >
            {(summary?.tables || []).map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>

          <span className="text-[11.5px]">生成行数:</span>
          <input
            type="number"
            min={1}
            max={10000}
            value={rowCount}
            onChange={(e) => setRowCount(Number(e.target.value))}
            className="nv-input w-24 nv-mono"
          />

          <label className="flex items-center gap-1 text-[11.5px] cursor-pointer">
            <input
              type="checkbox"
              checked={truncateFirst}
              onChange={(e) => setTruncateFirst(e.target.checked)}
            />
            <span>生成前清空原表</span>
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <button onClick={() => inferRules()} className="nv-btn">
            <RefreshCw size={12} /> 智能识别
          </button>
          <button onClick={handlePreview} className="nv-btn">
            <Eye size={12} /> 刷新预览
          </button>
          <button
            data-testid="datagen-execute-btn"
            disabled={busy}
            onClick={handleGenerate}
            className="nv-btn nv-btn-primary"
          >
            <Play size={12} /> {busy ? '写入中...' : '开始生成并写入'}
          </button>
        </div>
      </div>

      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {/* Rules Table */}
        <div className="h-[48%] overflow-auto" style={{ borderBottom: '1px solid var(--nv-border)' }}>
          <table className="w-full border-collapse text-[12px]">
            <thead
              style={{
                background: 'var(--nv-bg-grid-header)',
                borderBottom: '1px solid var(--nv-border)',
              }}
              className="sticky top-0 z-10 text-left"
            >
              <tr>
                <th className="p-2 w-10 text-center">启用</th>
                <th className="p-2 w-40">字段名</th>
                <th className="p-2 w-28">类型</th>
                <th className="p-2 w-44">生成器策略</th>
                <th className="p-2">参数配置 (区间 / 模板 / 枚举)</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r, idx) => (
                <tr key={r.column} style={{ borderBottom: '1px solid var(--nv-border-light)' }}>
                  <td className="p-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      onChange={(e) =>
                        setRules((p) =>
                          p.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x))
                        )
                      }
                    />
                  </td>
                  <td className="p-1.5 font-medium nv-mono">{r.column}</td>
                  <td className="p-1.5 nv-mono text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                    {r.type}
                  </td>
                  <td className="p-1.5">
                    <select
                      value={r.generator}
                      onChange={(e) =>
                        setRules((p) =>
                          p.map((x, i) =>
                            i === idx
                              ? { ...x, generator: e.target.value as DataGenMethod }
                              : x
                          )
                        )
                      }
                      className="nv-select w-full h-6"
                    >
                      {GEN_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="p-1.5 flex items-center gap-2">
                    {(r.generator === 'int_range' ||
                      r.generator === 'float_range' ||
                      r.generator === 'sequence') && (
                      <>
                        <input
                          type="number"
                          value={r.min ?? 1}
                          onChange={(e) =>
                            setRules((p) =>
                              p.map((x, i) =>
                                i === idx ? { ...x, min: Number(e.target.value) } : x
                              )
                            )
                          }
                          className="nv-input w-20 h-6 nv-mono"
                        />
                        <span>~</span>
                        <input
                          type="number"
                          value={r.max ?? 1000}
                          onChange={(e) =>
                            setRules((p) =>
                              p.map((x, i) =>
                                i === idx ? { ...x, max: Number(e.target.value) } : x
                              )
                            )
                          }
                          className="nv-input w-20 h-6 nv-mono"
                        />
                      </>
                    )}
                    {r.generator === 'pattern' && (
                      <input
                        value={r.pattern || ''}
                        onChange={(e) =>
                          setRules((p) =>
                            p.map((x, i) => (i === idx ? { ...x, pattern: e.target.value } : x))
                          )
                        }
                        className="nv-input w-48 h-6 nv-mono"
                      />
                    )}
                    {r.generator === 'enum' && (
                      <input
                        value={(r.values || []).join(', ')}
                        onChange={(e) =>
                          setRules((p) =>
                            p.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    values: e.target.value
                                      .split(',')
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  }
                                : x
                            )
                          )
                        }
                        className="nv-input flex-1 h-6"
                      />
                    )}
                    {r.generator === 'fk_sample' && (
                      <span className="text-[11px] nv-mono" style={{ color: 'var(--nv-accent)' }}>
                        引用表: {r.fkTable}.{r.fkColumn}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Live Preview Grid */}
        <div className="flex-1 overflow-auto p-2.5">
          <div className="text-[11.5px] font-semibold mb-1.5">生成样本预览 ({previewRows.length} 行)</div>
          {previewRows.length > 0 && (
            <table className="w-full border-collapse text-[11.5px]">
              <thead style={{ background: 'var(--nv-bg-grid-header)' }}>
                <tr className="text-left">
                  {Object.keys(previewRows[0]).map((k) => (
                    <th key={k} className="px-2 py-1">
                      {k}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row, ri) => (
                  <tr key={ri} style={{ borderTop: '1px solid var(--nv-border-light)' }}>
                    {Object.keys(previewRows[0]).map((k) => (
                      <td key={k} className="px-2 py-1 nv-mono truncate max-w-[200px]">
                        {row[k] === null ? '(Null)' : String(row[k])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
