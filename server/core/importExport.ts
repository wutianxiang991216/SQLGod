import type PapaType from 'papaparse';
import type * as XlsxType from 'xlsx';

let _papa: typeof PapaType | null = null;
function getPapa(): typeof PapaType {
  if (!_papa) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('papaparse');
    _papa = mod.default || mod;
  }
  return _papa!;
}

let _xlsx: typeof XlsxType | null = null;
function getXlsx(): typeof XlsxType {
  if (!_xlsx) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    _xlsx = require('xlsx');
  }
  return _xlsx!;
}
import type {
  DatabaseEngine,
  ExportFormat,
  ImportFormat,
  ImportPreviewResult,
} from '../../shared/types';
import type { DatabaseDriver } from '../drivers/types';
import { formatSqlLiteral, quoteIdent, quoteTable } from './dialect';

/**
 * Splits a multi-statement SQL script while respecting quotes, comments,
 * PostgreSQL $$ dollar-quoted strings, and BEGIN ... END compound blocks.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;
  let dollarTag: string | null = null;
  let beginEndDepth = 0;

  const len = sql.length;

  const isIdentChar = (ch: string) => /[a-zA-Z0-9_$]/.test(ch);

  while (i < len) {
    const ch = sql[i];
    const next = i + 1 < len ? sql[i + 1] : '';

    if (inLineComment) {
      current += ch;
      if (ch === '\n') inLineComment = false;
      i++;
      continue;
    }

    if (inBlockComment) {
      current += ch;
      if (ch === '*' && next === '/') {
        current += next;
        inBlockComment = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    if (dollarTag !== null) {
      if (sql.startsWith(dollarTag, i)) {
        current += dollarTag;
        i += dollarTag.length;
        dollarTag = null;
        continue;
      }
      current += ch;
      i++;
      continue;
    }

    if (inSingle) {
      current += ch;
      if (ch === '\\' && next) {
        current += next;
        i += 2;
        continue;
      }
      if (ch === "'" && next === "'") {
        current += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i++;
      continue;
    }

    if (inDouble) {
      current += ch;
      if (ch === '"' && next === '"') {
        current += next;
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i++;
      continue;
    }

    if (inBacktick) {
      current += ch;
      if (ch === '`' && next === '`') {
        current += next;
        i += 2;
        continue;
      }
      if (ch === '`') inBacktick = false;
      i++;
      continue;
    }

    // Comments
    if (ch === '-' && next === '-') {
      inLineComment = true;
      current += '--';
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      current += '/*';
      i += 2;
      continue;
    }

    // Quotes
    if (ch === "'") {
      inSingle = true;
      current += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      current += ch;
      i++;
      continue;
    }
    if (ch === '`') {
      inBacktick = true;
      current += ch;
      i++;
      continue;
    }

    // PostgreSQL $$ or $tag$
    if (ch === '$') {
      const match = sql.slice(i).match(/^\$[a-zA-Z0-9_]*\$/);
      if (match) {
        dollarTag = match[0];
        current += dollarTag;
        i += dollarTag.length;
        continue;
      }
    }

    // Track BEGIN ... END compound blocks (e.g. SQLite/MySQL CREATE TRIGGER ... BEGIN ... END;)
    if (/[a-zA-Z]/.test(ch)) {
      const prevChar = i > 0 ? sql[i - 1] : ' ';
      if (!isIdentChar(prevChar)) {
        const rest = sql.slice(i);
        const kwMatch = rest.match(/^(BEGIN|END)(?![a-zA-Z0-9_$])/i);
        if (kwMatch) {
          const kw = kwMatch[1].toUpperCase();
          if (kw === 'BEGIN') {
            // Only enter block depth if BEGIN is not a standalone transaction BEGIN;
            const afterBegin = rest.slice(5).trimStart();
            if (!afterBegin.startsWith(';') && !afterBegin.toUpperCase().startsWith('TRANSACTION')) {
              beginEndDepth++;
            }
          } else if (kw === 'END' && beginEndDepth > 0) {
            beginEndDepth--;
          }
          current += kwMatch[1];
          i += kwMatch[1].length;
          continue;
        }
      }
    }

    if (ch === ';' && beginEndDepth === 0) {
      const trimmed = current.trim();
      if (trimmed.length > 0 && !isOnlyComments(trimmed)) {
        statements.push(trimmed);
      }
      current = '';
      i++;
      continue;
    }

    current += ch;
    i++;
  }

  const tail = current.trim();
  if (tail.length > 0 && !isOnlyComments(tail)) {
    statements.push(tail);
  }
  return statements;
}

function isOnlyComments(sql: string): boolean {
  const stripped = sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--.*$/gm, '')
    .trim();
  return stripped.length === 0;
}

export function exportRows(
  format: ExportFormat,
  tableName: string,
  engine: DatabaseEngine,
  database: string,
  columns: string[],
  rows: Record<string, unknown>[],
  options?: { ddl?: string; includeHeader?: boolean }
): { buffer: Buffer; mimeType: string; extension: string } {
  if (format === 'json') {
    const cleanRows = rows.map((r) => {
      const obj: Record<string, unknown> = {};
      for (const c of columns) obj[c] = r[c] ?? null;
      return obj;
    });
    return {
      buffer: Buffer.from(JSON.stringify(cleanRows, null, 2), 'utf8'),
      mimeType: 'application/json; charset=utf-8',
      extension: 'json',
    };
  }

  if (format === 'csv') {
    const data = rows.map((r) =>
      columns.map((c) => {
        const v = r[c];
        if (v === null || v === undefined) return '';
        if (typeof v === 'object') return JSON.stringify(v);
        return v;
      })
    );
    const csv = getPapa().unparse(
      {
        fields: columns,
        data,
      },
      { header: options?.includeHeader !== false }
    );
    return {
      buffer: Buffer.from('\uFEFF' + csv, 'utf8'),
      mimeType: 'text/csv; charset=utf-8',
      extension: 'csv',
    };
  }

  if (format === 'xlsx') {
    const ordered = rows.map((r) => {
      const obj: Record<string, unknown> = {};
      for (const c of columns) {
        const v = r[c];
        obj[c] = typeof v === 'object' && v !== null ? JSON.stringify(v) : v ?? null;
      }
      return obj;
    });
    const XLSX = getXlsx();
    const ws = XLSX.utils.json_to_sheet(ordered, { header: columns });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, tableName.slice(0, 31) || 'Data');
    const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    return {
      buffer: Buffer.from(out),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      extension: 'xlsx',
    };
  }

  // SQL format
  const lines: string[] = [
    `-- SQLGod SQL Export`,
    `-- Table: ${tableName}`,
    `-- Generated: ${new Date().toISOString()}`,
    '',
  ];
  if (options?.ddl) {
    lines.push(options.ddl.trim(), '');
  }
  const qTable = quoteTable(engine, database, tableName);
  const colsSql = columns.map((c) => quoteIdent(engine, c)).join(', ');
  for (const row of rows) {
    const vals = columns.map((c) => formatSqlLiteral(engine, row[c])).join(', ');
    lines.push(`INSERT INTO ${qTable} (${colsSql}) VALUES (${vals});`);
  }
  return {
    buffer: Buffer.from(lines.join('\n'), 'utf8'),
    mimeType: 'application/sql; charset=utf-8',
    extension: 'sql',
  };
}

export function parseImportFile(
  format: ImportFormat,
  contentBase64: string,
  options?: { hasHeader?: boolean; delimiter?: string }
): { preview: ImportPreviewResult; allRows: Record<string, unknown>[] } {
  const buf = Buffer.from(contentBase64, 'base64');

  if (format === 'json') {
    const rawText = buf.toString('utf8').trim();
    const parsed = JSON.parse(rawText) as unknown;
    const arr = Array.isArray(parsed)
      ? (parsed as Record<string, unknown>[])
      : typeof parsed === 'object' && parsed !== null
        ? [parsed as Record<string, unknown>]
        : [];
    const headers = Array.from(
      new Set(arr.flatMap((row) => (row && typeof row === 'object' ? Object.keys(row) : [])))
    );
    return {
      preview: {
        headers,
        rows: arr.slice(0, 100),
        totalRows: arr.length,
      },
      allRows: arr,
    };
  }

  if (format === 'xlsx') {
    const XLSX = getXlsx();
    const wb = XLSX.read(buf, { type: 'buffer' });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) {
      return {
        preview: { headers: [], rows: [], totalRows: 0 },
        allRows: [],
      };
    }
    const ws = wb.Sheets[firstSheet];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null });
    const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
    return {
      preview: {
        headers,
        rows: rows.slice(0, 100),
        totalRows: rows.length,
      },
      allRows: rows,
    };
  }

  // CSV
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
  const hasHeader = options?.hasHeader !== false;
  const parsed = getPapa().parse<Record<string, unknown> | string[]>(text, {
    header: hasHeader,
    skipEmptyLines: true,
    delimiter: options?.delimiter || undefined,
  });

  if (hasHeader) {
    const rows = (parsed.data as Record<string, unknown>[]) || [];
    const headers = parsed.meta.fields || (rows[0] ? Object.keys(rows[0]) : []);
    return {
      preview: {
        headers,
        rows: rows.slice(0, 100),
        totalRows: rows.length,
      },
      allRows: rows,
    };
  }

  const rawRows = (parsed.data as string[][]) || [];
  const colCount = rawRows.reduce((m, r) => Math.max(m, r.length), 0);
  const headers = Array.from({ length: colCount }, (_, i) => `column_${i + 1}`);
  const rows = rawRows.map((arr) => {
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      obj[h] = arr[idx] ?? null;
    });
    return obj;
  });

  return {
    preview: {
      headers,
      rows: rows.slice(0, 100),
      totalRows: rows.length,
    },
    allRows: rows,
  };
}

export async function dumpDatabaseSql(
  driver: DatabaseDriver,
  database: string,
  options: { tables?: string[]; includeStructure: boolean; includeData: boolean }
): Promise<string> {
  const summary = await driver.getDatabaseSummary(database);
  const targetTables =
    options.tables && options.tables.length > 0
      ? summary.tables.filter((t) => options.tables!.includes(t.name))
      : summary.tables;

  const lines: string[] = [
    `-- ========================================================`,
    `-- SQLGod SQL Dump`,
    `-- Engine: ${driver.engine.toUpperCase()}`,
    `-- Database: ${database}`,
    `-- Date: ${new Date().toISOString()}`,
    `-- ========================================================`,
    '',
  ];

  if (driver.engine === 'sqlite') {
    lines.push('PRAGMA foreign_keys = OFF;', '');
  } else if (driver.engine === 'mysql' || driver.engine === 'mariadb') {
    lines.push('SET FOREIGN_KEY_CHECKS = 0;', '');
  }

  for (const tbl of targetTables) {
    const structure = await driver.getTableStructure(database, tbl.name, tbl.schema);
    lines.push(`-- ----------------------------`);
    lines.push(`-- Table structure for ${tbl.name}`);
    lines.push(`-- ----------------------------`);
    if (options.includeStructure) {
      const qTable = quoteTable(driver.engine, database, tbl.name, tbl.schema);
      lines.push(`DROP TABLE IF EXISTS ${qTable};`);
      lines.push(structure.ddl.trim(), '');
    }

    if (options.includeData) {
      lines.push(`-- ----------------------------`);
      lines.push(`-- Records of ${tbl.name}`);
      lines.push(`-- ----------------------------`);
      const data = await driver.queryTableData(
        database,
        tbl.name,
        { page: 1, pageSize: 10000 },
        tbl.schema
      );
      const colNames = structure.columns.map((c) => c.name);
      const qTable = quoteTable(driver.engine, database, tbl.name, tbl.schema);
      const colsSql = colNames.map((c) => quoteIdent(driver.engine, c)).join(', ');
      for (const row of data.rows) {
        const vals = colNames.map((c) => formatSqlLiteral(driver.engine, row[c])).join(', ');
        lines.push(`INSERT INTO ${qTable} (${colsSql}) VALUES (${vals});`);
      }
      lines.push('');
    }
  }

  if (options.includeStructure) {
    for (const view of summary.views) {
      if (view.definition) {
        lines.push(`-- View: ${view.name}`);
        lines.push(
          `DROP VIEW IF EXISTS ${quoteTable(driver.engine, database, view.name, view.schema)};`
        );
        lines.push(
          view.definition.trim().toUpperCase().startsWith('CREATE')
            ? `${view.definition.trim().replace(/;$/, '')};`
            : `CREATE VIEW ${quoteIdent(driver.engine, view.name)} AS ${view.definition.trim().replace(/;$/, '')};`,
          ''
        );
      }
    }

    for (const trig of summary.triggers) {
      const ddl = trig.ddl || trig.statement;
      if (ddl) {
        lines.push(`-- Trigger: ${trig.name}`);
        lines.push(`DROP TRIGGER IF EXISTS ${quoteIdent(driver.engine, trig.name)};`);
        lines.push(`${ddl.trim().replace(/;$/, '')};`, '');
      }
    }
  }

  if (driver.engine === 'sqlite') {
    lines.push('PRAGMA foreign_keys = ON;');
  } else if (driver.engine === 'mysql' || driver.engine === 'mariadb') {
    lines.push('SET FOREIGN_KEY_CHECKS = 1;');
  }

  return lines.join('\n');
}
