import { isOracleFamily, isPostgresFamily } from '../../shared/engines';
import type {
  DatabaseEngine,
  FilterCondition,
  SortRule,
} from '../../shared/types';
import {
  escapeLikePattern,
  formatSqlLiteral,
  quoteIdent,
} from './dialect';

export interface CompiledSqlFilter {
  whereSql: string;
  previewWhereSql: string;
  orderBySql: string;
  params: unknown[];
}

function parseListValues(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function coerceScalarForSql(raw?: string): unknown {
  if (raw === undefined) return '';
  const trimmed = raw.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    if (Number.isSafeInteger(n) || trimmed.includes('.')) return n;
  }
  return raw;
}

function buildPlaceholder(engine: DatabaseEngine, index1Based: number): string {
  if (isPostgresFamily(engine)) return `$${index1Based}`;
  if (engine === 'mssql') return `@p${index1Based}`;
  if (isOracleFamily(engine)) return `:p${index1Based}`;
  return '?';
}

export function compileSqlFilter(
  engine: DatabaseEngine,
  conditions: FilterCondition[] = [],
  sorts: SortRule[] = []
): CompiledSqlFilter {
  const active = conditions.filter((c) => c.enabled && (c.field || c.operator === 'custom'));
  const params: unknown[] = [];

  const paramExprs: string[] = [];
  const previewExprs: string[] = [];

  for (const cond of active) {
    const qField = cond.field ? quoteIdent(engine, cond.field) : '';
    const op = cond.operator;
    const rawVal = cond.value ?? '';
    const rawVal2 = cond.value2 ?? '';

    const pushParam = (val: unknown): { ph: string; lit: string } => {
      params.push(val);
      return {
        ph: buildPlaceholder(engine, params.length),
        lit: formatSqlLiteral(engine, val),
      };
    };

    let paramPart = '';
    let previewPart = '';

    switch (op) {
      case '=':
      case '!=':
      case '<':
      case '<=':
      case '>':
      case '>=': {
        const coerced = coerceScalarForSql(rawVal);
        const { ph, lit } = pushParam(coerced);
        paramPart = `${qField} ${op} ${ph}`;
        previewPart = `${qField} ${op} ${lit}`;
        break;
      }
      case 'contains': {
        const pattern = `%${escapeLikePattern(rawVal)}%`;
        const { ph, lit } = pushParam(pattern);
        const likeOp = isPostgresFamily(engine) ? 'ILIKE' : 'LIKE';
        paramPart = `${qField} ${likeOp} ${ph} ESCAPE '!'`;
        previewPart = `${qField} ${likeOp} ${lit} ESCAPE '!'`;
        break;
      }
      case 'not_contains': {
        const pattern = `%${escapeLikePattern(rawVal)}%`;
        const { ph, lit } = pushParam(pattern);
        const likeOp = isPostgresFamily(engine) ? 'NOT ILIKE' : 'NOT LIKE';
        paramPart = `(${qField} ${likeOp} ${ph} ESCAPE '!' OR ${qField} IS NULL)`;
        previewPart = `(${qField} ${likeOp} ${lit} ESCAPE '!' OR ${qField} IS NULL)`;
        break;
      }
      case 'starts_with': {
        const pattern = `${escapeLikePattern(rawVal)}%`;
        const { ph, lit } = pushParam(pattern);
        const likeOp = isPostgresFamily(engine) ? 'ILIKE' : 'LIKE';
        paramPart = `${qField} ${likeOp} ${ph} ESCAPE '!'`;
        previewPart = `${qField} ${likeOp} ${lit} ESCAPE '!'`;
        break;
      }
      case 'not_starts_with': {
        const pattern = `${escapeLikePattern(rawVal)}%`;
        const { ph, lit } = pushParam(pattern);
        const likeOp = isPostgresFamily(engine) ? 'NOT ILIKE' : 'NOT LIKE';
        paramPart = `${qField} ${likeOp} ${ph} ESCAPE '!'`;
        previewPart = `${qField} ${likeOp} ${lit} ESCAPE '!'`;
        break;
      }
      case 'ends_with': {
        const pattern = `%${escapeLikePattern(rawVal)}`;
        const { ph, lit } = pushParam(pattern);
        const likeOp = isPostgresFamily(engine) ? 'ILIKE' : 'LIKE';
        paramPart = `${qField} ${likeOp} ${ph} ESCAPE '!'`;
        previewPart = `${qField} ${likeOp} ${lit} ESCAPE '!'`;
        break;
      }
      case 'not_ends_with': {
        const pattern = `%${escapeLikePattern(rawVal)}`;
        const { ph, lit } = pushParam(pattern);
        const likeOp = isPostgresFamily(engine) ? 'NOT ILIKE' : 'NOT LIKE';
        paramPart = `${qField} ${likeOp} ${ph} ESCAPE '!'`;
        previewPart = `${qField} ${likeOp} ${lit} ESCAPE '!'`;
        break;
      }
      case 'is_null': {
        paramPart = `${qField} IS NULL`;
        previewPart = `${qField} IS NULL`;
        break;
      }
      case 'is_not_null': {
        paramPart = `${qField} IS NOT NULL`;
        previewPart = `${qField} IS NOT NULL`;
        break;
      }
      case 'is_empty': {
        if (isOracleFamily(engine)) {
          paramPart = `${qField} IS NULL`;
          previewPart = `${qField} IS NULL`;
        } else {
          paramPart = `${qField} = ''`;
          previewPart = `${qField} = ''`;
        }
        break;
      }
      case 'is_not_empty': {
        if (isOracleFamily(engine)) {
          paramPart = `${qField} IS NOT NULL`;
          previewPart = `${qField} IS NOT NULL`;
        } else {
          paramPart = `(${qField} IS NOT NULL AND ${qField} <> '')`;
          previewPart = `(${qField} IS NOT NULL AND ${qField} <> '')`;
        }
        break;
      }
      case 'between':
      case 'not_between': {
        const v1 = coerceScalarForSql(rawVal);
        const v2 = coerceScalarForSql(rawVal2);
        const p1 = pushParam(v1);
        const p2 = pushParam(v2);
        const kw = op === 'between' ? 'BETWEEN' : 'NOT BETWEEN';
        paramPart = `${qField} ${kw} ${p1.ph} AND ${p2.ph}`;
        previewPart = `${qField} ${kw} ${p1.lit} AND ${p2.lit}`;
        break;
      }
      case 'in':
      case 'not_in': {
        const items = parseListValues(rawVal).map((item) => coerceScalarForSql(item));
        const kw = op === 'in' ? 'IN' : 'NOT IN';
        if (items.length === 0) {
          paramPart = op === 'in' ? '1 = 0' : '1 = 1';
          previewPart = paramPart;
        } else {
          const pairs = items.map((item) => pushParam(item));
          paramPart = `${qField} ${kw} (${pairs.map((p) => p.ph).join(', ')})`;
          previewPart = `${qField} ${kw} (${pairs.map((p) => p.lit).join(', ')})`;
        }
        break;
      }
      case 'custom': {
        const expr = rawVal.trim();
        if (!expr) continue;
        if (!qField || cond.field === '__CUSTOM__') {
          paramPart = `(${expr})`;
          previewPart = `(${expr})`;
        } else {
          paramPart = `${qField} ${expr}`;
          previewPart = `${qField} ${expr}`;
        }
        break;
      }
      default:
        continue;
    }

    const open = '('.repeat(Math.max(0, Math.min(5, cond.openParens || 0)));
    const close = ')'.repeat(Math.max(0, Math.min(5, cond.closeParens || 0)));
    const pWithParens = `${open}${paramPart}${close}`;
    const vWithParens = `${open}${previewPart}${close}`;

    if (paramExprs.length === 0) {
      paramExprs.push(pWithParens);
      previewExprs.push(vWithParens);
    } else {
      const logic = cond.logic === 'OR' ? 'OR' : 'AND';
      paramExprs.push(`${logic} ${pWithParens}`);
      previewExprs.push(`${logic} ${vWithParens}`);
    }
  }

  // Balance any unclosed parens gracefully
  const balanceParens = (sql: string): string => {
    let depth = 0;
    let out = '';
    for (const ch of sql) {
      if (ch === '(') {
        depth++;
        out += ch;
      } else if (ch === ')') {
        if (depth > 0) {
          depth--;
          out += ch;
        }
      } else {
        out += ch;
      }
    }
    if (depth > 0) out += ')'.repeat(depth);
    return out;
  };

  const whereBody = paramExprs.length ? balanceParens(paramExprs.join(' ')) : '';
  const previewBody = previewExprs.length ? balanceParens(previewExprs.join(' ')) : '';

  const validSorts = sorts.filter((s) => s.field && s.field.trim().length > 0);
  const orderBySql = validSorts.length
    ? `ORDER BY ${validSorts
        .map((s) => `${quoteIdent(engine, s.field)} ${s.direction === 'DESC' ? 'DESC' : 'ASC'}`)
        .join(', ')}`
    : '';

  return {
    whereSql: whereBody ? `WHERE ${whereBody}` : '',
    previewWhereSql: previewBody ? `WHERE ${previewBody}` : '',
    orderBySql,
    params,
  };
}

