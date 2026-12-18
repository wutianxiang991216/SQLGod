import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Copy,
  Database,
  FileJson2,
  FolderPlus,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  Table2,
  Trash2,
} from 'lucide-react';
import type {
  EsClusterOverview,
  EsIndexDetail,
  EsRestResponse,
} from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch, formatBytes } from '../../utils/api';

interface EsTemplate {
  id: string;
  label: string;
  method: string;
  path: string;
  body: string;
}

const ES_TEMPLATES: EsTemplate[] = [
  {
    id: 'health',
    label: '集群健康',
    method: 'GET',
    path: '/_cluster/health',
    body: '',
  },
  {
    id: 'indices',
    label: '索引列表',
    method: 'GET',
    path: '/_cat/indices?format=json&v=true',
    body: '',
  },
  {
    id: 'match_all',
    label: 'Match All 检索',
    method: 'POST',
    path: '/_search',
    body: JSON.stringify({ size: 20, query: { match_all: {} } }, null, 2),
  },
  {
    id: 'bool',
    label: 'Bool 组合查询',
    method: 'POST',
    path: '/_search',
    body: JSON.stringify(
      {
        size: 20,
        query: {
          bool: {
            must: [{ match_all: {} }],
          },
        },
      },
      null,
      2
    ),
  },
  {
    id: 'aggs',
    label: 'Aggs 聚合分析',
    method: 'POST',
    path: '/_search',
    body: JSON.stringify(
      {
        size: 0,
        aggs: {
          by_status: {
            terms: { field: 'status.keyword', size: 10 },
          },
        },
      },
      null,
      2
    ),
  },
  {
    id: 'es_sql',
    label: 'ES SQL 查询',
    method: 'POST',
    path: '/_sql?format=json',
    body: JSON.stringify({ query: 'SHOW TABLES' }, null, 2),
  },
];

function healthColor(health: string): string {
  const h = (health || '').toLowerCase();
  if (h === 'green') return 'var(--nv-green)';
  if (h === 'yellow') return 'var(--nv-amber)';
  if (h === 'red') return 'var(--nv-red)';
  return 'var(--nv-text-muted)';
}

