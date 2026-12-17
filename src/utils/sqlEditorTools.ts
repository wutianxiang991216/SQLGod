export interface ExtractedSqlStatement {
  text: string;
  startOffset: number;
  endOffset: number;
}

interface SqlToken {
  kind: 'code' | 'quoted' | 'comment' | 'semi';
  value: string;
  start: number;
  end: number;
}

interface SqlTokenOptions {
  hashComment?: boolean;
}

const SQL_UPPERCASE_KEYWORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'AND',
  'OR',
  'NOT',
  'IN',
  'IS',
  'NULL',
  'AS',
  'ON',
  'JOIN',
  'LEFT',
  'RIGHT',
  'INNER',
  'OUTER',
  'FULL',
  'CROSS',
  'GROUP',
  'BY',
  'ORDER',
  'ASC',
  'DESC',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'UNION',
  'ALL',
  'DISTINCT',
  'INSERT',
  'INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE',
  'CREATE',
  'ALTER',
  'DROP',
  'TRUNCATE',
  'TABLE',
  'VIEW',
  'INDEX',
  'DATABASE',
  'SCHEMA',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'BETWEEN',
  'LIKE',
  'ILIKE',
  'EXISTS',
  'COUNT',
  'SUM',
  'AVG',
  'MIN',
  'MAX',
  'COALESCE',
  'CAST',
  'PRIMARY',
  'KEY',
  'FOREIGN',
  'REFERENCES',
  'DEFAULT',
  'CONSTRAINT',
  'EXPLAIN',
  'WITH',
  'RECURSIVE',
  'OVER',
  'PARTITION',
  'USING',
  'TRUE',
  'FALSE',
  'REPLACE',
  'SHOW',
  'DESCRIBE',
  'USE',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
]);

