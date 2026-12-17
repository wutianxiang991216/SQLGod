import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import type * as monacoNs from 'monaco-editor';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart2,
  Bookmark,
  Check,
  ClipboardPaste,
  Clock,
  Code2,
  Copy,
  Download,
  FileCode2,
  Filter,
  Lock,
  Minimize2,
  Play,
  Plus,
  Redo2,
  Replace,
  RotateCcw,
  Scissors,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  WrapText,
  Zap,
} from 'lucide-react';
import type {
  ExplainResult,
  QueryHistoryItem,
  QueryResultSet,
  SavedQuery,
  SqlSnippetItem,
} from '../../../shared/types';
import { useAppStore, type WorkspaceTab } from '../../store/useAppStore';
import { apiFetch, saveTextFile } from '../../utils/api';
import {
  computeColumnStats,
  detectDangerousSql,
  formatRowsForCopy,
  type CopyExportFormat,
} from '../../utils/gridTools';
import {
  compressSql,
  convertSelectionToInList,
  convertSqlToCodeString,
  extractStatementAtOffset,
  stripSqlComments,
  uppercaseSqlKeywords,
} from '../../utils/sqlEditorTools';
import { setupMonacoLocal } from '../../utils/monacoSetup';
import { ContextMenu, type ContextMenuItem } from '../common/ContextMenu';

setupMonacoLocal();