export const EsConsoleView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const { connections, openIds, openConnection, openTableTab, notify } = useAppStore();
  const connId = tab.connectionId!;
  const conn = connections.find((c) => c.id === connId);
  const isReadOnly = Boolean(conn?.readOnly);

  const [subTab, setSubTab] = useState<'rest' | 'indices' | 'nodes'>('rest');
  const [overview, setOverview] = useState<EsClusterOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  // REST Dev Tools state
  const [method, setMethod] = useState('GET');
  const [reqPath, setReqPath] = useState('/_cluster/health');
  const [reqBody, setReqBody] = useState('');
  const [running, setRunning] = useState(false);
  const [response, setResponse] = useState<EsRestResponse | null>(null);
  const [responseMode, setResponseMode] = useState<'json' | 'table'>('json');
  const [restError, setRestError] = useState<string | null>(null);

  // Indices & Mapping state
  const [newIndexName, setNewIndexName] = useState('');
  const [newShards, setNewShards] = useState(1);
  const [newReplicas, setNewReplicas] = useState(0);
  const [creatingIndex, setCreatingIndex] = useState(false);
  const [selectedIndexDetail, setSelectedIndexDetail] = useState<EsIndexDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [pendingDropIndex, setPendingDropIndex] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!connId) return;
    setLoadingOverview(true);
    try {
      if (!openIds.includes(connId)) {
        await openConnection(connId);
      }
      const res = await apiFetch<EsClusterOverview>(`/api/es/${connId}/overview`);
      setOverview(res);
    } catch (err) {
      notify('error', '加载 Elasticsearch 集群信息失败', err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingOverview(false);
    }
  }, [connId, openIds, openConnection, notify]);

  const handleSendRequest = useCallback(async () => {
    if (!connId || !reqPath.trim()) return;
    setRunning(true);
    setRestError(null);
    try {
      let bodyPayload: unknown = undefined;
      if (method !== 'GET' && method !== 'HEAD' && reqBody.trim()) {
        try {
          bodyPayload = JSON.parse(reqBody);
        } catch {
          bodyPayload = reqBody;
        }
      }
      const res = await apiFetch<EsRestResponse>(`/api/es/${connId}/request`, {
        method: 'POST',
        body: JSON.stringify({
          method,
          path: reqPath.trim(),
          body: bodyPayload,
        }),
      });
      setResponse(res);
    } catch (err) {
      setRestError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }, [connId, method, reqPath, reqBody]);

  useEffect(() => {
    loadOverview().catch(() => {});
    handleSendRequest().catch(() => {});
  }, []);

  const handleFormatJson = () => {
    if (!reqBody.trim()) return;
    try {
      setReqBody(JSON.stringify(JSON.parse(reqBody), null, 2));
    } catch (err) {
      notify('error', 'JSON 格式有误', err instanceof Error ? err.message : String(err));
    }
  };

  const handleCreateIndex = async () => {
    const clean = newIndexName.trim();
    if (!clean) return;
    setCreatingIndex(true);
    try {
      await apiFetch(`/api/es/${connId}/index`, {
        method: 'POST',
        body: JSON.stringify({
          name: clean,
          body: {
            settings: {
              number_of_shards: Math.max(1, Number(newShards) || 1),
              number_of_replicas: Math.max(0, Number(newReplicas) || 0),
            },
          },
        }),
      });
      setNewIndexName('');
      notify('success', '索引已创建', clean);
      await loadOverview();
    } catch (err) {
      notify('error', '创建索引失败', err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingIndex(false);
    }
  };

  const handleInspectIndex = async (indexName: string) => {
    setLoadingDetail(true);
    try {
      const detail = await apiFetch<EsIndexDetail>(
        `/api/es/${connId}/index/${encodeURIComponent(indexName)}`
      );
      setSelectedIndexDetail(detail);
    } catch (err) {
      notify('error', '读取 Mapping 失败', err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleConfirmDropIndex = async () => {
    if (!pendingDropIndex) return;
    const target = pendingDropIndex;
    setPendingDropIndex(null);
    try {
      await apiFetch(`/api/es/${connId}/index/${encodeURIComponent(target)}`, {
        method: 'DELETE',
      });
      if (selectedIndexDetail?.index === target) {
        setSelectedIndexDetail(null);
      }
      notify('success', '索引已删除', target);
      await loadOverview();
    } catch (err) {
      notify('error', '删除索引失败', err instanceof Error ? err.message : String(err));
    }
  };

  const tableRows = useMemo<{ cols: string[]; rows: Record<string, unknown>[] } | null>(() => {
    if (!response) return null;
    const d = response.data as Record<string, unknown>;
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      const hitsObj = d.hits as { hits?: unknown[] } | undefined;
      if (hitsObj && Array.isArray(hitsObj.hits)) {
        const cols = new Set<string>(['_id', '_score']);
        const rows = hitsObj.hits.map((h) => {
          const item = (h || {}) as Record<string, unknown>;
          const src =
            item._source && typeof item._source === 'object'
              ? (item._source as Record<string, unknown>)
              : {};
          const row: Record<string, unknown> = {
            _id: item._id ?? '',
            _score: item._score ?? '',
            ...src,
          };
          for (const k of Object.keys(row)) cols.add(k);
          return row;
        });
        return { cols: Array.from(cols), rows };
      }
      if (Array.isArray(d.columns) && Array.isArray(d.rows)) {
        const cols = d.columns.map((c) =>
          c && typeof c === 'object' ? String((c as { name?: string }).name || 'col') : String(c)
        );
        const rows = d.rows.map((r) => {
          const obj: Record<string, unknown> = {};
          if (Array.isArray(r)) {
            cols.forEach((col, i) => {
              obj[col] = r[i];
            });
          }
          return obj;
        });
        return { cols, rows };
      }
    }
    if (Array.isArray(response.data)) {
      const cols = new Set<string>();
      const rows = response.data.map((el) => {
        const obj =
          el && typeof el === 'object' && !Array.isArray(el)
            ? (el as Record<string, unknown>)
            : { value: el };
        for (const k of Object.keys(obj)) cols.add(k);
        return obj;
      });
      return { cols: Array.from(cols), rows };
    }
    return null;
  }, [response]);

  const formattedResponseText = useMemo(() => {
    if (!response) return '';
    if (typeof response.data === 'string') return response.data;
    try {
      return JSON.stringify(response.data, null, 2);
    } catch {
      return response.rawText || '';
    }
  }, [response]);

  return (
    <div
      data-testid="es-console-view"
      className="h-full flex flex-col overflow-hidden"
      style={{ background: 'var(--nv-bg-surface)', color: 'var(--nv-text)' }}
    >
      {/* Top Cluster Banner */}
      <div
        className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{ background: 'var(--nv-bg-toolbar)', borderColor: 'var(--nv-border)' }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 font-semibold text-[13px]">
            <Search size={15} style={{ color: 'var(--nv-icon-teal)' }} />
            <span>{conn?.name || 'Elasticsearch'}</span>
            {overview && (
              <span
                className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold uppercase"
                style={{
                  background: 'var(--nv-bg-panel)',
                  border: `1px solid ${healthColor(overview.status)}`,
                  color: healthColor(overview.status),
                }}
              >
                ● {overview.status}
              </span>
            )}
          </div>

          {overview && (
            <div
              className="flex flex-wrap items-center gap-3 text-[11px] nv-mono"
              style={{ color: 'var(--nv-text-secondary)' }}
            >
              <span>
                {overview.distribution} {overview.version || ''}
              </span>
              <span>集群: {overview.clusterName}</span>
              <span>节点: {overview.nodeCount}</span>
              <span>
                分片: {overview.activePrimaryShards}/{overview.activeShards}
              </span>
              <span>文档: {overview.totalDocs.toLocaleString()}</span>
              <span>存储: {formatBytes(overview.totalStoreBytes)}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="nv-segmented">
            <button
              type="button"
              data-testid="es-tab-rest"
              onClick={() => setSubTab('rest')}
              className={`nv-segmented-btn ${subTab === 'rest' ? 'active' : ''}`}
            >
              <Play size={11} /> REST 控制台
            </button>
            <button
              type="button"
              data-testid="es-tab-indices"
              onClick={() => setSubTab('indices')}
              className={`nv-segmented-btn ${subTab === 'indices' ? 'active' : ''}`}
            >
              <Layers size={11} /> 索引与 Mapping
            </button>
            <button
              type="button"
              data-testid="es-tab-nodes"
              onClick={() => setSubTab('nodes')}
              className={`nv-segmented-btn ${subTab === 'nodes' ? 'active' : ''}`}
            >
              <Server size={11} /> 集群节点
            </button>
          </div>

          <button
            type="button"
            onClick={loadOverview}
            disabled={loadingOverview}
            className="nv-btn"
            title="刷新集群与索引状态"
          >
            <RefreshCw size={12} className={loadingOverview ? 'animate-spin' : ''} /> 刷新
          </button>
        </div>
      </div>

      {/* Sub-tab 1: Dev Tools REST Console */}
      {subTab === 'rest' && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div
            className="px-3 py-1.5 border-b flex flex-wrap items-center gap-1.5 shrink-0"
            style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border-light)' }}
          >
            <span className="text-[11px] mr-1" style={{ color: 'var(--nv-text-muted)' }}>
              常用模板:
            </span>
            {ES_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  setMethod(tpl.method);
                  setReqPath(tpl.path);
                  setReqBody(tpl.body);
                }}
                className="px-2 py-0.5 rounded-[5px] text-[11px] border cursor-pointer hover:border-[var(--nv-accent)] transition-colors"
                style={{
                  background: 'var(--nv-bg-surface)',
                  borderColor: 'var(--nv-border)',
                  color: 'var(--nv-text-secondary)',
                }}
              >
                {tpl.label}
              </button>
            ))}
          </div>

          <div
            className="px-3 py-2 border-b flex items-center gap-2 shrink-0"
            style={{ background: 'var(--nv-bg-chrome)', borderColor: 'var(--nv-border)' }}
          >
            <select
              data-testid="es-method-select"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="nv-select min-w-[96px] font-semibold nv-mono"
            >
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="PUT">PUT</option>
              <option value="DELETE">DELETE</option>
              <option value="HEAD">HEAD</option>
            </select>

            <input
              data-testid="es-path-input"
              value={reqPath}
              onChange={(e) => setReqPath(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleSendRequest();
                }
              }}
              placeholder="/index/_search 或 /_cluster/health"
              className="nv-input nv-mono flex-1 min-w-0"
            />

            <button type="button" onClick={handleFormatJson} className="nv-btn">
              <FileJson2 size={12} /> 美化 JSON
            </button>

            <button
              type="button"
              data-testid="es-send-btn"
              onClick={handleSendRequest}
              disabled={running}
              className="nv-btn nv-btn-primary"
            >
              <Play size={12} /> {running ? '请求中...' : '发送请求 (Ctrl+Enter)'}
            </button>
          </div>

          <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 min-h-0 overflow-hidden">
            {/* Left: Request JSON */}
            <div
              className="flex flex-col min-h-0 border-r"
              style={{ borderColor: 'var(--nv-border)' }}
            >
              <div
                className="px-3 py-1.5 text-[11px] font-semibold border-b flex items-center justify-between shrink-0"
                style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border-light)' }}
              >
                <span>请求体 (Query DSL / JSON / NDJSON)</span>
                <span style={{ color: 'var(--nv-text-muted)' }}>
                  {method === 'GET' || method === 'HEAD' ? 'GET/HEAD 请求不携带正文' : 'Ctrl+Enter 执行'}
                </span>
              </div>
              <textarea
                data-testid="es-body-textarea"
                value={reqBody}
                onChange={(e) => setReqBody(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleSendRequest();
                  }
                }}
                placeholder={'{\n  "query": {\n    "match_all": {}\n  }\n}'}
                className="flex-1 p-3 nv-mono nv-selectable text-[12px] outline-none resize-none"
                style={{ background: 'var(--nv-bg-surface)', color: 'var(--nv-text)' }}
              />
            </div>

            {/* Right: Response Viewer */}
            <div className="flex flex-col min-h-0 overflow-hidden">
              <div
                className="px-3 py-1.5 text-[11px] border-b flex items-center justify-between gap-2 shrink-0"
                style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border-light)' }}
              >
                <div className="flex items-center gap-2">
                  <span className="font-semibold">响应结果</span>
                  {response && (
                    <>
                      <span
                        className="px-1.5 py-0.2 rounded text-[10.5px] nv-mono font-semibold"
                        style={{
                          background: response.ok
                            ? 'var(--nv-diff-insert-bg)'
                            : 'var(--nv-diff-delete-bg)',
                          color: response.ok
                            ? 'var(--nv-diff-insert-text)'
                            : 'var(--nv-diff-delete-text)',
                        }}
                      >
                        HTTP {response.status}
                      </span>
                      <span className="nv-mono" style={{ color: 'var(--nv-text-muted)' }}>
                        {response.durationMs} ms
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {tableRows && (
                    <div className="nv-segmented">
                      <button
                        type="button"
                        onClick={() => setResponseMode('json')}
                        className={`nv-segmented-btn !h-5 ${responseMode === 'json' ? 'active' : ''}`}
                      >
                        JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => setResponseMode('table')}
                        className={`nv-segmented-btn !h-5 ${responseMode === 'table' ? 'active' : ''}`}
                      >
                        表格 ({tableRows.rows.length})
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(formattedResponseText);
                      notify('success', '响应结果已复制');
                    }}
                    disabled={!formattedResponseText}
                    className="nv-btn !h-6 !px-2 text-[11px]"
                  >
                    <Copy size={11} /> 复制
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto p-3" style={{ background: 'var(--nv-bg-surface)' }}>
                {restError && (
                  <div
                    className="p-3 rounded-[8px] border text-[12px] nv-mono nv-selectable"
                    style={{
                      background: 'var(--nv-diff-delete-bg)',
                      borderColor: 'var(--nv-red)',
                      color: 'var(--nv-diff-delete-text)',
                    }}
                  >
                    {restError}
                  </div>
                )}

                {!restError && responseMode === 'table' && tableRows && (
                  <div className="overflow-auto border rounded" style={{ borderColor: 'var(--nv-border)' }}>
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr style={{ background: 'var(--nv-bg-grid-header)' }}>
                          {tableRows.cols.map((c) => (
                            <th
                              key={c}
                              className="px-2.5 py-1.5 border-b font-semibold text-[11.5px] whitespace-nowrap"
                              style={{ borderColor: 'var(--nv-border)' }}
                            >
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {tableRows.rows.map((r, i) => (
                          <tr
                            key={i}
                            style={{
                              background:
                                i % 2 === 1 ? 'var(--nv-bg-grid-stripe)' : 'var(--nv-bg-surface)',
                            }}
                          >
                            {tableRows.cols.map((c) => {
                              const v = r[c];
                              return (
                                <td
                                  key={c}
                                  className="px-2.5 py-1 border-b nv-grid-cell nv-selectable max-w-[300px] truncate"
                                  style={{ borderColor: 'var(--nv-border-light)' }}
                                >
                                  {v === undefined || v === null
                                    ? 'NULL'
                                    : typeof v === 'object'
                                      ? JSON.stringify(v)
                                      : String(v)}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {!restError && (responseMode === 'json' || !tableRows) && (
                  <pre
                    data-testid="es-response-pre"
                    className="m-0 nv-mono nv-selectable text-[12px] whitespace-pre-wrap break-words"
                  >
                    {formattedResponseText || '点击「发送请求」查看 Elasticsearch 响应 JSON...'}
                  </pre>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Indices & Mapping Inspector */}
      {subTab === 'indices' && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div
            className="px-3 py-2 border-b flex flex-wrap items-center gap-2 shrink-0"
            style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
          >
            <FolderPlus size={14} style={{ color: 'var(--nv-accent)' }} />
            <input
              data-testid="es-new-index-input"
              value={newIndexName}
              onChange={(e) => setNewIndexName(e.target.value)}
              placeholder="新建索引名，例如 app_logs"
              className="nv-input nv-mono w-56"
            />
            <span className="text-[11px]" style={{ color: 'var(--nv-text-secondary)' }}>
              主分片:
            </span>
            <input
              type="number"
              min={1}
              max={64}
              value={newShards}
              onChange={(e) => setNewShards(Number(e.target.value))}
              className="nv-input w-16 nv-mono"
            />
            <span className="text-[11px]" style={{ color: 'var(--nv-text-secondary)' }}>
              副本:
            </span>
            <input
              type="number"
              min={0}
              max={10}
              value={newReplicas}
              onChange={(e) => setNewReplicas(Number(e.target.value))}
              className="nv-input w-16 nv-mono"
            />
            <button
              type="button"
              data-testid="es-create-index-btn"
              disabled={isReadOnly || creatingIndex || !newIndexName.trim()}
              onClick={handleCreateIndex}
              className="nv-btn nv-btn-primary"
            >
              <Plus size={12} /> {creatingIndex ? '创建中...' : '创建索引'}
            </button>
          </div>

          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
            <div
              className="lg:col-span-7 overflow-auto border-r"
              style={{ borderColor: 'var(--nv-border)' }}
            >
              <table className="w-full border-collapse text-left text-[12px]">
                <thead
                  style={{
                    background: 'var(--nv-bg-grid-header)',
                    borderBottom: '1px solid var(--nv-border)',
                  }}
                  className="sticky top-0 z-10"
                >
                  <tr>
                    <th className="px-3 py-1.5 font-semibold">索引名称</th>
                    <th className="px-2.5 py-1.5 font-semibold">健康</th>
                    <th className="px-2.5 py-1.5 font-semibold">分片</th>
                    <th className="px-2.5 py-1.5 font-semibold text-right">文档数</th>
                    <th className="px-2.5 py-1.5 font-semibold text-right">大小</th>
                    <th className="px-3 py-1.5 font-semibold text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview?.indices || []).map((idx, i) => (
                    <tr
                      key={idx.index}
                      style={{
                        background:
                          selectedIndexDetail?.index === idx.index
                            ? 'var(--nv-bg-selected)'
                            : i % 2 === 1
                              ? 'var(--nv-bg-grid-stripe)'
                              : 'var(--nv-bg-surface)',
                        borderBottom: '1px solid var(--nv-border-light)',
                      }}
                    >
                      <td className="px-3 py-1.5 font-medium nv-mono">
                        <div className="flex items-center gap-1.5">
                          <Database size={12} style={{ color: 'var(--nv-icon-teal)' }} />
                          <span>{idx.index}</span>
                        </div>
                        {idx.aliases.length > 0 && (
                          <div className="text-[10px]" style={{ color: 'var(--nv-text-muted)' }}>
                            别名: {idx.aliases.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 nv-mono">
                        <span style={{ color: healthColor(idx.health) }}>● {idx.health}</span>
                      </td>
                      <td className="px-2.5 py-1.5 nv-mono">
                        {idx.pri}P / {idx.rep}R
                      </td>
                      <td className="px-2.5 py-1.5 nv-mono text-right">
                        {idx.docsCount.toLocaleString()}
                      </td>
                      <td className="px-2.5 py-1.5 nv-mono text-right">
                        {formatBytes(idx.storeSizeBytes)}
                      </td>
                      <td className="px-3 py-1.5 text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() =>
                            openTableTab(
                              connId,
                              idx.index.startsWith('.') ? 'system_indices' : 'indices',
                              idx.index
                            )
                          }
                          className="nv-btn !h-6 !px-2 text-[11px]"
                        >
                          <Table2 size={11} /> 浏览文档
                        </button>
                        <button
                          type="button"
                          onClick={() => handleInspectIndex(idx.index)}
                          className="nv-btn !h-6 !px-2 text-[11px]"
                        >
                          Mapping
                        </button>
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => setPendingDropIndex(idx.index)}
                          className="nv-btn !h-6 !px-2 text-[11px]"
                          style={{ color: 'var(--nv-red)' }}
                          title="删除索引"
                        >
                          <Trash2 size={11} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {(!overview || overview.indices.length === 0) && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center" style={{ color: 'var(--nv-text-muted)' }}>
                        暂无索引数据，可在上方创建新索引。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="lg:col-span-5 flex flex-col min-h-0 overflow-hidden">
              <div
                className="px-3 py-1.5 border-b text-[11.5px] font-semibold flex items-center justify-between shrink-0"
                style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
              >
                <span>
                  {selectedIndexDetail
                    ? `索引结构与配置 — ${selectedIndexDetail.index}`
                    : 'Mapping & Settings 检查器'}
                </span>
                {loadingDetail && <Activity size={12} className="animate-pulse" />}
              </div>
              <pre className="flex-1 overflow-auto p-3 m-0 nv-mono nv-selectable text-[11.5px] whitespace-pre-wrap">
                {selectedIndexDetail
                  ? JSON.stringify(
                      {
                        mappings: selectedIndexDetail.mappings,
                        settings: selectedIndexDetail.settings,
                        aliases: selectedIndexDetail.aliases,
                      },
                      null,
                      2
                    )
                  : '在左侧点击任意索引的「Mapping」按钮，即可查看字段类型定义、分词器与分片配置。'}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 3: Cluster Nodes */}
      {subTab === 'nodes' && (
        <div className="flex-1 overflow-auto p-3">
          <div className="border rounded overflow-hidden" style={{ borderColor: 'var(--nv-border)' }}>
            <table className="w-full border-collapse text-left text-[12px]">
              <thead
                style={{
                  background: 'var(--nv-bg-grid-header)',
                  borderBottom: '1px solid var(--nv-border)',
                }}
              >
                <tr>
                  <th className="px-3 py-2 font-semibold">节点名称</th>
                  <th className="px-3 py-2 font-semibold">IP 地址</th>
                  <th className="px-3 py-2 font-semibold">角色</th>
                  <th className="px-3 py-2 font-semibold">主节点</th>
                  <th className="px-3 py-2 font-semibold text-right">JVM 堆 %</th>
                  <th className="px-3 py-2 font-semibold text-right">内存 %</th>
                  <th className="px-3 py-2 font-semibold text-right">CPU %</th>
                  <th className="px-3 py-2 font-semibold text-right">Load 1m</th>
                </tr>
              </thead>
              <tbody>
                {(overview?.nodes || []).map((n, i) => (
                  <tr
                    key={`${n.name}-${i}`}
                    style={{
                      background: i % 2 === 1 ? 'var(--nv-bg-grid-stripe)' : 'var(--nv-bg-surface)',
                      borderBottom: '1px solid var(--nv-border-light)',
                    }}
                  >
                    <td className="px-3 py-1.5 font-medium nv-mono">{n.name}</td>
                    <td className="px-3 py-1.5 nv-mono">{n.ip}</td>
                    <td className="px-3 py-1.5 nv-mono">{n.role}</td>
                    <td className="px-3 py-1.5 nv-mono">{n.master ? '★ Master' : '-'}</td>
                    <td className="px-3 py-1.5 nv-mono text-right">{n.heapPercent}%</td>
                    <td className="px-3 py-1.5 nv-mono text-right">{n.ramPercent}%</td>
                    <td className="px-3 py-1.5 nv-mono text-right">{n.cpu}%</td>
                    <td className="px-3 py-1.5 nv-mono text-right">{n.load1m}</td>
                  </tr>
                ))}
                {(!overview || overview.nodes.length === 0) && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center" style={{ color: 'var(--nv-text-muted)' }}>
                      暂无节点信息
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Inline Drop Index Confirm Modal */}
      {pendingDropIndex && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div
            className="nv-glass max-w-[420px] w-full rounded-[12px] p-4 space-y-3"
            style={{ color: 'var(--nv-text)' }}
          >
            <div className="font-semibold text-[13.5px]">确认删除 Elasticsearch 索引</div>
            <div className="text-[12px]" style={{ color: 'var(--nv-text-secondary)' }}>
              确定永久删除索引 <strong className="nv-mono">{pendingDropIndex}</strong> 吗？该操作不可撤销，索引内所有文档都将被清空。
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingDropIndex(null)}
                className="nv-btn"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmDropIndex}
                className="nv-btn"
                style={{
                  background: 'var(--nv-red)',
                  borderColor: 'var(--nv-red)',
                  color: '#ffffff',
                }}
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