function parseMongoScalar(raw?: string): unknown {
  if (raw === undefined) return '';
  const trimmed = raw.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return raw;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function compileMongoFilter(
  conditions: FilterCondition[] = []
): Record<string, unknown> {
  const active = conditions.filter((c) => c.enabled && c.field);
  if (active.length === 0) return {};

  const clauses: { logic: 'AND' | 'OR'; expr: Record<string, unknown> }[] = [];

  for (const cond of active) {
    const field = cond.field;
    const val = cond.value ?? '';
    let expr: Record<string, unknown> | null = null;

    switch (cond.operator) {
      case '=':
        expr = { [field]: parseMongoScalar(val) };
        break;
      case '!=':
        expr = { [field]: { $ne: parseMongoScalar(val) } };
        break;
      case '<':
        expr = { [field]: { $lt: parseMongoScalar(val) } };
        break;
      case '<=':
        expr = { [field]: { $lte: parseMongoScalar(val) } };
        break;
      case '>':
        expr = { [field]: { $gt: parseMongoScalar(val) } };
        break;
      case '>=':
        expr = { [field]: { $gte: parseMongoScalar(val) } };
        break;
      case 'contains':
        expr = { [field]: { $regex: escapeRegex(val), $options: 'i' } };
        break;
      case 'not_contains':
        expr = { [field]: { $not: new RegExp(escapeRegex(val), 'i') } };
        break;
      case 'starts_with':
        expr = { [field]: { $regex: `^${escapeRegex(val)}`, $options: 'i' } };
        break;
      case 'not_starts_with':
        expr = { [field]: { $not: new RegExp(`^${escapeRegex(val)}`, 'i') } };
        break;
      case 'ends_with':
        expr = { [field]: { $regex: `${escapeRegex(val)}$`, $options: 'i' } };
        break;
      case 'not_ends_with':
        expr = { [field]: { $not: new RegExp(`${escapeRegex(val)}$`, 'i') } };
        break;
      case 'is_null':
        expr = { [field]: null };
        break;
      case 'is_not_null':
        expr = { [field]: { $exists: true, $ne: null } };
        break;
      case 'is_empty':
        expr = { [field]: '' };
        break;
      case 'is_not_empty':
        expr = { [field]: { $exists: true, $nin: [null, ''] } };
        break;
      case 'between':
        expr = {
          [field]: {
            $gte: parseMongoScalar(val),
            $lte: parseMongoScalar(cond.value2),
          },
        };
        break;
      case 'not_between':
        expr = {
          $or: [
            { [field]: { $lt: parseMongoScalar(val) } },
            { [field]: { $gt: parseMongoScalar(cond.value2) } },
          ],
        };
        break;
      case 'in':
        expr = { [field]: { $in: parseListValues(val).map(parseMongoScalar) } };
        break;
      case 'not_in':
        expr = { [field]: { $nin: parseListValues(val).map(parseMongoScalar) } };
        break;
      case 'custom': {
        try {
          const parsed = JSON.parse(val);
          if (parsed && typeof parsed === 'object') {
            expr = parsed as Record<string, unknown>;
          }
        } catch {
          expr = null;
        }
        break;
      }
    }

    if (expr) {
      clauses.push({ logic: cond.logic === 'OR' ? 'OR' : 'AND', expr });
    }
  }

  if (clauses.length === 0) return {};
  if (clauses.length === 1) return clauses[0].expr;

  const hasOr = clauses.slice(1).some((c) => c.logic === 'OR');
  if (!hasOr) {
    return { $and: clauses.map((c) => c.expr) };
  }

  // Group AND chains into OR buckets
  const orBuckets: Record<string, unknown>[][] = [[clauses[0].expr]];
  for (let i = 1; i < clauses.length; i++) {
    if (clauses[i].logic === 'OR') {
      orBuckets.push([clauses[i].expr]);
    } else {
      orBuckets[orBuckets.length - 1].push(clauses[i].expr);
    }
  }
  const orItems = orBuckets.map((bucket) =>
    bucket.length === 1 ? bucket[0] : { $and: bucket }
  );
  return orItems.length === 1 ? orItems[0] : { $or: orItems };
}

function escapeEsWildcard(str: string): string {
  return str.replace(/([\\*?])/g, '\\$1');
}

export function compileEsFilter(
  conditions: FilterCondition[] = [],
  keywordFields?: Set<string>
): Record<string, unknown> {
  const active = conditions.filter((c) => c.enabled && (c.field || c.operator === 'custom'));
  if (active.length === 0) return { match_all: {} };

  const clauses: { logic: 'AND' | 'OR'; expr: Record<string, unknown> }[] = [];

  for (const cond of active) {
    const field = cond.field || '';
    const kwField = keywordFields?.has(field) ? `${field}.keyword` : field;
    const val = cond.value ?? '';
    let expr: Record<string, unknown> | null = null;

    switch (cond.operator) {
      case '=':
        expr = { term: { [kwField]: parseMongoScalar(val) } };
        break;
      case '!=':
        expr = { bool: { must_not: [{ term: { [kwField]: parseMongoScalar(val) } }] } };
        break;
      case '<':
        expr = { range: { [field]: { lt: parseMongoScalar(val) } } };
        break;
      case '<=':
        expr = { range: { [field]: { lte: parseMongoScalar(val) } } };
        break;
      case '>':
        expr = { range: { [field]: { gt: parseMongoScalar(val) } } };
        break;
      case '>=':
        expr = { range: { [field]: { gte: parseMongoScalar(val) } } };
        break;
      case 'contains':
        expr = { wildcard: { [kwField]: { value: `*${escapeEsWildcard(val)}*`, case_insensitive: true } } };
        break;
      case 'not_contains':
        expr = {
          bool: {
            must_not: [{ wildcard: { [kwField]: { value: `*${escapeEsWildcard(val)}*`, case_insensitive: true } } }],
          },
        };
        break;
      case 'starts_with':
        expr = { prefix: { [kwField]: { value: val, case_insensitive: true } } };
        break;
      case 'not_starts_with':
        expr = { bool: { must_not: [{ prefix: { [kwField]: { value: val, case_insensitive: true } } }] } };
        break;
      case 'ends_with':
        expr = { wildcard: { [kwField]: { value: `*${escapeEsWildcard(val)}`, case_insensitive: true } } };
        break;
      case 'not_ends_with':
        expr = {
          bool: {
            must_not: [{ wildcard: { [kwField]: { value: `*${escapeEsWildcard(val)}`, case_insensitive: true } } }],
          },
        };
        break;
      case 'is_null':
        expr = { bool: { must_not: [{ exists: { field } }] } };
        break;
      case 'is_not_null':
        expr = { exists: { field } };
        break;
      case 'is_empty':
        expr = { term: { [kwField]: '' } };
        break;
      case 'is_not_empty':
        expr = {
          bool: {
            must: [{ exists: { field } }],
            must_not: [{ term: { [kwField]: '' } }],
          },
        };
        break;
      case 'between':
        expr = {
          range: {
            [field]: {
              gte: parseMongoScalar(val),
              lte: parseMongoScalar(cond.value2),
            },
          },
        };
        break;
      case 'not_between':
        expr = {
          bool: {
            must_not: [
              {
                range: {
                  [field]: {
                    gte: parseMongoScalar(val),
                    lte: parseMongoScalar(cond.value2),
                  },
                },
              },
            ],
          },
        };
        break;
      case 'in':
        expr = { terms: { [kwField]: parseListValues(val).map(parseMongoScalar) } };
        break;
      case 'not_in':
        expr = {
          bool: {
            must_not: [{ terms: { [kwField]: parseListValues(val).map(parseMongoScalar) } }],
          },
        };
        break;
      case 'custom': {
        try {
          const parsed = JSON.parse(val);
          if (parsed && typeof parsed === 'object') {
            expr = parsed as Record<string, unknown>;
          }
        } catch {
          expr = null;
        }
        break;
      }
    }

    if (expr) {
      clauses.push({ logic: cond.logic === 'OR' ? 'OR' : 'AND', expr });
    }
  }

  if (clauses.length === 0) return { match_all: {} };
  if (clauses.length === 1) return clauses[0].expr;

  const hasOr = clauses.slice(1).some((c) => c.logic === 'OR');
  if (!hasOr) {
    return { bool: { must: clauses.map((c) => c.expr) } };
  }

  const orBuckets: Record<string, unknown>[][] = [[clauses[0].expr]];
  for (let i = 1; i < clauses.length; i++) {
    if (clauses[i].logic === 'OR') {
      orBuckets.push([clauses[i].expr]);
    } else {
      orBuckets[orBuckets.length - 1].push(clauses[i].expr);
    }
  }
  const orItems = orBuckets.map((bucket) =>
    bucket.length === 1 ? bucket[0] : { bool: { must: bucket } }
  );
  return orItems.length === 1 ? orItems[0] : { bool: { should: orItems, minimum_should_match: 1 } };
}