export const QueryEditorView: React.FC<{ tab: WorkspaceTab }> = ({ tab }) => {
  const {
    theme,
    connections,
    databasesByConn,
    openConnection,
    loadDatabaseSummary,
    openIds,
    notify,
    setStatusMessage,
    fontSettings,
    setModal,
  } = useAppStore();

  const [connId, setConnId] = useState(
    tab.connectionId || connections[0]?.id || ''
  );
  const conn = connections.find((c) => c.id === connId);
  const dbs = databasesByConn[connId] || [];
  const [database, setDatabase] = useState(
    tab.database ||
      (conn?.engine === 'sqlite' ? 'main' : dbs[0]?.name || conn?.database || 'main')
  );

  const [sql, setSql] = useState(
    tab.initialSql ||
      `-- SQLGod SQL 查询编辑器\n-- 按 Ctrl+R 运行 SQL\nSELECT * FROM products LIMIT 50;`
  );
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<QueryResultSet[]>([]);
  const [totalDuration, setTotalDuration] = useState<number | null>(null);
  const [explainRes, setExplainRes] = useState<ExplainResult | null>(null);
  const [activeBottomTab, setActiveBottomTab] = useState<string>('messages');

  const [showDrawer, setShowDrawer] = useState<'none' | 'saved' | 'history' | 'snippets'>('none');
  const [savedQueries, setSavedQueries] = useState<SavedQuery[]>([]);
  const [history, setHistory] = useState<QueryHistoryItem[]>([]);
  const [snippets, setSnippets] = useState<SqlSnippetItem[]>([]);
  const [snippetFilter, setSnippetFilter] = useState('');
  const [snippetTitle, setSnippetTitle] = useState('');
  const [snippetCategory, setSnippetCategory] = useState('自定义');
  const [saveTitle, setSaveTitle] = useState('');
  const [showSavePrompt, setShowSavePrompt] = useState(false);

  const [pendingDangerConfirm, setPendingDangerConfirm] = useState<{
    sql: string;
    reasons: string[];
  } | null>(null);
  const [resultFilterText, setResultFilterText] = useState('');
  const [resultSort, setResultSort] = useState<{
    col: string;
    dir: 'ASC' | 'DESC';
  } | null>(null);
  const [resultStatsCol, setResultStatsCol] = useState<string>('');
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);
  const [snippetDraftSql, setSnippetDraftSql] = useState<string | null>(null);
  const [wordWrap, setWordWrap] = useState<'on' | 'off'>(() => {
    if (typeof window === 'undefined') return 'on';
    return window.localStorage.getItem('nv_query_wordwrap') === 'off' ? 'off' : 'on';
  });
  const [showMinimap, setShowMinimap] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('nv_query_minimap') === 'true';
  });

  const isReadOnly = Boolean(conn?.readOnly);

  const editorRef = useRef<monacoNs.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof monacoNs | null>(null);
  const editorContextMenuDisposableRef = useRef<monacoNs.IDisposable | null>(null);
  const snippetTitleInputRef = useRef<HTMLInputElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const [editorRatio, setEditorRatio] = useState<number>(() => {
    if (typeof window === 'undefined') return 0.46;
    const raw = Number(window.localStorage.getItem('nv_query_split') || '0.46');
    return Number.isFinite(raw) ? Math.max(0.2, Math.min(0.8, raw)) : 0.46;
  });
  const [isResizingSplit, setIsResizingSplit] = useState(false);

  const startResizeSplit = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const startY = e.clientY;
    let dragging = false;
    let latestRatio = editorRatio;
    const onMove = (me: MouseEvent) => {
      if (!dragging) {
        if (Math.abs(me.clientY - startY) <= 2) return;
        dragging = true;
        setIsResizingSplit(true);
      }
      const rect = container.getBoundingClientRect();
      if (rect.height <= 0) return;
      const next = Math.max(0.2, Math.min(0.8, (me.clientY - rect.top) / rect.height));
      latestRatio = Math.round(next * 1000) / 1000;
      setEditorRatio(latestRatio);
    };
    const onUp = () => {
      if (dragging) {
        setIsResizingSplit(false);
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('nv_query_split', String(latestRatio));
        }
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    if (connId && !openIds.includes(connId)) {
      openConnection(connId).catch(() => {});
    } else if (connId && database) {
      loadDatabaseSummary(connId, database).catch(() => {});
    }
  }, [connId, database]);

  useEffect(() => {
    editorRef.current?.updateOptions({
      fontSize: fontSettings.editorFontSize,
      fontFamily: fontSettings.editorFontFamily,
      wordWrap,
      minimap: { enabled: showMinimap },
    });
  }, [fontSettings.editorFontSize, fontSettings.editorFontFamily, wordWrap, showMinimap]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('nv_query_wordwrap', wordWrap);
    }
  }, [wordWrap]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('nv_query_minimap', String(showMinimap));
    }
  }, [showMinimap]);

  useEffect(() => {
    return () => {
      editorContextMenuDisposableRef.current?.dispose();
      editorContextMenuDisposableRef.current = null;
    };
  }, []);

  const loadDrawerData = useCallback(async () => {
    try {
      const [sq, hq, sn] = await Promise.all([
        apiFetch<{ queries: SavedQuery[] }>('/api/query/saved'),
        apiFetch<{ history: QueryHistoryItem[] }>('/api/query/history'),
        apiFetch<{ snippets: SqlSnippetItem[] }>('/api/query/snippets'),
      ]);
      setSavedQueries(sq.queries);
      setHistory(hq.history);
      setSnippets(sn.snippets);
    } catch {
      // ignore
    }
  }, []);

  const executeQueryText = useCallback(
    async (sqlText: string, bypassConfirm = false) => {
      if (!connId || !sqlText.trim()) return;
      const risk = detectDangerousSql(sqlText);
      if (isReadOnly && risk.isWrite) {
        notify(
          'error',
          '只读保护模式已拦截',
          '当前连接已开启只读保护，禁止执行写入或 DDL 语句'
        );
        return;
      }
      if (!bypassConfirm && risk.isDangerous) {
        setPendingDangerConfirm({ sql: sqlText, reasons: risk.reasons });
        return;
      }

      setRunning(true);
      try {
        const res = await apiFetch<{
          results: QueryResultSet[];
          totalDurationMs: number;
        }>('/api/query/execute', {
          method: 'POST',
          body: JSON.stringify({ connectionId: connId, database, sql: sqlText }),
        });
        setResults(res.results);
        setTotalDuration(res.totalDurationMs);
        setExplainRes(null);
        setResultFilterText('');
        setResultSort(null);
        setResultStatsCol('');
        const firstGridIdx = res.results.findIndex((r) => r.columns.length > 0);
        setActiveBottomTab(firstGridIdx >= 0 ? `result-${firstGridIdx}` : 'messages');
        setStatusMessage(
          `已执行 ${res.results.length} 条语句，耗时 ${res.totalDurationMs}ms`
        );
      } catch (err) {
        notify('error', '查询错误', err instanceof Error ? err.message : String(err));
      } finally {
        setRunning(false);
      }
    },
    [connId, database, isReadOnly, notify, setStatusMessage]
  );

  const applyEditorRangeEdit = useCallback(
    (range: monacoNs.IRange, text: string, source: string) => {
      const ed = editorRef.current;
      if (!ed) return;
      ed.pushUndoStop();
      ed.executeEdits(source, [{ range, text, forceMoveMarkers: true }]);
      ed.pushUndoStop();
      ed.focus();
      setSql(ed.getValue());
    },
    []
  );

  const getSelectionInfo = useCallback(() => {
    const ed = editorRef.current;
    const model = ed?.getModel() ?? null;
    const sel = ed?.getSelection() ?? null;
    const hasSelection = Boolean(ed && model && sel && !sel.isEmpty());
    const selectedText =
      hasSelection && model && sel ? model.getValueInRange(sel) : '';
    return { ed, model, sel, hasSelection, selectedText };
  }, []);

  const insertSnippetText = (snippetSql: string) => {
    const ed = editorRef.current;
    if (ed) {
      const sel = ed.getSelection();
      if (sel) {
        applyEditorRangeEdit(sel, snippetSql, 'snippet-insert');
        return;
      }
    }
    setSql((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${snippetSql}` : snippetSql));
  };

  const handleRunAll = useCallback(() => {
    const currentText = editorRef.current?.getValue() ?? sql;
    executeQueryText(currentText);
  }, [executeQueryText, sql]);

  const handleRunSelected = useCallback(() => {
    const { hasSelection, selectedText } = getSelectionInfo();
    if (!hasSelection || !selectedText.trim()) {
      notify('info', '未选中 SQL 语句', '请先在编辑器中拖选需要执行的 SQL');
      return;
    }
    executeQueryText(selectedText);
  }, [executeQueryText, getSelectionInfo, notify]);

  const handleRunCurrentStatement = useCallback(() => {
    const ed = editorRef.current;
    const model = ed?.getModel();
    const pos = ed?.getPosition();
    const fullText = model ? model.getValue() : sql;
    const offset = model && pos ? model.getOffsetAt(pos) : 0;
    const extracted = extractStatementAtOffset(fullText, offset);
    if (!extracted) {
      notify('info', '未检测到可执行语句', '当前光标所在位置没有有效 SQL 语句');
      return;
    }
    executeQueryText(extracted.text);
  }, [executeQueryText, notify, sql]);

  const handleRun = useCallback(() => {
    const { hasSelection, selectedText } = getSelectionInfo();
    if (hasSelection && selectedText.trim()) {
      executeQueryText(selectedText);
      return;
    }
    executeQueryText(editorRef.current?.getValue() ?? sql);
  }, [executeQueryText, getSelectionInfo, sql]);

  const handleExplain = useCallback(
    async (explicitSql?: string) => {
      const ed = editorRef.current;
      const model = ed?.getModel();
      const pos = ed?.getPosition();
      const { hasSelection, selectedText } = getSelectionInfo();
      let targetSql = explicitSql;
      if (!targetSql) {
        if (hasSelection && selectedText.trim()) {
          targetSql = selectedText;
        } else if (model && pos) {
          targetSql =
            extractStatementAtOffset(model.getValue(), model.getOffsetAt(pos))?.text ??
            model.getValue();
        } else {
          targetSql = sql;
        }
      }
      if (!connId || !targetSql?.trim()) return;
      setRunning(true);
      try {
        const res = await apiFetch<ExplainResult>('/api/query/explain', {
          method: 'POST',
          body: JSON.stringify({ connectionId: connId, database, sql: targetSql }),
        });
        setExplainRes(res);
        setActiveBottomTab('explain');
      } catch (err) {
        notify('error', '执行计划分析失败', err instanceof Error ? err.message : String(err));
      } finally {
        setRunning(false);
      }
    },
    [connId, database, getSelectionInfo, notify, sql]
  );

  const handleFormat = useCallback(
    async (scope: 'auto' | 'all' = 'auto') => {
      const { ed, model, sel, hasSelection, selectedText } = getSelectionInfo();
      const useSelection = scope === 'auto' && hasSelection && Boolean(selectedText.trim());
      const sourceText = useSelection
        ? selectedText
        : (model?.getValue() ?? sql);
      if (!sourceText.trim()) return;
      try {
        const res = await apiFetch<{ formatted: string }>('/api/query/format', {
          method: 'POST',
          body: JSON.stringify({ sql: sourceText, engine: conn?.engine }),
        });
        if (ed && model) {
          const targetRange = useSelection && sel ? sel : model.getFullModelRange();
          applyEditorRangeEdit(targetRange, res.formatted, 'format-sql');
        } else {
          setSql(res.formatted);
        }
      } catch {
        // ignore
      }
    },
    [applyEditorRangeEdit, conn?.engine, getSelectionInfo, sql]
  );

  const handleCompressSql = useCallback(() => {
    const { ed, model, sel, hasSelection, selectedText } = getSelectionInfo();
    const useSelection = hasSelection && Boolean(selectedText.trim());
    const sourceText = useSelection ? selectedText : (model?.getValue() ?? sql);
    if (!sourceText.trim()) return;
    const compressed = compressSql(sourceText);
    if (ed && model) {
      const targetRange = useSelection && sel ? sel : model.getFullModelRange();
      applyEditorRangeEdit(targetRange, compressed, 'compress-sql');
    } else {
      setSql(compressed);
    }
  }, [applyEditorRangeEdit, getSelectionInfo, sql]);

  const handleCaseTransform = useCallback(
    (mode: 'upper' | 'lower' | 'keywords') => {
      const { ed, model, sel, hasSelection, selectedText } = getSelectionInfo();
      const useSelection = hasSelection && Boolean(selectedText);
      const sourceText = useSelection ? selectedText : (model?.getValue() ?? sql);
      if (!sourceText) return;
      const next =
        mode === 'upper'
          ? sourceText.toUpperCase()
          : mode === 'lower'
            ? sourceText.toLowerCase()
            : uppercaseSqlKeywords(sourceText);
      if (ed && model) {
        const targetRange = useSelection && sel ? sel : model.getFullModelRange();
        applyEditorRangeEdit(targetRange, next, `transform-${mode}`);
      } else {
        setSql(next);
      }
    },
    [applyEditorRangeEdit, getSelectionInfo, sql]
  );

  const handleConvertToInList = useCallback(() => {
    const { sel, hasSelection, selectedText } = getSelectionInfo();
    if (!hasSelection || !sel) return;
    const converted = convertSelectionToInList(selectedText);
    if (!converted) {
      notify('info', '选中内容为空', '无法生成有效的 IN (...) 列表');
      return;
    }
    applyEditorRangeEdit(sel, converted, 'convert-in-list');
  }, [applyEditorRangeEdit, getSelectionInfo, notify]);

  const runMonacoAction = useCallback((actionId: string) => {
    const ed = editorRef.current;
    if (!ed) return;
    ed.focus();
    const action = ed.getAction(actionId);
    if (action) {
      void action.run();
    } else {
      ed.trigger('ctx-menu', actionId, null);
    }
  }, []);

  const copyToClipboard = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setStatusMessage(`已复制${label}`);
      } catch {
        notify('info', `生成${label}`, text.slice(0, 120));
      }
    },
    [notify, setStatusMessage]
  );

  const openSavePrompt = useCallback(() => {
    setShowSavePrompt(true);
  }, []);

  const handleSaveQuery = async () => {
    if (!saveTitle.trim()) return;
    await apiFetch('/api/query/saved', {
      method: 'POST',
      body: JSON.stringify({
        id: tab.savedQueryId,
        name: saveTitle.trim(),
        connectionId: connId,
        database,
        sql,
      }),
    });
    setShowSavePrompt(false);
    setSaveTitle('');
    await loadDrawerData();
    notify('success', '查询已保存');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        if (editorRef.current?.hasTextFocus()) return;
        if (e.shiftKey) {
          handleRunSelected();
        } else {
          handleRun();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleRun, handleRunSelected]);

  const activeResultIdx = activeBottomTab.startsWith('result-')
    ? Number(activeBottomTab.replace('result-', ''))
    : -1;
  const activeResult = activeResultIdx >= 0 ? results[activeResultIdx] : null;

  const processedResultRows = useMemo(() => {
    if (!activeResult) return [];
    let list = activeResult.rows;
    const rq = resultFilterText.trim().toLowerCase();
    if (rq) {
      list = list.filter((row) =>
        activeResult.columns.some((c) => {
          const v = row[c.name];
          return v !== null && v !== undefined && String(v).toLowerCase().includes(rq);
        })
      );
    }
    if (resultSort) {
      const { col, dir } = resultSort;
      list = [...list].sort((a, b) => {
        const va = a[col];
        const vb = b[col];
        if (va === vb) return 0;
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        const na = Number(va);
        const nb = Number(vb);
        let cmp = 0;
        if (Number.isFinite(na) && Number.isFinite(nb) && String(va).trim() !== '' && String(vb).trim() !== '') {
          cmp = na - nb;
        } else {
          cmp = String(va).localeCompare(String(vb), 'zh-CN');
        }
        return dir === 'ASC' ? cmp : -cmp;
      });
    }
    return list;
  }, [activeResult, resultFilterText, resultSort]);

  const activeResultStats = useMemo(() => {
    if (!activeResult || !resultStatsCol || processedResultRows.length === 0) return null;
    return computeColumnStats(processedResultRows, resultStatsCol);
  }, [activeResult, resultStatsCol, processedResultRows]);

  const handleCopyResultFormat = async (
    fmt: CopyExportFormat,
    targetRows?: Record<string, unknown>[],
    colOverride?: string
  ) => {
    if (!activeResult) return;
    const rowsToCopy = targetRows ?? processedResultRows;
    const cols = activeResult.columns.map((c) => c.name);
    const col = colOverride || resultStatsCol || cols[0];
    const text = formatRowsForCopy(fmt, {
      tableName: 'query_result',
      columns: cols,
      rows: rowsToCopy,
      activeCol: col,
    });
    try {
      await navigator.clipboard.writeText(text);
      notify('success', '已复制查询结果', `格式: ${fmt.toUpperCase()} (${rowsToCopy.length} 行)`);
    } catch {
      notify('info', '生成内容成功', text.slice(0, 120));
    }
  };

  const openEditorContextMenu = useCallback(
    (e: monacoNs.editor.IEditorMouseEvent) => {
      e.event.preventDefault();
      e.event.stopPropagation();
      const ed = editorRef.current;
      if (!ed) return;
      const model = ed.getModel();
      const pos = e.target.position;
      const curSel = ed.getSelection();
      if (pos && (!curSel || curSel.isEmpty() || !curSel.containsPosition(pos))) {
        ed.setPosition(pos);
      }
      const effectiveSel = ed.getSelection();
      const hasSelection = Boolean(model && effectiveSel && !effectiveSel.isEmpty());
      const selectedText =
        hasSelection && model && effectiveSel ? model.getValueInRange(effectiveSel) : '';
      const activePos = ed.getPosition();
      const currentLineText =
        model && activePos ? model.getLineContent(activePos.lineNumber) : '';
      const fullText = model?.getValue() ?? sql;
      const cursorOffset = model && activePos ? model.getOffsetAt(activePos) : 0;
      const currentStmt = extractStatementAtOffset(fullText, cursorOffset);
      const effectiveSource =
        hasSelection && selectedText.trim() ? selectedText : fullText;

      const be = e.event.browserEvent;
      const x = be?.clientX ?? e.event.posx ?? 0;
      const y = be?.clientY ?? e.event.posy ?? 0;

      const runGroup: ContextMenuItem[] = hasSelection
        ? [
            {
              id: 'run-selected',
              label: '运行已选择的',
              shortcut: 'Ctrl+Shift+R',
              icon: <Play size={13} />,
              disabled: running || !connId,
              onClick: () => handleRunSelected(),
            },
            {
              id: 'run-all',
              label: '运行全部',
              shortcut: 'Ctrl+R',
              icon: <Play size={13} />,
              disabled: running || !connId,
              onClick: () => handleRunAll(),
            },
          ]
        : [
            {
              id: 'run',
              label: '运行',
              shortcut: 'Ctrl+R',
              icon: <Play size={13} />,
              disabled: running || !connId,
              onClick: () => handleRun(),
            },
          ];

      const items: ContextMenuItem[] = [
        ...runGroup,
        {
          id: 'run-current',
          label: '运行当前语句',
          shortcut: 'Ctrl+Shift+Enter',
          icon: <Play size={13} />,
          disabled: running || !connId || !currentStmt,
          onClick: () => handleRunCurrentStatement(),
        },
        {
          id: 'explain',
          label: '解释 (执行计划)',
          shortcut: 'Ctrl+E',
          icon: <Zap size={13} />,
          disabled: running || !connId || !fullText.trim(),
          onClick: () => {
            void handleExplain();
          },
        },
        { id: 'd-run', divider: true },
        {
          id: 'undo',
          label: '撤销',
          shortcut: 'Ctrl+Z',
          icon: <Undo2 size={13} />,
          onClick: () => {
            ed.focus();
            ed.trigger('ctx-menu', 'undo', null);
          },
        },
        {
          id: 'redo',
          label: '重做',
          shortcut: 'Ctrl+Y',
          icon: <Redo2 size={13} />,
          onClick: () => {
            ed.focus();
            ed.trigger('ctx-menu', 'redo', null);
          },
        },
        {
          id: 'cut',
          label: '剪切',
          shortcut: 'Ctrl+X',
          icon: <Scissors size={13} />,
          disabled: !hasSelection,
          onClick: async () => {
            if (!effectiveSel || effectiveSel.isEmpty()) return;
            try {
              await navigator.clipboard.writeText(selectedText);
            } catch {
              ed.focus();
              ed.trigger('ctx-menu', 'editor.action.clipboardCutAction', null);
              return;
            }
            applyEditorRangeEdit(effectiveSel, '', 'ctx-cut');
          },
        },
        {
          id: 'copy',
          label: '复制',
          shortcut: 'Ctrl+C',
          icon: <Copy size={13} />,
          onClick: async () => {
            const textToCopy = hasSelection ? selectedText : currentLineText;
            try {
              await navigator.clipboard.writeText(textToCopy);
              setStatusMessage(hasSelection ? '已复制选中文本' : '已复制当前行');
            } catch {
              ed.focus();
              ed.trigger('ctx-menu', 'editor.action.clipboardCopyAction', null);
            }
          },
        },
        {
          id: 'paste',
          label: '粘贴',
          shortcut: 'Ctrl+V',
          icon: <ClipboardPaste size={13} />,
          onClick: async () => {
            try {
              const text = await navigator.clipboard.readText();
              const targetSel = ed.getSelection();
              if (targetSel) {
                applyEditorRangeEdit(targetSel, text, 'ctx-paste');
              }
            } catch {
              notify('info', '浏览器剪贴板受限', '请使用 Ctrl+V 粘贴');
            }
          },
        },
        {
          id: 'select-all',
          label: '全选',
          shortcut: 'Ctrl+A',
          onClick: () => {
            if (model) {
              ed.setSelection(model.getFullModelRange());
              ed.focus();
            }
          },
        },
        { id: 'd-edit', divider: true },
        {
          id: 'format-sql',
          label: '美化 SQL',
          shortcut: 'Ctrl+Shift+F',
          icon: <Sparkles size={13} />,
          onClick: () => {
            void handleFormat('auto');
          },
        },
        {
          id: 'compress-sql',
          label: '压缩 SQL',
          icon: <Minimize2 size={13} />,
          onClick: () => handleCompressSql(),
        },
        {
          id: 'toggle-comment',
          label: '注释 / 取消注释',
          shortcut: 'Ctrl+/',
          onClick: () => runMonacoAction('editor.action.commentLine'),
        },
        {
          id: 'sql-transform',
          label: '转换为',
          icon: <Code2 size={13} />,
          children: [
            {
              id: 'to-upper',
              label: '全部大写',
              onClick: () => handleCaseTransform('upper'),
            },
            {
              id: 'to-lower',
              label: '全部小写',
              onClick: () => handleCaseTransform('lower'),
            },
            {
              id: 'to-kw-upper',
              label: '仅 SQL 关键字大写',
              onClick: () => handleCaseTransform('keywords'),
            },
            { id: 'd-tr1', divider: true },
            {
              id: 'to-in-list',
              label: '转为 IN (...) 列表',
              disabled: !hasSelection,
              onClick: () => handleConvertToInList(),
            },
            {
              id: 'copy-java',
              label: '复制为 Java 字符串',
              onClick: () => {
                void copyToClipboard(
                  convertSqlToCodeString(effectiveSource, 'java'),
                  ' Java 字符串'
                );
              },
            },
            {
              id: 'copy-js',
              label: '复制为 JS/TS 模板字符串',
              onClick: () => {
                void copyToClipboard(
                  convertSqlToCodeString(effectiveSource, 'js'),
                  ' JS/TS 模板字符串'
                );
              },
            },
            {
              id: 'copy-no-comments',
              label: '复制 SQL (移除注释)',
              onClick: () => {
                void copyToClipboard(
                  stripSqlComments(effectiveSource),
                  '无注释 SQL'
                );
              },
            },
          ],
        },
        {
          id: 'line-ops',
          label: '行与代码操作',
          icon: <SlidersHorizontal size={13} />,
          children: [
            {
              id: 'delete-selection',
              label: '删除选中内容',
              shortcut: 'Del',
              disabled: !hasSelection,
              onClick: () => {
                if (effectiveSel && !effectiveSel.isEmpty()) {
                  applyEditorRangeEdit(effectiveSel, '', 'ctx-delete');
                }
              },
            },
            {
              id: 'block-comment',
              label: '块注释 (/* ... */)',
              shortcut: 'Shift+Alt+A',
              onClick: () => runMonacoAction('editor.action.blockComment'),
            },
            { id: 'd-lo1', divider: true },
            {
              id: 'indent-line',
              label: '增加缩进',
              shortcut: 'Tab',
              onClick: () => runMonacoAction('editor.action.indentLines'),
            },
            {
              id: 'outdent-line',
              label: '减少缩进',
              shortcut: 'Shift+Tab',
              onClick: () => runMonacoAction('editor.action.outdentLines'),
            },
            {
              id: 'copy-line-down',
              label: '向下复制当前行',
              shortcut: 'Shift+Alt+↓',
              onClick: () => runMonacoAction('editor.action.copyLinesDownAction'),
            },
            {
              id: 'delete-line',
              label: '删除当前行',
              shortcut: 'Ctrl+Shift+K',
              onClick: () => runMonacoAction('editor.action.deleteLines'),
            },
            {
              id: 'change-all',
              label: '更改所有匹配项',
              shortcut: 'Ctrl+F2',
              onClick: () => runMonacoAction('editor.action.changeAll'),
            },
            { id: 'd-lo2', divider: true },
            {
              id: 'fold-all',
              label: '折叠全部',
              onClick: () => runMonacoAction('editor.foldAll'),
            },
            {
              id: 'unfold-all',
              label: '展开全部',
              onClick: () => runMonacoAction('editor.unfoldAll'),
            },
          ],
        },
        {
          id: 'find-ops',
          label: '查找与替换',
          icon: <Search size={13} />,
          children: [
            {
              id: 'find',
              label: '查找',
              shortcut: 'Ctrl+F',
              icon: <Search size={12} />,
              onClick: () => runMonacoAction('actions.find'),
            },
            {
              id: 'replace',
              label: '替换',
              shortcut: 'Ctrl+H',
              icon: <Replace size={12} />,
              onClick: () => runMonacoAction('editor.action.startFindReplaceAction'),
            },
            {
              id: 'trigger-suggest',
              label: '触发代码提示',
              shortcut: 'Ctrl+Space',
              icon: <Sparkles size={12} />,
              onClick: () => runMonacoAction('editor.action.triggerSuggest'),
            },
          ],
        },
        { id: 'd-sql', divider: true },
        {
          id: 'create-snippet',
          label: '创建代码片段...',
          icon: <Plus size={13} />,
          onClick: () => {
            const captured = (hasSelection && selectedText.trim() ? selectedText : fullText).trim();
            setSnippetDraftSql(captured || null);
            setShowDrawer('snippets');
            void loadDrawerData();
            setTimeout(() => snippetTitleInputRef.current?.focus(), 40);
          },
        },
        {
          id: 'save-export',
          label: '保存与导出',
          icon: <Bookmark size={13} />,
          children: [
            {
              id: 'save-query',
              label: '保存查询',
              shortcut: 'Ctrl+S',
              icon: <Bookmark size={12} />,
              onClick: () => setShowSavePrompt(true),
            },
            {
              id: 'export-sql-file',
              label: '导出为 .sql 文件...',
              icon: <Download size={12} />,
              onClick: () => {
                saveTextFile(`${database || 'query'}.sql`, fullText);
              },
            },
            { id: 'd-se1', divider: true },
            {
              id: 'clear-editor',
              label: '清空编辑器',
              danger: true,
              icon: <Trash2 size={12} />,
              onClick: () => {
                if (model) {
                  applyEditorRangeEdit(model.getFullModelRange(), '', 'ctx-clear');
                } else {
                  setSql('');
                }
              },
            },
          ],
        },
        {
          id: 'editor-options',
          label: '编辑器选项',
          icon: <Settings size={13} />,
          children: [
            {
              id: 'toggle-wordwrap',
              label: '自动换行',
              checked: wordWrap === 'on',
              onClick: () => setWordWrap((prev) => (prev === 'on' ? 'off' : 'on')),
            },
            {
              id: 'toggle-minimap',
              label: '显示代码缩略图 (Minimap)',
              checked: showMinimap,
              onClick: () => setShowMinimap((prev) => !prev),
            },
            { id: 'd-eo1', divider: true },
            {
              id: 'open-preferences',
              label: '字体与编辑器设置...',
              icon: <Settings size={12} />,
              onClick: () => setModal({ type: 'preferences' }),
            },
          ],
        },
      ];

      setCtxMenu({ x, y, items });
    },
    [
      applyEditorRangeEdit,
      connId,
      copyToClipboard,
      database,
      handleCaseTransform,
      handleCompressSql,
      handleConvertToInList,
      handleExplain,
      handleFormat,
      handleRun,
      handleRunAll,
      handleRunCurrentStatement,
      handleRunSelected,
      loadDrawerData,
      notify,
      runMonacoAction,
      running,
      setModal,
      setStatusMessage,
      showMinimap,
      sql,
      wordWrap,
    ]
  );

  const openEditorContextMenuRef = useRef(openEditorContextMenu);
  openEditorContextMenuRef.current = openEditorContextMenu;
  const handleRunRef = useRef(handleRun);
  handleRunRef.current = handleRun;
  const handleRunSelectedRef = useRef(handleRunSelected);
  handleRunSelectedRef.current = handleRunSelected;
  const handleRunCurrentRef = useRef(handleRunCurrentStatement);
  handleRunCurrentRef.current = handleRunCurrentStatement;
  const handleExplainRef = useRef(handleExplain);
  handleExplainRef.current = handleExplain;
  const handleFormatRef = useRef(handleFormat);
  handleFormatRef.current = handleFormat;
  const openSavePromptRef = useRef(openSavePrompt);
  openSavePromptRef.current = openSavePrompt;

  const openResultCellMenu = (
    e: React.MouseEvent,
    row: Record<string, unknown>,
    colName: string,
    val: unknown
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setResultStatsCol(colName);
    const cellCopyText =
      val === null
        ? 'NULL'
        : typeof val === 'object'
          ? JSON.stringify(val)
          : String(val ?? '');
    const filterVal =
      val === null || val === undefined
        ? ''
        : typeof val === 'object'
          ? JSON.stringify(val)
          : String(val);

    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'grid-copy-cell',
          label: '复制单元格值',
          shortcut: 'Ctrl+C',
          icon: <Copy size={13} />,
          onClick: () => {
            void copyToClipboard(cellCopyText, '单元格值');
          },
        },
        {
          id: 'grid-copy-as',
          label: '复制为',
          icon: <Code2 size={13} />,
          children: [
            {
              id: 'grid-copy-tsv',
              label: '制表符分隔 (含表头)',
              onClick: () => handleCopyResultFormat('tsv', [row], colName),
            },
            {
              id: 'grid-copy-tsv-no-header',
              label: '制表符分隔 (仅数据)',
              onClick: () => handleCopyResultFormat('tsv_no_header', [row], colName),
            },
            {
              id: 'grid-copy-insert',
              label: 'INSERT 语句',
              onClick: () => handleCopyResultFormat('insert_sql', [row], colName),
            },
            {
              id: 'grid-copy-update',
              label: 'UPDATE 语句',
              onClick: () => handleCopyResultFormat('update_sql', [row], colName),
            },
            {
              id: 'grid-copy-json',
              label: 'JSON',
              onClick: () => handleCopyResultFormat('json', [row], colName),
            },
            {
              id: 'grid-copy-md',
              label: 'Markdown 表格',
              onClick: () => handleCopyResultFormat('markdown', [row], colName),
            },
            {
              id: 'grid-copy-csv',
              label: 'CSV',
              onClick: () => handleCopyResultFormat('csv', [row], colName),
            },
            { id: 'd-gca', divider: true },
            {
              id: 'grid-copy-in',
              label: '本列复制为 IN (...)',
              onClick: () => handleCopyResultFormat('in_list', processedResultRows, colName),
            },
          ],
        },
        { id: 'd-gr1', divider: true },
        {
          id: 'grid-sort-asc',
          label: '按此列升序排序',
          icon: <ArrowUp size={13} />,
          onClick: () => setResultSort({ col: colName, dir: 'ASC' }),
        },
        {
          id: 'grid-sort-desc',
          label: '按此列降序排序',
          icon: <ArrowDown size={13} />,
          onClick: () => setResultSort({ col: colName, dir: 'DESC' }),
        },
        {
          id: 'grid-filter-val',
          label: '筛选包含此值',
          icon: <Filter size={13} />,
          disabled: val === null || val === undefined || filterVal === '',
          onClick: () => setResultFilterText(filterVal),
        },
        {
          id: 'grid-clear-filter-sort',
          label: '清除筛选与排序',
          icon: <RotateCcw size={13} />,
          disabled: !resultFilterText.trim() && !resultSort,
          onClick: () => {
            setResultFilterText('');
            setResultSort(null);
          },
        },
        {
          id: 'grid-col-stats',
          label: '统计此列',
          icon: <BarChart2 size={13} />,
          onClick: () => setResultStatsCol(colName),
        },
        { id: 'd-gr2', divider: true },
        {
          id: 'grid-export-csv',
          label: '导出当前结果为 CSV...',
          icon: <Download size={13} />,
          onClick: () => {
            if (!activeResult) return;
            const csv = formatRowsForCopy('csv', {
              tableName: 'query_result',
              columns: activeResult.columns.map((c) => c.name),
              rows: processedResultRows,
            });
            saveTextFile('query_result.csv', csv);
          },
        },
      ],
    });
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Query Editor Toolbar */}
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
            onChange={(e) => {
              const nextId = e.target.value;
              setConnId(nextId);
              const nextConn = connections.find((c) => c.id === nextId);
              setDatabase(nextConn?.engine === 'sqlite' ? 'main' : nextConn?.database || 'main');
            }}
            className="nv-select max-w-[180px]"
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
            className="nv-select max-w-[140px]"
          >
            {(dbs.length > 0 ? dbs : [{ name: database || 'main' }]).map((d) => (
              <option key={d.name} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>

          <button
            data-testid="query-run-btn"
            disabled={running || !connId}
            onClick={handleRun}
            className="nv-btn nv-btn-primary"
          >
            <Play size={12} />
            {running ? '运行中...' : '运行 (Ctrl+R)'}
          </button>

          <button
            data-testid="query-explain-btn"
            disabled={running || !connId}
            onClick={() => {
              void handleExplain();
            }}
            className="nv-btn"
          >
            <Zap size={12} />
            执行计划
          </button>

          <button
            onClick={() => {
              void handleFormat('auto');
            }}
            className="nv-btn"
          >
            <Sparkles size={12} />
            美化 SQL
          </button>

          {showSavePrompt ? (
            <div className="flex items-center gap-1">
              <input
                value={saveTitle}
                onChange={(e) => setSaveTitle(e.target.value)}
                placeholder="查询名称..."
                className="nv-input w-36"
              />
              <button onClick={handleSaveQuery} className="nv-btn nv-btn-primary">
                <Check size={12} />
              </button>
            </div>
          ) : (
            <button onClick={() => setShowSavePrompt(true)} className="nv-btn">
              <Bookmark size={12} />
              保存
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isReadOnly && (
            <span
              data-testid="query-readonly-badge"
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
            data-testid="query-snippets-btn"
            onClick={() => {
              const next = showDrawer === 'snippets' ? 'none' : 'snippets';
              setShowDrawer(next);
              if (next !== 'none') loadDrawerData();
            }}
            className="nv-btn"
            style={{
              background: showDrawer === 'snippets' ? 'var(--nv-accent-soft)' : undefined,
            }}
          >
            <Code2 size={12} />
            代码片段
          </button>

          <button
            onClick={() => {
              const next = showDrawer === 'saved' ? 'none' : 'saved';
              setShowDrawer(next);
              if (next !== 'none') loadDrawerData();
            }}
            className="nv-btn"
            style={{
              background: showDrawer === 'saved' ? 'var(--nv-accent-soft)' : undefined,
            }}
          >
            <FileCode2 size={12} />
            已保存
          </button>

          <button
            onClick={() => {
              const next = showDrawer === 'history' ? 'none' : 'history';
              setShowDrawer(next);
              if (next !== 'none') loadDrawerData();
            }}
            className="nv-btn"
            style={{
              background: showDrawer === 'history' ? 'var(--nv-accent-soft)' : undefined,
            }}
          >
            <Clock size={12} />
            历史记录
          </button>
        </div>
      </div>

      {/* Main Split: Monaco + Optional Right Drawer */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {isResizingSplit && <div className="fixed inset-0 z-50 cursor-row-resize select-none" />}
        <div ref={splitContainerRef} className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* SQL Editor */}
          <div
            style={{ height: `${Math.round(editorRatio * 1000) / 10}%` }}
            className={`min-h-[120px] shrink-0 relative ${isResizingSplit ? 'pointer-events-none' : ''}`}
            onContextMenu={(e) => {
              e.preventDefault();
            }}
          >
            <Editor
              height="100%"
              language="sql"
              theme={theme === 'dark' ? 'navicat-dark' : 'navicat-light'}
              value={sql}
              onChange={(val) => setSql(val ?? '')}
              onMount={(editor, monaco) => {
                editorRef.current = editor;
                monacoRef.current = monaco;
                editorContextMenuDisposableRef.current?.dispose();
                editorContextMenuDisposableRef.current = editor.onContextMenu((e) => {
                  openEditorContextMenuRef.current(e);
                });
                editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyR, () => {
                  handleRunRef.current();
                });
                editor.addCommand(
                  monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyR,
                  () => {
                    handleRunSelectedRef.current();
                  }
                );
                editor.addCommand(
                  monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter,
                  () => {
                    handleRunCurrentRef.current();
                  }
                );
                editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyE, () => {
                  void handleExplainRef.current();
                });
                editor.addCommand(
                  monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyF,
                  () => {
                    void handleFormatRef.current('auto');
                  }
                );
                editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
                  openSavePromptRef.current();
                });
              }}
              options={{
                contextmenu: false,
                minimap: { enabled: showMinimap },
                fontSize: fontSettings.editorFontSize,
                fontFamily: fontSettings.editorFontFamily,
                lineNumbers: 'on',
                automaticLayout: true,
                scrollBeyondLastLine: false,
                tabSize: 2,
                wordWrap,
              }}
            />
          </div>

          {/* Vertical Split Resizer */}
          <div
            data-testid="query-vertical-resizer"
            onMouseDown={startResizeSplit}
            onDoubleClick={() => {
              setEditorRatio(0.46);
              if (typeof window !== 'undefined') {
                window.localStorage.setItem('nv_query_split', '0.46');
              }
            }}
            title="拖动调整 SQL 编辑器与结果区高度，双击重置"
            className="h-1.5 shrink-0 cursor-row-resize hover:bg-[var(--nv-accent)] transition-colors"
            style={{
              background: isResizingSplit ? 'var(--nv-accent)' : 'var(--nv-bg-chrome)',
              borderTop: '1px solid var(--nv-border)',
            }}
          />

          {/* Results Pane */}
          <div
            style={{ borderTop: '1px solid var(--nv-border)' }}
            className="flex-1 flex flex-col min-h-[160px] overflow-hidden"
          >
            <div
              style={{
                background: 'var(--nv-bg-chrome)',
                borderBottom: '1px solid var(--nv-border)',
              }}
              className="h-7 px-2 flex items-center justify-between gap-2 shrink-0"
            >
              <div className="flex items-center gap-1 overflow-x-auto">
                <button
                  onClick={() => setActiveBottomTab('messages')}
                  className="px-2.5 h-6 rounded text-[11.5px] cursor-pointer"
                  style={{
                    background:
                      activeBottomTab === 'messages'
                        ? 'var(--nv-bg-surface)'
                        : 'transparent',
                    fontWeight: activeBottomTab === 'messages' ? 600 : 400,
                  }}
                >
                  消息
                </button>

                {results.map((r, idx) => (
                  <button
                    key={idx}
                    data-testid={`query-result-tab-${idx}`}
                    onClick={() => setActiveBottomTab(`result-${idx}`)}
                    className="px-2.5 h-6 rounded text-[11.5px] cursor-pointer shrink-0"
                    style={{
                      background:
                        activeBottomTab === `result-${idx}`
                          ? 'var(--nv-bg-surface)'
                          : 'transparent',
                      color: r.error ? 'var(--nv-red)' : 'var(--nv-text)',
                      fontWeight: activeBottomTab === `result-${idx}` ? 600 : 400,
                    }}
                  >
                    结果 {idx + 1} ({r.rows.length})
                  </button>
                ))}

                {explainRes && (
                  <button
                    onClick={() => setActiveBottomTab('explain')}
                    className="px-2.5 h-6 rounded text-[11.5px] cursor-pointer shrink-0"
                    style={{
                      background:
                        activeBottomTab === 'explain'
                          ? 'var(--nv-bg-surface)'
                          : 'transparent',
                      color: 'var(--nv-accent)',
                      fontWeight: activeBottomTab === 'explain' ? 600 : 400,
                    }}
                  >
                    执行计划
                  </button>
                )}
              </div>

              {activeResult && activeResult.rows.length > 0 && (
                <div className="flex items-center gap-1 shrink-0">
                  <div className="relative">
                    <Search
                      size={11}
                      className="absolute left-1.5 top-1.5 pointer-events-none"
                      style={{ color: 'var(--nv-text-muted)' }}
                    />
                    <input
                      data-testid="query-result-filter-input"
                      value={resultFilterText}
                      onChange={(e) => setResultFilterText(e.target.value)}
                      placeholder="结果内筛选..."
                      className="nv-input !h-5 !pl-5 pr-1.5 w-32 text-[11px]"
                    />
                  </div>
                  <button
                    onClick={() => handleCopyResultFormat('markdown')}
                    className="nv-btn !h-5 !px-1.5 text-[10.5px]"
                    title="复制结果为 Markdown 表格"
                  >
                    <Copy size={10} /> MD
                  </button>
                  <button
                    onClick={() => handleCopyResultFormat('json')}
                    className="nv-btn !h-5 !px-1.5 text-[10.5px]"
                    title="复制结果为 JSON"
                  >
                    JSON
                  </button>
                  <button
                    onClick={() => handleCopyResultFormat('insert_sql')}
                    className="nv-btn !h-5 !px-1.5 text-[10.5px]"
                    title="复制结果为 INSERT SQL"
                  >
                    INSERT
                  </button>
                  <button
                    onClick={() => {
                      const csv = formatRowsForCopy('csv', {
                        tableName: 'query_result',
                        columns: activeResult.columns.map((c) => c.name),
                        rows: processedResultRows,
                      });
                      saveTextFile('query_result.csv', csv);
                    }}
                    className="nv-btn !h-5 !px-1.5 text-[10.5px]"
                  >
                    <Download size={10} />
                    CSV
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-auto" style={{ background: 'var(--nv-bg-surface)' }}>
              {activeBottomTab === 'messages' && (
                <div className="p-3 space-y-2 text-[12px] nv-mono nv-selectable">
                  {results.length === 0 && (
                    <div style={{ color: 'var(--nv-text-muted)' }}>
                      就绪。请在上方输入 SQL 后点击「运行 (Ctrl+R)」。
                    </div>
                  )}
                  {results.map((r, i) => (
                    <div
                      key={i}
                      className="p-2 rounded"
                      style={{
                        background: 'var(--nv-bg-panel)',
                        border: `1px solid ${r.error ? 'var(--nv-red)' : 'var(--nv-border-light)'}`,
                      }}
                    >
                      <div className="text-[11px] opacity-75 truncate">&gt; {r.sql}</div>
                      {r.error ? (
                        <div className="mt-1 font-semibold" style={{ color: 'var(--nv-red)' }}>
                          [错误] {r.error}
                        </div>
                      ) : (
                        <div className="mt-1" style={{ color: 'var(--nv-green)' }}>
                          [成功] {r.message} • 耗时: {r.durationMs}ms
                        </div>
                      )}
                    </div>
                  ))}
                  {totalDuration !== null && (
                    <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
                      总执行耗时: {totalDuration}ms
                    </div>
                  )}
                </div>
              )}

              {activeResult && (
                <div className="min-w-max">
                  {activeResult.error ? (
                    <div className="p-3 nv-mono text-[12px]" style={{ color: 'var(--nv-red)' }}>
                      {activeResult.error}
                    </div>
                  ) : (
                    <div>
                      {activeResultStats && (
                        <div
                          className="px-2.5 py-1 text-[10.5px] nv-mono border-b flex items-center gap-3"
                          style={{
                            background: 'var(--nv-bg-panel)',
                            borderColor: 'var(--nv-border-light)',
                            color: 'var(--nv-text-secondary)',
                          }}
                        >
                          <span>
                            列 <strong>{resultStatsCol}</strong>: 非空 {activeResultStats.nonNull} · 去重 {activeResultStats.distinct}
                            {activeResultStats.numericCount > 0 &&
                              ` · 和 ${activeResultStats.sum} · 均 ${activeResultStats.avg} · [${activeResultStats.min} ~ ${activeResultStats.max}]`}
                          </span>
                          <button
                            onClick={() => handleCopyResultFormat('in_list')}
                            className="underline cursor-pointer"
                            style={{ color: 'var(--nv-accent)' }}
                          >
                            复制为 IN (...)
                          </button>
                        </div>
                      )}
                      <table className="w-full border-collapse text-[12px]">
                        <thead
                          style={{
                            background: 'var(--nv-bg-grid-header)',
                            borderBottom: '1px solid var(--nv-border)',
                          }}
                          className="sticky top-0 z-10 text-left"
                        >
                          <tr>
                            <th className="px-2 py-1 w-10 text-center text-[10.5px]">#</th>
                            {activeResult.columns.map((c) => {
                              const isSorted = resultSort?.col === c.name;
                              return (
                                <th
                                  key={c.name}
                                  onClick={() => {
                                    setResultStatsCol(c.name);
                                    setResultSort((prev) =>
                                      !prev || prev.col !== c.name
                                        ? { col: c.name, dir: 'ASC' }
                                        : prev.dir === 'ASC'
                                          ? { col: c.name, dir: 'DESC' }
                                          : null
                                    );
                                  }}
                                  style={{ borderLeft: '1px solid var(--nv-border)' }}
                                  className="px-2.5 py-1 font-semibold whitespace-nowrap cursor-pointer hover:bg-[var(--nv-bg-toolbar-hover)] select-none"
                                  title="点击排序并统计该列"
                                >
                                  <span className="inline-flex items-center gap-1">
                                    <span>{c.name}</span>
                                    {isSorted &&
                                      (resultSort?.dir === 'ASC' ? (
                                        <ArrowUp size={10} style={{ color: 'var(--nv-accent)' }} />
                                      ) : (
                                        <ArrowDown size={10} style={{ color: 'var(--nv-accent)' }} />
                                      ))}
                                  </span>
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody>
                          {processedResultRows.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              style={{
                                background:
                                  rIdx % 2 === 1
                                    ? 'var(--nv-bg-grid-stripe)'
                                    : 'var(--nv-bg-surface)',
                                borderBottom: '1px solid var(--nv-border-light)',
                              }}
                            >
                              <td
                                className="px-2 py-1 text-center nv-mono text-[10.5px]"
                                style={{ color: 'var(--nv-text-muted)' }}
                              >
                                {rIdx + 1}
                              </td>
                              {activeResult.columns.map((c) => {
                                const v = row[c.name];
                                return (
                                  <td
                                    key={c.name}
                                    onClick={() => setResultStatsCol(c.name)}
                                    onContextMenu={(e) => openResultCellMenu(e, row, c.name, v)}
                                    style={{ borderLeft: '1px solid var(--nv-border-light)' }}
                                    className="px-2.5 py-1 nv-grid-cell nv-selectable max-w-[340px] truncate"
                                  >
                                    {v === null ? (
                                      <span style={{ color: 'var(--nv-text-null)' }}>(Null)</span>
                                    ) : typeof v === 'object' ? (
                                      JSON.stringify(v)
                                    ) : (
                                      String(v)
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {activeBottomTab === 'explain' && explainRes && (
                <div className="p-3 space-y-2">
                  <div className="text-[11px]" style={{ color: 'var(--nv-text-secondary)' }}>
                    执行计划 ({explainRes.durationMs}ms):
                  </div>
                  <pre
                    className="p-2.5 rounded nv-mono nv-selectable text-[11.5px] whitespace-pre-wrap"
                    style={{
                      background: 'var(--nv-bg-panel)',
                      border: '1px solid var(--nv-border)',
                    }}
                  >
                    {explainRes.planText}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Saved / History Side Drawer */}
        {showDrawer !== 'none' && (
          <div
            style={{
              width: 280,
              background: 'var(--nv-bg-sidebar)',
              borderLeft: '1px solid var(--nv-border)',
            }}
            className="shrink-0 flex flex-col overflow-hidden"
          >
            <div
              style={{
                background: 'var(--nv-bg-grid-header)',
                borderBottom: '1px solid var(--nv-border)',
              }}
              className="h-7 px-2.5 flex items-center justify-between text-[11.5px] font-semibold"
            >
              <span>
                {showDrawer === 'snippets'
                  ? 'SQL 代码片段库'
                  : showDrawer === 'saved'
                    ? '已保存的查询'
                    : '查询历史'}
              </span>
              {showDrawer === 'history' && history.length > 0 && (
                <button
                  onClick={async () => {
                    await apiFetch('/api/query/history', { method: 'DELETE' });
                    setHistory([]);
                  }}
                  className="text-[10.5px] hover:underline cursor-pointer"
                  style={{ color: 'var(--nv-red)' }}
                >
                  清空
                </button>
              )}
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5 text-[11.5px]">
              {showDrawer === 'snippets' && (
                <div className="space-y-2">
                  <input
                    value={snippetFilter}
                    onChange={(e) => setSnippetFilter(e.target.value)}
                    placeholder="搜索内置 / 自定义片段..."
                    className="nv-input w-full"
                  />

                  <div
                    className="p-2 rounded border space-y-1.5"
                    style={{
                      background: 'var(--nv-bg-surface)',
                      borderColor: 'var(--nv-border-light)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10.5px] font-semibold">
                        {snippetDraftSql ? '将已捕获 SQL 存为新片段' : '将当前 SQL 存为新片段'}
                      </span>
                      {snippetDraftSql && (
                        <button
                          onClick={() => setSnippetDraftSql(null)}
                          className="text-[10px] hover:underline cursor-pointer"
                          style={{ color: 'var(--nv-accent)' }}
                        >
                          恢复使用全文
                        </button>
                      )}
                    </div>
                    {snippetDraftSql && (
                      <div
                        className="nv-mono text-[10px] px-1.5 py-1 rounded truncate"
                        style={{
                          background: 'var(--nv-bg-panel)',
                          color: 'var(--nv-text-secondary)',
                        }}
                        title={snippetDraftSql}
                      >
                        {snippetDraftSql}
                      </div>
                    )}
                    <div className="flex items-center gap-1">
                      <input
                        ref={snippetTitleInputRef}
                        value={snippetTitle}
                        onChange={(e) => setSnippetTitle(e.target.value)}
                        placeholder="片段名称..."
                        className="nv-input flex-1"
                      />
                      <input
                        value={snippetCategory}
                        onChange={(e) => setSnippetCategory(e.target.value)}
                        placeholder="分类"
                        className="nv-input w-16"
                      />
                      <button
                        onClick={async () => {
                          const targetSnippetSql = snippetDraftSql ?? sql;
                          if (!snippetTitle.trim() || !targetSnippetSql.trim()) return;
                          await apiFetch('/api/query/snippets', {
                            method: 'POST',
                            body: JSON.stringify({
                              name: snippetTitle.trim(),
                              category: snippetCategory.trim() || '自定义',
                              sql: targetSnippetSql,
                            }),
                          });
                          setSnippetTitle('');
                          setSnippetDraftSql(null);
                          await loadDrawerData();
                          notify('success', '已添加到代码片段库');
                        }}
                        className="nv-btn nv-btn-primary !px-2"
                        title="保存为片段"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  </div>

                  {snippets
                    .filter((s) => {
                      const sq = snippetFilter.trim().toLowerCase();
                      if (!sq) return true;
                      return (
                        s.name.toLowerCase().includes(sq) ||
                        s.category.toLowerCase().includes(sq) ||
                        s.sql.toLowerCase().includes(sq)
                      );
                    })
                    .map((s) => (
                      <div
                        key={s.id}
                        data-testid={`snippet-item-${s.id}`}
                        onClick={() => insertSnippetText(s.sql)}
                        style={{
                          background: 'var(--nv-bg-surface)',
                          border: '1px solid var(--nv-border-light)',
                        }}
                        className="rounded p-2 cursor-pointer hover:border-[var(--nv-accent)]"
                      >
                        <div className="flex items-center justify-between gap-1 font-semibold">
                          <span className="truncate">{s.name}</span>
                          <span className="flex items-center gap-1 shrink-0">
                            <span
                              className="text-[10px] px-1 rounded"
                              style={{
                                background: 'var(--nv-accent-soft)',
                                color: 'var(--nv-accent)',
                              }}
                            >
                              {s.category}
                            </span>
                            {!s.builtin && (
                              <button
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  await apiFetch(`/api/query/snippets/${s.id}`, {
                                    method: 'DELETE',
                                  });
                                  loadDrawerData();
                                }}
                                className="opacity-60 hover:opacity-100 hover:text-red-500 cursor-pointer"
                              >
                                <Trash2 size={11} />
                              </button>
                            )}
                          </span>
                        </div>
                        {s.description && (
                          <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--nv-text-muted)' }}>
                            {s.description}
                          </div>
                        )}
                        <div className="nv-mono text-[10px] truncate mt-1 opacity-75">
                          {s.sql}
                        </div>
                      </div>
                    ))}
                </div>
              )}

              {showDrawer === 'saved' &&
                savedQueries.map((q) => (
                  <div
                    key={q.id}
                    onClick={() => setSql(q.sql)}
                    style={{
                      background: 'var(--nv-bg-surface)',
                      border: '1px solid var(--nv-border-light)',
                    }}
                    className="rounded p-2 cursor-pointer hover:border-[var(--nv-accent)]"
                  >
                    <div className="flex items-center justify-between gap-1 font-semibold">
                      <span className="truncate">{q.name}</span>
                      <button
                        onClick={async (e) => {
                          e.stopPropagation();
                          await apiFetch(`/api/query/saved/${q.id}`, { method: 'DELETE' });
                          loadDrawerData();
                        }}
                        className="opacity-50 hover:opacity-100 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                    <div
                      className="nv-mono text-[10.5px] truncate mt-1"
                      style={{ color: 'var(--nv-text-muted)' }}
                    >
                      {q.sql}
                    </div>
                  </div>
                ))}

              {showDrawer === 'history' &&
                history.map((h) => (
                  <div
                    key={h.id}
                    onClick={() => setSql(h.sql)}
                    style={{
                      background: 'var(--nv-bg-surface)',
                      border: '1px solid var(--nv-border-light)',
                    }}
                    className="rounded p-2 cursor-pointer hover:border-[var(--nv-accent)]"
                  >
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span
                        style={{
                          color:
                            h.status === 'success' ? 'var(--nv-green)' : 'var(--nv-red)',
                        }}
                      >
                        {h.status.toUpperCase()} • {h.durationMs}ms
                      </span>
                      <span style={{ color: 'var(--nv-text-muted)' }}>
                        {new Date(h.executedAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="nv-mono text-[10.5px] truncate mt-1">{h.sql}</div>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>

      {/* High-Risk SQL Safety Intercept Modal (DataGrip / TablePlus Inspired) */}
      {pendingDangerConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div
            data-testid="dangerous-sql-modal"
            className="w-full max-w-lg rounded-md shadow-2xl overflow-hidden"
            style={{
              background: 'var(--nv-bg-surface)',
              border: '1px solid var(--nv-red)',
              color: 'var(--nv-text)',
            }}
          >
            <div
              className="px-4 py-2.5 flex items-center gap-2 font-semibold text-[13px]"
              style={{
                background: 'var(--nv-diff-delete-bg)',
                borderBottom: '1px solid var(--nv-red)',
                color: 'var(--nv-red)',
              }}
            >
              <AlertTriangle size={16} />
              <span>高危 SQL 操作安全拦截预警</span>
            </div>
            <div className="p-4 space-y-3 text-[12px]">
              <ul className="list-disc pl-5 space-y-1 font-medium" style={{ color: 'var(--nv-red)' }}>
                {pendingDangerConfirm.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
              <pre
                className="nv-mono text-[11px] p-2.5 rounded border max-h-40 overflow-auto whitespace-pre-wrap"
                style={{
                  background: 'var(--nv-bg-input)',
                  borderColor: 'var(--nv-border)',
                }}
              >
                {pendingDangerConfirm.sql}
              </pre>
            </div>
            <div
              className="px-4 py-2.5 border-t flex items-center justify-end gap-2"
              style={{ background: 'var(--nv-bg-panel)', borderColor: 'var(--nv-border)' }}
            >
              <button
                data-testid="dangerous-sql-cancel-btn"
                className="nv-btn"
                onClick={() => setPendingDangerConfirm(null)}
              >
                取消执行（推荐）
              </button>
              <button
                data-testid="dangerous-sql-confirm-btn"
                className="nv-btn"
                style={{
                  background: 'var(--nv-red)',
                  borderColor: 'var(--nv-red)',
                  color: '#fff',
                }}
                onClick={() => {
                  const s = pendingDangerConfirm.sql;
                  setPendingDangerConfirm(null);
                  executeQueryText(s, true);
                }}
              >
                确认风险并继续执行
              </button>
            </div>
          </div>
        </div>
      )}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </div>
  );
};
