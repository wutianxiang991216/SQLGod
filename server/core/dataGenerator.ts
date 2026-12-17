import crypto from 'crypto';
import type {
  ColumnGeneratorRule,
  DataGenResult,
  TableStructure,
} from '../../shared/types';
import type { DatabaseDriver } from '../drivers/types';
import { quoteIdent, quoteTable } from './dialect';

const FIRST_NAMES = ['张', '李', '王', '刘', '陈', '杨', '赵', '黄', '周', '吴', '林', '徐'];
const GIVEN_NAMES = ['伟', '芳', '敏', '静', '磊', '洋', '勇', '艳', '杰', '婷', '宇', '晨', '轩', '涵'];
const CITIES = ['上海', '北京', '深圳', '杭州', '成都', '南京', '广州', '武汉', '苏州', '西安'];
const DOMAINS = ['example.com', 'mail.cn', 'corp.local', 'demo.org'];
const WORDS = ['alpha', 'studio', 'cloud', 'smart', 'pro', 'mini', 'ultra', 'core', 'nexus', 'turbo', 'sync', 'data'];

function randInt(min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function inferColumnGenerators(structure: TableStructure): ColumnGeneratorRule[] {
  const fkByCol = new Map<string, { table: string; col: string }>();
  for (const fk of structure.foreignKeys || []) {
    fk.columns.forEach((c, idx) => {
      fkByCol.set(c, {
        table: fk.referencedTable,
        col: fk.referencedColumns[idx] || 'id',
      });
    });
  }

  return structure.columns.map((col) => {
    const lower = col.name.toLowerCase();
    const typeUpper = (col.rawType || col.type || '').toUpperCase();
    const fk = fkByCol.get(col.name);

    if (col.primaryKey && col.autoIncrement) {
      return {
        column: col.name,
        type: col.rawType || col.type,
        generator: 'auto_inc',
        enabled: false,
        nullPct: 0,
      };
    }

    if (fk) {
      return {
        column: col.name,
        type: col.rawType || col.type,
        generator: 'fk_sample',
        fkTable: fk.table,
        fkColumn: fk.col,
        enabled: true,
        nullPct: 0,
      };
    }

    if (lower.includes('email')) {
      return { column: col.name, type: col.rawType || col.type, generator: 'email', enabled: true, nullPct: 0 };
    }
    if (lower.includes('phone') || lower.includes('mobile') || lower.includes('tel')) {
      return { column: col.name, type: col.rawType || col.type, generator: 'phone', enabled: true, nullPct: 0 };
    }
    if (lower.includes('username') || lower.includes('user_name')) {
      return { column: col.name, type: col.rawType || col.type, generator: 'username', enabled: true, nullPct: 0 };
    }
    if (lower.includes('full_name') || lower === 'name' || lower.includes('owner')) {
      return { column: col.name, type: col.rawType || col.type, generator: 'full_name', enabled: true, nullPct: 0 };
    }
    if (lower.includes('city')) {
      return { column: col.name, type: col.rawType || col.type, generator: 'city', enabled: true, nullPct: 0 };
    }
    if (lower.includes('sku') || lower.includes('order_no') || lower.includes('code')) {
      return {
        column: col.name,
        type: col.rawType || col.type,
        generator: 'pattern',
        pattern: `${lower.includes('order') ? 'ORD' : 'SKU'}-######`,
        enabled: true,
        nullPct: 0,
      };
    }
    if (lower === 'slug') {
      return {
        column: col.name,
        type: col.rawType || col.type,
        generator: 'pattern',
        pattern: 'item-######',
        enabled: true,
        nullPct: 0,
      };
    }
    if (lower === 'status') {
      return {
        column: col.name,
        type: col.rawType || col.type,
        generator: 'enum',
        values: ['active', 'pending', 'completed', 'paid'],
        enabled: true,
        nullPct: 0,
      };
    }
    if (lower.includes('payment_method')) {
      return {
        column: col.name,
        type: col.rawType || col.type,
        generator: 'enum',
        values: ['alipay', 'wechat', 'credit_card', 'bank_transfer'],
        enabled: true,
        nullPct: 0,
      };
    }
    if (lower.startsWith('is_') || typeUpper.includes('BOOL')) {
      return { column: col.name, type: col.rawType || col.type, generator: 'boolean', enabled: true, nullPct: 0 };
    }
    if (
      lower.endsWith('_at') ||
      lower.includes('date') ||
      lower.includes('time') ||
      typeUpper.includes('DATE') ||
      typeUpper.includes('TIME')
    ) {
      return { column: col.name, type: col.rawType || col.type, generator: 'datetime_range', enabled: true, nullPct: 0 };
    }
    if (
      typeUpper.includes('REAL') ||
      typeUpper.includes('FLOAT') ||
      typeUpper.includes('DOUBLE') ||
      typeUpper.includes('DECIMAL') ||
      typeUpper.includes('NUMERIC')
    ) {
      return {
        column: col.name,
        type: col.rawType || col.type,
        generator: 'float_range',
        min: 10,
        max: 999,
        enabled: true,
        nullPct: 0,
      };
    }
    if (typeUpper.includes('INT')) {
      return {
        column: col.name,
        type: col.rawType || col.type,
        generator: col.primaryKey ? 'sequence' : 'int_range',
        min: col.primaryKey ? 1000 : 1,
        max: col.primaryKey ? 999999 : 200,
        enabled: true,
        nullPct: 0,
      };
    }

    return {
      column: col.name,
      type: col.rawType || col.type,
      generator: 'lorem',
      enabled: true,
      nullPct: col.nullable ? 10 : 0,
    };
  });
}

function expandPattern(pattern: string): string {
  return pattern.replace(/#/g, () => String(randInt(0, 9))).replace(/\*/g, () =>
    String.fromCharCode(randInt(65, 90))
  );
}

async function generateSyntheticRows(
  driver: DatabaseDriver,
  database: string,
  rules: ColumnGeneratorRule[],
  count: number
): Promise<Record<string, unknown>[]> {
  const fkPools = new Map<string, unknown[]>();
  for (const r of rules) {
    if (r.enabled && r.generator === 'fk_sample' && r.fkTable && r.fkColumn) {
      const key = `${r.fkTable}.${r.fkColumn}`;
      if (!fkPools.has(key)) {
        try {
          const qTable = quoteTable(driver.engine, database, r.fkTable);
          const qCol = quoteIdent(driver.engine, r.fkColumn);
          const res = await driver.executeSql(
            database,
            `SELECT ${qCol} AS v FROM ${qTable} LIMIT 500`
          );
          const vals = (res[0]?.rows || []).map((row) => row.v).filter((v) => v !== null);
          fkPools.set(key, vals.length > 0 ? vals : [1]);
        } catch {
          fkPools.set(key, [1]);
        }
      }
    }
  }

  const rows: Record<string, unknown>[] = [];
  const baseStamp = Date.now() % 100000;

  for (let i = 0; i < count; i++) {
    const row: Record<string, unknown> = {};
    for (const rule of rules) {
      if (!rule.enabled || rule.generator === 'auto_inc') continue;

      if (rule.nullPct && rule.nullPct > 0 && Math.random() * 100 < rule.nullPct) {
        row[rule.column] = null;
        continue;
      }

      switch (rule.generator) {
        case 'sequence':
          row[rule.column] = (rule.min ?? 1) + i;
          break;
        case 'full_name':
          row[rule.column] = `${pick(FIRST_NAMES)}${pick(GIVEN_NAMES)}`;
          break;
        case 'username':
          row[rule.column] = `user_${baseStamp}_${i + 1}`;
          break;
        case 'email':
          row[rule.column] = `u${baseStamp}_${i + 1}@${pick(DOMAINS)}`;
          break;
        case 'phone':
          row[rule.column] = `1${randInt(3, 9)}${String(randInt(100000000, 999999999))}`;
          break;
        case 'city':
          row[rule.column] = pick(CITIES);
          break;
        case 'int_range':
          row[rule.column] = randInt(rule.min ?? 1, rule.max ?? 1000);
          break;
        case 'float_range': {
          const lo = rule.min ?? 1;
          const hi = rule.max ?? 1000;
          row[rule.column] = Number((lo + Math.random() * (hi - lo)).toFixed(2));
          break;
        }
        case 'datetime_range': {
          const daysAgo = randInt(0, 120);
          const dt = new Date(Date.now() - daysAgo * 86400_000 - randInt(0, 86400) * 1000);
          row[rule.column] = dt.toISOString().slice(0, 19).replace('T', ' ');
          break;
        }
        case 'enum':
          row[rule.column] =
            rule.values && rule.values.length > 0 ? pick(rule.values) : 'default';
          break;
        case 'pattern':
          row[rule.column] = expandPattern(rule.pattern || 'CODE-######');
          break;
        case 'uuid':
          row[rule.column] = crypto.randomUUID();
          break;
        case 'boolean':
          row[rule.column] = Math.random() > 0.35 ? 1 : 0;
          break;
        case 'fk_sample': {
          const pool = fkPools.get(`${rule.fkTable}.${rule.fkColumn}`) || [1];
          row[rule.column] = pick(pool);
          break;
        }
        case 'fixed':
          row[rule.column] = rule.fixedValue ?? '';
          break;
        case 'lorem':
        default:
          row[rule.column] = `${pick(WORDS)}-${pick(WORDS)}-${randInt(10, 99)}`;
          break;
      }
    }
    rows.push(row);
  }

  return rows;
}

export async function previewGeneratedRows(
  driver: DatabaseDriver,
  database: string,
  rules: ColumnGeneratorRule[],
  count = 15
): Promise<Record<string, unknown>[]> {
  return generateSyntheticRows(driver, database, rules, Math.min(30, Math.max(1, count)));
}

export async function executeDataGeneration(
  driver: DatabaseDriver,
  database: string,
  tableName: string,
  rules: ColumnGeneratorRule[],
  rowCount: number,
  truncateFirst = false
): Promise<DataGenResult> {
  const start = Date.now();
  const safeCount = Math.max(1, Math.min(10000, rowCount));
  if (truncateFirst) {
    await driver.truncateTable(database, tableName);
  }

  const rows = await generateSyntheticRows(driver, database, rules, safeCount);
  const batchSize = 200;
  let inserted = 0;

  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    const res = await driver.mutateTableRows(database, tableName, {
      inserts: chunk,
      updates: [],
      deletes: [],
      keyColumns: [],
    });
    inserted += res.inserted;
  }

  return {
    inserted,
    durationMs: Date.now() - start,
    previewRows: rows.slice(0, 15),
  };
}
