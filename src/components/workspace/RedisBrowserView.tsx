import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, Save, Terminal, Trash2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type { RedisKeyDetail, RedisKeyItem } from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';
import { promptDialog } from '../../utils/dialog';

export const RedisBrowserView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const { notify } = useAppStore(useShallow((s) => ({ notify: s.notify })));
  const connId = tab.connectionId!;
  const db = tab.database || 'db0';

  const [pattern, setPattern] = useState('*');
  const [typeFilter, setTypeFilter] = useState('all');
  const [keys, setKeys] = useState<RedisKeyItem[]>([]);
  const [selectedKey, setSelectedKey] = useState<RedisKeyDetail | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editTtl, setEditTtl] = useState(-1);
  const [cliCmd, setCliCmd] = useState('');
  const [cliOut, setCliOut] = useState('');

  const loadKeys = async () => {
    try {
      const qs = new URLSearchParams({
        pattern: pattern || '*',
        type: typeFilter,
      }).toString();
      const res = await apiFetch<{ keys: RedisKeyItem[] }>(
        `/api/redis/${connId}/${encodeURIComponent(db)}/keys?${qs}`
      );
      setKeys(res.keys);
    } catch (err) {
      notify('error', 'Redis 扫描失败', err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    loadKeys();
  }, [connId, db]);

  const openKey = async (keyName: string) => {
    try {
      const detail = await apiFetch<RedisKeyDetail>(
        `/api/redis/${connId}/${encodeURIComponent(db)}/key?key=${encodeURIComponent(keyName)}`
      );
      setSelectedKey(detail);
      setEditTtl(detail.ttl);
      setEditValue(
        typeof detail.value === 'string'
          ? detail.value
          : JSON.stringify(detail.value, null, 2)
      );
    } catch (err) {
      notify('error', '读取键失败', err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveKey = async () => {
    if (!selectedKey) return;
    let parsed: unknown = editValue;
    if (selectedKey.type !== 'string') {
      try {
        parsed = JSON.parse(editValue);
      } catch {
        notify('error', '集合类型的值必须是合法的 JSON');
        return;
      }
    }
    await apiFetch(`/api/redis/${connId}/${encodeURIComponent(db)}/key`, {
      method: 'POST',
      body: JSON.stringify({
        key: selectedKey.key,
        type: selectedKey.type,
        ttl: editTtl > 0 ? editTtl : undefined,
        value: parsed,
      }),
    });
    notify('success', 'Redis 键已保存', selectedKey.key);
    loadKeys();
  };

  const handleNewKey = async () => {
    const keyName = await promptDialog({
      title: '新建 Redis 键',
      message: '输入新键名（将创建默认 string 键值）',
      defaultValue: 'app:sample:key',
      placeholder: '例如 app:sample:key',
      confirmLabel: '创建',
      cancelLabel: '取消',
      validate: (val) => (!val.trim() ? '键名不能为空' : null),
    });
    if (!keyName || !keyName.trim()) return;
    const trimmedKey = keyName.trim();
    try {
      await apiFetch(`/api/redis/${connId}/${encodeURIComponent(db)}/key`, {
        method: 'POST',
        body: JSON.stringify({
          key: trimmedKey,
          type: 'string',
          value: 'hello',
        }),
      });
      await loadKeys();
      openKey(trimmedKey);
    } catch (err) {
      notify('error', '新建键失败', err instanceof Error ? err.message : String(err));
    }
  };

  const runCli = async () => {
    if (!cliCmd.trim()) return;
    try {
      const res = await apiFetch<{ result: unknown }>(
        `/api/redis/${connId}/${encodeURIComponent(db)}/command`,
        { method: 'POST', body: JSON.stringify({ command: cliCmd }) }
      );
      setCliOut((prev) => `${prev}> ${cliCmd}\n${JSON.stringify(res.result, null, 2)}\n`);
      setCliCmd('');
    } catch (err) {
      setCliOut((prev) => `${prev}> ${cliCmd}\nERR: ${String(err)}\n`);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      <div
        style={{
          background: 'var(--nv-bg-panel)',
          borderBottom: '1px solid var(--nv-border)',
        }}
        className="px-3 py-1.5 flex items-center gap-2 shrink-0"
      >
        <input
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && loadKeys()}
          placeholder="匹配模式 (如 user:*)"
          className="nv-input w-56 nv-mono"
        />
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="nv-select"
        >
          <option value="all">全部类型</option>
          <option value="string">string</option>
          <option value="hash">hash</option>
          <option value="list">list</option>
          <option value="set">set</option>
          <option value="zset">zset</option>
        </select>
        <button onClick={loadKeys} className="nv-btn nv-btn-primary">
          <RefreshCw size={12} /> 扫描
        </button>
        <button onClick={handleNewKey} className="nv-btn">
          <Plus size={12} /> 新建键
        </button>
      </div>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div
          style={{
            width: 280,
            background: 'var(--nv-bg-sidebar)',
            borderRight: '1px solid var(--nv-border)',
          }}
          className="shrink-0 overflow-y-auto"
        >
          {keys.map((k) => (
            <div
              key={k.key}
              onClick={() => openKey(k.key)}
              style={{
                background:
                  selectedKey?.key === k.key ? 'var(--nv-bg-selected)' : 'transparent',
                borderBottom: '1px solid var(--nv-border-light)',
              }}
              className="px-2.5 py-1.5 flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="truncate nv-mono text-[11.5px]">{k.key}</span>
              <span
                className="text-[10px] px-1.5 rounded uppercase"
                style={{
                  background: 'var(--nv-accent-soft)',
                  color: 'var(--nv-accent)',
                }}
              >
                {k.type}
              </span>
            </div>
          ))}
        </div>

        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {selectedKey ? (
            <div className="flex-1 flex flex-col p-3 gap-2 min-h-0">
              <div className="flex items-center justify-between gap-2">
                <div className="nv-mono font-semibold truncate">{selectedKey.key}</div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px]">TTL (s):</span>
                  <input
                    type="number"
                    value={editTtl}
                    onChange={(e) => setEditTtl(Number(e.target.value))}
                    className="nv-input w-20 nv-mono"
                  />
                  <button onClick={handleSaveKey} className="nv-btn nv-btn-primary">
                    <Save size={12} /> 保存
                  </button>
                  <button
                    onClick={async () => {
                      await apiFetch(
                        `/api/redis/${connId}/${encodeURIComponent(db)}/key?key=${encodeURIComponent(selectedKey.key)}`,
                        { method: 'DELETE' }
                      );
                      setSelectedKey(null);
                      loadKeys();
                    }}
                    className="nv-btn"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
              <textarea
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                className="flex-1 p-2 rounded nv-mono text-[12px] outline-none resize-none"
                style={{
                  background: 'var(--nv-bg-input)',
                  border: '1px solid var(--nv-border)',
                  color: 'var(--nv-text)',
                }}
              />
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center" style={{ color: 'var(--nv-text-muted)' }}>
              请在左侧选择一个 Redis 键进行查看或编辑。
            </div>
          )}

          {/* Redis CLI */}
          <div
            style={{
              background: 'var(--nv-bg-panel)',
              borderTop: '1px solid var(--nv-border)',
            }}
            className="h-36 flex flex-col p-2 gap-1.5 shrink-0"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold">
              <Terminal size={12} /> Redis 命令行
            </div>
            <pre className="flex-1 overflow-auto nv-mono text-[11px] m-0">
              {cliOut || '在此输入 Redis 命令（例如 INFO server、GET mykey）'}
            </pre>
            <div className="flex items-center gap-1.5">
              <input
                value={cliCmd}
                onChange={(e) => setCliCmd(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && runCli()}
                placeholder="> PING"
                className="nv-input flex-1 nv-mono"
              />
              <button onClick={runCli} className="nv-btn nv-btn-primary">
                发送
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
