import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Play,
  RefreshCw,
} from 'lucide-react';
import type {
  DataDiffRow,
  DataDiffStatus,
  DataSyncCompareResponse,
  SyncDeployResponse,
} from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';

export const DataSyncView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const {
    connections,
    databasesByConn,
    openConnection,
    openIds,
    notify,
    setStatusMessage,
  } = useAppStore();

  const [sourceConnId, setSourceConnId] = useState(
    tab.connectionId || connections[0]?.id || ''
  );
  const [targetConnId, setTargetConnId] = useState(
    tab.targetConnectionId || connections[1]?.id || connections[0]?.id || ''
  );

  const srcDbs = databasesByConn[sourceConnId] || [];
  const tgtDbs = databasesByConn[targetConnId] || [];
  const [sourceDb, setSourceDb] = useState(tab.database || 'main');
  const [targetDb, setTargetDb] = useState(tab.targetDatabase || 'main');

  const [includeInsert, setIncludeInsert] = useState(true);
  const [includeUpdate, setIncludeUpdate] = useState(true);
  const [includeDelete, setIncludeDelete] = useState(true);
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [trimStrings, setTrimStrings] = useState(false);
  const [useTransaction, setUseTransaction] = useState(true);

  const [comparing, setComparing] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [diffResult, setDiffResult] = useState<DataSyncCompareResponse | null>(null);
  const [deployResult, setDeployResult] = useState<SyncDeployResponse | null>(null);

  const [selectedTableName, setSelectedTableName] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | DataDiffStatus>('all');
  const [checkedRowIds, setCheckedRowIds] = useState<Record<string, boolean>>({});
  const [selectedDiffRowId, setSelectedDiffRowId] = useState<string>('');
  const [bottomTab, setBottomTab] = useState<'detail' | 'script' | 'log'>('script');

  useEffect(() => {
    if (sourceConnId && !openIds.includes(sourceConnId)) {
      openConnection(sourceConnId).catch(() => {});
    }
    if (targetConnId && !openIds.includes(targetConnId)) {
      openConnection(targetConnId).catch(() => {});
    }
  }, [sourceConnId, targetConnId]);

  const handleCompare = async () => {
    if (!sourceConnId || !targetConnId) return;
    setComparing(true);
    setDeployResult(null);
    try {
      const res = await apiFetch<DataSyncCompareResponse>('/api/sync/data/compare', {
        method: 'POST',
        body: JSON.stringify({
          source: { connectionId: sourceConnId, database: sourceDb },
          target: { connectionId: targetConnId, database: targetDb },
          options: {
            includeInsert,
            includeUpdate,
            includeDelete,
            ignoreCase,
            trimStrings,
            useTransaction,
          },
        }),
      });
      setDiffResult(res);
      const firstChanged =
        res.tables.find((t) => t.rows.length > 0) || res.tables[0];
      if (firstChanged) setSelectedTableName(firstChanged.tableName);

      const initialChecked: Record<string, boolean> = {};
      for (const tbl of res.tables) {
        for (const r of tbl.rows) {
          initialChecked[r.id] = true;
        }
      }
      setCheckedRowIds(initialChecked);
      setStatusMessage(
        `数据比对完成，耗时 ${res.durationMs}ms：+${res.summary.insertCount} ~${res.summary.updateCount} -${res.summary.deleteCount}`
      );
    } catch (err) {
      notify('error', '数据比对失败', err instanceof Error ? err.message : String(err));
    } finally {
      setComparing(false);
    }
  };

  const activeTable = useMemo(
    () => diffResult?.tables.find((t) => t.tableName === selectedTableName),
    [diffResult, selectedTableName]
  );

  const visibleRows = useMemo(() => {
    if (!activeTable) return [];
    if (statusFilter === 'all') return activeTable.rows;
    return activeTable.rows.filter((r) => r.status === statusFilter);
  }, [activeTable, statusFilter]);

  const selectedStatements = useMemo(() => {
    if (!diffResult) return [];
    const stmts: string[] = [];
    for (const tbl of diffResult.tables) {
      for (const r of tbl.rows) {
        if (checkedRowIds[r.id] && r.sql) stmts.push(r.sql);
      }
    }
    return stmts;
  }, [diffResult, checkedRowIds]);

  const handleDeploy = async () => {
    if (selectedStatements.length === 0) return;
    setDeploying(true);
    try {
      const res = await apiFetch<SyncDeployResponse>('/api/sync/data/deploy', {
        method: 'POST',
        body: JSON.stringify({
          targetConnectionId: targetConnId,
          targetDatabase: targetDb,
          statements: selectedStatements,
          useTransaction,
        }),
      });
      setDeployResult(res);
      setBottomTab('log');
      if (res.failed === 0) {
        notify('success', '数据同步部署成功', `已执行 ${res.succeeded} 条语句`);
        await handleCompare();
      } else {
        notify('error', '部署过程出现错误', `${res.failed} 条语句执行失败`);
      }
    } catch (err) {
      notify('error', '部署失败', err instanceof Error ? err.message : String(err));
    } finally {
      setDeploying(false);
    }
  };

  const selectedDiffRow: DataDiffRow | undefined = activeTable?.rows.find(
    (r) => r.id === selectedDiffRowId
  ) || visibleRows[0];

  return (
    <div data-testid="data-sync-view" className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Top Comparison Setup Bar */}
      <div
        style={{
          background: 'var(--nv-bg-panel)',
          borderBottom: '1px solid var(--nv-border)',
        }}
        className="px-3 py-2 space-y-2 shrink-0"
      >
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-[12px]">源库:</span>
            <select
              data-testid="data-sync-source-conn"
              value={sourceConnId}
              onChange={(e) => setSourceConnId(e.target.value)}
              className="nv-select"
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={sourceDb}
              onChange={(e) => setSourceDb(e.target.value)}
              className="nv-select"
            >
              {(srcDbs.length > 0 ? srcDbs : [{ name: sourceDb }]).map((d) => (
                <option key={d.name} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>

            <button
              title="互换源库与目标库"
              onClick={() => {
                setSourceConnId(targetConnId);
                setTargetConnId(sourceConnId);
                setSourceDb(targetDb);
                setTargetDb(sourceDb);
              }}
              className="nv-btn px-2"
            >
              <ArrowLeftRight size={13} />
            </button>

            <span className="font-semibold text-[12px]">目标库:</span>
            <select
              data-testid="data-sync-target-conn"
              value={targetConnId}
              onChange={(e) => setTargetConnId(e.target.value)}
              className="nv-select"
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={targetDb}
              onChange={(e) => setTargetDb(e.target.value)}
              className="nv-select"
            >
              {(tgtDbs.length > 0 ? tgtDbs : [{ name: targetDb }]).map((d) => (
                <option key={d.name} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              data-testid="data-sync-compare-btn"
              disabled={comparing}
              onClick={handleCompare}
              className="nv-btn nv-btn-primary"
            >
              <RefreshCw size={12} className={comparing ? 'animate-spin' : ''} />
              {comparing ? '比对中...' : '比对'}
            </button>

            <button
              data-testid="data-sync-deploy-btn"
              disabled={deploying || selectedStatements.length === 0}
              onClick={handleDeploy}
              className="nv-btn"
              style={{
                borderColor:
                  selectedStatements.length > 0 ? 'var(--nv-green)' : undefined,
                color: selectedStatements.length > 0 ? 'var(--nv-green)' : undefined,
              }}
            >
              <Play size={12} />
              部署选中项 ({selectedStatements.length})
            </button>
          </div>
        </div>

        {/* Comparison Options */}
        <div className="flex items-center gap-4 text-[11.5px] flex-wrap">
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={includeInsert}
              onChange={(e) => setIncludeInsert(e.target.checked)}
            />
            <span style={{ color: 'var(--nv-diff-insert-text)' }}>插入</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={includeUpdate}
              onChange={(e) => setIncludeUpdate(e.target.checked)}
            />
            <span style={{ color: 'var(--nv-diff-update-text)' }}>更新</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={includeDelete}
              onChange={(e) => setIncludeDelete(e.target.checked)}
            />
            <span style={{ color: 'var(--nv-diff-delete-text)' }}>删除</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={ignoreCase}
              onChange={(e) => setIgnoreCase(e.target.checked)}
            />
            <span>忽略大小写</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={trimStrings}
              onChange={(e) => setTrimStrings(e.target.checked)}
            />
            <span>去除首尾空格</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={useTransaction}
              onChange={(e) => setUseTransaction(e.target.checked)}
            />
            <span>启用事务执行</span>
          </label>

          {diffResult && (
            <div className="ml-auto flex items-center gap-3 nv-mono text-[11px]">
              <span style={{ color: 'var(--nv-diff-insert-text)' }}>
                +{diffResult.summary.insertCount} 插入
              </span>
              <span style={{ color: 'var(--nv-diff-update-text)' }}>
                ~{diffResult.summary.updateCount} 更新
              </span>
              <span style={{ color: 'var(--nv-diff-delete-text)' }}>
                -{diffResult.summary.deleteCount} 删除
              </span>
              <span style={{ color: 'var(--nv-text-muted)' }}>
                ={diffResult.summary.identicalCount} 相同
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Main 3-Pane Diff Workspace */}
      {!diffResult ? (
        <div
          className="flex-1 flex flex-col items-center justify-center p-8 text-center"
          style={{ color: 'var(--nv-text-secondary)' }}
        >
          <ArrowLeftRight size={36} className="mb-2 opacity-30" />
          <div className="text-[13px] font-semibold mb-1">
            数据比对与同步
          </div>
          <div className="text-[12px] max-w-md">
            请在上方选择源库与目标库后点击 <strong>比对</strong>，即可逐行对比新增、修改和删除记录并生成可执行同步 SQL。
          </div>
        </div>
      ) : (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left: Tables Summary List */}
          <div
            style={{
              width: 205,
              background: 'var(--nv-bg-sidebar)',
              borderRight: '1px solid var(--nv-border)',
            }}
            className="shrink-0 overflow-y-auto"
          >
            <div
              style={{
                background: 'var(--nv-bg-grid-header)',
                borderBottom: '1px solid var(--nv-border)',
              }}
              className="px-2.5 py-1.5 font-semibold text-[11.5px]"
            >
              已比对表 ({diffResult.tables.length})
            </div>

            {diffResult.tables.map((tbl) => {
              const active = tbl.tableName === selectedTableName;
              const hasDiffs =
                tbl.insertCount + tbl.updateCount + tbl.deleteCount > 0;
              return (
                <div
                  key={tbl.tableName}
                  data-testid={`data-sync-table-${tbl.tableName}`}
                  onClick={() => setSelectedTableName(tbl.tableName)}
                  style={{
                    background: active ? 'var(--nv-bg-selected)' : 'transparent',
                    borderBottom: '1px solid var(--nv-border-light)',
                  }}
                  className="px-2.5 py-2 cursor-pointer hover:bg-[var(--nv-bg-grid-hover)]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-medium truncate">{tbl.tableName}</span>
                    {!hasDiffs && (
                      <CheckCircle2 size={12} style={{ color: 'var(--nv-green)' }} />
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-1 nv-mono text-[10.5px]">
                    {tbl.insertCount > 0 && (
                      <span style={{ color: 'var(--nv-diff-insert-text)' }}>
                        +{tbl.insertCount}
                      </span>
                    )}
                    {tbl.updateCount > 0 && (
                      <span style={{ color: 'var(--nv-diff-update-text)' }}>
                        ~{tbl.updateCount}
                      </span>
                    )}
                    {tbl.deleteCount > 0 && (
                      <span style={{ color: 'var(--nv-diff-delete-text)' }}>
                        -{tbl.deleteCount}
                      </span>
                    )}
                    <span style={{ color: 'var(--nv-text-muted)' }}>
                      ={tbl.identicalCount}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Row Diff Grid + Bottom Script/Detail */}
          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            {/* Row Status Filter Bar */}
            {activeTable && (
              <div
                style={{
                  background: 'var(--nv-bg-chrome)',
                  borderBottom: '1px solid var(--nv-border)',
                }}
                className="px-2.5 py-1 min-h-8 flex items-center justify-between gap-2 shrink-0 flex-wrap text-[11.5px]"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-semibold truncate">{activeTable.tableName}</span>
                  <span className="shrink-0" style={{ color: 'var(--nv-text-muted)' }}>
                    (主键: {activeTable.keyColumns.join(', ')})
                  </span>
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  {(
                    [
                      ['all', '全部'],
                      ['insert', '插入'],
                      ['update', '更新'],
                      ['delete', '删除'],
                    ] as const
                  ).map(([st, label]) => (
                    <button
                      key={st}
                      onClick={() => setStatusFilter(st)}
                      className="px-2 py-0.5 rounded text-[11px] cursor-pointer"
                      style={{
                        background:
                          statusFilter === st
                            ? 'var(--nv-accent-soft)'
                            : 'transparent',
                        color:
                          statusFilter === st
                            ? 'var(--nv-accent)'
                            : 'var(--nv-text-secondary)',
                      }}
                    >
                      {label}
                    </button>
                  ))}

                  <button
                    onClick={() => {
                      const next = { ...checkedRowIds };
                      activeTable.rows.forEach((r) => {
                        next[r.id] = true;
                      });
                      setCheckedRowIds(next);
                    }}
                    className="nv-btn h-5 text-[10.5px] ml-1"
                  >
                    全选
                  </button>
                  <button
                    onClick={() => {
                      const next = { ...checkedRowIds };
                      activeTable.rows.forEach((r) => {
                        next[r.id] = false;
                      });
                      setCheckedRowIds(next);
                    }}
                    className="nv-btn h-5 text-[10.5px]"
                  >
                    取消全选
                  </button>
                </div>
              </div>
            )}

            {/* Diff Rows Table */}
            <div className="flex-1 overflow-auto">
              {activeTable && (
                <table className="w-full border-collapse text-[11.5px]">
                  <thead
                    style={{
                      background: 'var(--nv-bg-grid-header)',
                      borderBottom: '1px solid var(--nv-border)',
                    }}
                    className="sticky top-0 z-10 text-left"
                  >
                    <tr>
                      <th className="p-1.5 w-11 text-center whitespace-nowrap">同步</th>
                      <th className="p-1.5 w-16 whitespace-nowrap">状态</th>
                      {activeTable.columns.map((col) => (
                        <th
                          key={col}
                          style={{ borderLeft: '1px solid var(--nv-border)' }}
                          className="px-2 py-1.5 whitespace-nowrap"
                        >
                          {activeTable.keyColumns.includes(col) ? `🔑 ${col}` : col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => {
                      const bg =
                        row.status === 'insert'
                          ? 'var(--nv-diff-insert-bg)'
                          : row.status === 'update'
                            ? 'var(--nv-diff-update-bg)'
                            : row.status === 'delete'
                              ? 'var(--nv-diff-delete-bg)'
                              : 'transparent';
                      const dataRow = row.sourceRow || row.targetRow || {};
                      return (
                        <tr
                          key={row.id}
                          onClick={() => setSelectedDiffRowId(row.id)}
                          style={{
                            background: bg,
                            borderBottom: '1px solid var(--nv-border-light)',
                          }}
                          className="cursor-pointer"
                        >
                          <td
                            className="p-1.5 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(checkedRowIds[row.id])}
                              onChange={(e) =>
                                setCheckedRowIds((prev) => ({
                                  ...prev,
                                  [row.id]: e.target.checked,
                                }))
                              }
                            />
                          </td>
                          <td className="p-1.5 font-semibold text-[11px]">
                            <span
                              style={{
                                color:
                                  row.status === 'insert'
                                    ? 'var(--nv-diff-insert-text)'
                                    : row.status === 'update'
                                      ? 'var(--nv-diff-update-text)'
                                      : 'var(--nv-diff-delete-text)',
                              }}
                            >
                              {row.status === 'insert'
                                ? '新增'
                                : row.status === 'update'
                                  ? '修改'
                                  : '删除'}
                            </span>
                          </td>
                          {activeTable.columns.map((col) => {
                            const isChanged =
                              row.status === 'update' &&
                              row.changedColumns.includes(col);
                            return (
                              <td
                                key={col}
                                style={{
                                  borderLeft: '1px solid var(--nv-border-light)',
                                  fontWeight: isChanged ? 700 : 400,
                                }}
                                className="px-2 py-1 nv-mono max-w-[260px] truncate"
                              >
                                {isChanged ? (
                                  <span>
                                    <span className="line-through opacity-60 mr-1.5">
                                      {String(row.targetRow?.[col] ?? 'NULL')}
                                    </span>
                                    <span>→ {String(row.sourceRow?.[col] ?? 'NULL')}</span>
                                  </span>
                                ) : (
                                  String(dataRow[col] ?? 'NULL')
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                    {visibleRows.length === 0 && (
                      <tr>
                        <td
                          colSpan={(activeTable?.columns.length || 0) + 2}
                          className="p-6 text-center"
                          style={{ color: 'var(--nv-text-muted)' }}
                        >
                          当前表暂无差异数据。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>

            {/* Bottom Pane: Cell Detail / Deployment Script / Execution Log */}
            <div
              style={{
                borderTop: '1px solid var(--nv-border)',
                background: 'var(--nv-bg-panel)',
              }}
              className="h-44 shrink-0 flex flex-col"
            >
              <div
                style={{
                  background: 'var(--nv-bg-chrome)',
                  borderBottom: '1px solid var(--nv-border)',
                }}
                className="min-h-8 py-1 px-2.5 flex items-center gap-1.5 text-[11.5px] shrink-0 overflow-x-auto"
              >
                <button
                  onClick={() => setBottomTab('script')}
                  className="px-2.5 h-6 rounded cursor-pointer whitespace-nowrap shrink-0"
                  style={{
                    background:
                      bottomTab === 'script' ? 'var(--nv-bg-surface)' : 'transparent',
                    fontWeight: bottomTab === 'script' ? 600 : 400,
                  }}
                >
                  部署 SQL ({selectedStatements.length})
                </button>
                <button
                  onClick={() => setBottomTab('detail')}
                  className="px-2.5 h-6 rounded cursor-pointer whitespace-nowrap shrink-0"
                  style={{
                    background:
                      bottomTab === 'detail' ? 'var(--nv-bg-surface)' : 'transparent',
                    fontWeight: bottomTab === 'detail' ? 600 : 400,
                  }}
                >
                  行差异详情
                </button>
                <button
                  onClick={() => setBottomTab('log')}
                  className="px-2.5 h-6 rounded cursor-pointer whitespace-nowrap shrink-0"
                  style={{
                    background:
                      bottomTab === 'log' ? 'var(--nv-bg-surface)' : 'transparent',
                    fontWeight: bottomTab === 'log' ? 600 : 400,
                  }}
                >
                  执行日志
                </button>
              </div>

              <div className="flex-1 overflow-auto p-2.5">
                {bottomTab === 'script' && (
                  <pre
                    data-testid="data-sync-script"
                    className="nv-mono nv-selectable text-[11.5px] m-0 whitespace-pre-wrap"
                  >
                    {selectedStatements.length > 0
                      ? selectedStatements.join('\n')
                      : '-- 未选中任何同步语句'}
                  </pre>
                )}

                {bottomTab === 'detail' && selectedDiffRow && (
                  <div className="grid grid-cols-2 gap-3 text-[11.5px] nv-mono nv-selectable">
                    <div>
                      <div className="font-semibold mb-1">源库行数据</div>
                      <pre className="p-2 rounded m-0" style={{ background: 'var(--nv-bg-surface)' }}>
                        {JSON.stringify(selectedDiffRow.sourceRow || null, null, 2)}
                      </pre>
                    </div>
                    <div>
                      <div className="font-semibold mb-1">目标库行数据</div>
                      <pre className="p-2 rounded m-0" style={{ background: 'var(--nv-bg-surface)' }}>
                        {JSON.stringify(selectedDiffRow.targetRow || null, null, 2)}
                      </pre>
                    </div>
                  </div>
                )}

                {bottomTab === 'log' && (
                  <div className="space-y-1 text-[11.5px] nv-mono">
                    {!deployResult && (
                      <div style={{ color: 'var(--nv-text-muted)' }}>
                        暂未执行部署操作。
                      </div>
                    )}
                    {deployResult?.logs.map((log) => (
                      <div
                        key={log.index}
                        style={{
                          color:
                            log.status === 'success'
                              ? 'var(--nv-green)'
                              : 'var(--nv-red)',
                        }}
                      >
                        [{log.index}] {log.status.toUpperCase()} — {log.sql} ({log.message})
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
