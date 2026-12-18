import React, { useEffect } from 'react';
import { Copy, Database, Info, Key, Table2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  getConnectionColorLabel,
  getConnectionColorStyles,
  resolveConnectionBadgeLabel,
} from '../../../shared/connectionColors';
import { useAppStore } from '../../store/useAppStore';
import { ENGINE_META, EngineIcon } from '../common/EngineIcon';

export const InfoPane: React.FC<{ effectiveWidth?: number }> = React.memo(({ effectiveWidth }) => {
  const {
    theme,
    showInfoPane,
    infoPaneWidth,
    selection,
    connections,
    openIds,
    connectionVersions,
    summaryByConnDb,
    structuresByKey,
    loadTableStructure,
    notify,
  } = useAppStore(
    useShallow((s) => ({
      theme: s.theme,
      showInfoPane: s.showInfoPane,
      infoPaneWidth: s.infoPaneWidth,
      selection: s.selection,
      connections: s.connections,
      openIds: s.openIds,
      connectionVersions: s.connectionVersions,
      summaryByConnDb: s.summaryByConnDb,
      structuresByKey: s.structuresByKey,
      loadTableStructure: s.loadTableStructure,
      notify: s.notify,
    }))
  );

  useEffect(() => {
    if (!showInfoPane) return;
    if (
      selection?.type === 'table' &&
      selection.connectionId &&
      selection.database &&
      selection.name
    ) {
      const key = `${selection.connectionId}::${selection.database}::${selection.name}`;
      if (!structuresByKey[key]) {
        loadTableStructure(
          selection.connectionId,
          selection.database,
          selection.name,
          selection.schema
        ).catch(() => {});
      }
    }
  }, [showInfoPane, selection, structuresByKey, loadTableStructure]);

  if (!showInfoPane) return null;

  const conn = connections.find((c) => c.id === selection?.connectionId);
  const connColor = getConnectionColorStyles(conn?.color, theme);
  const badgeLabel = connColor
    ? resolveConnectionBadgeLabel(conn?.color, conn?.colorLabel)
    : null;
  const summary =
    selection?.connectionId && selection?.database
      ? summaryByConnDb[`${selection.connectionId}::${selection.database}`]
      : undefined;
  const tableInfo =
    selection?.type === 'table' && summary
      ? summary.tables.find((t) => t.name === selection.name)
      : undefined;
  const structure =
    selection?.type === 'table' && selection.database && selection.name
      ? structuresByKey[
          `${selection.connectionId}::${selection.database}::${selection.name}`
        ]
      : undefined;
  const viewInfo =
    selection?.type === 'view' && summary
      ? summary.views.find((v) => v.name === selection.name)
      : undefined;
  const trigInfo =
    selection?.type === 'trigger' && summary
      ? summary.triggers.find((t) => t.name === selection.name)
      : undefined;

  const copyDdl = (ddl: string) => {
    navigator.clipboard?.writeText(ddl);
    notify('success', 'DDL 已复制到剪贴板');
  };

  return (
    <aside
      data-testid="info-pane"
      style={{
        width: effectiveWidth ?? infoPaneWidth,
        background: 'var(--nv-bg-sidebar)',
        borderLeft: '1px solid var(--nv-border)',
      }}
      className="shrink-0 flex flex-col h-full overflow-hidden text-[12px]"
    >
      <div
        style={{
          background: 'var(--nv-bg-tab-inactive)',
          borderBottom: '1px solid var(--nv-border)',
        }}
        className="h-[38px] px-3 flex items-center gap-1.5 font-semibold shrink-0"
      >
        <Info size={13} style={{ color: 'var(--nv-accent)' }} />
        <span>检查器信息</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {!conn && (
          <div style={{ color: 'var(--nv-text-muted)' }}>
            在左侧连接树中选择连接、数据库或表以查看详细信息与 DDL。
          </div>
        )}

        {conn && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <EngineIcon engine={conn.engine} size={26} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="font-semibold truncate">{conn.name}</div>
                  {connColor && (
                    <span
                      className="px-1.5 py-0.2 rounded text-[10px] font-medium shrink-0"
                      style={{
                        background: connColor.rowBg,
                        border: `1px solid ${connColor.rowBorder}`,
                        color: connColor.rowText,
                      }}
                    >
                      {badgeLabel
                        ? `${getConnectionColorLabel(conn.color)} · ${badgeLabel}`
                        : getConnectionColorLabel(conn.color)}
                    </span>
                  )}
                </div>
                <div
                  className="text-[11px]"
                  style={{ color: 'var(--nv-text-secondary)' }}
                >
                  {ENGINE_META[conn.engine].label} •{' '}
                  {openIds.includes(conn.id) ? '已连接' : '未连接'}
                </div>
              </div>
            </div>

            <div
              className="rounded-[10px] p-2.5 space-y-1.5 text-[11px]"
              style={{
                background: 'var(--nv-bg-surface)',
                border: '1px solid var(--nv-border-light)',
                borderLeft: connColor
                  ? `4px solid ${connColor.hex}`
                  : '1px solid var(--nv-border-light)',
                boxShadow: 'var(--nv-shadow-card)',
              }}
            >
              {conn.engine === 'sqlite' ? (
                <div>
                  <span style={{ color: 'var(--nv-text-muted)' }}>文件: </span>
                  <span className="nv-mono nv-selectable break-all">
                    {conn.filePath}
                  </span>
                </div>
              ) : (
                <div>
                  <span style={{ color: 'var(--nv-text-muted)' }}>主机: </span>
                  <span className="nv-mono">
                    {conn.host}:{conn.port}
                  </span>
                </div>
              )}
              {connectionVersions[conn.id] && (
                <div>
                  <span style={{ color: 'var(--nv-text-muted)' }}>版本: </span>
                  <span>{connectionVersions[conn.id]}</span>
                </div>
              )}
              {conn.ssh?.enabled && (
                <div>
                  <span style={{ color: 'var(--nv-text-muted)' }}>SSH 隧道: </span>
                  <span>
                    {conn.ssh.username}@{conn.ssh.host}:{conn.ssh.port}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {selection?.database && summary && (
          <div
            className="rounded-[10px] p-2.5 space-y-1.5 text-[11px]"
            style={{
              background: 'var(--nv-bg-surface)',
              border: '1px solid var(--nv-border-light)',
              boxShadow: 'var(--nv-shadow-card)',
            }}
          >
            <div className="font-semibold flex items-center gap-1.5 pb-1">
              <Database size={12} style={{ color: 'var(--nv-accent)' }} />
              <span>数据库: {selection.database}</span>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <span>表: {summary.tables.length}</span>
              <span>视图: {summary.views.length}</span>
              <span>函数: {summary.functions.length}</span>
              <span>触发器: {summary.triggers.length}</span>
            </div>
          </div>
        )}

        {selection?.type === 'table' && structure && (
          <div className="space-y-2.5">
            <div
              className="rounded-[10px] p-2.5 space-y-1.5 text-[11px]"
              style={{
                background: 'var(--nv-bg-surface)',
                border: '1px solid var(--nv-border-light)',
                boxShadow: 'var(--nv-shadow-card)',
              }}
            >
              <div className="font-semibold flex items-center gap-1.5">
                <Table2 size={12} style={{ color: 'var(--nv-icon-blue)' }} />
                <span>{structure.tableName}</span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <span>行数: {tableInfo?.rowCount ?? '-'}</span>
                <span>列数: {structure.columns.length}</span>
                <span>索引: {structure.indexes.length}</span>
                <span>外键: {structure.foreignKeys.length}</span>
              </div>
            </div>

            <div>
              <div
                className="text-[11px] font-semibold mb-1"
                style={{ color: 'var(--nv-text-secondary)' }}
              >
                字段列表
              </div>
              <div
                className="rounded-[10px] divide-y text-[11px] overflow-hidden"
                style={{
                  background: 'var(--nv-bg-surface)',
                  border: '1px solid var(--nv-border-light)',
                  boxShadow: 'var(--nv-shadow-card)',
                }}
              >
                {structure.columns.map((c) => (
                  <div
                    key={c.name}
                    className="flex items-center justify-between px-2 py-1 gap-2"
                    style={{ borderColor: 'var(--nv-border-light)' }}
                  >
                    <span className="flex items-center gap-1 truncate">
                      {c.primaryKey && (
                        <Key size={10} style={{ color: 'var(--nv-amber)' }} />
                      )}
                      <span className="truncate font-medium">{c.name}</span>
                    </span>
                    <span
                      className="nv-mono text-[10.5px] shrink-0"
                      style={{ color: 'var(--nv-text-muted)' }}
                    >
                      {c.rawType || c.type}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {structure.ddl && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span
                    className="text-[11px] font-semibold"
                    style={{ color: 'var(--nv-text-secondary)' }}
                  >
                    DDL
                  </span>
                  <button
                    onClick={() => copyDdl(structure.ddl)}
                    className="flex items-center gap-1 text-[11px] cursor-pointer hover:underline"
                    style={{ color: 'var(--nv-accent)' }}
                  >
                    <Copy size={11} />
                    <span>复制</span>
                  </button>
                </div>
                <pre
                  className="nv-mono nv-selectable rounded p-2 text-[10.5px] overflow-x-auto whitespace-pre-wrap"
                  style={{
                    background: 'var(--nv-bg-surface)',
                    border: '1px solid var(--nv-border-light)',
                  }}
                >
                  {structure.ddl}
                </pre>
              </div>
            )}
          </div>
        )}

        {viewInfo && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-semibold">视图 DDL</span>
              {viewInfo.definition && (
                <button
                  onClick={() => copyDdl(viewInfo.definition || '')}
                  className="text-[11px] cursor-pointer"
                  style={{ color: 'var(--nv-accent)' }}
                >
                  复制
                </button>
              )}
            </div>
            <pre
              className="nv-mono nv-selectable rounded p-2 text-[10.5px] overflow-x-auto whitespace-pre-wrap"
              style={{
                background: 'var(--nv-bg-surface)',
                border: '1px solid var(--nv-border-light)',
              }}
            >
              {viewInfo.definition || '-- 暂无视图定义'}
            </pre>
          </div>
        )}

        {trigInfo && (
          <div>
            <div className="text-[11px] font-semibold mb-1">触发器语句</div>
            <pre
              className="nv-mono nv-selectable rounded p-2 text-[10.5px] overflow-x-auto whitespace-pre-wrap"
              style={{
                background: 'var(--nv-bg-surface)',
                border: '1px solid var(--nv-border-light)',
              }}
            >
              {trigInfo.ddl || trigInfo.statement}
            </pre>
          </div>
        )}
      </div>
    </aside>
  );
});
