import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Code2,
  Columns3,
  Copy,
  Download,
  Eye,
  FileText,
  Filter,
  Key,
  LayoutList,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type {
  FilterCondition,
  ForeignKeyInfo,
  GridColumnMeta,
  RowMutationBatch,
  RowMutationResult,
  SortRule,
  TableDataQueryResponse,
} from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch } from '../../utils/api';
import {
  computeColumnStats,
  decodeTimestampHint,
  formatRowsForCopy,
  previewMutationSql,
  type CopyExportFormat,
} from '../../utils/gridTools';
import { ContextMenu, type ContextMenuItem } from '../common/ContextMenu';
import { FilterWizard } from './FilterWizard';
import { SortWizard } from './SortWizard';

interface PendingRowInsert {
  tempId: string;
  values: Record<string, unknown>;
}

export const TableDataView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const connId = tab.connectionId!;
  const db = tab.database || 'main';
  const table = tab.tableName!;
  const schema = tab.schema;
  const structureKey = `${connId}::${db}::${table}`;

  const {
    isReadOnly,
    tableStructure,
    loadTableStructure,
    setModal,
    openTableTab,
    openTableDesignTab,
    setTabDirty,
    loadDatabaseSummary,
    notify,
    setStatusMessage,
    gridFontSize,
  } = useAppStore(
    useShallow((s) => ({
      isReadOnly: Boolean(s.connections.find((c) => c.id === connId)?.readOnly),
      tableStructure: s.structuresByKey[structureKey],
      loadTableStructure: s.loadTableStructure,
      setModal: s.setModal,
      openTableTab: s.openTableTab,
      openTableDesignTab: s.openTableDesignTab,
      setTabDirty: s.setTabDirty,
      loadDatabaseSummary: s.loadDatabaseSummary,
      notify: s.notify,
      setStatusMessage: s.setStatusMessage,
      gridFontSize: s.fontSettings.gridFontSize,
    }))
  );

  const [columns, setColumns] = useState<GridColumnMeta[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [durationMs, setDurationMs] = useState(0);
  const [executedSql, setExecutedSql] = useState('');
  const [filterSqlPreview, setFilterSqlPreview] = useState('');
  const [loading, setLoading] = useState(false);

  const [showFilter, setShowFilter] = useState(Boolean(tab.initialFilters?.length));
  const [showSort, setShowSort] = useState(false);
  const [showColumnsPopover, setShowColumnsPopover] = useState(false);
  const [showCopyPopover, setShowCopyPopover] = useState(false);
  const [showSqlPreviewModal, setShowSqlPreviewModal] = useState(false);
  const [showSqlBar, setShowSqlBar] = useState(false);
  const [formView, setFormView] = useState(false);
  const [showCellDetail, setShowCellDetail] = useState(true);
  const [detailMode, setDetailMode] = useState<'text' | 'json' | 'hex'>('json');

  const [filters, setFilters] = useState<FilterCondition[]>(tab.initialFilters || []);
  const [sorts, setSorts] = useState<SortRule[]>([]);
  const [hiddenCols, setHiddenCols] = useState<Record<string, boolean>>({});
  const [colWidths, setColWidths] = useState<Record<string, number>>({});

  const fkByCol = useMemo(() => {
    const map: Record<string, ForeignKeyInfo> = {};
    for (const fk of tableStructure?.foreignKeys || []) {
      fk.columns.forEach((c) => {
        if (!map[c]) map[c] = fk;
      });
    }
    return map;
  }, [tableStructure]);

  useEffect(() => {
    if (!tableStructure) {
      loadTableStructure(connId, db, table, schema).catch(() => {});
    }
  }, [connId, db, table, schema, tableStructure, loadTableStructure]);

  // Selection & Editing
  const [selectedRowIdx, setSelectedRowIdx] = useState<number>(0);
  const [selectedColName, setSelectedColName] = useState<string>('');
  const [editingCell, setEditingCell] = useState<{
    rowKey: string;
    col: string;
    value: string;
  } | null>(null);

  // Batched mutations
  const [pendingUpdates, setPendingUpdates] = useState<
    Record<string, Record<string, unknown>>
  >({});
  const [pendingInserts, setPendingInserts] = useState<PendingRowInsert[]>([]);
  const [pendingDeletes, setPendingDeletes] = useState<Record<string, boolean>>({});

  const [cellCtxMenu, setCellCtxMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);

  const parentRef = useRef<HTMLDivElement>(null);

  const keyColumns = useMemo(() => {
    const pks = columns.filter((c) => c.primaryKey).map((c) => c.name);
    return pks.length > 0 ? pks : columns.slice(0, 1).map((c) => c.name);
  }, [columns]);

  const getRowIdentity = useCallback(
    (row: Record<string, unknown>, idx: number): string => {
      if (typeof row.__tempId === 'string') return row.__tempId;
      if (keyColumns.length === 0) return `row:${idx}`;
      return keyColumns.map((k) => `${k}=${String(row[k])}`).join('|');
    },
    [keyColumns]
  );

  const hasDirtyChanges =
    Object.keys(pendingUpdates).length > 0 ||
    pendingInserts.length > 0 ||
    Object.keys(pendingDeletes).length > 0;

  useEffect(() => {
    setTabDirty(tab.id, hasDirtyChanges);
  }, [hasDirtyChanges, tab.id, setTabDirty]);

  const fetchData = useCallback(
    async (
      targetPage = page,
      targetPageSize = pageSize,
      overrideFilters?: FilterCondition[]
    ) => {
      setLoading(true);
      try {
        const res = await apiFetch<TableDataQueryResponse>(
          `/api/data/${connId}/${encodeURIComponent(db)}/${encodeURIComponent(table)}/query`,
          {
            method: 'POST',
            body: JSON.stringify({
              page: targetPage,
              pageSize: targetPageSize,
              filters: overrideFilters !== undefined ? overrideFilters : filters,
              sorts,
              schema,
            }),
          }
        );
        setColumns(res.columns);
        setRows(res.rows);
        setTotalCount(res.totalCount);
        setDurationMs(res.durationMs);
        setExecutedSql(res.executedSql);
        setFilterSqlPreview(res.filterSqlPreview);
        setStatusMessage(
          `${table}: 显示 ${res.rows.length} 条，共 ${res.totalCount} 条 (${res.durationMs}ms)`
        );
      } catch (err) {
        notify('error', '查询失败', err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [connId, db, table, schema, page, pageSize, filters, sorts, notify, setStatusMessage]
  );

  useEffect(() => {
    fetchData(page, pageSize);
  }, [page, pageSize, sorts]);

  useEffect(() => {
    if (tab.filterNonce && tab.initialFilters) {
      setFilters(tab.initialFilters);
      setShowFilter(true);
      setPage(1);
      fetchData(1, pageSize, tab.initialFilters);
    }
  }, [tab.filterNonce]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setPage(1);
        fetchData(1, pageSize);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fetchData, pageSize]);

  useEffect(() => {
    if (!showSqlPreviewModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowSqlPreviewModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showSqlPreviewModal]);

  const visibleColumns = useMemo(
    () => columns.filter((c) => !hiddenCols[c.name]),
    [columns, hiddenCols]
  );

  const combinedRows = useMemo<Record<string, unknown>[]>(() => {
    const existing = rows.map((r, i) => {
      const rk = getRowIdentity(r, i);
      const upd = pendingUpdates[rk];
      return upd ? { ...r, ...upd } : r;
    });
    const inserted = pendingInserts.map((ins) => ({
      ...ins.values,
      __tempId: ins.tempId,
    }));
    return [...existing, ...inserted];
  }, [rows, pendingUpdates, pendingInserts, getRowIdentity]);

  const gridRowHeight = Math.max(25, Math.round(gridFontSize * 2.15));

  const rowVirtualizer = useVirtualizer({
    count: combinedRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => gridRowHeight,
    overscan: 12,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [gridRowHeight, rowVirtualizer]);

  const handleSortColumn = (colName: string) => {
    const cur = sorts.find((s) => s.field === colName);
    if (!cur) {
      setSorts([{ field: colName, direction: 'ASC' }]);
    } else if (cur.direction === 'ASC') {
      setSorts([{ field: colName, direction: 'DESC' }]);
    } else {
      setSorts([]);
    }
    setPage(1);
  };

  const handleCommitCellEdit = (
    row: Record<string, unknown>,
    rowIdx: number,
    col: string,
    newText: string
  ) => {
    setEditingCell(null);
    const rk = getRowIdentity(row, rowIdx);
    const origRow = rows.find((r, i) => getRowIdentity(r, i) === rk);

    let parsedVal: unknown = newText;
    const colMeta = columns.find((c) => c.name === col);
    if (
      colMeta &&
      /INT|REAL|FLOAT|DOUBLE|NUMERIC|DECIMAL|NUMBER/i.test(colMeta.type) &&
      newText.trim() !== '' &&
      !Number.isNaN(Number(newText))
    ) {
      parsedVal = Number(newText);
    }

    if (typeof row.__tempId === 'string') {
      setPendingInserts((prev) =>
        prev.map((ins) =>
          ins.tempId === row.__tempId
            ? { ...ins, values: { ...ins.values, [col]: parsedVal } }
            : ins
        )
      );
      return;
    }

    if (origRow && String(origRow[col] ?? '') === String(parsedVal ?? '') && !(origRow[col] === null && newText === '')) {
      return;
    }

    setPendingUpdates((prev) => ({
      ...prev,
      [rk]: { ...(prev[rk] || {}), [col]: parsedVal },
    }));
  };

  const handleSetCellNull = (row: Record<string, unknown>, rowIdx: number, col: string) => {
    const rk = getRowIdentity(row, rowIdx);
    if (typeof row.__tempId === 'string') {
      setPendingInserts((prev) =>
        prev.map((ins) =>
          ins.tempId === row.__tempId
            ? { ...ins, values: { ...ins.values, [col]: null } }
            : ins
        )
      );
      return;
    }
    setPendingUpdates((prev) => ({
      ...prev,
      [rk]: { ...(prev[rk] || {}), [col]: null },
    }));
  };

  const handleAddBlankRow = () => {
    if (isReadOnly) {
      notify('error', '只读保护模式', '当前连接已开启只读保护，禁止新增记录');
      return;
    }
    const blank: Record<string, unknown> = {};
    for (const c of columns) {
      if (c.primaryKey && c.nullable === false && /INT/i.test(c.type)) {
        continue; // allow AUTOINCREMENT
      }
      blank[c.name] = c.nullable ? null : '';
    }
    const tempId = `__new_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setPendingInserts((prev) => [...prev, { tempId, values: blank }]);
    setSelectedRowIdx(combinedRows.length);
  };

  const handleToggleDeleteSelectedRow = () => {
    if (isReadOnly) {
      notify('error', '只读保护模式', '当前连接已开启只读保护，禁止删除记录');
      return;
    }
    const row = combinedRows[selectedRowIdx];
    if (!row) return;
    if (typeof row.__tempId === 'string') {
      setPendingInserts((prev) => prev.filter((ins) => ins.tempId !== row.__tempId));
      return;
    }
    const rk = getRowIdentity(row, selectedRowIdx);
    setPendingDeletes((prev) => ({ ...prev, [rk]: !prev[rk] }));
  };

  const handleDiscardChanges = () => {
    setPendingUpdates({});
    setPendingInserts([]);
    setPendingDeletes({});
    setEditingCell(null);
  };

  const buildMutationBatch = (): RowMutationBatch => {
    const inserts = pendingInserts.map((i) => i.values);
    const updates: RowMutationBatch['updates'] = [];
    const deletes: Record<string, unknown>[] = [];

    for (let i = 0; i < rows.length; i++) {
      const orig = rows[i];
      const rk = getRowIdentity(orig, i);
      const keyObj: Record<string, unknown> = {};
      for (const k of keyColumns) keyObj[k] = orig[k];

      if (pendingDeletes[rk]) {
        deletes.push(keyObj);
      } else if (pendingUpdates[rk]) {
        updates.push({ key: keyObj, changes: pendingUpdates[rk] });
      }
    }

    return { inserts, updates, deletes, keyColumns };
  };

  const handleApplyChanges = async () => {
    if (!hasDirtyChanges) return;
    if (isReadOnly) {
      notify('error', '只读保护模式', '当前连接已开启只读保护，禁止提交数据更改');
      return;
    }
    const batch = buildMutationBatch();

    try {
      const res = await apiFetch<RowMutationResult>(
        `/api/data/${connId}/${encodeURIComponent(db)}/${encodeURIComponent(table)}/mutate`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...batch,
            schema,
          }),
        }
      );
      setShowSqlPreviewModal(false);
      handleDiscardChanges();
      await fetchData(page, pageSize);
      await loadDatabaseSummary(connId, db);
      notify(
        'success',
        '更改已提交',
        `新增: ${res.inserted}，更新: ${res.updated}，删除: ${res.deleted}`
      );
    } catch (err) {
      notify('error', '提交失败', err instanceof Error ? err.message : String(err));
    }
  };

  const selectedRow = combinedRows[selectedRowIdx];
  const activeCol = selectedColName || visibleColumns[0]?.name || '';
  const selectedCellValue = selectedRow ? selectedRow[activeCol] : undefined;
  const colStats = useMemo(
    () => (activeCol && combinedRows.length > 0 ? computeColumnStats(combinedRows, activeCol) : null),
    [combinedRows, activeCol]
  );
  const timestampHint = useMemo(() => decodeTimestampHint(selectedCellValue), [selectedCellValue]);

  const handleAdvancedCopy = async (fmt: CopyExportFormat, targetRows = combinedRows) => {
    const colNames = visibleColumns.map((c) => c.name);
    const out = formatRowsForCopy(fmt, {
      tableName: table,
      columns: colNames,
      rows: targetRows,
      activeCol,
    });
    setShowCopyPopover(false);
    try {
      await navigator.clipboard.writeText(out);
      notify('success', '已复制到剪贴板', `格式: ${fmt.toUpperCase()} (${targetRows.length} 行)`);
    } catch {
      notify('info', '已生成复制内容', out.slice(0, 120));
    }
  };

  const pendingSqlPreviewLines = useMemo(
    () => (showSqlPreviewModal ? previewMutationSql(table, buildMutationBatch()) : []),
    [showSqlPreviewModal, table, pendingInserts, pendingUpdates, pendingDeletes, rows, keyColumns]
  );

  const formatDetailValue = (): string => {
    if (selectedCellValue === null) return 'NULL';
    if (selectedCellValue === undefined) return '';
    if (detailMode === 'hex') {
      const str =
        typeof selectedCellValue === 'object'
          ? JSON.stringify(selectedCellValue)
          : String(selectedCellValue);
      return Array.from(new TextEncoder().encode(str))
        .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
        .join(' ');
    }
    if (detailMode === 'json') {
      if (typeof selectedCellValue === 'object') {
        return JSON.stringify(selectedCellValue, null, 2);
      }
      if (typeof selectedCellValue === 'string') {
        try {
          return JSON.stringify(JSON.parse(selectedCellValue), null, 2);
        } catch {
          return selectedCellValue;
        }
      }
    }
    return typeof selectedCellValue === 'object'
      ? JSON.stringify(selectedCellValue)
      : String(selectedCellValue);
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const activeFilterCount = filters.filter((f) => f.enabled).length;

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Navicat Table Toolbar */}
      <div
        style={{
          background: 'var(--nv-bg-panel)',
          borderBottom: '1px solid var(--nv-border)',
        }}
        className="px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0 flex-wrap"
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            data-testid="grid-filter-toggle-btn"
            onClick={() => setShowFilter((v) => !v)}
            className="nv-btn"
            style={{
              background:
                showFilter || activeFilterCount > 0
                  ? 'var(--nv-accent-soft)'
                  : undefined,
              borderColor:
                showFilter || activeFilterCount > 0 ? 'var(--nv-accent)' : undefined,
            }}
          >
            <Filter size={12} />
            筛选 {activeFilterCount > 0 ? `(${activeFilterCount})` : ''}
          </button>

          <button
            onClick={() => setShowSort((v) => !v)}
            className="nv-btn"
            style={{
              background:
                showSort || sorts.length > 0 ? 'var(--nv-accent-soft)' : undefined,
            }}
          >
            <ArrowUpDown size={12} />
            排序 {sorts.length > 0 ? `(${sorts.length})` : ''}
          </button>

          <div className="relative">
            <button
              onClick={() => setShowColumnsPopover((v) => !v)}
              className="nv-btn"
            >
              <Columns3 size={12} />
              列
            </button>
            {showColumnsPopover && (
              <div
                style={{
                  background: 'var(--nv-bg-surface)',
                  border: '1px solid var(--nv-border)',
                }}
                className="nv-popover-in absolute left-0 top-full mt-1 z-40 w-52 max-h-64 overflow-y-auto rounded-[8px] p-2 shadow-lg space-y-1"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold pb-1">
                  <span>显示列</span>
                  <button
                    onClick={() => setHiddenCols({})}
                    className="text-[10.5px] cursor-pointer hover:underline"
                    style={{ color: 'var(--nv-accent)' }}
                  >
                    全部显示
                  </button>
                </div>
                {columns.map((c) => (
                  <label
                    key={c.name}
                    className="flex items-center gap-1.5 text-[11.5px] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={!hiddenCols[c.name]}
                      onChange={(e) =>
                        setHiddenCols((prev) => ({
                          ...prev,
                          [c.name]: !e.target.checked,
                        }))
                      }
                    />
                    <span className="truncate">{c.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={() => setFormView((v) => !v)}
            className="nv-btn"
            style={{
              background: formView ? 'var(--nv-accent-soft)' : undefined,
            }}
          >
            <LayoutList size={12} />
            {formView ? '网格视图' : '表单视图'}
          </button>

          <button
            onClick={() => setShowSqlBar((v) => !v)}
            className="nv-btn"
            style={{
              background: showSqlBar ? 'var(--nv-accent-soft)' : undefined,
            }}
          >
            <Code2 size={12} />
            SQL
          </button>

          <div className="h-4 mx-0.5" style={{ borderLeft: '1px solid var(--nv-border)' }} />

          <button
            onClick={() => openTableDesignTab(connId, db, table, schema)}
            className="nv-btn"
          >
            <SlidersHorizontal size={12} />
            设计表
          </button>

          <button
            onClick={() =>
              setModal({ type: 'import', connectionId: connId, database: db, tableName: table })
            }
            className="nv-btn"
          >
            <Upload size={12} />
            导入
          </button>

          <button
            onClick={() =>
              setModal({ type: 'export', connectionId: connId, database: db, tableName: table })
            }
            className="nv-btn"
          >
            <Download size={12} />
            导出
          </button>

          <div className="relative">
            <button
              data-testid="grid-advanced-copy-btn"
              onClick={() => setShowCopyPopover((v) => !v)}
              className="nv-btn"
              title="按 SQL IN / INSERT / Markdown / JSON / CSV 批量复制"
            >
              <Copy size={12} />
              复制为...
            </button>
            {showCopyPopover && (
              <div
                style={{
                  background: 'var(--nv-bg-surface)',
                  border: '1px solid var(--nv-border)',
                }}
                className="nv-popover-in absolute left-0 top-full mt-1 z-40 w-44 rounded-[8px] p-1 shadow-lg space-y-0.5 text-[11.5px]"
              >
                {(
                  [
                    ['in_list', `当前列 (${activeCol || '-'}) 为 IN (...)`],
                    ['insert_sql', 'INSERT INTO SQL 语句'],
                    ['markdown', 'Markdown 表格'],
                    ['json', 'JSON 数组'],
                    ['csv', 'CSV 文本'],
                  ] as const
                ).map(([fmt, label]) => (
                  <button
                    key={fmt}
                    data-testid={`grid-copy-fmt-${fmt}`}
                    onClick={() => handleAdvancedCopy(fmt)}
                    className="w-full text-left px-2 py-1 rounded cursor-pointer hover:bg-[var(--nv-bg-toolbar-hover)] truncate"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            data-testid="grid-codegen-btn"
            onClick={() =>
              setModal({
                type: 'code_gen',
                connectionId: connId,
                database: db,
                tableName: table,
                schema,
              })
            }
            className="nv-btn"
            title="根据当前表结构生成 TypeScript / Java / Go / Python / Prisma 实体代码"
          >
            <Sparkles size={12} />
            生成代码
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {isReadOnly && (
            <span
              data-testid="grid-readonly-banner"
              className="inline-flex items-center gap-1 px-2 h-6 rounded text-[11px] font-semibold"
              style={{
                background: 'rgba(217, 119, 6, 0.14)',
                color: 'var(--nv-amber)',
                border: '1px solid var(--nv-amber)',
              }}
            >
              <Lock size={11} /> 只读保护
            </span>
          )}
          <button
            onClick={() => setShowCellDetail((v) => !v)}
            className="nv-btn"
          >
            <FileText size={12} />
            单元格详情
          </button>
        </div>
      </div>

      {/* Filter & Sort Wizards */}
      {showFilter && (
        <FilterWizard
          columns={columns}
          conditions={filters}
          onChange={setFilters}
          onApply={() => {
            setPage(1);
            fetchData(1, pageSize);
          }}
          onClear={() => {
            setFilters([]);
            setPage(1);
            setTimeout(() => fetchData(1, pageSize), 0);
          }}
          sqlPreview={filterSqlPreview}
          connectionId={connId}
          database={db}
          tableName={table}
        />
      )}

      {showSort && (
        <SortWizard
          columns={columns}
          sorts={sorts}
          onChange={setSorts}
          onApply={() => {
            setPage(1);
            fetchData(1, pageSize);
          }}
          onClear={() => setSorts([])}
        />
      )}

      {showSqlBar && executedSql && (
        <div
          style={{
            background: 'var(--nv-bg-chrome)',
            borderBottom: '1px solid var(--nv-border)',
            color: 'var(--nv-text-secondary)',
          }}
          className="px-3 py-1 text-[11px] nv-mono nv-selectable flex items-center justify-between gap-2"
        >
          <span className="truncate">{executedSql}</span>
          <button
            onClick={() => {
              navigator.clipboard?.writeText(executedSql);
              notify('success', 'SQL 已复制');
            }}
            className="nv-btn h-5 text-[10.5px] shrink-0"
          >
            <Copy size={10} />
            复制
          </button>
        </div>
      )}

      {/* Data Grid OR Form View */}
      {formView ? (
        <div className="flex-1 overflow-auto p-4">
          {selectedRow ? (
            <div className="max-w-2xl space-y-2">
              <div className="flex items-center justify-between mb-3">
                <span className="font-semibold">
                  第 {selectedRowIdx + 1} 条 / 共 {combinedRows.length} 条
                </span>
                <div className="flex items-center gap-1">
                  <button
                    disabled={selectedRowIdx <= 0}
                    onClick={() => setSelectedRowIdx((i) => Math.max(0, i - 1))}
                    className="nv-btn"
                  >
                    <ChevronLeft size={12} /> 上一条
                  </button>
                  <button
                    disabled={selectedRowIdx >= combinedRows.length - 1}
                    onClick={() =>
                      setSelectedRowIdx((i) => Math.min(combinedRows.length - 1, i + 1))
                    }
                    className="nv-btn"
                  >
                    下一条 <ChevronRight size={12} />
                  </button>
                </div>
              </div>

              {columns.map((col) => {
                const val = selectedRow[col.name];
                return (
                  <div
                    key={col.name}
                    className="grid grid-cols-[180px_1fr] items-center gap-3"
                  >
                    <label className="text-right font-medium truncate">
                      {col.primaryKey && '🔑 '}
                      {col.name}
                      <span
                        className="ml-1 text-[10px]"
                        style={{ color: 'var(--nv-text-muted)' }}
                      >
                        {col.type}
                      </span>
                    </label>
                    <input
                      disabled={isReadOnly}
                      className="nv-input w-full nv-mono"
                      value={val === null || val === undefined ? '' : String(val)}
                      placeholder={val === null ? '<NULL>' : ''}
                      onChange={(e) =>
                        handleCommitCellEdit(
                          selectedRow,
                          selectedRowIdx,
                          col.name,
                          e.target.value
                        )
                      }
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ color: 'var(--nv-text-muted)' }}>未选中任何记录。</div>
          )}
        </div>
      ) : (
        <div
          ref={parentRef}
          data-testid="table-data-grid"
          className="flex-1 overflow-auto relative"
          style={{ background: 'var(--nv-bg-surface)' }}
        >
          <div className="min-w-max">
            {/* Sticky Header */}
            <div
              style={{
                background: 'var(--nv-bg-grid-header)',
                borderBottom: '1px solid var(--nv-border)',
              }}
              className="sticky top-0 z-20 flex items-center h-[27px] font-semibold text-[11.5px]"
            >
              <div
                style={{ borderRight: '1px solid var(--nv-border)' }}
                className="w-11 shrink-0 h-full flex items-center justify-center text-[10.5px]"
              >
                #
              </div>

              {visibleColumns.map((col) => {
                const w = colWidths[col.name] || 150;
                const sortRule = sorts.find((s) => s.field === col.name);
                return (
                  <div
                    key={col.name}
                    style={{
                      width: w,
                      borderRight: '1px solid var(--nv-border)',
                    }}
                    className="relative shrink-0 h-full px-2 flex items-center justify-between gap-1 cursor-pointer hover:bg-[var(--nv-bg-toolbar-hover)]"
                    onClick={() => handleSortColumn(col.name)}
                  >
                    <span className="flex items-center gap-1 truncate">
                      {col.primaryKey && (
                        <Key
                          size={10}
                          className="shrink-0"
                          style={{ color: 'var(--nv-amber)' }}
                        />
                      )}
                      <span className="truncate">{col.name}</span>
                    </span>

                    {sortRule && (
                      <span style={{ color: 'var(--nv-accent)' }}>
                        {sortRule.direction === 'ASC' ? (
                          <ArrowUp size={11} />
                        ) : (
                          <ArrowDown size={11} />
                        )}
                      </span>
                    )}

                    {/* Column resize handle */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        const startX = e.clientX;
                        const startW = w;
                        const onMove = (me: MouseEvent) => {
                          setColWidths((prev) => ({
                            ...prev,
                            [col.name]: Math.max(60, startW + (me.clientX - startX)),
                          }));
                        };
                        const onUp = () => {
                          window.removeEventListener('mousemove', onMove);
                          window.removeEventListener('mouseup', onUp);
                        };
                        window.addEventListener('mousemove', onMove);
                        window.addEventListener('mouseup', onUp);
                      }}
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[var(--nv-accent)]"
                    />
                  </div>
                );
              })}
            </div>

            {/* Virtualized Rows */}
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((vRow) => {
                const row = combinedRows[vRow.index];
                const rk = getRowIdentity(row, vRow.index);
                const isDeleted = Boolean(pendingDeletes[rk]);
                const isNew = typeof row.__tempId === 'string';
                const isRowSelected = selectedRowIdx === vRow.index;

                return (
                  <div
                    key={rk}
                    data-index={vRow.index}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${vRow.size}px`,
                      transform: `translateY(${vRow.start}px)`,
                      background: isDeleted
                        ? 'var(--nv-diff-delete-bg)'
                        : isNew
                          ? 'var(--nv-diff-insert-bg)'
                          : isRowSelected
                            ? 'var(--nv-bg-selected)'
                            : vRow.index % 2 === 1
                              ? 'var(--nv-bg-grid-stripe)'
                              : 'var(--nv-bg-surface)',
                      borderBottom: '1px solid var(--nv-border-light)',
                      textDecoration: isDeleted ? 'line-through' : 'none',
                    }}
                    className="flex items-center text-[12px] hover:bg-[var(--nv-bg-grid-hover)]"
                    onClick={() => setSelectedRowIdx(vRow.index)}
                  >
                    <div
                      style={{
                        borderRight: '1px solid var(--nv-border-light)',
                        color: 'var(--nv-text-muted)',
                      }}
                      className="w-11 shrink-0 h-full flex items-center justify-center text-[10.5px] nv-mono"
                    >
                      {isNew ? '+' : (page - 1) * pageSize + vRow.index + 1}
                    </div>

                    {visibleColumns.map((col) => {
                      const w = colWidths[col.name] || 150;
                      const val = row[col.name];
                      const isDirty = Boolean(
                        pendingUpdates[rk] && col.name in pendingUpdates[rk]
                      );
                      const isEditing =
                        editingCell?.rowKey === rk && editingCell?.col === col.name;
                      const isCellSelected =
                        isRowSelected && selectedColName === col.name;

                      return (
                        <div
                          key={col.name}
                          style={{
                            width: w,
                            borderRight: '1px solid var(--nv-border-light)',
                            outline: isCellSelected
                              ? '1.5px solid var(--nv-accent)'
                              : 'none',
                            outlineOffset: '-1.5px',
                          }}
                          className={`shrink-0 h-full px-2 flex items-center nv-grid-cell overflow-hidden ${
                            isDirty ? 'nv-dirty-cell' : ''
                          }`}
                          onClick={() => {
                            setSelectedRowIdx(vRow.index);
                            setSelectedColName(col.name);
                          }}
                          onDoubleClick={() => {
                            if (isReadOnly) {
                              notify('error', '只读保护模式', '已禁止编辑只读连接数据');
                              return;
                            }
                            setEditingCell({
                              rowKey: rk,
                              col: col.name,
                              value:
                                val === null || val === undefined
                                  ? ''
                                  : typeof val === 'object'
                                    ? JSON.stringify(val)
                                    : String(val),
                            });
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setSelectedRowIdx(vRow.index);
                            setSelectedColName(col.name);
                            setCellCtxMenu({
                              x: e.clientX,
                              y: e.clientY,
                              items: [
                                {
                                  id: 'copy',
                                  label: '复制值',
                                  icon: <Copy size={12} />,
                                  onClick: () =>
                                    navigator.clipboard?.writeText(
                                      val === null ? 'NULL' : String(val ?? '')
                                    ),
                                },
                                {
                                  id: 'copy-json',
                                  label: '复制整行为 JSON',
                                  onClick: () => handleAdvancedCopy('json', [row]),
                                },
                                {
                                  id: 'copy-insert',
                                  label: '复制整行为 INSERT SQL',
                                  onClick: () => handleAdvancedCopy('insert_sql', [row]),
                                },
                                {
                                  id: 'copy-md',
                                  label: '复制整行为 Markdown 表格',
                                  onClick: () => handleAdvancedCopy('markdown', [row]),
                                },
                                {
                                  id: 'copy-in',
                                  label: `复制本列为 IN (...)`,
                                  onClick: () => handleAdvancedCopy('in_list'),
                                },
                                { id: 'd1', divider: true },
                                {
                                  id: 'null',
                                  label: '设为 NULL',
                                  disabled: isReadOnly,
                                  onClick: () =>
                                    handleSetCellNull(row, vRow.index, col.name),
                                },
                                {
                                  id: 'dup-row',
                                  label: '复制此行',
                                  disabled: isReadOnly,
                                  onClick: () => {
                                    const copy = { ...row };
                                    delete copy.__tempId;
                                    if (keyColumns.length === 1 && columns.find((c) => c.name === keyColumns[0])?.autoIncrement) {
                                      delete copy[keyColumns[0]];
                                    }
                                    setPendingInserts((prev) => [
                                      ...prev,
                                      {
                                        tempId: `__dup_${Date.now()}`,
                                        values: copy,
                                      },
                                    ]);
                                  },
                                },
                                {
                                  id: 'del-row',
                                  label: isDeleted ? '撤销删除行' : '删除行',
                                  danger: true,
                                  disabled: isReadOnly,
                                  onClick: () => {
                                    setSelectedRowIdx(vRow.index);
                                    handleToggleDeleteSelectedRow();
                                  },
                                },
                              ],
                            });
                          }}
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              value={editingCell.value}
                              onChange={(e) =>
                                setEditingCell({ ...editingCell, value: e.target.value })
                              }
                              onBlur={() =>
                                handleCommitCellEdit(
                                  row,
                                  vRow.index,
                                  col.name,
                                  editingCell.value
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  handleCommitCellEdit(
                                    row,
                                    vRow.index,
                                    col.name,
                                    editingCell.value
                                  );
                                } else if (e.key === 'Escape') {
                                  setEditingCell(null);
                                }
                              }}
                              className="w-full h-[calc(100%-4px)] px-1 outline-none nv-grid-cell"
                              style={{
                                background: 'var(--nv-bg-input)',
                                color: 'var(--nv-text)',
                              }}
                            />
                          ) : (
                            <div className="w-full flex items-center justify-between gap-1 min-w-0">
                              {val === null ? (
                                <span
                                  className="italic text-[11px] truncate"
                                  style={{ color: 'var(--nv-text-null)' }}
                                >
                                  (Null)
                                </span>
                              ) : (
                                <span className="truncate">
                                  {typeof val === 'object' ? JSON.stringify(val) : String(val)}
                                </span>
                              )}
                              {fkByCol[col.name] && val !== null && val !== undefined && (
                                <button
                                  data-testid="fk-jump-btn"
                                  title={`外键跳转 → ${fkByCol[col.name].referencedTable}.${fkByCol[col.name].referencedColumns[0] || 'id'} = ${String(val)}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const fk = fkByCol[col.name];
                                    const refField = fk.referencedColumns[0] || 'id';
                                    openTableTab(
                                      connId,
                                      db,
                                      fk.referencedTable,
                                      fk.referencedSchema,
                                      [
                                        {
                                          id: `fk-${Date.now()}`,
                                          enabled: true,
                                          logic: 'AND',
                                          field: refField,
                                          operator: '=',
                                          value: String(val),
                                        },
                                      ]
                                    );
                                  }}
                                  className="shrink-0 p-0.5 rounded opacity-70 hover:opacity-100 hover:bg-[var(--nv-accent-soft)] cursor-pointer"
                                  style={{ color: 'var(--nv-accent)' }}
                                >
                                  <ArrowUpRight size={11} />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {!loading && combinedRows.length === 0 && (
              <div
                className="py-10 text-center text-[12px]"
                style={{ color: 'var(--nv-text-muted)' }}
              >
                没有匹配的记录。
              </div>
            )}
          </div>
        </div>
      )}

      {/* Collapsible Cell Detail Viewer */}
      {showCellDetail && selectedRow && (
        <div
          style={{
            background: 'var(--nv-bg-panel)',
            borderTop: '1px solid var(--nv-border)',
          }}
          className="h-28 shrink-0 flex flex-col"
        >
          <div
            style={{ borderBottom: '1px solid var(--nv-border-light)' }}
            className="h-6 px-2.5 flex items-center justify-between text-[11px] gap-2"
          >
            <div className="flex items-center gap-2 min-w-0 truncate">
              <span className="font-medium">
                字段: <span className="nv-mono">{activeCol || '(无)'}</span>
              </span>
              {timestampHint && (
                <span
                  data-testid="cell-timestamp-hint"
                  className="px-1.5 py-0.2 rounded text-[10px] nv-mono"
                  style={{
                    background: 'var(--nv-accent-soft)',
                    color: 'var(--nv-accent)',
                  }}
                >
                  时间解析: {timestampHint}
                </span>
              )}
              {selectedCellValue !== null && selectedCellValue !== undefined && (
                <span className="text-[10px]" style={{ color: 'var(--nv-text-muted)' }}>
                  {String(selectedCellValue).length} 字符
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {detailMode === 'json' &&
                typeof selectedCellValue === 'string' &&
                !isReadOnly && (
                  <button
                    onClick={() => {
                      try {
                        const pretty = JSON.stringify(JSON.parse(selectedCellValue), null, 2);
                        handleCommitCellEdit(selectedRow, selectedRowIdx, activeCol, pretty);
                        notify('success', 'JSON 已格式化写回待提交列表');
                      } catch {
                        notify('info', '当前内容不是合法 JSON 字符串');
                      }
                    }}
                    className="nv-btn !h-5 !px-1.5 text-[10px]"
                    title="美化 JSON 并暂存更改"
                  >
                    格式化写回
                  </button>
                )}
              {(
                [
                  ['text', '文本'],
                  ['json', 'JSON'],
                  ['hex', '十六进制'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  onClick={() => setDetailMode(m)}
                  className="px-2 py-0.5 rounded text-[10px] cursor-pointer"
                  style={{
                    background:
                      detailMode === m ? 'var(--nv-accent-soft)' : 'transparent',
                    color:
                      detailMode === m ? 'var(--nv-accent)' : 'var(--nv-text-secondary)',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <pre className="flex-1 overflow-auto p-2 m-0 text-[11.5px] nv-mono nv-selectable whitespace-pre-wrap">
            {formatDetailValue()}
          </pre>
        </div>
      )}

      {/* Navicat Bottom Record & Pagination Bar */}
      <div
        style={{
          background: 'var(--nv-bg-chrome)',
          borderTop: '1px solid var(--nv-border)',
        }}
        className="h-8 px-2.5 flex items-center justify-between gap-2 text-[11.5px] shrink-0"
      >
        {/* Left: Navicat + - ✓ ✕ Refresh & Preview SQL & Column Stats */}
        <div className="flex items-center gap-1 min-w-0">
          <button
            data-testid="grid-add-row-btn"
            title={isReadOnly ? '只读保护模式已开启' : '添加记录'}
            disabled={isReadOnly}
            onClick={handleAddBlankRow}
            className="nv-btn px-2 h-6"
          >
            <Plus size={12} />
          </button>
          <button
            data-testid="grid-delete-row-btn"
            title={isReadOnly ? '只读保护模式已开启' : '删除选中记录'}
            disabled={isReadOnly || !selectedRow}
            onClick={handleToggleDeleteSelectedRow}
            className="nv-btn px-2 h-6"
          >
            <Minus size={12} />
          </button>
          <button
            data-testid="grid-apply-changes-btn"
            title={isReadOnly ? '只读保护模式已开启' : '应用更改'}
            disabled={isReadOnly || !hasDirtyChanges}
            onClick={handleApplyChanges}
            className="nv-btn px-2 h-6"
            style={{
              color: hasDirtyChanges && !isReadOnly ? 'var(--nv-green)' : undefined,
              borderColor: hasDirtyChanges && !isReadOnly ? 'var(--nv-green)' : undefined,
            }}
          >
            <Check size={12} />
            {hasDirtyChanges ? '提交' : ''}
          </button>
          {hasDirtyChanges && (
            <button
              data-testid="grid-preview-sql-btn"
              title="预览将要提交的 SQL 变更语句 (TablePlus 风格)"
              onClick={() => setShowSqlPreviewModal(true)}
              className="nv-btn px-2 h-6 text-[11px]"
              style={{ color: 'var(--nv-accent)', borderColor: 'var(--nv-accent)' }}
            >
              <Eye size={12} /> 预览 SQL
            </button>
          )}
          <button
            title="放弃未保存的更改"
            disabled={!hasDirtyChanges}
            onClick={handleDiscardChanges}
            className="nv-btn px-2 h-6"
          >
            <RotateCcw size={12} />
          </button>
          <button
            title="刷新"
            onClick={() => fetchData(page, pageSize)}
            className="nv-btn px-2 h-6"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          </button>

          {colStats && (
            <span
              data-testid="grid-column-stats"
              className="ml-2 px-2 py-0.5 rounded text-[10.5px] nv-mono truncate max-w-[380px] hidden xl:inline-block"
              style={{
                background: 'var(--nv-bg-panel)',
                border: '1px solid var(--nv-border-light)',
                color: 'var(--nv-text-secondary)',
              }}
              title="当前页选中列即时统计摘要"
            >
              列 {activeCol}: 非空 {colStats.nonNull} · 去重 {colStats.distinct}
              {colStats.numericCount > 0 &&
                ` · 和 ${colStats.sum} · 均 ${colStats.avg} · [${colStats.min} ~ ${colStats.max}]`}
            </span>
          )}
        </div>

        {/* Right: Pagination */}
        <div className="flex items-center gap-1.5">
          <span style={{ color: 'var(--nv-text-secondary)' }}>
            共 <strong className="nv-mono">{totalCount}</strong> 条 ({durationMs}ms)
          </span>
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="nv-select h-6 text-[11px]"
          >
            <option value={50}>50 条/页</option>
            <option value={100}>100 条/页</option>
            <option value={500}>500 条/页</option>
            <option value={1000}>1000 条/页</option>
          </select>

          <button
            disabled={page <= 1}
            onClick={() => setPage(1)}
            className="nv-btn px-1.5 h-6"
          >
            <ChevronsLeft size={12} />
          </button>
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="nv-btn px-1.5 h-6"
          >
            <ChevronLeft size={12} />
          </button>
          <span className="px-1.5 nv-mono">
            {page} / {totalPages}
          </span>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="nv-btn px-1.5 h-6"
          >
            <ChevronRight size={12} />
          </button>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage(totalPages)}
            className="nv-btn px-1.5 h-6"
          >
            <ChevronsRight size={12} />
          </button>
        </div>
      </div>

      {cellCtxMenu && (
        <ContextMenu
          x={cellCtxMenu.x}
          y={cellCtxMenu.y}
          items={cellCtxMenu.items}
          onClose={() => setCellCtxMenu(null)}
        />
      )}

      {showSqlPreviewModal && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowSqlPreviewModal(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div
            data-testid="grid-sql-preview-modal"
            className="nv-sheet-in w-full max-w-2xl rounded-[12px] shadow-2xl flex flex-col max-h-[80vh] overflow-hidden"
            style={{
              background: 'var(--nv-bg-surface)',
              border: '1px solid var(--nv-border)',
              color: 'var(--nv-text)',
            }}
          >
            <div
              className="px-4 py-2.5 flex items-center justify-between border-b font-semibold text-[13px]"
              style={{ background: 'var(--nv-bg-chrome)', borderColor: 'var(--nv-border)' }}
            >
              <span>预览待提交 SQL ({pendingSqlPreviewLines.length} 条变更)</span>
              <button
                className="nv-btn !h-6 !px-2"
                onClick={() => setShowSqlPreviewModal(false)}
              >
                关闭
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4">
              <pre
                className="nv-mono nv-selectable text-[12px] p-3 rounded border whitespace-pre-wrap"
                style={{
                  background: 'var(--nv-bg-input)',
                  borderColor: 'var(--nv-border)',
                }}
              >
                {pendingSqlPreviewLines.join('\n') || '-- 暂无待提交变更'}
              </pre>
            </div>
            <div
              className="px-4 py-2.5 border-t flex items-center justify-end gap-2"
              style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
            >
              <button
                className="nv-btn"
                onClick={async () => {
                  await navigator.clipboard?.writeText(pendingSqlPreviewLines.join('\n'));
                  notify('success', 'SQL 预览已复制');
                }}
              >
                <Copy size={12} /> 复制 SQL
              </button>
              <button
                className="nv-btn nv-btn-primary"
                disabled={isReadOnly || pendingSqlPreviewLines.length === 0}
                onClick={handleApplyChanges}
              >
                <Check size={12} /> 确认并提交到数据库
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
