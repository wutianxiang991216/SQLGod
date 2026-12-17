import React, { useEffect, useState } from 'react';
import {
  Info,
  KeyRound,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type { DbUserInfo } from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';

const PRIVILEGE_OPTIONS = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'CREATE',
  'ALTER',
  'DROP',
  'INDEX',
  'ALL PRIVILEGES',
];

export const UserManagerView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const { connections, openConnection, openIds, notify } = useAppStore();

  const [connId, setConnId] = useState(tab.connectionId || connections[0]?.id || '');
  const [supported, setSupported] = useState(true);
  const [note, setNote] = useState<string | undefined>();
  const [users, setUsers] = useState<DbUserInfo[]>([]);
  const [loading, setLoading] = useState(false);

  // 表单状态
  const [action, setAction] = useState<'create' | 'grant' | 'drop'>('create');
  const [username, setUsername] = useState('');
  const [host, setHost] = useState('%');
  const [password, setPassword] = useState('');
  const [database, setDatabase] = useState(tab.database || '*');
  const [privs, setPrivs] = useState<string[]>(['SELECT', 'INSERT', 'UPDATE']);
  const [sqlPreview, setSqlPreview] = useState('');

  const loadUsers = async () => {
    if (!connId) return;
    setLoading(true);
    try {
      if (!openIds.includes(connId)) await openConnection(connId);
      const res = await apiFetch<{ supported: boolean; note?: string; users: DbUserInfo[] }>(
        `/api/premium/users/${connId}`
      );
      setSupported(res.supported);
      setNote(res.note);
      setUsers(res.users);
    } catch (err) {
      notify('error', '读取用户列表失败', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, [connId]);

  const handlePreviewSql = async (
    nextAction = action,
    nextUser = username,
    nextPrivs = privs
  ) => {
    if (!connId || !nextUser.trim()) {
      setSqlPreview('');
      return;
    }
    try {
      const res = await apiFetch<{ statements: string[]; sql: string }>(
        `/api/premium/users/${connId}/preview`,
        {
          method: 'POST',
          body: JSON.stringify({
            action: nextAction,
            payload: {
              username: nextUser.trim(),
              host: host.trim() || '%',
              password,
              database: database.trim() || '*',
              privileges: nextPrivs,
            },
          }),
        }
      );
      setSqlPreview(res.sql);
    } catch {
      setSqlPreview('');
    }
  };

  useEffect(() => {
    handlePreviewSql();
  }, [connId, action, username, host, password, database, privs]);

  const handleApply = async () => {
    if (!username.trim()) {
      notify('info', '请填写用户名');
      return;
    }
    try {
      await apiFetch(`/api/premium/users/${connId}/apply`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          payload: {
            username: username.trim(),
            host: host.trim() || '%',
            password,
            database: database.trim() || '*',
            privileges: privs,
          },
        }),
      });
      notify('success', '用户权限变更已应用', `${action.toUpperCase()} -> ${username}`);
      await loadUsers();
    } catch (err) {
      notify('error', '执行用户权限操作失败', err instanceof Error ? err.message : String(err));
    }
  };

  const togglePriv = (p: string) => {
    setPrivs((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  return (
    <div
      className="h-full flex flex-col overflow-hidden"
      style={{ background: 'var(--nv-bg-surface)', color: 'var(--nv-text)' }}
      data-testid="user-manager-view"
    >
      {/* 顶部工具栏 */}
      <div
        className="px-3 py-2 border-b flex items-center gap-2 shrink-0"
        style={{ background: 'var(--nv-bg-toolbar)', borderColor: 'var(--nv-border)' }}
      >
        <span className="font-semibold flex items-center gap-1.5 mr-2">
          <Users size={14} className="text-indigo-500" />
          用户与权限管理
        </span>
        <select
          className="nv-select w-48"
          value={connId}
          onChange={(e) => setConnId(e.target.value)}
        >
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button className="nv-btn" onClick={loadUsers} disabled={loading}>
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> 刷新用户列表
        </button>
      </div>

      {!supported && note && (
        <div
          className="px-3 py-2 border-b flex items-center gap-2 text-[12px]"
          style={{
            background: 'var(--nv-accent-soft)',
            borderColor: 'var(--nv-border)',
          }}
        >
          <Info size={14} className="text-sky-500 shrink-0" />
          <span>{note}（连接 MySQL / MariaDB / PostgreSQL / SQL Server / Oracle 时可在线管理账户与权限。）</span>
        </div>
      )}

      <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* 左侧用户列表 */}
        <div
          className="lg:col-span-6 border-r overflow-auto"
          style={{ borderColor: 'var(--nv-border)' }}
        >
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr style={{ background: 'var(--nv-bg-grid-header)' }}>
                <th className="px-3 py-2 border-b" style={{ borderColor: 'var(--nv-border)' }}>用户名</th>
                <th className="px-3 py-2 border-b" style={{ borderColor: 'var(--nv-border)' }}>主机 / 作用域</th>
                <th className="px-3 py-2 border-b" style={{ borderColor: 'var(--nv-border)' }}>角色</th>
                <th className="px-3 py-2 border-b" style={{ borderColor: 'var(--nv-border)' }}>权限概览</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u, idx) => (
                <tr
                  key={`${u.username}-${u.host || idx}`}
                  onClick={() => {
                    setUsername(u.username);
                    setHost(u.host || '%');
                    setAction('grant');
                  }}
                  className="border-b cursor-pointer hover:bg-sky-500/10"
                  style={{ borderColor: 'var(--nv-border-light)' }}
                >
                  <td className="px-3 py-2 font-medium flex items-center gap-1.5">
                    <UserCheck size={13} className={u.isSuperuser ? 'text-amber-500' : 'text-sky-500'} />
                    <span className="nv-mono">{u.username}</span>
                  </td>
                  <td className="px-3 py-2 nv-mono">{u.host || '*'}</td>
                  <td className="px-3 py-2">
                    {u.roles.map((r) => (
                      <span
                        key={r}
                        className="inline-block px-1.5 py-0.5 mr-1 rounded text-[10px] bg-indigo-500/15 text-indigo-500"
                      >
                        {r}
                      </span>
                    ))}
                  </td>
                  <td className="px-3 py-2 text-[11px] nv-mono" style={{ color: 'var(--nv-text-secondary)' }}>
                    {u.privileges.join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 右侧授权与新建用户工作区 */}
        <div className="lg:col-span-6 p-3 overflow-y-auto space-y-3">
          <div className="flex items-center gap-2">
            <button
              className={`nv-btn ${action === 'create' ? 'nv-btn-primary' : ''}`}
              onClick={() => setAction('create')}
            >
              <Plus size={12} /> 新建用户
            </button>
            <button
              className={`nv-btn ${action === 'grant' ? 'nv-btn-primary' : ''}`}
              onClick={() => setAction('grant')}
            >
              <Shield size={12} /> 授予权限
            </button>
            <button
              className={`nv-btn ${action === 'drop' ? 'nv-btn-primary' : ''}`}
              onClick={() => setAction('drop')}
            >
              <Trash2 size={12} /> 删除用户
            </button>
          </div>

          <div
            className="p-3 rounded border space-y-2.5"
            style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
          >
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--nv-text-secondary)' }}>
                  用户名
                </label>
                <input
                  className="nv-input w-full nv-mono"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="例如：readonly_user"
                />
              </div>
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--nv-text-secondary)' }}>
                  允许主机 (Host)
                </label>
                <input
                  className="nv-input w-full nv-mono"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="% 或 localhost"
                />
              </div>
            </div>

            {action === 'create' && (
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--nv-text-secondary)' }}>
                  登录密码
                </label>
                <input
                  type="password"
                  className="nv-input w-full"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="输入初始密码"
                />
              </div>
            )}

            {action !== 'drop' && (
              <>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--nv-text-secondary)' }}>
                    作用数据库 / Schema
                  </label>
                  <input
                    className="nv-input w-full nv-mono"
                    value={database}
                    onChange={(e) => setDatabase(e.target.value)}
                    placeholder="* 表示所有数据库"
                  />
                </div>

                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--nv-text-secondary)' }}>
                    权限勾选
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {PRIVILEGE_OPTIONS.map((p) => {
                      const active = privs.includes(p);
                      return (
                        <button
                          key={p}
                          onClick={() => togglePriv(p)}
                          className="px-2 py-0.5 rounded text-[11px] border nv-mono cursor-pointer"
                          style={{
                            background: active ? 'var(--nv-accent)' : 'var(--nv-bg-surface)',
                            color: active ? '#fff' : 'var(--nv-text)',
                            borderColor: active ? 'var(--nv-accent)' : 'var(--nv-border)',
                          }}
                        >
                          {p}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>

          <div>
            <div className="text-[11px] font-semibold mb-1 flex items-center gap-1.5">
              <KeyRound size={12} className="text-amber-500" />
              SQL 预览
            </div>
            <pre
              className="nv-mono nv-selectable text-[11px] p-2.5 rounded border whitespace-pre-wrap min-h-[72px]"
              style={{ background: 'var(--nv-bg-input)', borderColor: 'var(--nv-border)' }}
            >
              {sqlPreview || '-- 输入用户名以预览即将执行的 DCL SQL 语句'}
            </pre>
          </div>

          <button
            className="nv-btn nv-btn-primary"
            onClick={handleApply}
            disabled={!supported || !username.trim()}
          >
            应用权限变更到服务器
          </button>
        </div>
      </div>
    </div>
  );
};
