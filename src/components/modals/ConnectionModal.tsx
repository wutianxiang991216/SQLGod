import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  FolderOpen,
  Loader2,
  Plug,
  SquareTerminal,
  Table2,
  X,
  XCircle,
} from 'lucide-react';
import {
  CONNECTION_COLOR_PRESETS,
  getConnectionColorLabel,
  getConnectionColorStyles,
  getPresetShortLabel,
  normalizeConnectionColor,
  resolveConnectionBadgeLabel,
  resolveConnectionColorHex,
} from '../../../shared/connectionColors';
import {
  DOMESTIC_ENGINES,
  STANDARD_ENGINES,
  getEngineDefaults,
  isDmEngine,
  isMysqlFamily,
  isOracleFamily,
  isPostgresFamily,
} from '../../../shared/engines';
import type {
  ConnectionConfig,
  ConnectionTestResult,
  DatabaseEngine,
} from '../../../shared/types';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';
import { ENGINE_META, EngineIcon } from '../common/EngineIcon';

const ENGINE_TIPS: Partial<Record<DatabaseEngine, string>> = {
  dm: '达梦 DM8 使用官方纯 JS 驱动 dmdb；默认端口 5236、管理员 SYSDBA，“初始模式”填目标 Schema。',
  kingbase: '人大金仓 KingbaseES 通过 PostgreSQL 线协议连接；请在库侧启用 PG 兼容模式，默认端口 54321。',
  opengauss: 'openGauss 通过 PG 协议连接；如遇认证协议不兼容，请在服务器端设置 password_encryption_type = 1 (md5)。',
  gaussdb: 'GaussDB 通过 openGauss/PG 协议连接（默认端口 8000）；请确认开启 md5 认证或检查连接端口。',
  oceanbase: 'OceanBase MySQL 租户模式直连（默认端口 2881）；用户名格式常为 用户名@租户名#集群名（如 root@sys）。',
  oceanbase_oracle: 'OceanBase Oracle 租户模式使用纯 JS Thin 协议直连（默认端口 2881）；用户名常需带租户后缀（如 SYS@oracle）。',
  tidb: 'TiDB 兼容 MySQL 5.7/8.0 协议，默认端口 4000。',
  polardb: '阿里云 PolarDB MySQL 版通过 MySQL 协议直连，默认端口 3306。',
  doris: 'Apache Doris 通过 MySQL 协议连接 FE 查询端口（默认 9030）。',
};

const MODAL_TABS: { id: 'general' | 'advanced' | 'ssl' | 'ssh' | 'color'; label: string }[] = [
  { id: 'general', label: '常规' },
  { id: 'advanced', label: '高级' },
  { id: 'ssl', label: 'SSL' },
  { id: 'ssh', label: 'SSH' },
  { id: 'color', label: '颜色' },
];

