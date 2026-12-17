import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  GitCompare,
  Play,
  RefreshCw,
} from 'lucide-react';
import type {
  StructureSyncCompareResponse,
  SyncDeployResponse,
} from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';

export const StructureSyncView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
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

  const [compareTables, setCompareTables] = useState(true);
  const [compareViews, setCompareViews] = useState(true);
  const [compareTriggers, setCompareTriggers] = useState(true);
  const [compareIndexes, setCompareIndexes] = useState(true);
  const [compareForeignKeys, setCompareForeignKeys] = useState(true);
  const [includeDrops, setIncludeDrops] = useState(true);
  const [useTransaction, setUseTransaction] = useState(false);

  const [comparing, setComparing] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [result, setResult] = useState<StructureSyncCompareResponse | null>(null);
  const [deployResult, setDeployResult] = useState<SyncDeployResponse | null>(null);
  const [checkedObjIds, setCheckedObjIds] = useState<Record<string, boolean>>({});
  const [selectedObjId, setSelectedObjId] = useState<string>('');
  const [bottomTab, setBottomTab] = useState<'script' | 'log'>('script');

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
      const res = await apiFetch<StructureSyncCompareResponse>(
        '/api/sync/structure/compare',
        {
          method: 'POST',
          body: JSON.stringify({
            source: { connectionId: sourceConnId, database: sourceDb },
            target: { connectionId: targetConnId, database: targetDb },
            options: {
              compareTables,
              compareViews,
              compareTriggers,
              compareIndexes,
              compareForeignKeys,
              includeDrops,
              useTransaction,
            },
          }),
        }
      );
      setResult(res);
      const firstNonIdentical =
        res.objects.find((o) => o.status !== 'identical') || res.objects[0];
      if (firstNonIdentical) setSelectedObjId(firstNonIdentical.id);

      const initialChecked: Record<string, boolean> = {};
      for (const obj of res.objects) {
        if (obj.status !== 'identical') initialChecked[obj.id] = true;
      }
      setCheckedObjIds(initialChecked);
      setStatusMessage(
        `结构比对完成，耗时 ${res.durationMs}ms：+${res.summary.createCount} ~${res.summary.alterCount} -${res.summary.dropCount}`
      );
    } catch (err) {
      notify(
        'error',
        '结构比对失败',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setComparing(false);
    }
  };

  const selectedStatements = useMemo(() => {
    if (!result) return [];
    const out: string[] = [];
    for (const obj of result.objects) {
      if (checkedObjIds[obj.id]) out.push(...obj.statements);
    }
    return out;
  }, [result, checkedObjIds]);

  const handleDeploy = async () => {
    if (selectedStatements.length === 0) return;
    setDeploying(true);
    try {
      const res = await apiFetch<SyncDeployResponse>('/api/sync/structure/deploy', {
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
        notify('success', '结构同步完成', `已执行 ${res.succeeded} 条 DDL 语句`);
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

  const activeObj = result?.objects.find((o) => o.id === selectedObjId);

  return (
    <div
      data-testid="structure-sync-view"
      className="flex-1 flex flex-col h-full overflow-hidden"
    >
      {/* Setup Bar */}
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
              data-testid="structure-sync-compare-btn"
              disabled={comparing}
              onClick={handleCompare}
              className="nv-btn nv-btn-primary"
            >
              <RefreshCw size={12} className={comparing ? 'animate-spin' : ''} />
              {comparing ? '比对中...' : '比对'}
            </button>

            <button
              data-testid="structure-sync-deploy-btn"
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

        <div className="flex items-center gap-4 text-[11.5px] flex-wrap">
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={compareTables}
              onChange={(e) => setCompareTables(e.target.checked)}
            />
            <span>表</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={compareViews}
              onChange={(e) => setCompareViews(e.target.checked)}
            />
            <span>视图</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={compareTriggers}
              onChange={(e) => setCompareTriggers(e.target.checked)}
            />
            <span>触发器</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={compareIndexes}
              onChange={(e) => setCompareIndexes(e.target.checked)}
            />
            <span>索引</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={compareForeignKeys}
              onChange={(e) => setCompareForeignKeys(e.target.checked)}
            />
            <span>外键</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={includeDrops}
              onChange={(e) => setIncludeDrops(e.target.checked)}
            />
            <span>包含 DROP 语句</span>
          </label>

          {result && (
            <div className="ml-auto flex items-center gap-3 nv-mono text-[11px]">
              <span style={{ color: 'var(--nv-diff-insert-text)' }}>
                +{result.summary.createCount} 新建
              </span>
              <span style={{ color: 'var(--nv-diff-update-text)' }}>
                ~{result.summary.alterCount} 修改
              </span>
              <span style={{ color: 'var(--nv-diff-delete-text)' }}>
                -{result.summary.dropCount} 删除
              </span>
              <span style={{ color: 'var(--nv-text-muted)' }}>
                ={result.summary.identicalCount} 相同
              </span>
            </div>
          )}
        </div>
      </div>

      {!result ? (
        <div
          className="flex-1 flex flex-col items-center justify-center p-8 text-center"
          style={{ color: 'var(--nv-text-secondary)' }}
        >
          <GitCompare size={36} className="mb-2 opacity-30" />
          <div className="text-[13px] font-semibold mb-1">
            结构比对与同步
          </div>
          <div className="text-[12px] max-w-md">
            对比源库与目标库的表、字段、索引、外键、视图和触发器，自动生成安全的 DDL 迁移脚本。
          </div>
        </div>
      ) : (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left: Objects List */}
          <div
            style={{
              width: 215,
              background: 'var(--nv-bg-sidebar)',
              borderRight: '1px solid var(--nv-border)',
            }}
            className="shrink-0 overflow-y-auto"
          >
            {result.objects.map((obj) => {
              const isSel = obj.id === selectedObjId;
              const badgeColor =
                obj.status === 'create'
                  ? 'var(--nv-diff-insert-text)'
                  : obj.status === 'alter'
                    ? 'var(--nv-diff-update-text)'
                    : obj.status === 'drop'
                      ? 'var(--nv-diff-delete-text)'
                      : 'var(--nv-text-muted)';
              return (
                <div
                  key={obj.id}
                  onClick={() => setSelectedObjId(obj.id)}
                  style={{
                    background: isSel ? 'var(--nv-bg-selected)' : 'transparent',
                    borderBottom: '1px solid var(--nv-border-light)',
                  }}
                  className="px-2.5 py-2 flex items-center gap-2 cursor-pointer hover:bg-[var(--nv-bg-grid-hover)]"
                >
                  {obj.status !== 'identical' ? (
                    <input
                      type="checkbox"
                      checked={Boolean(checkedObjIds[obj.id])}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        setCheckedObjIds((p) => ({
                          ...p,
                          [obj.id]: e.target.checked,
                        }))
                      }
                    />
                  ) : (
                    <CheckCircle2 size={13} style={{ color: 'var(--nv-green)' }} />
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{obj.name}</div>
                    <div className="text-[10.5px]" style={{ color: badgeColor }}>
                      {obj.objectType === 'table'
                        ? '表'
                        : obj.objectType === 'view'
                          ? '视图'
                          : '触发器'}{' '}
                      •{' '}
                      {obj.status === 'create'
                        ? '新建'
                        : obj.status === 'alter'
                          ? '修改'
                          : obj.status === 'drop'
                            ? '删除'
                            : '相同'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Side-by-side DDL & Migration Script */}
          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            {activeObj && (
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                {(activeObj.columnDiffs.length > 0 ||
                  activeObj.indexDiffs.length > 0 ||
                  activeObj.fkDiffs.length > 0) && (
                  <div
                    style={{
                      background: 'var(--nv-bg-chrome)',
                      borderBottom: '1px solid var(--nv-border)',
                    }}
                    className="px-3 py-1.5 text-[11.5px] nv-mono space-y-0.5 shrink-0"
                  >
                    {[...activeObj.columnDiffs, ...activeObj.indexDiffs, ...activeObj.fkDiffs].map(
                      (d, idx) => (
                        <div key={idx}>{d}</div>
                      )
                    )}
                  </div>
                )}

                <div className="flex-1 grid grid-cols-2 min-h-0 overflow-hidden">
                  <div
                    style={{ borderRight: '1px solid var(--nv-border)' }}
                    className="flex flex-col min-h-0 overflow-hidden"
                  >
                    <div
                      style={{
                        background: 'var(--nv-bg-grid-header)',
                        borderBottom: '1px solid var(--nv-border)',
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold"
                    >
                      源库 DDL ({sourceDb})
                    </div>
                    <pre className="flex-1 overflow-auto p-2.5 m-0 nv-mono nv-selectable text-[11.5px] whitespace-pre-wrap">
                      {activeObj.sourceDdl || '-- (源库中不存在)'}
                    </pre>
                  </div>

                  <div className="flex flex-col min-h-0 overflow-hidden">
                    <div
                      style={{
                        background: 'var(--nv-bg-grid-header)',
                        borderBottom: '1px solid var(--nv-border)',
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold"
                    >
                      目标库 DDL ({targetDb})
                    </div>
                    <pre className="flex-1 overflow-auto p-2.5 m-0 nv-mono nv-selectable text-[11.5px] whitespace-pre-wrap">
                      {activeObj.targetDdl || '-- (目标库中不存在)'}
                    </pre>
                  </div>
                </div>
              </div>
            )}

            {/* Bottom Migration Script & Log */}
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
                  迁移 DDL ({selectedStatements.length})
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
                {bottomTab === 'script' ? (
                  <pre className="nv-mono nv-selectable text-[11.5px] m-0 whitespace-pre-wrap">
                    {selectedStatements.length > 0
                      ? selectedStatements.join('\n\n')
                      : '-- 未选中任何结构变更'}
                  </pre>
                ) : (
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
