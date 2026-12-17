import type { RowMutationBatch } from '../../shared/types';

export type CopyExportFormat =
  | 'in_list'
  | 'insert_sql'
  | 'update_sql'
  | 'markdown'
  | 'json'
  | 'csv'
  | 'tsv'
  | 'tsv_no_header';

function formatSqlVal(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return `'${s.replace(/'/g, "''")}'`;
}

function escapeCsvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function escapeTsvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.replace(/[\t\r\n]+/g, ' ');
}

export function formatRowsForCopy(
  format: CopyExportFormat,
  opts: {
    tableName: string;
    columns: string[];
    rows: Record<string, unknown>[];
    activeCol?: string;
  }
): string {
  const { tableName, columns, rows, activeCol } = opts;
  const cols =
    columns.length > 0
      ? columns
      : rows[0]
        ? Object.keys(rows[0]).filter((k) => k !== '__tempId')
        : [];

  if (format === 'in_list') {
    const col = activeCol || cols[0] || '';
    const uniqueVals: unknown[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      const v = r[col];
      if (v === null || v === undefined) continue;
      const key = `${typeof v}:${String(v)}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueVals.push(v);
      }
    }
    return `IN (${uniqueVals.map(formatSqlVal).join(', ')})`;
  }

  if (format === 'insert_sql') {
    const safeTable = tableName || 'target_table';
    return rows
      .map((r) => {
        const colList = cols.map((c) => `"${c}"`).join(', ');
        const valList = cols.map((c) => formatSqlVal(r[c])).join(', ');
        return `INSERT INTO "${safeTable}" (${colList}) VALUES (${valList});`;
      })
      .join('\n');
  }

  if (format === 'update_sql') {
    const safeTable = tableName || 'target_table';
    if (cols.length === 0) return '';
    return rows
      .map((r) => {
        if (cols.length === 1) {
          return `UPDATE "${safeTable}" SET "${cols[0]}" = ${formatSqlVal(r[cols[0]])};`;
        }
        const keyCol = cols[0];
        const setCols = cols.slice(1);
        const setPart = setCols.map((c) => `"${c}" = ${formatSqlVal(r[c])}`).join(', ');
        const keyVal = r[keyCol];
        const wherePart =
          keyVal === null || keyVal === undefined
            ? `"${keyCol}" IS NULL`
            : `"${keyCol}" = ${formatSqlVal(keyVal)}`;
        return `UPDATE "${safeTable}" SET ${setPart} WHERE ${wherePart};`;
      })
      .join('\n');
  }

  if (format === 'markdown') {
    if (cols.length === 0) return '';
    const header = `| ${cols.join(' | ')} |`;
    const sep = `| ${cols.map(() => '---').join(' | ')} |`;
    const body = rows.map((r) => {
      const cells = cols.map((c) => {
        const v = r[c];
        if (v === null || v === undefined) return 'NULL';
        return String(v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      });
      return `| ${cells.join(' | ')} |`;
    });
    return [header, sep, ...body].join('\n');
  }

  if (format === 'json') {
    const cleaned = rows.map((r) => {
      const out: Record<string, unknown> = {};
      for (const c of cols) out[c] = r[c] ?? null;
      return out;
    });
    return JSON.stringify(cleaned, null, 2);
  }

  if (format === 'tsv' || format === 'tsv_no_header') {
    const lines: string[] = [];
    if (format === 'tsv' && cols.length > 0) {
      lines.push(cols.map(escapeTsvCell).join('\t'));
    }
    for (const r of rows) {
      lines.push(cols.map((c) => escapeTsvCell(r[c])).join('\t'));
    }
    return lines.join('\n');
  }

  // csv
  const lines: string[] = [];
  if (cols.length > 0) {
    lines.push(cols.map(escapeCsvCell).join(','));
  }
  for (const r of rows) {
    lines.push(cols.map((c) => escapeCsvCell(r[c])).join(','));
  }
  return lines.join('\n');
}

export interface ColumnQuickStats {
  total: number;
  nonNull: number;
  distinct: number;
  numericCount: number;
  sum: number | null;
  avg: number | null;
  min: number | null;
  max: number | null;
}

export function computeColumnStats(
  rows: Record<string, unknown>[],
  colName: string
): ColumnQuickStats {
  const total = rows.length;
  let nonNull = 0;
  const distinctSet = new Set<string>();
  let numericCount = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;

  for (const r of rows) {
    const v = r[colName];
    if (v === null || v === undefined) continue;
    nonNull++;
    distinctSet.add(String(v));
    if (typeof v === 'number' && Number.isFinite(v)) {
      numericCount++;
      sum += v;
      if (v < min) min = v;
      if (v > max) max = v;
    } else if (typeof v === 'string' && v.trim() !== '' && /^-?\d+(\.\d+)?$/.test(v.trim())) {
      const n = Number(v.trim());
      if (Number.isFinite(n)) {
        numericCount++;
        sum += n;
        if (n < min) min = n;
        if (n > max) max = n;
      }
    }
  }

  return {
    total,
    nonNull,
    distinct: distinctSet.size,
    numericCount,
    sum: numericCount > 0 ? Math.round(sum * 10000) / 10000 : null,
    avg: numericCount > 0 ? Math.round((sum / numericCount) * 10000) / 10000 : null,
    min: numericCount > 0 ? min : null,
    max: numericCount > 0 ? max : null,
  };
}

export function decodeTimestampHint(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const raw =
    typeof val === 'number'
      ? val
      : typeof val === 'string' && /^\d{10}$|^\d{13}$/.test(val.trim())
        ? Number(val.trim())
        : NaN;
  if (!Number.isFinite(raw)) return null;

  // Epoch seconds (2000-01-01 to 2100-01-01) or milliseconds
  let ms = NaN;
  if (raw >= 946684800 && raw <= 4102444800) {
    ms = raw * 1000;
  } else if (raw >= 946684800000 && raw <= 4102444800000) {
    ms = raw;
  }
  if (!Number.isFinite(ms)) return null;

  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('zh-CN', { hour12: false });
}

export function previewMutationSql(
  tableName: string,
  batch: RowMutationBatch
): string[] {
  const qTbl = `"${tableName}"`;
  const sqls: string[] = [];

  for (const ins of batch.inserts || []) {
    const entries = Object.entries(ins).filter(([k]) => k !== '__tempId');
    if (entries.length === 0) {
      sqls.push(`INSERT INTO ${qTbl} DEFAULT VALUES;`);
    } else {
      const cols = entries.map(([k]) => `"${k}"`).join(', ');
      const vals = entries.map(([, v]) => formatSqlVal(v)).join(', ');
      sqls.push(`INSERT INTO ${qTbl} (${cols}) VALUES (${vals});`);
    }
  }

  for (const upd of batch.updates || []) {
    const setPart = Object.entries(upd.changes)
      .map(([k, v]) => `"${k}" = ${formatSqlVal(v)}`)
      .join(', ');
    const wherePart = Object.entries(upd.key)
      .map(([k, v]) =>
        v === null || v === undefined
          ? `"${k}" IS NULL`
          : `"${k}" = ${formatSqlVal(v)}`
      )
      .join(' AND ');
    if (setPart) {
      sqls.push(
        `UPDATE ${qTbl} SET ${setPart}${wherePart ? ` WHERE ${wherePart}` : ''};`
      );
    }
  }

  for (const del of batch.deletes || []) {
    const wherePart = Object.entries(del)
      .map(([k, v]) =>
        v === null || v === undefined
          ? `"${k}" IS NULL`
          : `"${k}" = ${formatSqlVal(v)}`
      )
      .join(' AND ');
    sqls.push(`DELETE FROM ${qTbl}${wherePart ? ` WHERE ${wherePart}` : ''};`);
  }

  return sqls;
}

const CLIENT_WRITE_RE =
  /^\s*(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|MERGE|VACUUM|ATTACH|DETACH)\b/i;

export function detectDangerousSql(sql: string): {
  isWrite: boolean;
  isDangerous: boolean;
  reasons: string[];
} {
  // Lightweight semicolon split respecting basic quotes/comments
  const stmts: string[] = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1] || '';
    if (!inSingle && !inDouble && ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      cur += ' ';
      continue;
    }
    if (!inSingle && !inDouble && ch === '/' && next === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i++;
      cur += ' ';
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === ';' && !inSingle && !inDouble) {
      if (cur.trim()) stmts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) stmts.push(cur.trim());

  let isWrite = false;
  const reasons: string[] = [];

  for (const s of stmts) {
    const clean = s
      .replace(/--[^\r\n]*/g, ' ')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/'(?:''|[^'])*'/g, "''")
      .replace(/"(?:""|[^"])*"/g, '""')
      .trim();
    if (!clean) continue;

    if (CLIENT_WRITE_RE.test(clean)) isWrite = true;

    if (/^\s*DELETE\b/i.test(clean) && !/\bWHERE\b/i.test(clean)) {
      const m = '检测到不带 WHERE 条件的 DELETE 语句（可能清空整张表）';
      if (!reasons.includes(m)) reasons.push(m);
    }
    if (/^\s*UPDATE\b/i.test(clean) && !/\bWHERE\b/i.test(clean)) {
      const m = '检测到不带 WHERE 条件的 UPDATE 语句（可能修改整张表）';
      if (!reasons.includes(m)) reasons.push(m);
    }
    if (/^\s*DROP\s+(?:TABLE|DATABASE|SCHEMA|VIEW)\b/i.test(clean)) {
      const m = '检测到 DROP 删库/删表高危操作';
      if (!reasons.includes(m)) reasons.push(m);
    }
    if (/^\s*TRUNCATE\b/i.test(clean)) {
      const m = '检测到 TRUNCATE 清空表高危操作';
      if (!reasons.includes(m)) reasons.push(m);
    }
  }

  return { isWrite, isDangerous: reasons.length > 0, reasons };
}
