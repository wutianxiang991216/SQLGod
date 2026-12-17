import React, { useEffect, useMemo, useState } from 'react';
import { Code2, Play, Plus, Trash2 } from 'lucide-react';
import type { QueryResultSet, TableStructure } from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';

interface QbTable {
  tableName: string;
  alias: string;
  columns: { name: string; type: string; primaryKey: boolean }[];
}

interface QbJoin {
  id: string;
  joinType: 'INNER JOIN' | 'LEFT JOIN' | 'RIGHT JOIN';
  leftTable: string;
  leftCol: string;
  rightTable: string;
  rightCol: string;
}

interface QbSelectCol {
  id: string;
  table: string;
  column: string;
  alias: string;
  aggregate: '' | 'COUNT' | 'SUM' | 'AVG' | 'MAX' | 'MIN';
  sort: '' | 'ASC' | 'DESC';
  criteria: string;
}

export const QueryBuilderView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const {
    connections,
    databasesByConn,
    summaryByConnDb,
    openConnection,
    openIds,
    loadDatabaseSummary,
    openQueryTab,
    notify,
  } = useAppStore();

  const [connId, setConnId] = useState(tab.connectionId || connections[0]?.id || '');
  const dbs = databasesByConn[connId] || [];
  const [database, setDatabase] = useState(tab.database || dbs[0]?.name || 'main');

  const summary = summaryByConnDb[`${connId}::${database}`];
  const [canvasTables, setCanvasTables] = useState<QbTable[]>([]);
  const [joins, setJoins] = useState<QbJoin[]>([]);
  const [selectedCols, setSelectedCols] = useState<QbSelectCol[]>([]);
  const [limit, setLimit] = useState(100);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<QueryResultSet | null>(null);

  useEffect(() => {
    if (connId && !openIds.includes(connId)) {
      openConnection(connId).catch(() => {});
    } else if (connId && database && !summary) {
      loadDatabaseSummary(connId, database).catch(() => {});
    }
  }, [connId, database]);

  const addTableToCanvas = async (tableName: string) => {
    if (canvasTables.some((t) => t.tableName === tableName)) return;
    try {
      const struct = await apiFetch<TableStructure>(
        `/api/objects/${connId}/${encodeURIComponent(database)}/tables/${encodeURIComponent(tableName)}/structure`
      );
      const alias = `t${canvasTables.length + 1}`;
      const newTbl: QbTable = {
        tableName,
        alias,
        columns: struct.columns.map((c) => ({
          name: c.name,
          type: c.rawType || c.type,
          primaryKey: c.primaryKey,
        })),
      };
      const nextTables = [...canvasTables, newTbl];
      setCanvasTables(nextTables);

      // Auto-detect FK joins with tables already on canvas
      for (const fk of struct.foreignKeys || []) {
        const refOnCanvas = nextTables.find((t) => t.tableName === fk.referencedTable);
        if (refOnCanvas) {
          setJoins((prev) => [
            ...prev,
            {
              id: `j-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              joinType: 'LEFT JOIN',
              leftTable: tableName,
              leftCol: fk.columns[0],
              rightTable: refOnCanvas.tableName,
              rightCol: fk.referencedColumns[0],
            },
          ]);
        }
      }

      // Auto-select first 3 columns if this is the first table
      if (canvasTables.length === 0) {
        setSelectedCols(
          newTbl.columns.slice(0, 4).map((c) => ({
            id: `${tableName}.${c.name}`,
            table: tableName,
            column: c.name,
            alias: '',
            aggregate: '',
            sort: '',
            criteria: '',
          }))
        );
      }
    } catch (err) {
      notify('error', '加载表失败', String(err));
    }
  };

  const toggleColumn = (tableName: string, colName: string) => {
    const id = `${tableName}.${colName}`;
    setSelectedCols((prev) => {
      if (prev.some((c) => c.id === id)) {
        return prev.filter((c) => c.id !== id);
      }
      return [
        ...prev,
        {
          id,
          table: tableName,
          column: colName,
          alias: '',
          aggregate: '',
          sort: '',
          criteria: '',
        },
      ];
    });
  };

  const generatedSql = useMemo(() => {
    if (canvasTables.length === 0) return '-- 请在左侧点击添加表到查询画布';
    const aliasMap = new Map(canvasTables.map((t) => [t.tableName, t.alias]));

    const selectParts =
      selectedCols.length > 0
        ? selectedCols.map((c) => {
            const al = aliasMap.get(c.table) || c.table;
            const ref = `${al}."${c.column}"`;
            const expr = c.aggregate ? `${c.aggregate}(${ref})` : ref;
            return c.alias.trim() ? `${expr} AS "${c.alias.trim()}"` : expr;
          })
        : [`${canvasTables[0].alias}.*`];

    const base = canvasTables[0];
    let fromClause = `FROM "${base.tableName}" ${base.alias}`;
    const joined = new Set([base.tableName]);

    for (const j of joins) {
      if (joined.has(j.leftTable) && !joined.has(j.rightTable)) {
        const rAl = aliasMap.get(j.rightTable) || j.rightTable;
        const lAl = aliasMap.get(j.leftTable) || j.leftTable;
        fromClause += `\n${j.joinType} "${j.rightTable}" ${rAl} ON ${lAl}."${j.leftCol}" = ${rAl}."${j.rightCol}"`;
        joined.add(j.rightTable);
      } else if (joined.has(j.rightTable) && !joined.has(j.leftTable)) {
        const lAl = aliasMap.get(j.leftTable) || j.leftTable;
        const rAl = aliasMap.get(j.rightTable) || j.rightTable;
        fromClause += `\n${j.joinType} "${j.leftTable}" ${lAl} ON ${lAl}."${j.leftCol}" = ${rAl}."${j.rightCol}"`;
        joined.add(j.leftTable);
      }
    }

    for (const tbl of canvasTables) {
      if (!joined.has(tbl.tableName)) {
        fromClause += `\nCROSS JOIN "${tbl.tableName}" ${tbl.alias}`;
        joined.add(tbl.tableName);
      }
    }

    const wheres = selectedCols
      .filter((c) => c.criteria.trim())
      .map((c) => {
        const al = aliasMap.get(c.table) || c.table;
        return `${al}."${c.column}" ${c.criteria.trim()}`;
      });

    const hasAgg = selectedCols.some((c) => c.aggregate !== '');
    const groupBys = hasAgg
      ? selectedCols
          .filter((c) => !c.aggregate)
          .map((c) => `${aliasMap.get(c.table) || c.table}."${c.column}"`)
      : [];

    const orderBys = selectedCols
      .filter((c) => c.sort)
      .map((c) => `${aliasMap.get(c.table) || c.table}."${c.column}" ${c.sort}`);

    const lines = [`SELECT\n  ${selectParts.join(',\n  ')}`, fromClause];
    if (wheres.length > 0) lines.push(`WHERE ${wheres.join(' AND ')}`);
    if (groupBys.length > 0) lines.push(`GROUP BY ${groupBys.join(', ')}`);
    if (orderBys.length > 0) lines.push(`ORDER BY ${orderBys.join(', ')}`);
    if (limit > 0) lines.push(`LIMIT ${limit}`);
    return `${lines.join('\n')};`;
  }, [canvasTables, joins, selectedCols, limit]);

  const handleRun = async () => {
    if (canvasTables.length === 0) return;
    setRunning(true);
    try {
      const res = await apiFetch<{ results: QueryResultSet[] }>('/api/query/execute', {
        method: 'POST',
        body: JSON.stringify({ connectionId: connId, database, sql: generatedSql }),
      });
      setResult(res.results[0] || null);
    } catch (err) {
      notify('error', '执行失败', String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div data-testid="query-builder-view" className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Toolbar */}
      <div
        style={{
          background: 'var(--nv-bg-panel)',
          borderBottom: '1px solid var(--nv-border)',
        }}
        className="px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0 flex-wrap"
      >
        <div className="flex items-center gap-1.5">
          <select
            value={connId}
            onChange={(e) => setConnId(e.target.value)}
            className="nv-select"
          >
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={database}
            onChange={(e) => setDatabase(e.target.value)}
            className="nv-select"
          >
            {(dbs.length > 0 ? dbs : [{ name: database }]).map((d) => (
              <option key={d.name} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>

          <button
            data-testid="qb-run-btn"
            disabled={running || canvasTables.length === 0}
            onClick={handleRun}
            className="nv-btn nv-btn-primary"
          >
            <Play size={12} /> {running ? '运行中...' : '运行查询'}
          </button>

          <button
            disabled={canvasTables.length === 0}
            onClick={() =>
              openQueryTab({
                connectionId: connId,
                database,
                title: '由查询生成器创建',
                initialSql: generatedSql,
              })
            }
            className="nv-btn"
          >
            <Code2 size={12} /> 在 SQL 编辑器中打开
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-[11.5px]">
          <span>LIMIT:</span>
          <input
            type="number"
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            className="nv-input w-20 nv-mono"
          />
        </div>
      </div>

      {/* Main Split: Left Available Tables + Right Builder */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div
          style={{
            width: 195,
            background: 'var(--nv-bg-sidebar)',
            borderRight: '1px solid var(--nv-border)',
          }}
          className="shrink-0 flex flex-col overflow-hidden"
        >
          <div
            style={{
              background: 'var(--nv-bg-grid-header)',
              borderBottom: '1px solid var(--nv-border)',
            }}
            className="px-2.5 py-1.5 font-semibold text-[11.5px]"
          >
            点击添加数据表
          </div>
          <div className="flex-1 overflow-y-auto p-1 space-y-0.5">
            {(summary?.tables || []).map((t) => {
              const added = canvasTables.some((ct) => ct.tableName === t.name);
              return (
                <button
                  key={t.name}
                  data-testid={`qb-add-table-${t.name}`}
                  onClick={() => addTableToCanvas(t.name)}
                  className="w-full px-2 py-1 rounded flex items-center justify-between text-left text-[12px] hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer"
                  style={{
                    color: added ? 'var(--nv-accent)' : 'var(--nv-text)',
                    fontWeight: added ? 600 : 400,
                  }}
                >
                  <span className="truncate">{t.name}</span>
                  {!added && <Plus size={12} className="opacity-60" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Table Cards & Joins */}
          <div
            className="p-3 overflow-auto flex items-start gap-3 flex-wrap min-h-[180px] max-h-[250px]"
            style={{
              background: 'var(--nv-bg-surface)',
              borderBottom: '1px solid var(--nv-border)',
            }}
          >
            {canvasTables.length === 0 && (
              <div className="text-[12px]" style={{ color: 'var(--nv-text-muted)' }}>
                从左侧点击添加一张或多张表，勾选输出字段即可自动生成标准 SQL。
              </div>
            )}

            {canvasTables.map((tbl) => (
              <div
                key={tbl.tableName}
                style={{
                  width: 210,
                  background: 'var(--nv-bg-panel)',
                  border: '1px solid var(--nv-border)',
                }}
                className="rounded overflow-hidden shadow-sm shrink-0"
              >
                <div
                  style={{ background: '#2b7cd3', color: '#fff' }}
                  className="px-2 py-1 flex items-center justify-between text-[11.5px] font-semibold"
                >
                  <span>
                    {tbl.tableName} ({tbl.alias})
                  </span>
                  <button
                    onClick={() => {
                      setCanvasTables((p) => p.filter((x) => x.tableName !== tbl.tableName));
                      setSelectedCols((p) => p.filter((c) => c.table !== tbl.tableName));
                      setJoins((p) =>
                        p.filter(
                          (j) =>
                            j.leftTable !== tbl.tableName && j.rightTable !== tbl.tableName
                        )
                      );
                    }}
                    className="opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
                <div className="max-h-36 overflow-y-auto p-1.5 space-y-0.5 text-[11.5px]">
                  {tbl.columns.map((c) => {
                    const checked = selectedCols.some(
                      (sc) => sc.table === tbl.tableName && sc.column === c.name
                    );
                    return (
                      <label
                        key={c.name}
                        className="flex items-center gap-1.5 cursor-pointer hover:bg-[var(--nv-bg-grid-hover)] px-1 rounded"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleColumn(tbl.tableName, c.name)}
                        />
                        <span className="truncate">{c.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Joins + Column Grid */}
          <div className="flex-1 overflow-auto p-2.5 space-y-2.5">
            {joins.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-semibold">表关联 (JOIN)</div>
                {joins.map((j) => (
                  <div
                    key={j.id}
                    className="flex items-center gap-2 text-[11.5px] p-1.5 rounded"
                    style={{
                      background: 'var(--nv-bg-panel)',
                      border: '1px solid var(--nv-border-light)',
                    }}
                  >
                    <select
                      value={j.joinType}
                      onChange={(e) =>
                        setJoins((p) =>
                          p.map((x) =>
                            x.id === j.id
                              ? { ...x, joinType: e.target.value as QbJoin['joinType'] }
                              : x
                          )
                        )
                      }
                      className="nv-select h-6"
                    >
                      <option value="INNER JOIN">INNER JOIN</option>
                      <option value="LEFT JOIN">LEFT JOIN</option>
                      <option value="RIGHT JOIN">RIGHT JOIN</option>
                    </select>
                    <span className="nv-mono">
                      {j.leftTable}.{j.leftCol} = {j.rightTable}.{j.rightCol}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {selectedCols.length > 0 && (
              <table className="w-full border-collapse text-[11.5px]">
                <thead style={{ background: 'var(--nv-bg-grid-header)' }}>
                  <tr className="text-left">
                    <th className="p-1.5">表.字段</th>
                    <th className="p-1.5 w-28">别名</th>
                    <th className="p-1.5 w-24">聚合</th>
                    <th className="p-1.5 w-24">排序</th>
                    <th className="p-1.5">条件 (如 = 'active' 或 &gt;= 100)</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedCols.map((sc) => (
                    <tr
                      key={sc.id}
                      style={{ borderBottom: '1px solid var(--nv-border-light)' }}
                    >
                      <td className="p-1.5 nv-mono">
                        {sc.table}.{sc.column}
                      </td>
                      <td className="p-1">
                        <input
                          value={sc.alias}
                          onChange={(e) =>
                            setSelectedCols((p) =>
                              p.map((x) => (x.id === sc.id ? { ...x, alias: e.target.value } : x))
                            )
                          }
                          placeholder="别名"
                          className="nv-input w-full h-6"
                        />
                      </td>
                      <td className="p-1">
                        <select
                          value={sc.aggregate}
                          onChange={(e) =>
                            setSelectedCols((p) =>
                              p.map((x) =>
                                x.id === sc.id
                                  ? { ...x, aggregate: e.target.value as QbSelectCol['aggregate'] }
                                  : x
                              )
                            )
                          }
                          className="nv-select w-full h-6"
                        >
                          <option value="">无</option>
                          <option value="COUNT">COUNT</option>
                          <option value="SUM">SUM</option>
                          <option value="AVG">AVG</option>
                          <option value="MAX">MAX</option>
                          <option value="MIN">MIN</option>
                        </select>
                      </td>
                      <td className="p-1">
                        <select
                          value={sc.sort}
                          onChange={(e) =>
                            setSelectedCols((p) =>
                              p.map((x) =>
                                x.id === sc.id
                                  ? { ...x, sort: e.target.value as QbSelectCol['sort'] }
                                  : x
                              )
                            )
                          }
                          className="nv-select w-full h-6"
                        >
                          <option value="">无</option>
                          <option value="ASC">升序</option>
                          <option value="DESC">降序</option>
                        </select>
                      </td>
                      <td className="p-1">
                        <input
                          value={sc.criteria}
                          onChange={(e) =>
                            setSelectedCols((p) =>
                              p.map((x) =>
                                x.id === sc.id ? { ...x, criteria: e.target.value } : x
                              )
                            )
                          }
                          placeholder=">= 100"
                          className="nv-input w-full h-6 nv-mono"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <pre
              data-testid="qb-sql-preview"
              className="p-2.5 rounded nv-mono nv-selectable text-[11.5px] m-0 whitespace-pre-wrap"
              style={{
                background: 'var(--nv-bg-panel)',
                border: '1px solid var(--nv-border)',
              }}
            >
              {generatedSql}
            </pre>

            {result && (
              <div
                className="rounded overflow-auto max-h-56"
                style={{ border: '1px solid var(--nv-border)' }}
              >
                {result.error ? (
                  <div className="p-2 text-[12px]" style={{ color: 'var(--nv-red)' }}>
                    {result.error}
                  </div>
                ) : (
                  <table className="w-full border-collapse text-[11.5px]">
                    <thead style={{ background: 'var(--nv-bg-grid-header)' }}>
                      <tr className="text-left">
                        {result.columns.map((c) => (
                          <th key={c.name} className="px-2 py-1">
                            {c.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.rows.map((r, ri) => (
                        <tr
                          key={ri}
                          style={{ borderTop: '1px solid var(--nv-border-light)' }}
                        >
                          {result.columns.map((c) => (
                            <td key={c.name} className="px-2 py-1 nv-mono">
                              {String(r[c.name] ?? 'NULL')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