export const ConnectionModal: React.FC<{
  editConn?: ConnectionConfig;
  defaultEngine?: DatabaseEngine;
  initialTab?: 'general' | 'advanced' | 'ssl' | 'ssh' | 'color';
  onClose: () => void;
}> = ({ editConn, defaultEngine, initialTab, onClose }) => {
  const { theme, folders, loadConnections, notify } = useAppStore(
    useShallow((s) => ({
      theme: s.theme,
      folders: s.folders,
      loadConnections: s.loadConnections,
      notify: s.notify,
    }))
  );
  const initialEngine = editConn?.engine || defaultEngine || 'mysql';

  const [tab, setTab] = useState<'general' | 'advanced' | 'ssl' | 'ssh' | 'color'>(
    initialTab || 'general'
  );
  const [engine, setEngine] = useState<DatabaseEngine>(initialEngine);
  const [name, setName] = useState(editConn?.name || '');
  const [group, setGroup] = useState(editConn?.group || '');
  const [host, setHost] = useState(editConn?.host || '127.0.0.1');
  const [port, setPort] = useState<number>(
    editConn?.port ?? ENGINE_META[initialEngine].defaultPort ?? 3306
  );
  const [username, setUsername] = useState(editConn?.username || '');
  const [password, setPassword] = useState(editConn?.password || '');
  const [database, setDatabase] = useState(editConn?.database || '');
  const [filePath, setFilePath] = useState(editConn?.filePath || '');
  const [connectMode, setConnectMode] = useState<'serviceName' | 'sid'>(
    editConn?.connectMode || 'serviceName'
  );
  const [serviceName, setServiceName] = useState(editConn?.serviceName || 'ORCL');
  const [sid, setSid] = useState(editConn?.sid || 'ORCL');
  const [uri, setUri] = useState(editConn?.uri || '');
  const [authSource, setAuthSource] = useState(editConn?.authSource || 'admin');
  const [redisDb, setRedisDb] = useState(editConn?.redisDb ?? 0);
  const [apiKey, setApiKey] = useState(editConn?.apiKey || '');

  const [connectTimeout, setConnectTimeout] = useState(
    editConn?.options?.connectTimeout ?? 10000
  );
  const [encrypt, setEncrypt] = useState(editConn?.options?.encrypt ?? false);
  const [trustServerCertificate, setTrustServerCertificate] = useState(
    editConn?.options?.trustServerCertificate ?? true
  );
  const [allowPublicKeyRetrieval, setAllowPublicKeyRetrieval] = useState(
    editConn?.options?.allowPublicKeyRetrieval ?? false
  );

  const [sslEnabled, setSslEnabled] = useState(editConn?.ssl?.enabled ?? false);
  const [sslRejectUnauthorized, setSslRejectUnauthorized] = useState(
    editConn?.ssl?.rejectUnauthorized ?? true
  );

  const [sshEnabled, setSshEnabled] = useState(editConn?.ssh?.enabled ?? false);
  const [sshHost, setSshHost] = useState(editConn?.ssh?.host || '');
  const [sshPort, setSshPort] = useState(editConn?.ssh?.port ?? 22);
  const [sshUser, setSshUser] = useState(editConn?.ssh?.username || '');
  const [sshAuthMethod, setSshAuthMethod] = useState<'password' | 'key'>(
    editConn?.ssh?.authMethod || 'password'
  );
  const [sshPassword, setSshPassword] = useState(editConn?.ssh?.password || '');
  const [sshKeyPath, setSshKeyPath] = useState(editConn?.ssh?.privateKeyPath || '');
  const [sshPassphrase, setSshPassphrase] = useState(editConn?.ssh?.passphrase || '');

  const [color, setColor] = useState<string>(
    normalizeConnectionColor(editConn?.color) || 'none'
  );
  const [colorLabel, setColorLabel] = useState<string | undefined>(editConn?.colorLabel);
  const [customHexInput, setCustomHexInput] = useState<string>(
    resolveConnectionColorHex(editConn?.color) || '#3b82f6'
  );
  const [readOnly, setReadOnly] = useState<boolean>(editConn?.readOnly ?? false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [saving, setSaving] = useState(false);

  interface TestConnectionOverrides {
    sslEnabled?: boolean;
    sslRejectUnauthorized?: boolean;
    allowPublicKeyRetrieval?: boolean;
  }

  const buildPayload = (overrides?: TestConnectionOverrides) => {
    const nextSslEnabled = overrides?.sslEnabled ?? sslEnabled;
    const nextSslRejectUnauthorized =
      overrides?.sslRejectUnauthorized ?? sslRejectUnauthorized;
    const nextAllowPublicKeyRetrieval =
      overrides?.allowPublicKeyRetrieval ?? allowPublicKeyRetrieval;

    return {
      id: editConn?.id,
      name: name.trim() || `${ENGINE_META[engine].label} (${engine === 'sqlite' ? filePath : host})`,
      engine,
      group: group.trim() || undefined,
      color,
      colorLabel:
        colorLabel === undefined
          ? editConn
            ? null
            : undefined
          : colorLabel.trim().slice(0, 12),
      readOnly,
      host,
      port: Number(port) || undefined,
      username: username || undefined,
      password: password || undefined,
      apiKey: engine === 'elasticsearch' && apiKey ? apiKey : undefined,
      database: engine === 'sqlite' ? 'main' : database || undefined,
      filePath: engine === 'sqlite' ? filePath : undefined,
      connectMode: isOracleFamily(engine) ? connectMode : undefined,
      serviceName: isOracleFamily(engine) ? serviceName : undefined,
      sid: isOracleFamily(engine) ? sid : undefined,
      uri: (engine === 'mongodb' || engine === 'elasticsearch') && uri.trim() ? uri.trim() : undefined,
      authSource: engine === 'mongodb' ? authSource : undefined,
      redisDb: engine === 'redis' ? Number(redisDb) : undefined,
      options: {
        connectTimeout,
        encrypt,
        trustServerCertificate,
        ...(isMysqlFamily(engine)
          ? { allowPublicKeyRetrieval: nextAllowPublicKeyRetrieval }
          : {}),
      },
      ssl: {
        enabled: nextSslEnabled,
        rejectUnauthorized: nextSslRejectUnauthorized,
      },
      ssh: sshEnabled
        ? {
            enabled: true,
            host: sshHost,
            port: Number(sshPort) || 22,
            username: sshUser,
            authMethod: sshAuthMethod,
            password: sshPassword || undefined,
            privateKeyPath: sshKeyPath || undefined,
            passphrase: sshPassphrase || undefined,
          }
        : { enabled: false, host: '', port: 22, username: '', authMethod: 'password' as const },
    };
  };

  const handleTest = async (overrides?: TestConnectionOverrides) => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiFetch<ConnectionTestResult>('/api/connections/test', {
        method: 'POST',
        body: JSON.stringify(buildPayload(overrides)),
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = buildPayload();
      if (editConn) {
        await apiFetch(`/api/connections/${editConn.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/connections', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      await loadConnections();
      notify('success', editConn ? '连接已更新' : '连接已创建', payload.name);
      onClose();
    } catch (err) {
      notify('error', '保存失败', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const browseSqliteFile = async () => {
    if (window.electronAPI?.openFileDialog) {
      const picked = await window.electronAPI.openFileDialog({
        title: '选择 SQLite 数据库文件',
        filters: [
          { name: 'SQLite 数据库', extensions: ['sqlite', 'sqlite3', 'db'] },
          { name: '所有文件', extensions: ['*'] },
        ],
        includeContent: false,
      });
      if (picked) setFilePath(picked.filePath);
    }
  };

  const isModalBusy = saving || testing;

  return (
    <div
      data-modal-busy={isModalBusy ? 'true' : undefined}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isModalBusy) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
    >
      <div
        data-testid="connection-modal"
        style={{
          background: 'var(--nv-bg-surface)',
          border: '1px solid var(--nv-border)',
        }}
        className="nv-sheet-in w-full max-w-[700px] max-h-[90vh] rounded-[12px] shadow-2xl overflow-hidden flex flex-col text-[12px]"
      >
        {/* Modal Title */}
        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderBottom: '1px solid var(--nv-border)',
          }}
          className="h-9 px-3 flex items-center justify-between shrink-0"
        >
          <div className="flex items-center gap-2 font-semibold">
            <EngineIcon engine={engine} size={19} />
            <span>
              {editConn ? `编辑连接 — ${editConn.name}` : `新建连接 (${ENGINE_META[engine].label})`}
            </span>
          </div>
          <button onClick={onClose} className="p-1 opacity-70 hover:opacity-100 cursor-pointer">
            <X size={15} />
          </button>
        </div>

        {/* Engine Selector Strip */}
        {!editConn && (
          <div
            style={{
              background: 'var(--nv-bg-panel)',
              borderBottom: '1px solid var(--nv-border-light)',
            }}
            className="px-3 py-2 space-y-1.5 shrink-0"
          >
            {[
              { title: '常用', list: STANDARD_ENGINES },
              { title: '国产', list: DOMESTIC_ENGINES },
            ].map((grp) => (
              <div key={grp.title} className="flex items-start gap-2">
                <span
                  className="text-[10.5px] font-semibold w-8 pt-1 shrink-0"
                  style={{ color: 'var(--nv-text-muted)' }}
                >
                  {grp.title}
                </span>
                <div className="flex items-center gap-1 flex-wrap flex-1">
                  {grp.list.map((eng) => {
                    const active = eng === engine;
                    return (
                      <button
                        key={eng}
                        onClick={() => {
                          setEngine(eng);
                          setPort(ENGINE_META[eng].defaultPort || 3306);
                          setTestResult(null);
                        }}
                        style={{
                          background: active ? 'var(--nv-accent-soft)' : 'transparent',
                          border: `1px solid ${active ? 'var(--nv-accent)' : 'transparent'}`,
                        }}
                        className="px-2 py-1 rounded-[7px] flex items-center gap-1.5 cursor-pointer shrink-0 text-[11.5px] transition-colors hover:bg-[var(--nv-bg-toolbar-hover)]"
                      >
                        <EngineIcon engine={eng} size={16} />
                        <span>{ENGINE_META[eng].label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Navicat Dialog Tabs */}
        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderBottom: '1px solid var(--nv-border)',
          }}
          className="px-3 pt-1.5 flex items-center gap-1 shrink-0"
        >
          {MODAL_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className="px-3 py-1 rounded-t text-[11.5px] font-medium cursor-pointer"
              style={{
                background: tab === t.id ? 'var(--nv-bg-surface)' : 'transparent',
                border: tab === t.id ? '1px solid var(--nv-border)' : '1px solid transparent',
                borderBottom: 'none',
                color: tab === t.id ? 'var(--nv-accent)' : 'var(--nv-text-secondary)',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="p-4 space-y-2.5 min-h-[260px] flex-1 overflow-y-auto">
          {tab === 'general' && (
            <>
              <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                <label>连接名:</label>
                <input
                  data-testid="conn-name-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={`我的 ${ENGINE_META[engine].label} 服务器`}
                  className="nv-input"
                />
              </div>

              <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                <label>分组 / 文件夹:</label>
                <div>
                  <input
                    list="nv-conn-folder-list"
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                    placeholder="可选，支持多级目录如 生产环境/核心库"
                    className="nv-input w-full"
                  />
                  <datalist id="nv-conn-folder-list">
                    {folders.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                <label>安全防护:</label>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    data-testid="conn-readonly-checkbox"
                    type="checkbox"
                    checked={readOnly}
                    onChange={(e) => setReadOnly(e.target.checked)}
                  />
                  <span>只读保护模式 (生产库防误删 / 禁止写入与修改结构)</span>
                </label>
              </div>

              {engine === 'sqlite' ? (
                <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                  <label>数据库文件:</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      data-testid="conn-sqlite-path-input"
                      value={filePath}
                      onChange={(e) => setFilePath(e.target.value)}
                      placeholder="C:\path\to\database.sqlite"
                      className="nv-input flex-1 nv-mono"
                    />
                    {window.electronAPI?.openFileDialog && (
                      <button onClick={browseSqliteFile} className="nv-btn">
                        <FolderOpen size={12} /> 浏览
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {(engine === 'mongodb' || engine === 'elasticsearch') && (
                    <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                      <label>{engine === 'elasticsearch' ? '集群地址 URI:' : '连接 URI:'}</label>
                      <input
                        value={uri}
                        onChange={(e) => setUri(e.target.value)}
                        placeholder={
                          engine === 'elasticsearch'
                            ? '可选 http(s)://host:9200 (留空则使用下方主机、端口与 SSL)'
                            : '可选 mongodb://... (留空则使用下方主机与端口)'
                        }
                        className="nv-input nv-mono"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-[125px_1fr_70px_90px] items-center gap-2">
                    <label>主机:</label>
                    <input
                      value={host}
                      onChange={(e) => setHost(e.target.value)}
                      className="nv-input nv-mono"
                    />
                    <label className="text-right">端口:</label>
                    <input
                      type="number"
                      value={port}
                      onChange={(e) => setPort(Number(e.target.value))}
                      className="nv-input nv-mono"
                    />
                  </div>

                  {isOracleFamily(engine) && (
                    <div className="grid grid-cols-[125px_1fr_1fr] items-center gap-2">
                      <label>连接模式:</label>
                      <select
                        value={connectMode}
                        onChange={(e) =>
                          setConnectMode(e.target.value as 'serviceName' | 'sid')
                        }
                        className="nv-select"
                      >
                        <option value="serviceName">服务名 (Service Name)</option>
                        <option value="sid">SID</option>
                      </select>
                      <input
                        value={connectMode === 'serviceName' ? serviceName : sid}
                        onChange={(e) =>
                          connectMode === 'serviceName'
                            ? setServiceName(e.target.value)
                            : setSid(e.target.value)
                        }
                        className="nv-input nv-mono"
                      />
                    </div>
                  )}

                  {!isOracleFamily(engine) && engine !== 'redis' && engine !== 'elasticsearch' && (
                    <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                      <label>{isDmEngine(engine) ? '初始模式 (Schema):' : '初始数据库:'}</label>
                      <input
                        value={database}
                        onChange={(e) => setDatabase(e.target.value)}
                        placeholder={
                          getEngineDefaults(engine).database ||
                          (isPostgresFamily(engine)
                            ? 'postgres'
                            : engine === 'mssql'
                              ? 'master'
                              : '(可选)')
                        }
                        className="nv-input nv-mono"
                      />
                    </div>
                  )}

                  {engine === 'redis' && (
                    <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                      <label>默认库编号:</label>
                      <input
                        type="number"
                        min={0}
                        max={15}
                        value={redisDb}
                        onChange={(e) => setRedisDb(Number(e.target.value))}
                        className="nv-input w-28 nv-mono"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                    <label>用户名:</label>
                    <input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={getEngineDefaults(engine).username || ''}
                      className="nv-input"
                    />
                  </div>

                  <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                    <label>密码:</label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="使用 AES-256-GCM 本地加密保存"
                      className="nv-input"
                    />
                  </div>

                  {ENGINE_TIPS[engine] && (
                    <div
                      className="px-2.5 py-1.5 rounded text-[11px] leading-relaxed"
                      style={{
                        background: 'var(--nv-bg-panel)',
                        border: '1px solid var(--nv-border-light)',
                        color: 'var(--nv-text-secondary)',
                      }}
                    >
                      {ENGINE_TIPS[engine]}
                    </div>
                  )}

                  {engine === 'elasticsearch' && (
                    <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                      <label>API Key / Token:</label>
                      <input
                        type="password"
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder="可选，支持 ApiKey / Bearer Token（AES-256-GCM 加密）"
                        className="nv-input"
                      />
                    </div>
                  )}

                  {engine === 'mongodb' && (
                    <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                      <label>认证库:</label>
                      <input
                        value={authSource}
                        onChange={(e) => setAuthSource(e.target.value)}
                        className="nv-input nv-mono"
                      />
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {tab === 'advanced' && (
            <div className="space-y-3">
              <div className="grid grid-cols-[150px_1fr] items-center gap-2">
                <label>连接超时 (ms):</label>
                <input
                  type="number"
                  value={connectTimeout}
                  onChange={(e) => setConnectTimeout(Number(e.target.value))}
                  className="nv-input w-36 nv-mono"
                />
              </div>
              {isMysqlFamily(engine) && (
                <div className="space-y-1.5 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      data-testid="conn-allow-public-key-checkbox"
                      type="checkbox"
                      checked={allowPublicKeyRetrieval}
                      onChange={(e) => setAllowPublicKeyRetrieval(e.target.checked)}
                    />
                    <span>允许非 SSL 连接获取服务端 RSA 公钥 (allowPublicKeyRetrieval)</span>
                  </label>
                  <p
                    className="pl-5 text-[11px] leading-relaxed"
                    style={{ color: 'var(--nv-text-muted)' }}
                  >
                    适用于 MySQL 8.0+ 使用 caching_sha2_password 且服务端未启用 SSL 的本地 / 内网环境；公网环境建议优先在「SSL」页签开启 TLS 加密。
                  </p>
                </div>
              )}
              {engine === 'mssql' && (
                <>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={encrypt}
                      onChange={(e) => setEncrypt(e.target.checked)}
                    />
                    <span>启用 TDS TLS 加密传输</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={trustServerCertificate}
                      onChange={(e) => setTrustServerCertificate(e.target.checked)}
                    />
                    <span>信任服务器证书</span>
                  </label>
                </>
              )}
            </div>
          )}

          {tab === 'ssl' && (
            <div className="space-y-3">
              <label className="flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={sslEnabled}
                  onChange={(e) => setSslEnabled(e.target.checked)}
                />
                <span>使用 SSL / TLS</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!sslEnabled}
                  checked={sslRejectUnauthorized}
                  onChange={(e) => setSslRejectUnauthorized(e.target.checked)}
                />
                <span>验证服务器证书 (拒绝未受信任证书)</span>
              </label>
            </div>
          )}

          {tab === 'ssh' && (
            <div className="space-y-2.5">
              <label className="flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={sshEnabled}
                  onChange={(e) => setSshEnabled(e.target.checked)}
                />
                <span>使用 SSH 隧道</span>
              </label>

              <div className="grid grid-cols-[125px_1fr_60px_80px] items-center gap-2">
                <label>SSH 主机:</label>
                <input
                  disabled={!sshEnabled}
                  value={sshHost}
                  onChange={(e) => setSshHost(e.target.value)}
                  className="nv-input nv-mono"
                />
                <label className="text-right">端口:</label>
                <input
                  disabled={!sshEnabled}
                  type="number"
                  value={sshPort}
                  onChange={(e) => setSshPort(Number(e.target.value))}
                  className="nv-input nv-mono"
                />
              </div>

              <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                <label>SSH 用户名:</label>
                <input
                  disabled={!sshEnabled}
                  value={sshUser}
                  onChange={(e) => setSshUser(e.target.value)}
                  className="nv-input"
                />
              </div>

              <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                <label>认证方式:</label>
                <select
                  disabled={!sshEnabled}
                  value={sshAuthMethod}
                  onChange={(e) =>
                    setSshAuthMethod(e.target.value as 'password' | 'key')
                  }
                  className="nv-select"
                >
                  <option value="password">密码</option>
                  <option value="key">私钥</option>
                </select>
              </div>

              {sshAuthMethod === 'password' ? (
                <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                  <label>SSH 密码:</label>
                  <input
                    disabled={!sshEnabled}
                    type="password"
                    value={sshPassword}
                    onChange={(e) => setSshPassword(e.target.value)}
                    className="nv-input"
                  />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                    <label>私钥路径:</label>
                    <input
                      disabled={!sshEnabled}
                      value={sshKeyPath}
                      onChange={(e) => setSshKeyPath(e.target.value)}
                      className="nv-input nv-mono"
                    />
                  </div>
                  <div className="grid grid-cols-[125px_1fr] items-center gap-2">
                    <label>私钥密码:</label>
                    <input
                      disabled={!sshEnabled}
                      type="password"
                      value={sshPassphrase}
                      onChange={(e) => setSshPassphrase(e.target.value)}
                      className="nv-input"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'color' && (() => {
            const previewStyles = getConnectionColorStyles(color, theme);
            const activeHex = resolveConnectionColorHex(color) || '#3b82f6';
            const presetShort = getPresetShortLabel(color);
            const resolvedBadge = previewStyles
              ? resolveConnectionBadgeLabel(color, colorLabel)
              : null;
            const isColorNone = !previewStyles;
            const previewName =
              name.trim() || editConn?.name || `${ENGINE_META[engine].label} (${engine === 'sqlite' ? filePath || 'demo.db' : host})`;

            return (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: 'var(--nv-text-secondary)' }}>
                    为连接标记高亮颜色与环境标签，在连接树和标签栏一眼区分环境：
                  </span>
                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0"
                    style={{
                      background: previewStyles ? previewStyles.rowBg : 'var(--nv-bg-panel)',
                      border: `1px solid ${previewStyles ? previewStyles.rowBorder : 'var(--nv-border)'}`,
                      color: previewStyles ? previewStyles.rowText : 'var(--nv-text-secondary)',
                    }}
                  >
                    {resolvedBadge
                      ? `当前：${getConnectionColorLabel(color)} · ${resolvedBadge}`
                      : previewStyles
                        ? `当前：${getConnectionColorLabel(color)}（仅显示色柱）`
                        : '当前：无颜色'}
                  </span>
                </div>

                {/* Preset Swatch Grid */}
                <div className="grid grid-cols-3 gap-2">
                  {CONNECTION_COLOR_PRESETS.map((p) => {
                    const isSelected = normalizeConnectionColor(color) === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`conn-modal-swatch-${p.id}`}
                        onClick={() => {
                          setColor(p.id);
                          if (p.hex !== 'transparent') {
                            setCustomHexInput(p.hex);
                          }
                        }}
                        style={{
                          border: isSelected
                            ? '2px solid var(--nv-accent)'
                            : '1px solid var(--nv-border)',
                          background: isSelected ? 'var(--nv-accent-soft)' : 'var(--nv-bg-panel)',
                        }}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px] cursor-pointer text-left hover:border-[var(--nv-accent)] transition-all"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          {p.id === 'none' ? (
                            <span
                              className="w-4 h-4 rounded-full border border-dashed shrink-0"
                              style={{ borderColor: 'var(--nv-text-muted)' }}
                            />
                          ) : (
                            <span
                              className="w-4 h-4 rounded-full shrink-0"
                              style={{
                                background: p.hex,
                                boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.16)',
                              }}
                            />
                          )}
                          <span className="min-w-0">
                            <div className="text-[11.5px] font-semibold truncate">{p.label}</div>
                            {p.hint && (
                              <div
                                className="text-[10px] truncate"
                                style={{ color: 'var(--nv-text-muted)' }}
                              >
                                {p.hint}
                              </div>
                            )}
                          </span>
                        </span>
                        {isSelected && (
                          <Check size={13} style={{ color: 'var(--nv-accent)' }} className="shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Custom Color Picker */}
                <div
                  className="p-2.5 rounded-[8px] border flex items-center justify-between gap-3 flex-wrap"
                  style={{
                    background: 'var(--nv-bg-panel)',
                    borderColor: 'var(--nv-border-light)',
                  }}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="text-[11.5px] font-medium">自定义颜色:</span>
                    <input
                      type="color"
                      data-testid="conn-modal-custom-color"
                      value={activeHex}
                      onChange={(e) => {
                        const next = e.target.value.toLowerCase();
                        setColor(next);
                        setCustomHexInput(next);
                      }}
                      className="w-8 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                      title="选择自定义连接颜色"
                    />
                    <input
                      type="text"
                      value={customHexInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCustomHexInput(val);
                        const norm = normalizeConnectionColor(val);
                        if (norm && norm !== 'none') {
                          setColor(norm);
                        }
                      }}
                      placeholder="#3b82f6"
                      className="nv-input nv-mono w-24 !h-6 text-[11px]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setColor('none')}
                    className="nv-btn !h-6 !px-2.5 text-[11px]"
                  >
                    清除颜色
                  </button>
                </div>

                {/* Optional Environment Label */}
                <div
                  className={`p-2.5 rounded-[8px] border space-y-2 transition-opacity ${
                    isColorNone ? 'opacity-50 pointer-events-none' : ''
                  }`}
                  style={{
                    background: 'var(--nv-bg-panel)',
                    borderColor: 'var(--nv-border-light)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11.5px] font-medium shrink-0">环境标签（可选）:</span>
                      <input
                        type="text"
                        data-testid="conn-modal-color-label"
                        disabled={isColorNone}
                        maxLength={12}
                        value={colorLabel === undefined ? (presetShort || '') : colorLabel}
                        onChange={(e) => setColorLabel(e.target.value)}
                        placeholder="可选，留空仅显示色柱"
                        className="nv-input w-44 !h-6 text-[11.5px]"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-testid="conn-modal-hide-label"
                        disabled={isColorNone}
                        onClick={() => setColorLabel('')}
                        className="nv-btn !h-6 !px-2 text-[11px]"
                        style={
                          !isColorNone && resolvedBadge === null
                            ? {
                                background: 'var(--nv-accent-soft)',
                                borderColor: 'var(--nv-accent)',
                                color: 'var(--nv-accent)',
                              }
                            : undefined
                        }
                      >
                        不显示标签
                      </button>
                      {colorLabel !== undefined && presetShort && (
                        <button
                          type="button"
                          disabled={isColorNone}
                          onClick={() => setColorLabel(undefined)}
                          className="nv-btn !h-6 !px-2 text-[11px]"
                        >
                          恢复默认
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10.5px]" style={{ color: 'var(--nv-text-muted)' }}>
                      快捷填入:
                    </span>
                    {['生产', '预发', '测试', '开发', '本地', '只读'].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        disabled={isColorNone}
                        onClick={() => setColorLabel(chip)}
                        className="px-2 h-5 rounded text-[10.5px] border cursor-pointer hover:border-[var(--nv-accent)] transition-colors"
                        style={{
                          background:
                            resolvedBadge === chip ? 'var(--nv-accent-soft)' : 'var(--nv-bg-surface)',
                          borderColor:
                            resolvedBadge === chip ? 'var(--nv-accent)' : 'var(--nv-border)',
                          color:
                            resolvedBadge === chip ? 'var(--nv-accent)' : 'var(--nv-text-secondary)',
                        }}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Navicat Preview */}
                <div
                  data-testid="conn-modal-color-preview"
                  className="p-3 rounded-[9px] border space-y-2.5"
                  style={{
                    background: 'var(--nv-bg-sidebar)',
                    borderColor: 'var(--nv-border)',
                  }}
                >
                  <div
                    className="text-[10.5px] font-semibold"
                    style={{ color: 'var(--nv-text-muted)' }}
                  >
                    实时效果预览（侧栏连接行 + 工作区标签页）
                  </div>

                  {/* Simulated Sidebar Connection Row */}
                  <div
                    style={{
                      background: previewStyles ? previewStyles.rowBg : 'var(--nv-bg-surface)',
                      border: previewStyles
                        ? `1px solid ${previewStyles.rowBorder}`
                        : '1px solid var(--nv-border-light)',
                      borderLeft: previewStyles
                        ? `4px solid ${previewStyles.hex}`
                        : '4px solid transparent',
                      color: previewStyles ? previewStyles.rowText : 'var(--nv-text)',
                    }}
                    className="flex items-center gap-1.5 px-2 py-1.5 rounded-[6px]"
                  >
                    <ChevronRight size={12} className="opacity-70 shrink-0" />
                    <div className="relative shrink-0">
                      <EngineIcon engine={engine} size={17} />
                      <span
                        className="absolute -bottom-0.5 -right-0.5 w-[7px] h-[7px] rounded-full"
                        style={{
                          background: 'var(--nv-green)',
                          boxShadow: '0 0 0 1.5px var(--nv-bg-surface)',
                        }}
                      />
                    </div>
                    <span className="text-[12px] font-medium truncate flex-1">{previewName}</span>
                    {previewStyles && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ background: previewStyles.hex }}
                      />
                    )}
                  </div>

                  {/* Simulated TabBar Pills (Style 4: Vertical Pillar + Optional Env Badge) */}
                  <div
                    className="p-1.5 rounded-[7px] flex items-center gap-1.5 overflow-hidden"
                    style={{
                      background: 'var(--nv-bg-tab-inactive)',
                      borderBottom: '1px solid var(--nv-border)',
                    }}
                  >
                    <div
                      style={{
                        background: 'var(--nv-bg-tab-active)',
                        boxShadow: 'var(--nv-shadow-tab)',
                        color: 'var(--nv-text)',
                      }}
                      className="relative h-[28px] px-2 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-medium max-w-[220px]"
                    >
                      {previewStyles && (
                        <span
                          aria-hidden="true"
                          className="rounded-full shrink-0"
                          style={{
                            width: resolvedBadge ? '3px' : '3.5px',
                            height: resolvedBadge ? '14px' : '15px',
                            background: previewStyles.hex,
                          }}
                        />
                      )}
                      <span className="shrink-0 flex items-center opacity-85">
                        <SquareTerminal size={13} strokeWidth={1.65} />
                      </span>
                      <span className="truncate">查询 ({previewName})</span>
                      {previewStyles && resolvedBadge && (
                        <span
                          className="px-1.5 h-[17px] rounded-[4px] text-[10.5px] leading-none font-medium inline-flex items-center shrink-0"
                          style={{
                            background: previewStyles.badgeBg,
                            border: `1px solid ${previewStyles.badgeBorder}`,
                            color: previewStyles.badgeText,
                          }}
                        >
                          {resolvedBadge}
                        </span>
                      )}
                    </div>

                    <div
                      style={{
                        background: 'transparent',
                        color: 'var(--nv-text-secondary)',
                      }}
                      className="relative h-[28px] px-2 rounded-[7px] flex items-center gap-1.5 text-[11.5px] max-w-[200px]"
                    >
                      {previewStyles && (
                        <span
                          aria-hidden="true"
                          className="rounded-full shrink-0"
                          style={{
                            width: resolvedBadge ? '3px' : '3.5px',
                            height: resolvedBadge ? '14px' : '15px',
                            background: previewStyles.hex,
                            opacity: resolvedBadge ? 0.82 : 1,
                          }}
                        />
                      )}
                      <span className="shrink-0 flex items-center opacity-55">
                        <Table2 size={13} strokeWidth={1.65} />
                      </span>
                      <span className="truncate">表数据 (非当前)</span>
                      {previewStyles && resolvedBadge && (
                        <span
                          className="px-1.5 h-[17px] rounded-[4px] text-[10.5px] leading-none font-medium inline-flex items-center shrink-0 opacity-88"
                          style={{
                            background: previewStyles.badgeBg,
                            border: `1px solid ${previewStyles.badgeBorder}`,
                            color: previewStyles.badgeText,
                          }}
                        >
                          {resolvedBadge}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {testResult && (() => {
            const isPublicKeyRetrievalError =
              !testResult.ok &&
              isMysqlFamily(engine) &&
              (testResult.errorCode === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED' ||
                /allowPublicKeyRetrieval|PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED|caching_sha2_password/i.test(
                  testResult.error || ''
                ));

            return (
              <div
                className="p-2.5 rounded flex items-start gap-2 text-[11.5px]"
                style={{
                  background: testResult.ok
                    ? 'var(--nv-diff-insert-bg)'
                    : 'var(--nv-diff-delete-bg)',
                  border: `1px solid ${testResult.ok ? 'var(--nv-green)' : 'var(--nv-red)'}`,
                }}
              >
                {testResult.ok ? (
                  <CheckCircle2 size={15} className="shrink-0 mt-0.5" style={{ color: 'var(--nv-green)' }} />
                ) : (
                  <XCircle size={15} className="shrink-0 mt-0.5" style={{ color: 'var(--nv-red)' }} />
                )}
                <div className="flex-1 break-words space-y-2">
                  <div>
                    {testResult.ok
                      ? `连接成功！(${testResult.serverVersion}, ${testResult.latencyMs}ms)`
                      : `连接失败: ${testResult.error}`}
                  </div>
                  {isPublicKeyRetrievalError && (
                    <div className="flex items-center gap-2 flex-wrap pt-0.5">
                      <button
                        type="button"
                        data-testid="conn-fix-enable-ssl-btn"
                        disabled={testing}
                        onClick={() => {
                          setSslEnabled(true);
                          setSslRejectUnauthorized(false);
                          void handleTest({ sslEnabled: true, sslRejectUnauthorized: false });
                        }}
                        className="nv-btn !h-6 !px-2.5 text-[11px]"
                      >
                        启用 SSL（免校验证书）并重试
                      </button>
                      <button
                        type="button"
                        data-testid="conn-fix-allow-pubkey-btn"
                        disabled={testing}
                        onClick={() => {
                          setAllowPublicKeyRetrieval(true);
                          void handleTest({ allowPublicKeyRetrieval: true });
                        }}
                        className="nv-btn !h-6 !px-2.5 text-[11px]"
                      >
                        允许获取公钥并重试
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Footer */}
        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderTop: '1px solid var(--nv-border)',
          }}
          className="px-4 py-2.5 flex items-center justify-between shrink-0"
        >
          <button
            data-testid="conn-test-btn"
            disabled={testing}
            onClick={() => handleTest()}
            className="nv-btn"
          >
            {testing ? <Loader2 size={12} className="animate-spin" /> : <Plug size={12} />}
            测试连接
          </button>

          <div className="flex items-center gap-2">
            <button onClick={onClose} className="nv-btn">
              取消
            </button>
            <button
              data-testid="conn-save-btn"
              disabled={saving}
              onClick={handleSave}
              className="nv-btn nv-btn-primary"
            >
              {saving ? '保存中...' : '确定'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