/** Scan SQL into code, quoted string/identifier, comment, and semicolon tokens. */
function tokenizeSql(sql: string, opts: SqlTokenOptions = {}): SqlToken[] {
  const tokens: SqlToken[] = [];
  const len = sql.length;
  let i = 0;
  let codeStart = 0;

  const flushCode = (endIdx: number) => {
    if (endIdx > codeStart) {
      tokens.push({
        kind: 'code',
        value: sql.slice(codeStart, endIdx),
        start: codeStart,
        end: endIdx,
      });
    }
  };

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1] || '';

    // Single-quoted or double-quoted strings / identifiers
    if (ch === "'" || ch === '"') {
      flushCode(i);
      const quote = ch;
      const start = i;
      i++;
      while (i < len) {
        const cur = sql[i];
        if (cur === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (cur === quote) {
          if (sql[i + 1] === quote) {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      tokens.push({ kind: 'quoted', value: sql.slice(start, i), start, end: i });
      codeStart = i;
      continue;
    }

    // Backtick-quoted identifiers
    if (ch === '`') {
      flushCode(i);
      const start = i;
      i++;
      while (i < len) {
        if (sql[i] === '`') {
          if (sql[i + 1] === '`') {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      tokens.push({ kind: 'quoted', value: sql.slice(start, i), start, end: i });
      codeStart = i;
      continue;
    }

    // Line comments: -- ...\n or # ...\n
    if ((ch === '-' && next === '-') || (opts.hashComment && ch === '#')) {
      flushCode(i);
      const start = i;
      i += ch === '-' ? 2 : 1;
      while (i < len && sql[i] !== '\n' && sql[i] !== '\r') {
        i++;
      }
      tokens.push({ kind: 'comment', value: sql.slice(start, i), start, end: i });
      codeStart = i;
      continue;
    }

    // Block comments: /* ... */
    if (ch === '/' && next === '*') {
      flushCode(i);
      const start = i;
      i += 2;
      while (i < len) {
        if (sql[i] === '*' && sql[i + 1] === '/') {
          i += 2;
          break;
        }
        i++;
      }
      tokens.push({ kind: 'comment', value: sql.slice(start, i), start, end: i });
      codeStart = i;
      continue;
    }

    // Statement terminator
    if (ch === ';') {
      flushCode(i);
      tokens.push({ kind: 'semi', value: ';', start: i, end: i + 1 });
      i++;
      codeStart = i;
      continue;
    }

    i++;
  }

  flushCode(len);
  return tokens;
}

/** Remove -- and /* *\/ comments outside quotes while preserving newlines and dropping comment-only lines. */
export function stripSqlComments(sql: string): string {
  if (!sql) return '';
  const tokens = tokenizeSql(sql);
  let out = '';
  let prevEndedWithSpace = false;

  for (const tok of tokens) {
    if (tok.kind === 'comment') {
      // Preserve newline structure inside multi-line block comments so line matching works cleanly.
      const nlCount = (tok.value.match(/\r?\n/g) || []).length;
      if (nlCount > 0) {
        out += '\n'.repeat(nlCount);
        prevEndedWithSpace = false;
      } else if (!prevEndedWithSpace && out.length > 0 && !/[\r\n\s]$/.test(out)) {
        out += ' ';
        prevEndedWithSpace = true;
      }
      continue;
    }
    out += tok.value;
    prevEndedWithSpace = /\s$/.test(tok.value);
  }

  // Drop lines that were non-empty only because of comments, and trim trailing horizontal spaces from inline comments.
  const origLines = sql.replace(/\r\n/g, '\n').split('\n');
  const outLines = out.replace(/\r\n/g, '\n').split('\n');
  const filtered: string[] = [];

  for (let i = 0; i < outLines.length; i++) {
    const cleaned = outLines[i].replace(/[ \t]+$/g, '');
    const orig = origLines[i] ?? '';
    const wasOriginallyBlank = orig.trim() === '';
    if (cleaned.trim() === '' && !wasOriginallyBlank) {
      continue;
    }
    filtered.push(cleaned);
  }

  // Collapse outer leading/trailing blank lines caused by stripped header/footer comment blocks.
  while (filtered.length > 0 && filtered[0].trim() === '') filtered.shift();
  while (filtered.length > 0 && filtered[filtered.length - 1].trim() === '') filtered.pop();

  return filtered.join('\n');
}

/** Extract the SQL statement covering a character offset (fallback: preceding stmt, then first stmt). */
export function extractStatementAtOffset(
  sql: string,
  offset: number
): ExtractedSqlStatement | null {
  if (!sql || !sql.trim()) return null;

  const tokens = tokenizeSql(sql, { hashComment: true });
  const rawSegments: { rawStart: number; rawEnd: number; semiEnd: number }[] = [];

  let segStart = 0;
  for (const tok of tokens) {
    if (tok.kind === 'semi') {
      rawSegments.push({ rawStart: segStart, rawEnd: tok.start, semiEnd: tok.end });
      segStart = tok.end;
    }
  }
  if (segStart < sql.length) {
    rawSegments.push({ rawStart: segStart, rawEnd: sql.length, semiEnd: sql.length });
  }

  const statements: (ExtractedSqlStatement & { semiEnd: number })[] = [];
  for (const seg of rawSegments) {
    // Advance startOffset past leading whitespace and leading comments so startOffset points at executable SQL.
    let startOffset = -1;
    for (const tok of tokens) {
      if (tok.end <= seg.rawStart || tok.start >= seg.rawEnd) continue;
      if (tok.kind === 'comment' || tok.kind === 'semi') continue;
      const sliceStart = Math.max(tok.start, seg.rawStart);
      const sliceEnd = Math.min(tok.end, seg.rawEnd);
      const slice = sql.slice(sliceStart, sliceEnd);
      if (!slice.trim()) continue;
      const leadWs = slice.length - slice.trimStart().length;
      startOffset = sliceStart + leadWs;
      break;
    }
    if (startOffset < 0) continue;

    const tailSlice = sql.slice(startOffset, seg.rawEnd);
    const trailTrim = tailSlice.length - tailSlice.trimEnd().length;
    const endOffset = seg.rawEnd - trailTrim;
    const text = sql.slice(startOffset, endOffset);
    if (!text) continue;

    statements.push({
      text,
      startOffset,
      endOffset,
      semiEnd: seg.semiEnd,
    });
  }

  if (statements.length === 0) return null;

  const clamped = Math.max(0, Math.min(offset, sql.length));

  // Direct hit on statement body or its terminating semicolon.
  for (const stmt of statements) {
    if (clamped >= stmt.startOffset && clamped <= stmt.semiEnd) {
      return {
        text: stmt.text,
        startOffset: stmt.startOffset,
        endOffset: stmt.endOffset,
      };
    }
  }

  // Cursor before first statement -> return first executable statement.
  if (clamped < statements[0].startOffset) {
    const first = statements[0];
    return {
      text: first.text,
      startOffset: first.startOffset,
      endOffset: first.endOffset,
    };
  }

  // Cursor in whitespace/comments after a semicolon -> immediately preceding executable statement.
  let chosen = statements[0];
  for (const stmt of statements) {
    if (stmt.startOffset <= clamped) {
      chosen = stmt;
    } else {
      break;
    }
  }
  return {
    text: chosen.text,
    startOffset: chosen.startOffset,
    endOffset: chosen.endOffset,
  };
}

/** Compress SQL into a single-line compact representation outside quoted strings/identifiers. */
export function compressSql(sql: string): string {
  if (!sql) return '';
  const tokens = tokenizeSql(sql);
  const parts: { isQuoted: boolean; text: string }[] = [];

  for (const tok of tokens) {
    if (tok.kind === 'comment') {
      parts.push({ isQuoted: false, text: ' ' });
    } else if (tok.kind === 'quoted') {
      parts.push({ isQuoted: true, text: tok.value });
    } else if (tok.kind === 'semi') {
      parts.push({ isQuoted: false, text: ';' });
    } else {
      let compact = tok.value.replace(/\s+/g, ' ');
      compact = compact.replace(/\(\s+/g, '(');
      compact = compact.replace(/\s+([),;])/g, '$1');
      compact = compact.replace(/,(?!\s|$)/g, ', ');
      parts.push({ isQuoted: false, text: compact });
    }
  }

  let result = '';
  for (const part of parts) {
    if (part.isQuoted) {
      if (result.endsWith(',') && part.text.length > 0) {
        result += ' ';
      }
      result += part.text;
      continue;
    }
    let chunk = part.text;
    if (!chunk) continue;

    if (result.endsWith(' ') && chunk.startsWith(' ')) {
      chunk = chunk.slice(1);
    }
    if (result.endsWith('(') && chunk.startsWith(' ')) {
      chunk = chunk.slice(1);
    }
    if (result.endsWith(' ') && /^[),;]/.test(chunk)) {
      result = result.slice(0, -1);
    }
    if (result.endsWith(',') && !chunk.startsWith(' ') && !/^[),;]/.test(chunk)) {
      result += ' ';
    }
    result += chunk;
  }

  return result.replace(/[ \t]+$/, '').replace(/^[ \t]+/, '');
}

/** Uppercase SQL keywords only outside quoted strings, quoted identifiers, and comments. */
export function uppercaseSqlKeywords(sql: string): string {
  if (!sql) return '';
  const tokens = tokenizeSql(sql);
  return tokens
    .map((tok) => {
      if (tok.kind !== 'code') return tok.value;
      return tok.value.replace(
        /(^|[^a-zA-Z0-9_$.])([a-zA-Z_]+)/g,
        (full, prefix: string, word: string) => {
          return SQL_UPPERCASE_KEYWORDS.has(word.toUpperCase())
            ? `${prefix}${word.toUpperCase()}`
            : full;
        }
      );
    })
    .join('');
}

function unquoteItem(raw: string): string {
  const s = raw.trim();
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'").trim();
  }
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1).replace(/""/g, '"').trim();
  }
  return s;
}

