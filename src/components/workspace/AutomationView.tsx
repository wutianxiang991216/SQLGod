import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Play,
  Plus,
  Save,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AutomationJob,
  AutomationRunLog,
  AutomationStep,
  AutomationStepType,
} from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';

const STEP_TYPE_LABELS: { value: AutomationStepType; label: string }[] = [
  { value: 'query', label: '执行 SQL 脚本' },
  { value: 'backup', label: '数据库快照备份' },
  { value: 'data_transfer', label: '跨库数据传输' },
  { value: 'data_sync', label: '数据比对同步' },
  { value: 'structure_sync', label: '结构比对同步' },
];

export const AutomationView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const { connections, notify } = useAppStore();

  const [jobs, setJobs] = useState<AutomationJob[]>([]);
  const [logs, setLogs] = useState<AutomationRunLog[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [draft, setDraft] = useState<AutomationJob | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [jRes, lRes] = await Promise.all([
        apiFetch<{ jobs: AutomationJob[] }>('/api/premium/automation/jobs'),
        apiFetch<{ logs: AutomationRunLog[] }>('/api/premium/automation/logs'),
      ]);
      setJobs(jRes.jobs);
      setLogs(lRes.logs);
      if (!selectedId && jRes.jobs[0]) {
        setSelectedId(jRes.jobs[0].id);
        setDraft(jRes.jobs[0]);
      } else if (selectedId) {
        const refreshed = jRes.jobs.find((j) => j.id === selectedId);
        if (refreshed) setDraft(refreshed);
      }
    } catch (err) {
      notify('error', '加载自动化任务失败', err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleNewJob = () => {
    const connId = tab.connectionId || connections[0]?.id || '';
    const db = tab.database || 'main';
    const next: AutomationJob = {
      id: '',
      name: `定时批处理任务 ${jobs.length + 1}`,
      description: '自动执行备份与 SQL 巡检任务',
      enabled: false,
      intervalMinutes: 60,
      steps: [
        {
          id: `step-${Date.now()}`,
          name: '步骤 1：健康检查 SQL',
          type: 'query',
          enabled: true,
          config: { connectionId: connId, database: db, sql: 'SELECT 1 AS ok;' },
        },
      ],
      createdAt: '',
      updatedAt: '',
    };
    setSelectedId('');
    setDraft(next);
  };

  const handleSaveJob = async () => {
    if (!draft) return;
    try {
      const saved = await apiFetch<AutomationJob>('/api/premium/automation/jobs', {
        method: 'POST',
        body: JSON.stringify(draft),
      });
      setSelectedId(saved.id);
      setDraft(saved);
      await loadAll();
      notify('success', '自动化任务已保存', saved.name);
    } catch (err) {
      notify('error', '保存任务失败', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteJob = async (id: string) => {
    try {
      await apiFetch(`/api/premium/automation/jobs/${id}`, { method: 'DELETE' });
      const rem = jobs.filter((j) => j.id !== id);
      setJobs(rem);
      if (selectedId === id) {
        setSelectedId(rem[0]?.id || '');
        setDraft(rem[0] || null);
      }
      notify('info', '已删除批处理任务');
    } catch (err) {
      notify('error', '删除任务失败', err instanceof Error ? err.message : String(err));
    }
  };

  const handleRunNow = async () => {
    if (!draft) return;
    let jobId = draft.id;
    setRunningId(jobId || 'new');
    try {
      if (!jobId) {
        const saved = await apiFetch<AutomationJob>('/api/premium/automation/jobs', {
          method: 'POST',
          body: JSON.stringify(draft),
        });
        jobId = saved.id;
        setSelectedId(jobId);
        setDraft(saved);
      } else {
        await apiFetch<AutomationJob>('/api/premium/automation/jobs', {
          method: 'POST',
          body: JSON.stringify(draft),
        });
      }
      const log = await apiFetch<AutomationRunLog>(`/api/premium/automation/jobs/${jobId}/run`, {
        method: 'POST',
      });
      await loadAll();
      notify(
        log.status === 'success' ? 'success' : 'error',
        `任务执行${log.status === 'success' ? '完成' : '异常'}`,
        `耗时 ${log.durationMs} ms · 共 ${log.stepLogs.length} 步`
      );
    } catch (err) {
      notify('error', '运行任务失败', err instanceof Error ? err.message : String(err));
    } finally {
      setRunningId(null);
    }
  };

  const addStep = () => {
    if (!draft) return;
    const connId = tab.connectionId || connections[0]?.id || '';
    const step: AutomationStep = {
      id: `step-${Date.now()}`,
      name: `步骤 ${draft.steps.length + 1}`,
      type: 'backup',
      enabled: true,
      config: { connectionId: connId, database: tab.database || 'main' },
    };
    setDraft({ ...draft, steps: [...draft.steps, step] });
  };

  const updateStep = (idx: number, patch: Partial<AutomationStep>) => {
    if (!draft) return;
    const steps = draft.steps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    setDraft({ ...draft, steps });
  };

  const removeStep = (idx: number) => {
    if (!draft) return;
    setDraft({ ...draft, steps: draft.steps.filter((_, i) => i !== idx) });
  };

  return (
    <div
      className="h-full flex overflow-hidden"
      style={{ background: 'var(--nv-bg-surface)', color: 'var(--nv-text)' }}
      data-testid="automation-view"
    >
      {/* 左侧任务列表 */}
      <aside
        className="w-[220px] xl:w-[260px] shrink-0 border-r flex flex-col"
        style={{ background: 'var(--nv-bg-sidebar)', borderColor: 'var(--nv-border)' }}
      >
        <div
          className="px-3 py-2 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--nv-border)' }}
        >
          <span className="font-semibold text-[12px] flex items-center gap-1.5">
            <Clock size={14} className="text-violet-500" />
            自动运行 / 批处理任务
          </span>
          <button className="nv-btn !h-6 !px-2 text-[11px]" onClick={handleNewJob}>
            <Plus size={12} /> 新建
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
          {jobs.map((j) => {
            const active = selectedId === j.id;
            return (
              <div
                key={j.id}
                onClick={() => {
                  setSelectedId(j.id);
                  setDraft(j);
                }}
                className="group p-2 rounded border cursor-pointer"
                style={{
                  background: active ? 'var(--nv-bg-selected)' : 'var(--nv-bg-surface)',
                  borderColor: active ? 'var(--nv-accent)' : 'var(--nv-border-light)',
                }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-medium truncate">{j.name}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteJob(j.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 text-red-500 p-0.5 rounded hover:bg-red-500/15"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                  <span>
                    {j.enabled ? `每 ${j.intervalMinutes} 分钟` : '手动执行'} · {j.steps.length} 步
                  </span>
                  {j.lastStatus && (
                    <span
                      className={
                        j.lastStatus === 'success' ? 'text-emerald-500' : 'text-red-500'
                      }
                    >
                      {j.lastStatus === 'success' ? '上次成功' : '上次异常'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* 右侧任务编辑器 + 执行日志 */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {draft ? (
          <>
            <div
              className="px-3 py-2 border-b flex flex-wrap items-center gap-2 shrink-0"
              style={{ background: 'var(--nv-bg-toolbar)', borderColor: 'var(--nv-border)' }}
            >
              <input
                className="nv-input w-56 font-semibold"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="批处理任务名称"
              />
              <label className="flex items-center gap-1.5 text-[12px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                />
                启用定时调度
              </label>
              <div className="flex items-center gap-1 text-[11px]">
                <span>周期(分钟)：</span>
                <input
                  type="number"
                  min={1}
                  className="nv-input w-16 nv-mono"
                  value={draft.intervalMinutes}
                  onChange={(e) =>
                    setDraft({ ...draft, intervalMinutes: Math.max(1, Number(e.target.value) || 1) })
                  }
                />
              </div>

              <div className="ml-auto flex items-center gap-2">
                <button className="nv-btn" onClick={handleSaveJob}>
                  <Save size={13} /> 保存计划
                </button>
                <button
                  className="nv-btn nv-btn-primary"
                  onClick={handleRunNow}
                  disabled={runningId !== null}
                  data-testid="automation-run-btn"
                >
                  <Play size={13} />
                  {runningId !== null ? '运行中...' : '立即运行'}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 grid grid-cols-1 lg:grid-cols-12 gap-3">
              {/* 任务步骤编排 */}
              <div className="lg:col-span-7 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[12px]">
                    批处理作业步骤 ({draft.steps.length})
                  </span>
                  <button className="nv-btn !h-6 !px-2 text-[11px]" onClick={addStep}>
                    <Plus size={12} /> 添加步骤
                  </button>
                </div>

                {draft.steps.map((step, idx) => (
                  <div
                    key={step.id}
                    className="p-2.5 rounded border space-y-2"
                    style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={step.enabled}
                        onChange={(e) => updateStep(idx, { enabled: e.target.checked })}
                      />
                      <input
                        className="nv-input flex-1 font-medium"
                        value={step.name}
                        onChange={(e) => updateStep(idx, { name: e.target.value })}
                      />
                      <select
                        className="nv-select min-w-[144px] max-w-[180px]"
                        value={step.type}
                        onChange={(e) =>
                          updateStep(idx, { type: e.target.value as AutomationStepType })
                        }
                      >
                        {STEP_TYPE_LABELS.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() => removeStep(idx)}
                        className="p-1 text-red-500 hover:bg-red-500/15 rounded"
                        title="移除步骤"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-2 text-[11px]">
                      <div>
                        <label className="block mb-0.5" style={{ color: 'var(--nv-text-muted)' }}>
                          目标/源连接
                        </label>
                        <select
                          className="nv-select w-full"
                          value={String(step.config.connectionId || connections[0]?.id || '')}
                          onChange={(e) =>
                            updateStep(idx, {
                              config: { ...step.config, connectionId: e.target.value },
                            })
                          }
                        >
                          {connections.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block mb-0.5" style={{ color: 'var(--nv-text-muted)' }}>
                          数据库名
                        </label>
                        <input
                          className="nv-input w-full nv-mono"
                          value={String(step.config.database || 'main')}
                          onChange={(e) =>
                            updateStep(idx, {
                              config: { ...step.config, database: e.target.value },
                            })
                          }
                        />
                      </div>
                    </div>

                    {step.type === 'query' && (
                      <textarea
                        className="nv-input nv-mono w-full !h-16 py-1 resize-none"
                        value={String(step.config.sql || '')}
                        onChange={(e) =>
                          updateStep(idx, { config: { ...step.config, sql: e.target.value } })
                        }
                        placeholder="输入要定执行的 SQL 语句..."
                      />
                    )}
                  </div>
                ))}
              </div>

              {/* 最近运行日志 */}
              <div className="lg:col-span-5 space-y-2">
                <div className="font-semibold text-[12px]">最近执行历史 ({logs.length})</div>
                <div className="space-y-2">
                  {logs.slice(0, 15).map((log) => (
                    <div
                      key={log.id}
                      className="p-2.5 rounded border text-[11px]"
                      style={{
                        background: 'var(--nv-bg-panel)',
                        borderColor: 'var(--nv-border)',
                      }}
                    >
                      <div className="flex items-center justify-between font-medium">
                        <span className="flex items-center gap-1">
                          {log.status === 'success' ? (
                            <CheckCircle2 size={13} className="text-emerald-500" />
                          ) : (
                            <XCircle size={13} className="text-red-500" />
                          )}
                          {log.jobName}
                        </span>
                        <span className="nv-mono" style={{ color: 'var(--nv-text-muted)' }}>
                          {log.durationMs} ms
                        </span>
                      </div>
                      <div className="text-[10px] mt-0.5" style={{ color: 'var(--nv-text-muted)' }}>
                        {new Date(log.startedAt).toLocaleString('zh-CN')}
                      </div>
                      <div className="mt-1.5 space-y-1 border-t pt-1.5" style={{ borderColor: 'var(--nv-border-light)' }}>
                        {log.stepLogs.map((sl, i) => (
                          <div key={i} className="flex items-start justify-between gap-2">
                            <span className="truncate">{sl.stepName}</span>
                            <span
                              className={
                                sl.status === 'success'
                                  ? 'text-emerald-500 shrink-0'
                                  : sl.status === 'skipped'
                                    ? 'text-zinc-400 shrink-0'
                                    : 'text-red-500 shrink-0'
                              }
                            >
                              {sl.message}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  {logs.length === 0 && (
                    <div className="text-[12px] py-8 text-center" style={{ color: 'var(--nv-text-muted)' }}>
                      暂无运行日志，点击“立即运行”测试任务
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center" style={{ color: 'var(--nv-text-muted)' }}>
            请选择或新建一个批处理计划
          </div>
        )}
      </div>
    </div>
  );
};
