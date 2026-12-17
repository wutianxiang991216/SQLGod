import React, { useEffect, useMemo, useRef, useState } from 'react';
import { echarts, type ECharts, type EChartsOption } from '../../utils/echartsLite';
import {
  BarChart3,
  Download,
  PieChart,
  Play,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import type { ChartConfig, ChartType, QueryExecuteResponse } from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch, saveDownloadedFile } from '../../utils/api';

const CHART_TYPE_LABELS: { value: ChartType; label: string }[] = [
  { value: 'bar', label: '柱状图 (Bar)' },
  { value: 'line', label: '折线图 (Line)' },
  { value: 'area', label: '面积图 (Area)' },
  { value: 'pie', label: '饼图 (Pie)' },
  { value: 'scatter', label: '散点图 (Scatter)' },
  { value: 'radar', label: '雷达图 (Radar)' },
  { value: 'kpi', label: '指标卡 (KPI)' },
];

export const ChartsView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const {
    theme,
    connections,
    databasesByConn,
    summaryByConnDb,
    openConnection,
    openIds,
    loadDatabaseSummary,
    notify,
  } = useAppStore();

  const [charts, setCharts] = useState<ChartConfig[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [draft, setDraft] = useState<ChartConfig>({
    id: '',
    name: '新建 BI 图表',
    connectionId: tab.connectionId || connections[0]?.id || '',
    database: tab.database || 'main',
    sql: 'SELECT 1 AS category, 100 AS value',
    chartType: 'bar',
    xField: 'category',
    yFields: ['value'],
    aggregation: 'none',
    createdAt: '',
    updatedAt: '',
  });

  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [queryMs, setQueryMs] = useState<number | null>(null);

  const chartHostRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<ECharts | null>(null);

  const runChartQuery = async (cfg: ChartConfig) => {
    const connId = cfg.connectionId || connections[0]?.id || '';
    if (!connId || !cfg.sql.trim()) return;
    setLoading(true);
    try {
      if (!openIds.includes(connId)) {
        await openConnection(connId);
      }
      const res = await apiFetch<QueryExecuteResponse>('/api/query/execute', {
        method: 'POST',
        body: JSON.stringify({
          connectionId: connId,
          database: cfg.database || 'main',
          sql: cfg.sql,
        }),
      });
      const first = res.results?.[0];
      if (first?.error) {
        notify('error', '图表查询执行失败', first.error);
        setRows([]);
        setColumns([]);
        return;
      }
      const dataRows = first?.rows || [];
      const cols =
        first?.columns?.map((c) => c.name) ||
        (dataRows[0] ? Object.keys(dataRows[0]) : []);
      setRows(dataRows);
      setColumns(cols);
      setQueryMs(res.totalDurationMs);

      if (cols.length > 0 && !cols.includes(cfg.xField)) {
        setDraft((prev) => ({
          ...prev,
          xField: cols[0],
          yFields: cols.length > 1 ? [cols[1]] : [cols[0]],
        }));
      }
    } catch (err) {
      notify('error', '图表查询失败', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const loadSavedCharts = async (initial = false) => {
    try {
      const res = await apiFetch<{ charts: ChartConfig[] }>('/api/premium/charts');
      setCharts(res.charts);
      if (initial && res.charts.length > 0) {
        const first = res.charts[0];
        const resolved = {
          ...first,
          connectionId:
            first.connectionId || tab.connectionId || connections[0]?.id || '',
          database: first.database || tab.database || 'main',
        };
        setSelectedId(resolved.id);
        setDraft(resolved);
        await runChartQuery(resolved);
      }
    } catch (err) {
      notify('error', '加载图表列表失败', err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    loadSavedCharts(true);
  }, []);

  const currentDbs = databasesByConn[draft.connectionId] || [];
  const currentSummary = summaryByConnDb[`${draft.connectionId}::${draft.database}`];

  useEffect(() => {
    if (draft.connectionId && draft.database && !currentSummary && openIds.includes(draft.connectionId)) {
      loadDatabaseSummary(draft.connectionId, draft.database);
    }
  }, [draft.connectionId, draft.database, openIds.length]);

  const kpiMetrics = useMemo(() => {
    if (draft.chartType !== 'kpi' || rows.length === 0) return [];
    const fields = draft.yFields.length > 0 ? draft.yFields : columns.slice(0, 4);
    return fields.map((field) => {
      const nums = rows
        .map((r) => Number(r[field]))
        .filter((v) => Number.isFinite(v));
      const sum = nums.reduce((a, b) => a + b, 0);
      const rawFirst = rows[0]?.[field];
      return {
        field,
        display:
          nums.length > 1
            ? sum.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
            : rawFirst !== undefined && rawFirst !== null
              ? String(rawFirst)
              : '-',
        avg:
          nums.length > 0
            ? (sum / nums.length).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
            : '-',
        count: rows.length,
      };
    });
  }, [draft.chartType, draft.yFields, rows, columns]);

  useEffect(() => {
    if (draft.chartType === 'kpi') {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.dispose();
        chartInstanceRef.current = null;
      }
      return;
    }
    const el = chartHostRef.current;
    if (!el) return;

    if (chartInstanceRef.current) {
      chartInstanceRef.current.dispose();
    }
    const instance = echarts.init(el, theme === 'dark' ? 'dark' : undefined);
    chartInstanceRef.current = instance;

    const palette = ['#2b7cd3', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'];
    const xKey = draft.xField || columns[0] || '';
    const yKeys =
      draft.yFields.length > 0
        ? draft.yFields
        : columns.filter((c) => c !== xKey).slice(0, 2);

    const xValues = rows.map((r) => String(r[xKey] ?? 'NULL'));
    let option: EChartsOption = {
      backgroundColor: 'transparent',
      color: palette,
      tooltip: { trigger: draft.chartType === 'pie' ? 'item' : 'axis' },
      legend: { top: 8 },
    };

    if (draft.chartType === 'pie') {
      const valField = yKeys[0] || xKey;
      option = {
        ...option,
        series: [
          {
            name: valField,
            type: 'pie',
            radius: ['28%', '52%'],
            center: ['50%', '55%'],
            avoidLabelOverlap: true,
            itemStyle: { borderRadius: 4 },
            label: { formatter: '{b}: {c} ({d}%)', fontSize: 11 },
            labelLine: { length: 10, length2: 8 },
            data: rows.map((r) => ({
              name: String(r[xKey] ?? 'NULL'),
              value: Number(r[valField] ?? 0) || 0,
            })),
          },
        ],
      };
    } else if (draft.chartType === 'radar') {
      const valField = yKeys[0] || xKey;
      const maxVal = Math.max(
        10,
        ...rows.map((r) => Math.abs(Number(r[valField] ?? 0) || 0))
      );
      option = {
        ...option,
        radar: {
          indicator: rows.slice(0, 12).map((r) => ({
            name: String(r[xKey] ?? 'NULL'),
            max: Math.ceil(maxVal * 1.15),
          })),
        },
        series: [
          {
            type: 'radar',
            data: yKeys.map((yk) => ({
              name: yk,
              value: rows.slice(0, 12).map((r) => Number(r[yk] ?? 0) || 0),
              areaStyle: { opacity: 0.2 },
            })),
          },
        ],
      };
    } else if (draft.chartType === 'scatter') {
      const yField = yKeys[0] || xKey;
      option = {
        ...option,
        grid: { left: 56, right: 28, top: 48, bottom: 48 },
        xAxis: { type: 'category', data: xValues, name: xKey },
        yAxis: { type: 'value', name: yField },
        series: [
          {
            name: yField,
            type: 'scatter',
            symbolSize: 12,
            data: rows.map((r) => [String(r[xKey] ?? ''), Number(r[yField] ?? 0) || 0]),
          },
        ],
      };
    } else {
      const seriesType: 'bar' | 'line' = draft.chartType === 'bar' ? 'bar' : 'line';
      option = {
        ...option,
        grid: { left: 56, right: 24, top: 48, bottom: 48 },
        xAxis: {
          type: 'category',
          data: xValues,
          axisLabel: { rotate: xValues.length > 8 ? 20 : 0 },
        },
        yAxis: { type: 'value' },
        series: yKeys.map((yk) => ({
          name: yk,
          type: seriesType,
          smooth: draft.chartType === 'line' || draft.chartType === 'area',
          areaStyle: draft.chartType === 'area' ? { opacity: 0.25 } : undefined,
          barMaxWidth: 40,
          data: rows.map((r) => Number(r[yk] ?? 0) || 0),
        })),
      };
    }

    instance.setOption(option);

    let rafId = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => instance.resize());
    });
    observer.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      instance.dispose();
      chartInstanceRef.current = null;
    };
  }, [rows, columns, draft.chartType, draft.xField, draft.yFields, theme]);

  const handleSaveChart = async () => {
    try {
      const saved = await apiFetch<ChartConfig>('/api/premium/charts', {
        method: 'POST',
        body: JSON.stringify(draft),
      });
      setDraft(saved);
      setSelectedId(saved.id);
      await loadSavedCharts(false);
      notify('success', '图表配置已保存', saved.name);
    } catch (err) {
      notify('error', '保存图表失败', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteChart = async (id: string) => {
    try {
      await apiFetch(`/api/premium/charts/${id}`, { method: 'DELETE' });
      const remaining = charts.filter((c) => c.id !== id);
      setCharts(remaining);
      if (selectedId === id && remaining[0]) {
        setSelectedId(remaining[0].id);
        setDraft(remaining[0]);
        await runChartQuery(remaining[0]);
      }
      notify('info', '已删除图表');
    } catch (err) {
      notify('error', '删除失败', err instanceof Error ? err.message : String(err));
    }
  };

  const handleNewChart = () => {
    const next: ChartConfig = {
      id: '',
      name: `自定义图表 ${charts.length + 1}`,
      connectionId: draft.connectionId || connections[0]?.id || '',
      database: draft.database || 'main',
      sql: draft.sql,
      chartType: 'bar',
      xField: columns[0] || '',
      yFields: columns[1] ? [columns[1]] : [],
      aggregation: 'none',
      createdAt: '',
      updatedAt: '',
    };
    setSelectedId('');
    setDraft(next);
  };

  const handleExportPng = async () => {
    const inst = chartInstanceRef.current;
    if (!inst) {
      notify('info', '当前图表类型暂不支持 PNG 导出');
      return;
    }
    const url = inst.getDataURL({ type: 'png', pixelRatio: 2 });
    const base64 = url.split(',')[1] || '';
    await saveDownloadedFile(`${draft.name || 'chart'}.png`, base64, 'image/png');
    notify('success', '图表已导出为 PNG');
  };

  const toggleYField = (col: string) => {
    setDraft((prev) => {
      const exists = prev.yFields.includes(col);
      return {
        ...prev,
        yFields: exists
          ? prev.yFields.filter((f) => f !== col)
          : [...prev.yFields, col],
      };
    });
  };

  return (
    <div
      className="h-full flex overflow-hidden"
      style={{ background: 'var(--nv-bg-surface)', color: 'var(--nv-text)' }}
      data-testid="charts-view"
    >
      {/* 左侧图表目录 */}
      <aside
        className="w-[200px] xl:w-[230px] shrink-0 border-r flex flex-col"
        style={{ background: 'var(--nv-bg-sidebar)', borderColor: 'var(--nv-border)' }}
      >
        <div
          className="px-3 py-2 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--nv-border)' }}
        >
          <span className="font-semibold text-[12px] flex items-center gap-1.5">
            <BarChart3 size={14} className="text-sky-500" />
            BI 图表工作区
          </span>
          <button
            className="nv-btn !h-6 !px-2 text-[11px]"
            onClick={handleNewChart}
            title="新建图表"
          >
            <Plus size={12} /> 新建
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
          {charts.map((c) => {
            const active = selectedId === c.id;
            return (
              <div
                key={c.id}
                onClick={() => {
                  setSelectedId(c.id);
                  setDraft(c);
                  runChartQuery(c);
                }}
                className="group flex items-center justify-between px-2.5 py-2 rounded cursor-pointer border text-[12px]"
                style={{
                  background: active ? 'var(--nv-bg-selected)' : 'var(--nv-bg-surface)',
                  borderColor: active ? 'var(--nv-accent)' : 'var(--nv-border-light)',
                }}
              >
                <div className="min-w-0">
                  <div className="font-medium truncate">{c.name}</div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--nv-text-muted)' }}>
                    {CHART_TYPE_LABELS.find((t) => t.value === c.chartType)?.label || c.chartType}
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteChart(c.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-500/15 text-red-500"
                  title="删除图表"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            );
          })}
        </div>

        {/* 快速生成表分布查询 */}
        {currentSummary?.tables && currentSummary.tables.length > 0 && (
          <div className="p-2 border-t" style={{ borderColor: 'var(--nv-border)' }}>
            <div className="text-[11px] mb-1" style={{ color: 'var(--nv-text-muted)' }}>
              快速从数据表生成查询
            </div>
            <select
              className="nv-select w-full"
              value=""
              onChange={(e) => {
                if (!e.target.value) return;
                const sql = `SELECT * FROM ${e.target.value} LIMIT 50`;
                const next = { ...draft, sql };
                setDraft(next);
                runChartQuery(next);
              }}
            >
              <option value="">选择表快速查询...</option>
              {currentSummary.tables.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </aside>

      {/* 右侧配置 + 图表画布 */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* 顶部工具栏 */}
        <div
          className="px-3 py-2 border-b flex flex-wrap items-center gap-2 shrink-0"
          style={{ background: 'var(--nv-bg-toolbar)', borderColor: 'var(--nv-border)' }}
        >
          <input
            className="nv-input min-w-[150px] flex-1 max-w-[220px] font-medium"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="图表名称"
          />
          <select
            className="nv-select min-w-[168px] max-w-[240px]"
            value={draft.connectionId}
            onChange={(e) => setDraft({ ...draft, connectionId: e.target.value })}
          >
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            className="nv-select min-w-[88px] max-w-[140px]"
            value={draft.database}
            onChange={(e) => setDraft({ ...draft, database: e.target.value })}
          >
            {(currentDbs.length > 0 ? currentDbs.map((d) => d.name) : [draft.database || 'main']).map(
              (db) => (
                <option key={db} value={db}>
                  {db}
                </option>
              )
            )}
          </select>
          <select
            className="nv-select min-w-[136px] max-w-[170px]"
            value={draft.chartType}
            onChange={(e) => setDraft({ ...draft, chartType: e.target.value as ChartType })}
          >
            {CHART_TYPE_LABELS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>

          <button
            className="nv-btn nv-btn-primary"
            onClick={() => runChartQuery(draft)}
            disabled={loading}
          >
            <Play size={13} />
            {loading ? '执行中...' : '运行数据'}
          </button>
          <button className="nv-btn" onClick={handleSaveChart}>
            <Save size={13} /> 保存图表
          </button>
          <button className="nv-btn" onClick={handleExportPng}>
            <Download size={13} /> 导出 PNG
          </button>

          {queryMs !== null && (
            <span className="ml-auto text-[11px] nv-mono" style={{ color: 'var(--nv-text-muted)' }}>
              {rows.length} 条记录 · {queryMs} ms
            </span>
          )}
        </div>

        {/* SQL 与字段映射配置栏 */}
        <div
          className="px-3 py-2 border-b grid grid-cols-1 xl:grid-cols-12 gap-2.5 shrink-0"
          style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
        >
          <div className="xl:col-span-7 flex flex-col gap-1">
            <div className="text-[11px] font-medium" style={{ color: 'var(--nv-text-secondary)' }}>
              数据源 SQL 查询
            </div>
            <textarea
              className="nv-input nv-mono w-full !h-[64px] py-1.5 resize-none"
              value={draft.sql}
              onChange={(e) => setDraft({ ...draft, sql: e.target.value })}
              placeholder="输入聚合或明细 SELECT 查询..."
            />
          </div>

          <div className="xl:col-span-5 flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="text-[11px] w-16 shrink-0" style={{ color: 'var(--nv-text-secondary)' }}>
                分类轴 X：
              </span>
              <select
                className="nv-select flex-1 min-w-[110px]"
                value={draft.xField}
                onChange={(e) => setDraft({ ...draft, xField: e.target.value })}
              >
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-start gap-2">
              <span
                className="text-[11px] w-16 shrink-0 pt-0.5"
                style={{ color: 'var(--nv-text-secondary)' }}
              >
                数值轴 Y：
              </span>
              <div className="flex flex-wrap gap-1">
                {columns.map((col) => {
                  const selected = draft.yFields.includes(col);
                  return (
                    <button
                      key={col}
                      onClick={() => toggleYField(col)}
                      className="px-2 py-0.5 rounded text-[11px] border cursor-pointer"
                      style={{
                        background: selected ? 'var(--nv-accent)' : 'var(--nv-bg-surface)',
                        color: selected ? '#fff' : 'var(--nv-text)',
                        borderColor: selected ? 'var(--nv-accent)' : 'var(--nv-border)',
                      }}
                    >
                      {col}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* 图表可视化区域 */}
        <div className="flex-1 min-h-0 p-3 flex flex-col gap-3 overflow-auto">
          {draft.chartType === 'kpi' ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {kpiMetrics.map((m) => (
                <div
                  key={m.field}
                  className="p-4 rounded border"
                  style={{
                    background: 'var(--nv-bg-panel)',
                    borderColor: 'var(--nv-border)',
                  }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                    {m.field}
                  </div>
                  <div className="text-[24px] font-bold mt-1 nv-mono text-sky-500">
                    {m.display}
                  </div>
                  <div className="text-[11px] mt-1" style={{ color: 'var(--nv-text-secondary)' }}>
                    均值 {m.avg} · 共 {m.count} 行
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div
              className="flex-1 min-h-[280px] rounded border relative"
              style={{
                background: 'var(--nv-bg-panel)',
                borderColor: 'var(--nv-border)',
              }}
            >
              {rows.length === 0 && !loading && (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[12px]"
                  style={{ color: 'var(--nv-text-muted)' }}
                >
                  <PieChart size={28} />
                  <span>暂无图表数据，请点击“运行数据”执行查询</span>
                </div>
              )}
              <div ref={chartHostRef} className="w-full h-full min-h-[280px]" />
            </div>
          )}

          {/* 底部数据预览 */}
          {rows.length > 0 && (
            <div
              className="max-h-40 overflow-auto rounded border"
              style={{ borderColor: 'var(--nv-border)' }}
            >
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr style={{ background: 'var(--nv-bg-grid-header)' }}>
                    {columns.map((c) => (
                      <th
                        key={c}
                        className="px-2 py-1 border-b font-semibold"
                        style={{ borderColor: 'var(--nv-border)' }}
                      >
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 15).map((r, idx) => (
                    <tr
                      key={idx}
                      style={{
                        background:
                          idx % 2 === 1 ? 'var(--nv-bg-grid-stripe)' : 'var(--nv-bg-surface)',
                      }}
                    >
                      {columns.map((c) => (
                        <td
                          key={c}
                          className="px-2 py-1 border-b nv-mono"
                          style={{ borderColor: 'var(--nv-border-light)' }}
                        >
                          {r[c] === null || r[c] === undefined ? 'NULL' : String(r[c])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