/** Convert newline/tab/comma separated selection items into a deduplicated SQL IN (...) clause. */
export function convertSelectionToInList(rawText: string): string {
  if (!rawText || !rawText.trim()) return '';
  const chunks = rawText.split(/[\r\n\t,]+/);
  const items: string[] = [];
  const seen = new Set<string>();

  for (const chunk of chunks) {
    const val = unquoteItem(chunk);
    if (!val) continue;
    if (!seen.has(val)) {
      seen.add(val);
      items.push(val);
    }
  }

  if (items.length === 0) return '';

  const allNumeric = items.every((item) => /^-?\d+(\.\d+)?$/.test(item));
  if (allNumeric) {
    return `IN (${items.join(', ')})`;
  }
  const escaped = items.map((item) => `'${item.replace(/'/g, "''")}'`);
  return `IN (${escaped.join(', ')})`;
}

/** Convert SQL text into a Java String concatenation literal or JS/TS template string. */
export function convertSqlToCodeString(sql: string, lang: 'java' | 'js'): string {
  if (lang === 'js') {
    const escaped = sql
      .replace(/\\/g, '\\\\')
      .replace(/`/g, '\\`')
      .replace(/\$\{/g, '\\${');
    return `const sql = \`${escaped}\`;`;
  }

  const lines = sql.replace(/\r\n/g, '\n').split('\n');
  const escJava = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  if (lines.length === 1) {
    return `String sql = "${escJava(lines[0])}";`;
  }
  return lines
    .map((line, idx) => {
      const quoted = `"${escJava(line)}"`;
      if (idx === 0) return `String sql = ${quoted} +`;
      if (idx === lines.length - 1) return `    ${quoted};`;
      return `    ${quoted} +`;
    })
    .join('\n');
}
