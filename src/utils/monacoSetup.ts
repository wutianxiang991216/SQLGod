import { loader } from '@monaco-editor/react';
import type * as monacoTypes from 'monaco-editor';
import * as monacoRaw from 'monaco-editor/editor';
import 'monaco-editor/languages/definitions/sql/register';
import 'monaco-editor/languages/definitions/mysql/register';
import 'monaco-editor/languages/definitions/pgsql/register';
import 'monaco-editor/languages/definitions/redis/register';
import 'monaco-editor/editor/browser/coreCommands';
import 'monaco-editor/editor/browser/widget/codeEditor/codeEditorWidget';
import 'monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching';
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard';
import 'monaco-editor/editor/contrib/comment/browser/comment';
import 'monaco-editor/editor/contrib/contextmenu/browser/contextmenu';
import 'monaco-editor/features/find/register';
import 'monaco-editor/editor/contrib/find/browser/findController';
import 'monaco-editor/editor/contrib/folding/browser/folding';
import 'monaco-editor/editor/contrib/indentation/browser/indentation';
import 'monaco-editor/editor/contrib/linesOperations/browser/linesOperations';
import 'monaco-editor/editor/contrib/multicursor/browser/multicursor';
import 'monaco-editor/editor/contrib/suggest/browser/suggestController';
import 'monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter';
import 'monaco-editor/editor/contrib/wordOperations/browser/wordOperations';
import '../../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.css';
import '../../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon-modifiers.css';
import editorWorker from 'monaco-editor/editor/editor.worker?worker';
import {
  getSchemaCompletionProvider,
  setSchemaCompletionProvider,
  type SchemaCompletionContext,
} from './sqlCompletionRegistry';

export { setSchemaCompletionProvider, type SchemaCompletionContext };

const monaco = monacoRaw as unknown as typeof monacoTypes;

let initialized = false;
let completionRegistered = false;

export function setupMonacoLocal(): void {
  if (initialized) return;
  initialized = true;

  const win = self as unknown as {
    MonacoEnvironment?: {
      getWorker: (_moduleId: string, _label: string) => Worker;
    };
  };

  win.MonacoEnvironment = {
    getWorker() {
      return new editorWorker();
    },
  };

  loader.config({ monaco });

  monaco.editor.defineTheme('navicat-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: '0052cc', fontStyle: 'bold' },
      { token: 'string.sql', foreground: '0b7a3e' },
      { token: 'number', foreground: 'b45309' },
      { token: 'comment', foreground: '6e7781', fontStyle: 'italic' },
      { token: 'operator', foreground: '57606a' },
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.lineHighlightBackground': '#f3f7fc',
      'editorLineNumber.foreground': '#94a3b8',
      'editorLineNumber.activeForeground': '#2b7cd3',
      'editor.selectionBackground': '#cce3fb',
    },
  });

  monaco.editor.defineTheme('navicat-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: '5aa5f7', fontStyle: 'bold' },
      { token: 'string.sql', foreground: '7ee787' },
      { token: 'number', foreground: 'f2cc60' },
      { token: 'comment', foreground: '7d8590', fontStyle: 'italic' },
      { token: 'operator', foreground: 'c9d1d9' },
    ],
    colors: {
      'editor.background': '#1b1e23',
      'editor.lineHighlightBackground': '#242933',
      'editorLineNumber.foreground': '#57606a',
      'editorLineNumber.activeForeground': '#5aa5f7',
      'editor.selectionBackground': '#20456f',
    },
  });

  registerSqlCompletions();
}

const SQL_KEYWORDS = [
  'SELECT',
  'FROM',
  'WHERE',
  'AND',
  'OR',
  'NOT',
  'IN',
  'BETWEEN',
  'LIKE',
  'IS NULL',
  'IS NOT NULL',
  'ORDER BY',
  'GROUP BY',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'JOIN',
  'LEFT JOIN',
  'RIGHT JOIN',
  'INNER JOIN',
  'ON',
  'AS',
  'DISTINCT',
  'INSERT INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE FROM',
  'CREATE TABLE',
  'ALTER TABLE',
  'DROP TABLE',
  'EXPLAIN',
  'COUNT(*)',
  'SUM(',
  'AVG(',
  'MIN(',
  'MAX(',
  'COALESCE(',
  'CASE WHEN',
  'UNION ALL',
];

function registerSqlCompletions(): void {
  if (completionRegistered) return;
  completionRegistered = true;

  monaco.languages.registerCompletionItemProvider('sql', {
    triggerCharacters: ['.', ' '],
    provideCompletionItems(
      model: monacoTypes.editor.ITextModel,
      position: monacoTypes.Position
    ) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const linePrefix = model
        .getValueInRange({
          startLineNumber: position.lineNumber,
          startColumn: 1,
          endLineNumber: position.lineNumber,
          endColumn: position.column,
        })
        .trimEnd();

      const activeContextProvider = getSchemaCompletionProvider();
      const ctx = activeContextProvider
        ? activeContextProvider()
        : { tables: [], views: [] };

      const dotMatch = linePrefix.match(/([a-zA-Z0-9_]+)\.\s*[a-zA-Z0-9_]*$/);
      if (dotMatch) {
        const prefixName = dotMatch[1].toLowerCase();
        const matchedTable = ctx.tables.find(
          (t) => t.name.toLowerCase() === prefixName
        );
        if (matchedTable) {
          return {
            suggestions: matchedTable.columns.map((c) => ({
              label: c,
              kind: monaco.languages.CompletionItemKind.Field,
              insertText: c,
              detail: `${matchedTable.name}.${c}`,
              range,
            })),
          };
        }
      }

      const suggestions: monacoTypes.languages.CompletionItem[] = [];

      for (const kw of SQL_KEYWORDS) {
        suggestions.push({
          label: kw,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: kw,
          detail: 'SQL 关键字',
          range,
        });
      }

      const seenCols = new Set<string>();
      for (const tbl of ctx.tables) {
        suggestions.push({
          label: tbl.name,
          kind: monaco.languages.CompletionItemKind.Struct,
          insertText: tbl.name,
          detail: `表 (${tbl.columns.length} 列)`,
          range,
        });
        for (const col of tbl.columns) {
          if (!seenCols.has(col)) {
            seenCols.add(col);
            suggestions.push({
              label: col,
              kind: monaco.languages.CompletionItemKind.Field,
              insertText: col,
              detail: `字段 (${tbl.name})`,
              range,
            });
          }
        }
      }

      for (const v of ctx.views) {
        suggestions.push({
          label: v,
          kind: monaco.languages.CompletionItemKind.Interface,
          insertText: v,
          detail: '视图',
          range,
        });
      }

      return { suggestions };
    },
  });
}
