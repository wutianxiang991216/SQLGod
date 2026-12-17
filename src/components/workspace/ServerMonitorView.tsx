import React, { useEffect, useMemo, useRef, useState } from 'react';
import { echarts } from '../../utils/echartsLite';
import {
  Activity,
  Cpu,
  Database,
  RefreshCw,
  Search,
  Server,
  Square,
} from 'lucide-react';
import type { ServerMonitorSnapshot } from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';

interface LatencySample {
  time: string;
  latencyMs: number;
}

export const ServerMonitorView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const { theme, connections, databasesByConn, openConnection, openIds, notify } =
    useAppStore();

  const [connId, setConnId] = useState(tab.connectionId || connections[0]?.id || '');
  const conn = connections.find((c) => c.id === connId);
  const dbs = databasesByConn[connId] || [];
  const [database, setDatabase] = useState(
    tab.database || (conn?.engine === 'sqlite' ? 'main' : dbs[0]?.name || 'main')
  );

  const [snapshot, setSnapshot] = useState<ServerMonitorSnapshot | null>(null);
  const [history, setHistory] = useState<LatencySample[]>([]);
  const [intervalSec, setIntervalSec] = useState<number>(3);
  const [varFilter, setVarFilter] = useState('');
  const [loading, setLoading] = useState(false);

  const chartRef = useRef<HTMLDivElement | null>(null);

  const fetchSnapshot = async (silent = false) => {
    if (!connId) return;
    if (!silent) setLoading(true);
    try {
      if (!openIds.includes(connId)) {
        await openConnection(connId);
      }
      const data = await apiFetch<ServerMonitorSnapshot>(
        `/api/premium/monitor/${connId}?database=${encodeURIComponent(database || 'main')}`
      );
      setSnapshot(data);
      const t = new Date(data.collectedAt).toLocaleTimeString('zh-CN', { hour12: false });
      setHistory((prev) => [...prev.slice(-29), { time: t, latencyMs: data.latencyMs }]);
    } catch (err) {
      if (!silent) {
        notify('error', '采集监控数据失败', err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    setHistory([]);
    fetchSnapshot();
  }, [connId, database]);

  useEffect(() => {
    if (intervalSec <= 0) return;
    const timer = setInterval(() => {
      fetchSnapshot(true);
    }, intervalSec * 1000);
    return () => clearInterval(timer);
  }, [connId, database, intervalSec]);

  useEffect(() => {
    const el = chartRef.current;
    if (!el || history.length === 0) return;
    const inst = echarts.init(el, theme === 'dark' ? 'dark' : undefined);
    inst.setOption({
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      grid: { left: 48, right: 20, top: 24, bottom: 28 },
      xAxis: {
        type: 'category',
        data: history.map((h) => h.time),
      },
      yAxis: {
        type: 'value',
        name: '响应延迟 (ms)',
      },
      series: [
        {
          name: '探测耗时 (ms)',
          type: 'line',
          smooth: true,
          data: history.map((h) => h.latencyMs),
          areaStyle: { opacity: 0.2 },
          lineStyle: { width: 2, color: '#10b981' },
          itemStyle: { color: '#10b981' },
        },
      ],
    });
    let rafId = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => inst.resize());
    });
    observer.observe(el);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      inst.dispose();
    };
  }, [history, theme]);

  const handleKillProcess = async (pid: string) => {
    try {
      await apiFetch(`/api/premium/monitor/${connId}/kill`, {
        method: 'POST',
        body: JSON.stringify({ database, pid }),
      });
      notify('success', `已终止会话 #${pid}`);
      await fetchSnapshot(true);
    } catch (err) {
      notify('error', '终止会话失败', err instanceof Error ? err.message : String(err));
    }
  };

  const filteredVars = useMemo(() => {
    const vars = snapshot?.variables || [];
    const q = varFilter.trim().toLowerCase();
    if (!q) return vars;
    return vars.filter(
      (v) => v.name.toLowerCase().includes(q) || v.value.toLowerCase().includes(q)
    );
  }, [snapshot, varFilter]);

  return (
    <div
      className="h-full flex flex-col overflow-hidden"
      style={{ background: 'var(--nv-bg-surface)', color: 'var(--nv-text)' }}
      data-testid="server-monitor-view"
    >
      {/* 顶部控制栏 */}
      <div
        className="px-3 py-2 border-b flex flex-wrap items-center gap-2 shrink-0"
        style={{ background: 'var(--nv-bg-toolbar)', borderColor: 'var(--nv-border)' }}
      >
        <span className="font-semibold flex items-center gap-1.5 mr-2">
          <Activity size={14} className="text-emerald-500" />
          实时服务器监控
        </span>
        <select
          className="nv-select w-44"
          value={connId}
          onChange={(e) => setConnId(e.target.value)}
        >
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          className="nv-select w-32"
          value={database}
          onChange={(e) => setDatabase(e.target.value)}
        >
          {(dbs.length > 0 ? dbs.map((d) => d.name) : [database || 'main']).map((db) => (
            <option key={db} value={db}>
              {db}
            </option>
          ))}
        </select>

        <span className="text-[11px] ml-2" style={{ color: 'var(--nv-text-secondary)' }}>
          自动刷新：
        </span>
        <select
          className="nv-select w-24"
          value={intervalSec}
          onChange={(e) => setIntervalSec(Number(e.target.value))}
        >
          <option value={1}>1 秒</option>
          <option value={3}>3 秒</option>
          <option value={5}>5 秒</option>
          <option value={10}>10 秒</option>
          <option value={0}>已暂停</option>
        </select>

        <button className="nv-btn" onClick={() => fetchSnapshot()} disabled={loading}>
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          立即采样
        </button>

        {snapshot && (
          <span className="ml-auto text-[11px] nv-mono" style={{ color: 'var(--nv-text-muted)' }}>
            {snapshot.engine.toUpperCase()} · {snapshot.serverVersion} · 更新于{' '}
            {new Date(snapshot.collectedAt).toLocaleTimeString('zh-CN', { hour12: false })}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* 指标卡片 */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {(snapshot?.metrics || []).map((m) => (
            <div
              key={m.key}
              className="p-3 rounded border"
              style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                {m.label}
              </div>
              <div className="text-[20px] font-bold nv-mono mt-1 flex items-baseline gap-1">
                <span>{m.value}</span>
                {m.unit && (
                  <span className="text-[11px] font-normal" style={{ color: 'var(--nv-text-secondary)' }}>
                    {m.unit}
                  </span>
                )}
              </div>
              {m.sub && (
                <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--nv-text-secondary)' }}>
                  {m.sub}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* 延迟折线图 + 表行数分布 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div
            className="lg:col-span-7 p-3 rounded border"
            style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
          >
            <div className="text-[12px] font-semibold mb-1 flex items-center gap-1.5">
              <Cpu size={13} className="text-emerald-500" />
              心跳与查询延迟趋势
            </div>
            <div ref={chartRef} className="w-full h-52" />
          </div>

          <div
            className="lg:col-span-5 p-3 rounded border flex flex-col"
            style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
          >
            <div className="text-[12px] font-semibold mb-2 flex items-center gap-1.5">
              <Database size={13} className="text-sky-500" />
              数据表容量排行
            </div>
            <div className="flex-1 max-h-52 overflow-y-auto space-y-1.5">
              {(snapshot?.tableStats || []).length === 0 ? (
                <div className="text-[11px] py-8 text-center" style={{ color: 'var(--nv-text-muted)' }}>
                  当前数据库暂无表统计信息
                </div>
              ) : (
                (snapshot?.tableStats || []).map((t) => {
                  const maxRows = Math.max(
                    1,
                    ...(snapshot?.tableStats || []).map((x) => x.rows)
                  );
                  const pct = Math.max(4, Math.round((t.rows / maxRows) * 100));
                  return (
                    <div key={t.name} className="text-[11px]">
                      <div className="flex justify-between mb-0.5">
                        <span className="nv-mono truncate">{t.name}</span>
                        <span className="nv-mono font-semibold">{t.rows.toLocaleString()} 行</span>
                      </div>
                      <div
                        className="h-1.5 rounded overflow-hidden"
                        style={{ background: 'var(--nv-border-light)' }}
                      >
                        <div
                          className="h-full rounded bg-sky-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* 活动进程与会话 */}
        <div
          className="rounded border overflow-hidden"
          style={{ borderColor: 'var(--nv-border)' }}
        >
          <div
            className="px-3 py-2 border-b font-semibold text-[12px] flex items-center justify-between"
            style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
          >
            <span className="flex items-center gap-1.5">
              <Server size={13} className="text-amber-500" />
              活动进程与连接会话 ({snapshot?.processes.length || 0})
            </span>
          </div>
          <div className="max-h-52 overflow-auto">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr style={{ background: 'var(--nv-bg-grid-header)' }}>
                  <th className="px-2.5 py-1.5 border-b" style={{ borderColor: 'var(--nv-border)' }}>ID</th>
                  <th className="px-2.5 py-1.5 border-b" style={{ borderColor: 'var(--nv-border)' }}>用户</th>
                  <th className="px-2.5 py-1.5 border-b" style={{ borderColor: 'var(--nv-border)' }}>来源</th>
                  <th className="px-2.5 py-1.5 border-b" style={{ borderColor: 'var(--nv-border)' }}>数据库</th>
                  <th className="px-2.5 py-1.5 border-b" style={{ borderColor: 'var(--nv-border)' }}>命令 / 状态</th>
                  <th className="px-2.5 py-1.5 border-b" style={{ borderColor: 'var(--nv-border)' }}>耗时</th>
                  <th className="px-2.5 py-1.5 border-b" style={{ borderColor: 'var(--nv-border)' }}>SQL 详情</th>
                  <th className="px-2.5 py-1.5 border-b text-right" style={{ borderColor: 'var(--nv-border)' }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {(snapshot?.processes || []).map((p) => (
                  <tr
                    key={p.id}
                    className="border-b"
                    style={{ borderColor: 'var(--nv-border-light)' }}
                  >
                    <td className="px-2.5 py-1.5 nv-mono">{p.id}</td>
                    <td className="px-2.5 py-1.5">{p.user}</td>
                    <td className="px-2.5 py-1.5 nv-mono">{p.host}</td>
                    <td className="px-2.5 py-1.5 nv-mono">{p.db}</td>
                    <td className="px-2.5 py-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                        {p.command} · {p.state}
                      </span>
                    </td>
                    <td className="px-2.5 py-1.5 nv-mono">{p.timeSec}s</td>
                    <td className="px-2.5 py-1.5 nv-mono max-w-[300px] truncate" title={p.info}>
                      {p.info || '-'}
                    </td>
                    <td className="px-2.5 py-1.5 text-right">
                      {conn?.engine !== 'sqlite' && (
                        <button
                          className="nv-btn !h-5 !px-1.5 text-[11px] text-red-500"
                          onClick={() => handleKillProcess(p.id)}
                        >
                          <Square size={10} /> 终止会话
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 服务器变量 / PRAGMA 参数 */}
        <div
          className="rounded border overflow-hidden"
          style={{ borderColor: 'var(--nv-border)' }}
        >
          <div
            className="px-3 py-2 border-b flex items-center justify-between gap-2"
            style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
          >
            <span className="font-semibold text-[12px]">
              服务器状态变量与参数 ({filteredVars.length})
            </span>
            <div className="relative w-56">
              <Search
                size={12}
                className="absolute left-2 top-1.5"
                style={{ color: 'var(--nv-text-muted)' }}
              />
              <input
                className="nv-input w-full !pl-6"
                value={varFilter}
                onChange={(e) => setVarFilter(e.target.value)}
                placeholder="筛选变量名或值..."
              />
            </div>
          </div>
          <div className="max-h-56 overflow-auto">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr style={{ background: 'var(--nv-bg-grid-header)' }}>
                  <th className="px-2.5 py-1.5 border-b w-1/2" style={{ borderColor: 'var(--nv-border)' }}>
                    参数名
                  </th>
                  <th className="px-2.5 py-1.5 border-b" style={{ borderColor: 'var(--nv-border)' }}>
                    当前值
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredVars.map((v, idx) => (
                  <tr
                    key={`${v.name}-${idx}`}
                    className="border-b"
                    style={{
                      borderColor: 'var(--nv-border-light)',
                      background: idx % 2 === 1 ? 'var(--nv-bg-grid-stripe)' : 'transparent',
                    }}
                  >
                    <td className="px-2.5 py-1 nv-mono font-medium">{v.name}</td>
                    <td className="px-2.5 py-1 nv-mono">{v.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
