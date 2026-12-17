import { splitSqlStatements } from './importExport';

export interface SqlRiskReport {
  isWrite: boolean;
  isDangerous: boolean;
  reasons: string[];
}

/**
 * Strip SQL line comments, block comments, and string literals so keyword detection
 * cannot trigger false positives on text inside quotes or comments.
 */
function stripCommentsAndStrings(stmt: string): string {
  return stmt
    .replace(/--[^\r\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:""|[^"])*"/g, '""');
}

const WRITE_VERB_RE =
  /^\s*(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|MERGE|VACUUM|ATTACH|DETACH)\b/i;

export function analyzeSqlRisk(sql: string): SqlRiskReport {
  const statements = splitSqlStatements(sql || '');
  let isWrite = false;
  const reasons: string[] = [];

  for (const raw of statements) {
    const clean = stripCommentsAndStrings(raw).trim();
    if (!clean) continue;

    if (WRITE_VERB_RE.test(clean)) {
      isWrite = true;
    }

    if (/^\s*DELETE\b/i.test(clean) && !/\bWHERE\b/i.test(clean)) {
      const msg = '检测到不带 WHERE 条件的 DELETE 语句（可能清空整张表）';
      if (!reasons.includes(msg)) reasons.push(msg);
    }

    if (/^\s*UPDATE\b/i.test(clean) && !/\bWHERE\b/i.test(clean)) {
      const msg = '检测到不带 WHERE 条件的 UPDATE 语句（可能修改整张表）';
      if (!reasons.includes(msg)) reasons.push(msg);
    }

    if (/^\s*DROP\s+(?:TABLE|DATABASE|SCHEMA|VIEW)\b/i.test(clean)) {
      const msg = '检测到 DROP 删库/删表高危操作';
      if (!reasons.includes(msg)) reasons.push(msg);
    }

    if (/^\s*TRUNCATE\b/i.test(clean)) {
      const msg = '检测到 TRUNCATE 清空表高危操作';
      if (!reasons.includes(msg)) reasons.push(msg);
    }
  }

  return {
    isWrite,
    isDangerous: reasons.length > 0,
    reasons,
  };
}
