import React, { useEffect, useState } from 'react';
import {
  Archive,
  Download,
  FileCode2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { BackupSnapshot } from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch, formatBytes, saveTextFile } from '../../utils/api';

export const BackupManagerView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const {
    connections,
    databasesByConn,
    openConnection,
    openIds,
    loadDatabaseSummary,
    notify,
  } = useAppStore();

  const [backups, setBackups] = useState<BackupSnapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [sqlPreview, setSqlPreview] = useState<string>('');
  const [loadingSql, setLoadingSql] = useState(false);

  // 新建备份表单
  const [srcConnId, setSrcConnId] = useState(tab.connectionId || connections[0]?.id || '');
  const srcDbs = databasesByConn[srcConnId] || [];
  const [srcDb, setSrcDb] = useState(tab.database || 'main');
  const [backupName, setBackupName] = useState('');
  const [comment, setComment] = useState('');
  const [creating, setCreating] = useState(false);

  // 还原配置
  const [restoreConnId, setRestoreConnId] = useState(tab.connectionId || connections[0]?.id || '');
  const restoreDbs = databasesByConn[restoreConnId] || [];
  const [restoreDb, setRestoreDb] = useState(tab.database || 'main');
  const [useTx, setUseTx] = useState(true);
  const [restoring, setRestoring] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState<string | null>(null);

  const loadBackups = async () => {
    try {
      const res = await apiFetch<{ backups: BackupSnapshot[] }>('/api/premium/backups');
      setBackups(res.backups);
      if (!selectedId && res.backups[0]) {
        selectBackup(res.backups[0].id);
      }
    } catch (err) {
      notify('error', '加载备份列表失败', err instanceof Error ? err.message : String(err));
    }
  };

  const selectBackup = async (id: string) => {
    setSelectedId(id);
    setLoadingSql(true);
    setRestoreMsg(null);
    try {
      const res = await apiFetch<{ snapshot: BackupSnapshot; sql: string }>(
        `/api/premium/backups/${id}/sql`
      );
      setSqlPreview(res.sql);
    } catch (err) {
      setSqlPreview(`-- 无法加载备份内容: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingSql(false);
    }
  };

  useEffect(() => {
    loadBackups();
  }, []);

  const handleCreateBackup = async () => {
    if (!srcConnId) return;
    setCreating(true);
    try {
      if (!openIds.includes(srcConnId)) await openConnection(srcConnId);
      const snap = await apiFetch<BackupSnapshot>('/api/premium/backups/create', {
        method: 'POST',
        body: JSON.stringify({
          connectionId: srcConnId,
          database: srcDb || 'main',
          name: backupName.trim() || undefined,
          comment: comment.trim() || undefined,
        }),
      });
      setBackupName('');
      setComment('');
      await loadBackups();
      await selectBackup(snap.id);
      notify('success', '数据库备份成功', `${snap.name} (${formatBytes(snap.sizeBytes)})`);
    } catch (err) {
      notify('error', '创建备份失败', err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const handleRestore = async () => {
    if (!selectedId) return;
    setRestoring(true);
    setRestoreMsg(null);
    try {
      if (!openIds.includes(restoreConnId)) await openConnection(restoreConnId);
      const res = await apiFetch<{ total: number; succeeded: number; failed: number }>(
        `/api/premium/backups/${selectedId}/restore`,
        {
          method: 'POST',
          body: JSON.stringify({
            targetConnectionId: restoreConnId,
            targetDatabase: restoreDb || 'main',
            useTransaction: useTx,
          }),
        }
      );
      await loadDatabaseSummary(restoreConnId, restoreDb || 'main');
      const msg =
        res.failed > 0
          ? `还原完成：成功 ${res.succeeded} 条，失败 ${res.failed} 条`
          : `还原成功：已执行 ${res.succeeded} 条语句，目标结构已刷新。`;
      setRestoreMsg(msg);
      notify(res.failed > 0 ? 'error' : 'success', '备份还原完成', msg);
    } catch (err) {
      const m = err instanceof Error ? err.message : String(err);
      setRestoreMsg(`还原失败：${m}`);
      notify('error', '还原失败', m);
    } finally {
      setRestoring(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/premium/backups/${id}`, { method: 'DELETE' });
      const rest = backups.filter((b) => b.id !== id);
      setBackups(rest);
      if (selectedId === id) {
        setSelectedId(rest[0]?.id || '');
        if (rest[0]) selectBackup(rest[0].id);
        else setSqlPreview('');
      }
      notify('info', '已删除备份快照');
    } catch (err) {
      notify('error', '删除失败', err instanceof Error ? err.message : String(err));
    }
  };

  const selectedBackup = backups.find((b) => b.id === selectedId);

  return (
    <div
      className="h-full flex overflow-hidden"
      style={{ background: 'var(--nv-bg-surface)', color: 'var(--nv-text)' }}
      data-testid="backup-manager-view"
    >
      {/* 左侧创建备份 + 备份列表 */}
      <aside
        className="w-[260px] xl:w-[320px] shrink-0 border-r flex flex-col overflow-hidden"
        style={{ background: 'var(--nv-bg-sidebar)', borderColor: 'var(--nv-border)' }}
      >
        <div
          className="p-3 border-b space-y-2"
          style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
        >
          <div className="font-semibold text-[12px] flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Archive size={14} className="text-amber-500" />
              新建备份快照
            </span>
            <button className="nv-btn !h-6 !px-2" onClick={loadBackups} title="刷新列表">
              <RefreshCw size={11} />
            </button>
          </div>

          <div className="grid grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-1.5">
            <select
              className="nv-select"
              value={srcConnId}
              onChange={(e) => setSrcConnId(e.target.value)}
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              className="nv-select"
              value={srcDb}
              onChange={(e) => setSrcDb(e.target.value)}
            >
              {(srcDbs.length > 0 ? srcDbs.map((d) => d.name) : [srcDb || 'main']).map((db) => (
                <option key={db} value={db}>
                  {db}
                </option>
              ))}
            </select>
          </div>

          <input
            className="nv-input w-full"
            value={backupName}
            onChange={(e) => setBackupName(e.target.value)}
            placeholder="备份名称（留空则自动生成时间戳）"
          />
          <input
            className="nv-input w-full"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="备注说明（可选）"
          />
          <button
            className="nv-btn nv-btn-primary w-full"
            onClick={handleCreateBackup}
            disabled={creating}
            data-testid="backup-create-btn"
          >
            <Plus size={13} />
            {creating ? '正在生成备份...' : '立即创建 SQL 快照备份'}
          </button>
        </div>

        <div className="px-3 py-1.5 text-[11px] font-medium border-b" style={{ borderColor: 'var(--nv-border-light)', color: 'var(--nv-text-secondary)' }}>
          历史备份快照 ({backups.length})
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {backups.length === 0 ? (
            <div className="text-[12px] py-10 text-center" style={{ color: 'var(--nv-text-muted)' }}>
              暂无备份快照，请在上方创建
            </div>
          ) : (
            backups.map((b) => {
              const active = selectedId === b.id;
              return (
                <div
                  key={b.id}
                  onClick={() => selectBackup(b.id)}
                  className="p-2.5 rounded border cursor-pointer group"
                  style={{
                    background: active ? 'var(--nv-bg-selected)' : 'var(--nv-bg-surface)',
                    borderColor: active ? 'var(--nv-accent)' : 'var(--nv-border-light)',
                  }}
                >
                  <div className="flex items-start justify-between gap-1">
                    <div className="font-medium truncate text-[12px]">{b.name}</div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(b.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-red-500 hover:bg-red-500/15 rounded"
                      title="删除备份"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div className="text-[11px] mt-1 flex items-center justify-between" style={{ color: 'var(--nv-text-secondary)' }}>
                    <span>
                      {b.connectionName} · {b.database}
                    </span>
                    <span className="nv-mono">{formatBytes(b.sizeBytes)}</span>
                  </div>
                  <div className="text-[10px] mt-0.5 flex items-center justify-between" style={{ color: 'var(--nv-text-muted)' }}>
                    <span>含 {b.tables.length} 张表</span>
                    <span>{new Date(b.createdAt).toLocaleString('zh-CN')}</span>
                  </div>
                  {b.comment && (
                    <div className="text-[11px] mt-1 italic truncate" style={{ color: 'var(--nv-text-secondary)' }}>
                      {b.comment}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* 右侧详情、还原控制与 SQL 预览 */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {selectedBackup ? (
          <>
            <div
              className="px-3 py-2 border-b flex flex-wrap items-center gap-2 shrink-0"
              style={{ background: 'var(--nv-bg-toolbar)', borderColor: 'var(--nv-border)' }}
            >
              <span className="font-semibold flex items-center gap-1.5 mr-2">
                <FileCode2 size={14} className="text-sky-500" />
                {selectedBackup.name}
              </span>

              <span className="text-[11px]" style={{ color: 'var(--nv-text-secondary)' }}>
                还原目标：
              </span>
              <select
                className="nv-select min-w-[160px] max-w-[220px]"
                value={restoreConnId}
                onChange={(e) => setRestoreConnId(e.target.value)}
              >
                {connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                className="nv-select min-w-[92px] max-w-[140px]"
                value={restoreDb}
                onChange={(e) => setRestoreDb(e.target.value)}
              >
                {(restoreDbs.length > 0
                  ? restoreDbs.map((d) => d.name)
                  : [restoreDb || 'main']
                ).map((db) => (
                  <option key={db} value={db}>
                    {db}
                  </option>
                ))}
              </select>

              <label className="flex items-center gap-1 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useTx}
                  onChange={(e) => setUseTx(e.target.checked)}
                />
                事务保护
              </label>

              <button
                className="nv-btn nv-btn-primary"
                onClick={handleRestore}
                disabled={restoring}
              >
                <RotateCcw size={13} />
                {restoring ? '正在还原...' : '还原此备份'}
              </button>

              <button
                className="nv-btn"
                onClick={() => saveTextFile(`${selectedBackup.name}.sql`, sqlPreview)}
              >
                <Download size={13} /> 下载 .sql
              </button>
            </div>

            {restoreMsg && (
              <div
                className="px-3 py-2 border-b text-[12px]"
                style={{
                  background: 'var(--nv-accent-soft)',
                  borderColor: 'var(--nv-border)',
                }}
              >
                {restoreMsg}
              </div>
            )}

            <div className="flex-1 overflow-auto p-3">
              <pre
                className="nv-mono nv-selectable text-[11px] p-3 rounded border whitespace-pre-wrap"
                style={{
                  background: 'var(--nv-bg-input)',
                  borderColor: 'var(--nv-border)',
                }}
              >
                {loadingSql ? '正在读取备份脚本...' : sqlPreview}
              </pre>
            </div>
          </>
        ) : (
          <div
            className="flex-1 flex flex-col items-center justify-center gap-2"
            style={{ color: 'var(--nv-text-muted)' }}
          >
            <Archive size={36} />
            <span>请选择左侧的一个备份快照查看详情或执行还原</span>
          </div>
        )}
      </div>
    </div>
  );
};
