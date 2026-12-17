import React, { useEffect, useRef, useState } from 'react';
import {
  Code2,
  Download,
  Key,
  LayoutGrid,
  Maximize2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  DatabaseEngine,
  ErModelDocument,
  ErTableNode,
} from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch, saveTextFile } from '../../utils/api';
import {
  computeCursorAnchoredZoom,
  computeErFitTransform,
  getCssZoomFactor,
} from '../../utils/zoom';

export const ErModelerView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const { connections, databasesByConn, openConnection, openIds, notify, uiZoom, fontSettings } = useAppStore();

  const [connId, setConnId] = useState(tab.connectionId || connections[0]?.id || '');
  const conn = connections.find((c) => c.id === connId);
  const dbs = databasesByConn[connId] || [];
  const [database, setDatabase] = useState(
    tab.database || (conn?.engine === 'sqlite' ? 'main' : dbs[0]?.name || 'main')
  );

  const [model, setModel] = useState<ErModelDocument | null>(null);
  const [savedModels, setSavedModels] = useState<ErModelDocument[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('');
  const [zoom, setZoom] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [forwardSql, setForwardSql] = useState<string | null>(null);
  const [targetEngine, setTargetEngine] = useState<DatabaseEngine>(conn?.engine || 'sqlite');

  const viewportRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef<{
    startX: number;
    startY: number;
    origScrollLeft: number;
    origScrollTop: number;
  } | null>(null);
  const dragRef = useRef<{
    nodeId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      e.stopPropagation();
      const oldZ = zoomRef.current;
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      const nextZ = Math.max(0.25, Math.min(2.5, Math.round((oldZ + delta) * 100) / 100));
      if (nextZ === oldZ) return;
      const rect = el.getBoundingClientRect();
      const cssZ = getCssZoomFactor(useAppStore.getState().uiZoom);
      const cursorOffsetX = (e.clientX - rect.left) / cssZ;
      const cursorOffsetY = (e.clientY - rect.top) / cssZ;
      const nextScroll = computeCursorAnchoredZoom({
        oldZoom: oldZ,
        newZoom: nextZ,
        cursorOffsetX,
        cursorOffsetY,
        scrollLeft: el.scrollLeft,
        scrollTop: el.scrollTop,
      });
      setZoom(nextZ);
      requestAnimationFrame(() => {
        el.scrollLeft = nextScroll.scrollLeft;
        el.scrollTop = nextScroll.scrollTop;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handleFitToView = () => {
    const el = viewportRef.current;
    if (!model || !el) return;
    const fit = computeErFitTransform(model.nodes, el.clientWidth, el.clientHeight);
    setZoom(fit.zoom);
    requestAnimationFrame(() => {
      el.scrollLeft = fit.scrollLeft;
      el.scrollTop = fit.scrollTop;
    });
  };

  const loadModelsList = async () => {
    try {
      const res = await apiFetch<{ models: ErModelDocument[] }>('/api/premium/models');
      setSavedModels(res.models);
    } catch {
      // ignore
    }
  };

  const handleReverseEngineer = async () => {
    if (!connId) return;
    setLoading(true);
    try {
      if (!openIds.includes(connId)) await openConnection(connId);
      const res = await apiFetch<ErModelDocument>(
        `/api/premium/er/${connId}/${encodeURIComponent(database)}`
      );
      setModel(res);
      setSelectedNodeId(res.nodes[0]?.id || '');
      notify('success', 'ER 模型已逆向生成', `共 ${res.nodes.length} 张表，${res.edges.length} 条外键关系`);
    } catch (err) {
      notify('error', '逆向生成失败', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadModelsList();
    if (connId) handleReverseEngineer();
  }, []);

  const handleAutoLayout = () => {
    if (!model) return;
    const cols = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(model.nodes.length || 1))));
    const updated = model.nodes.map((n, i) => ({
      ...n,
      x: 40 + (i % cols) * 310,
      y: 36 + Math.floor(i / cols) * 280,
    }));
    setModel({ ...model, nodes: updated });
  };

  const handleAddTable = () => {
    if (!model) return;
    const name = `entity_${model.nodes.length + 1}`;
    const node: ErTableNode = {
      id: `node:${Date.now()}`,
      tableName: name,
      x: 80 + (model.nodes.length % 3) * 260,
      y: 80 + Math.floor(model.nodes.length / 3) * 220,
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
        {
          name: 'name',
          type: 'VARCHAR',
          rawType: 'VARCHAR(120)',
          nullable: false,
          primaryKey: false,
          autoIncrement: false,
          ordinalPosition: 2,
        },
      ],
      indexes: [],
    };
    setModel({ ...model, nodes: [...model.nodes, node] });
    setSelectedNodeId(node.id);
  };

  const handleForwardDdl = async () => {
    if (!model) return;
    const res = await apiFetch<{ sql: string }>('/api/premium/er/forward-sql', {
      method: 'POST',
      body: JSON.stringify({ model, targetEngine, targetDatabase: database }),
    });
    setForwardSql(res.sql);
  };

  const handleSaveModel = async () => {
    if (!model) return;
    const saved = await apiFetch<ErModelDocument>('/api/premium/models', {
      method: 'POST',
      body: JSON.stringify(model),
    });
    setModel(saved);
    await loadModelsList();
    notify('success', 'ER 模型已保存', saved.name);
  };

  const handleExportSvg = async () => {
    if (!model) return;
    const maxW = Math.max(1000, ...model.nodes.map((n) => n.x + 320));
    const maxH = Math.max(700, ...model.nodes.map((n) => n.y + 300));
    const svgParts = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${maxW}" height="${maxH}" style="background:#f8fafc;font-family:${fontSettings.uiFontFamily.replace(/"/g, "'")}">`,
    ];
    for (const edge of model.edges) {
      const s = model.nodes.find((n) => n.tableName === edge.sourceTable);
      const t = model.nodes.find((n) => n.tableName === edge.targetTable);
      if (!s || !t) continue;
      svgParts.push(
        `<line x1="${s.x + 125}" y1="${s.y + 40}" x2="${t.x + 125}" y2="${t.y + 40}" stroke="#2b7cd3" stroke-width="2" />`
      );
    }
    for (const n of model.nodes) {
      const h = 34 + n.columns.length * 22 + 10;
      svgParts.push(
        `<rect x="${n.x}" y="${n.y}" width="250" height="${h}" rx="6" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>`
      );
      svgParts.push(
        `<rect x="${n.x}" y="${n.y}" width="250" height="30" rx="6" fill="#2b7cd3"/>`
      );
      svgParts.push(
        `<text x="${n.x + 12}" y="${n.y + 20}" fill="#ffffff" font-size="13" font-weight="bold">${n.tableName}</text>`
      );
      n.columns.forEach((c, idx) => {
        svgParts.push(
          `<text x="${n.x + 12}" y="${n.y + 50 + idx * 22}" fill="#1f2328" font-size="11.5">${c.primaryKey ? '🔑 ' : ''}${c.name} : ${c.rawType || c.type}</text>`
        );
      });
    }
    svgParts.push('</svg>');
    await saveTextFile(`${model.name || 'er_model'}.svg`, svgParts.join('\n'));
    notify('success', '已导出矢量图 (.svg)');
  };

  const selectedNode = model?.nodes.find((n) => n.id === selectedNodeId);

  return (
    <div data-testid="er-modeler-view" className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Toolbar */}
      <div
        style={{
          background: 'var(--nv-bg-panel)',
          borderBottom: '1px solid var(--nv-border)',
        }}
        className="px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0 flex-wrap"
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            value={connId}
            onChange={(e) => setConnId(e.target.value)}
            className="nv-select max-w-[160px]"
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
            className="nv-select max-w-[120px]"
          >
            {(dbs.length > 0 ? dbs : [{ name: database }]).map((d) => (
              <option key={d.name} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>

          <button
            data-testid="er-reverse-btn"
            disabled={loading}
            onClick={handleReverseEngineer}
            className="nv-btn nv-btn-primary"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            逆向表到模型
          </button>

          <button onClick={handleAddTable} disabled={!model} className="nv-btn">
            <Plus size={12} /> 新建实体表
          </button>

          <button onClick={handleAutoLayout} disabled={!model} className="nv-btn">
            <LayoutGrid size={12} /> 自动布局
          </button>

          <button onClick={handleForwardDdl} disabled={!model} className="nv-btn">
            <Code2 size={12} /> 正向导出 DDL
          </button>

          <button onClick={handleSaveModel} disabled={!model} className="nv-btn">
            <Save size={12} /> 保存模型
          </button>

          <button onClick={handleExportSvg} disabled={!model} className="nv-btn">
            <Download size={12} /> 导出 SVG
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {savedModels.length > 0 && (
            <select
              className="nv-select max-w-[160px]"
              defaultValue=""
              onChange={(e) => {
                const found = savedModels.find((m) => m.id === e.target.value);
                if (found) setModel(structuredClone(found));
              }}
            >
              <option value="">加载已保存模型...</option>
              {savedModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={() => setZoom((z) => Math.max(0.25, Math.round((z - 0.1) * 100) / 100))}
            className="nv-btn px-2"
            title="缩小画布"
          >
            <ZoomOut size={12} />
          </button>
          <button
            type="button"
            data-testid="er-zoom-reset"
            onClick={() => setZoom(1)}
            title="点击重置为 100%"
            className="nv-mono text-[11px] w-11 h-6 rounded hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer text-center"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.1) * 100) / 100))}
            className="nv-btn px-2"
            title="放大画布"
          >
            <ZoomIn size={12} />
          </button>
          <button
            type="button"
            data-testid="er-zoom-fit"
            onClick={handleFitToView}
            disabled={!model}
            className="nv-btn px-2"
            title="适应画布"
          >
            <Maximize2 size={12} /> 适应画布
          </button>
        </div>
      </div>

      {/* Canvas + Right Property Inspector */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div
          ref={viewportRef}
          data-testid="er-canvas-viewport"
          className={`flex-1 overflow-auto relative ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
          style={{
            background: 'var(--nv-bg-surface)',
            backgroundImage:
              'radial-gradient(var(--nv-border) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
          onMouseDown={(e) => {
            if (e.button !== 0 && e.button !== 1) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest('[data-testid^="er-node-"]')) return;
            e.preventDefault();
            panRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              origScrollLeft: e.currentTarget.scrollLeft,
              origScrollTop: e.currentTarget.scrollTop,
            };
            setIsPanning(true);
          }}
          onMouseMove={(e) => {
            if (panRef.current) {
              const cssZ = getCssZoomFactor(uiZoom);
              e.currentTarget.scrollLeft =
                panRef.current.origScrollLeft - (e.clientX - panRef.current.startX) / cssZ;
              e.currentTarget.scrollTop =
                panRef.current.origScrollTop - (e.clientY - panRef.current.startY) / cssZ;
              return;
            }
            if (!dragRef.current || !model) return;
            const scaleFactor = zoom * getCssZoomFactor(uiZoom);
            const dx = (e.clientX - dragRef.current.startX) / scaleFactor;
            const dy = (e.clientY - dragRef.current.startY) / scaleFactor;
            const targetId = dragRef.current.nodeId;
            setModel({
              ...model,
              nodes: model.nodes.map((n) =>
                n.id === targetId
                  ? {
                      ...n,
                      x: Math.max(10, Math.round(dragRef.current!.origX + dx)),
                      y: Math.max(10, Math.round(dragRef.current!.origY + dy)),
                    }
                  : n
              ),
            });
          }}
          onMouseUp={() => {
            dragRef.current = null;
            panRef.current = null;
            setIsPanning(false);
          }}
          onMouseLeave={() => {
            dragRef.current = null;
            panRef.current = null;
            setIsPanning(false);
          }}
        >
          {model && (() => {
            const canvasW = Math.max(1200, ...model.nodes.map((n) => n.x + 340));
            const canvasH = Math.max(820, ...model.nodes.map((n) => n.y + 340));
            return (
              <div
                style={{
                  width: Math.ceil(canvasW * zoom),
                  height: Math.ceil(canvasH * zoom),
                  position: 'relative',
                }}
              >
                <div
                  style={{
                    transform: `scale(${zoom})`,
                    transformOrigin: 'top left',
                    width: canvasW,
                    height: canvasH,
                  }}
                  className="relative"
                >
              {/* FK Relation SVG Lines */}
              <svg
                className="absolute inset-0 pointer-events-none"
                width="100%"
                height="100%"
              >
                <defs>
                  <marker
                    id="er-arrow"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="#2b7cd3" />
                  </marker>
                </defs>
                {model.edges.map((edge) => {
                  const src = model.nodes.find((n) => n.tableName === edge.sourceTable);
                  const tgt = model.nodes.find((n) => n.tableName === edge.targetTable);
                  if (!src || !tgt) return null;
                  const x1 = src.x + 125;
                  const y1 = src.y + 42;
                  const x2 = tgt.x + 125;
                  const y2 = tgt.y + 42;
                  const midX = (x1 + x2) / 2;
                  const pathD = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
                  return (
                    <g key={edge.id}>
                      <path
                        d={pathD}
                        fill="none"
                        stroke="#2b7cd3"
                        strokeWidth={1.8}
                        markerEnd="url(#er-arrow)"
                      />
                      <text
                        x={midX}
                        y={(y1 + y2) / 2 - 4}
                        fontSize="10"
                        fill="var(--nv-text-secondary)"
                        textAnchor="middle"
                      >
                        {edge.cardinality} ({edge.sourceColumns.join(',')}→{edge.targetColumns.join(',')})
                      </text>
                    </g>
                  );
                })}
              </svg>

              {/* Draggable Table Cards */}
              {model.nodes.map((node) => {
                const isSel = node.id === selectedNodeId;
                return (
                  <div
                    key={node.id}
                    data-testid={`er-node-${node.tableName}`}
                    style={{
                      left: node.x,
                      top: node.y,
                      width: 250,
                      background: 'var(--nv-bg-surface)',
                      border: `1.5px solid ${isSel ? 'var(--nv-accent)' : 'var(--nv-border)'}`,
                    }}
                    className="absolute rounded shadow-md overflow-hidden"
                    onClick={() => setSelectedNodeId(node.id)}
                  >
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelectedNodeId(node.id);
                        dragRef.current = {
                          nodeId: node.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          origX: node.x,
                          origY: node.y,
                        };
                      }}
                      style={{
                        background: isSel ? 'var(--nv-accent)' : '#2b7cd3',
                        color: '#ffffff',
                      }}
                      className="px-2.5 py-1.5 font-semibold text-[12px] flex items-center justify-between cursor-move"
                    >
                      <span className="truncate">{node.tableName}</span>
                      <span className="text-[10px] opacity-85">{node.columns.length} 列</span>
                    </div>

                    <div className="divide-y text-[11px]" style={{ borderColor: 'var(--nv-border-light)' }}>
                      {node.columns.map((c) => (
                        <div
                          key={c.name}
                          className="px-2 py-1 flex items-center justify-between gap-2"
                          style={{ borderColor: 'var(--nv-border-light)' }}
                        >
                          <span className="flex items-center gap-1 truncate">
                            {c.primaryKey && <Key size={10} style={{ color: 'var(--nv-amber)' }} />}
                            <span className={c.primaryKey ? 'font-semibold' : ''}>{c.name}</span>
                          </span>
                          <span className="nv-mono text-[10px] shrink-0" style={{ color: 'var(--nv-text-muted)' }}>
                            {c.rawType || c.type}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Right Entity Editor */}
        {selectedNode && model && (
          <div
            style={{
              background: 'var(--nv-bg-panel)',
              borderLeft: '1px solid var(--nv-border)',
            }}
            className="w-[220px] xl:w-[270px] shrink-0 p-3 flex flex-col gap-2.5 overflow-y-auto text-[12px]"
          >
            <div className="font-semibold">实体表属性</div>
            <div>
              <label className="block text-[11px] mb-1">表名:</label>
              <input
                value={selectedNode.tableName}
                onChange={(e) => {
                  const newName = e.target.value;
                  setModel({
                    ...model,
                    nodes: model.nodes.map((n) =>
                      n.id === selectedNode.id ? { ...n, tableName: newName } : n
                    ),
                  });
                }}
                className="nv-input w-full font-semibold"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="font-semibold text-[11.5px]">字段 ({selectedNode.columns.length})</span>
              <button
                onClick={() =>
                  setModel({
                    ...model,
                    nodes: model.nodes.map((n) =>
                      n.id === selectedNode.id
                        ? {
                            ...n,
                            columns: [
                              ...n.columns,
                              {
                                name: `field_${n.columns.length + 1}`,
                                type: 'VARCHAR',
                                rawType: 'VARCHAR(100)',
                                nullable: true,
                                primaryKey: false,
                                autoIncrement: false,
                                ordinalPosition: n.columns.length + 1,
                              },
                            ],
                          }
                        : n
                    ),
                  })
                }
                className="nv-btn h-6 text-[11px]"
              >
                <Plus size={11} /> 加字段
              </button>
            </div>

            <div className="space-y-1.5">
              {selectedNode.columns.map((col, idx) => (
                <div
                  key={idx}
                  className="p-1.5 rounded space-y-1"
                  style={{
                    background: 'var(--nv-bg-surface)',
                    border: '1px solid var(--nv-border-light)',
                  }}
                >
                  <div className="flex items-center gap-1">
                    <input
                      value={col.name}
                      onChange={(e) =>
                        setModel({
                          ...model,
                          nodes: model.nodes.map((n) =>
                            n.id === selectedNode.id
                              ? {
                                  ...n,
                                  columns: n.columns.map((c, ci) =>
                                    ci === idx ? { ...c, name: e.target.value } : c
                                  ),
                                }
                              : n
                          ),
                        })
                      }
                      className="nv-input flex-1 h-6 nv-mono"
                    />
                    <button
                      onClick={() =>
                        setModel({
                          ...model,
                          nodes: model.nodes.map((n) =>
                            n.id === selectedNode.id
                              ? {
                                  ...n,
                                  columns: n.columns.filter((_, ci) => ci !== idx),
                                }
                              : n
                          ),
                        })
                      }
                      className="opacity-60 hover:opacity-100 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <input
                      value={col.rawType || col.type}
                      onChange={(e) =>
                        setModel({
                          ...model,
                          nodes: model.nodes.map((n) =>
                            n.id === selectedNode.id
                              ? {
                                  ...n,
                                  columns: n.columns.map((c, ci) =>
                                    ci === idx
                                      ? {
                                          ...c,
                                          type: e.target.value.toUpperCase(),
                                          rawType: e.target.value.toUpperCase(),
                                        }
                                      : c
                                  ),
                                }
                              : n
                          ),
                        })
                      }
                      className="nv-input flex-1 h-6 nv-mono"
                    />
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={col.primaryKey}
                        onChange={(e) =>
                          setModel({
                            ...model,
                            nodes: model.nodes.map((n) =>
                              n.id === selectedNode.id
                                ? {
                                    ...n,
                                    columns: n.columns.map((c, ci) =>
                                      ci === idx
                                        ? { ...c, primaryKey: e.target.checked }
                                        : c
                                    ),
                                  }
                                : n
                            ),
                          })
                        }
                      />
                      PK
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Forward DDL Modal */}
      {forwardSql !== null && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div
            style={{
              background: 'var(--nv-bg-surface)',
              border: '1px solid var(--nv-border)',
            }}
            className="w-full max-w-[700px] rounded shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
          >
            <div
              style={{
                background: 'var(--nv-bg-chrome)',
                borderBottom: '1px solid var(--nv-border)',
              }}
              className="h-9 px-3 flex items-center justify-between font-semibold"
            >
              <span>正向工程 DDL 预览</span>
              <div className="flex items-center gap-2">
                <select
                  value={targetEngine}
                  onChange={async (e) => {
                    const eng = e.target.value as DatabaseEngine;
                    setTargetEngine(eng);
                    if (model) {
                      const r = await apiFetch<{ sql: string }>('/api/premium/er/forward-sql', {
                        method: 'POST',
                        body: JSON.stringify({ model, targetEngine: eng, targetDatabase: database }),
                      });
                      setForwardSql(r.sql);
                    }
                  }}
                  className="nv-select h-6"
                >
                  <option value="sqlite">SQLite</option>
                  <option value="mysql">MySQL</option>
                  <option value="postgres">PostgreSQL</option>
                  <option value="mssql">SQL Server</option>
                  <option value="oracle">Oracle</option>
                  <option value="dm">达梦 (DM8)</option>
                  <option value="kingbase">人大金仓</option>
                  <option value="opengauss">openGauss</option>
                  <option value="gaussdb">GaussDB</option>
                  <option value="oceanbase">OceanBase</option>
                  <option value="tidb">TiDB</option>
                  <option value="polardb">PolarDB</option>
                </select>
                <button onClick={() => setForwardSql(null)} className="nv-btn h-6">
                  关闭
                </button>
              </div>
            </div>
            <pre className="flex-1 overflow-auto p-3 m-0 nv-mono nv-selectable text-[11.5px] whitespace-pre-wrap">
              {forwardSql}
            </pre>
            <div
              style={{
                background: 'var(--nv-bg-chrome)',
                borderTop: '1px solid var(--nv-border)',
              }}
              className="px-3 py-2 flex justify-end gap-2"
            >
              <button
                onClick={() => saveTextFile(`${model?.name || 'schema'}.sql`, forwardSql)}
                className="nv-btn nv-btn-primary"
              >
                <Download size={12} /> 导出 .sql 文件
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
