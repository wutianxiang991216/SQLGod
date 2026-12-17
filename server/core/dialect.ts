import type { DatabaseEngine } from '../../shared/types';

export function quoteIdent(engine: DatabaseEngine, ident: string): string {
  if (!ident) return ident;
  switch (engine) {
    case 'mysql':
    case 'mariadb':
      return `\`${ident.replace(/`/g, '``')}\``;
    case 'mssql':
      return `[${ident.replace(/\]/g, ']]')}]`;
    case 'postgres':
    case 'sqlite':
    case 'oracle':
    default:
      return `"${ident.replace(/"/g, '""')}"`;
  }
}

export function quoteTable(
  engine: DatabaseEngine,
  database: string | undefined,
  table: string,
  schema?: string
): string {
  const qTable = quoteIdent(engine, table);
  if (engine === 'sqlite') {
    if (database && database !== 'main' && database !== 'temp') {
      return `${quoteIdent(engine, database)}.${qTable}`;
    }
    return qTable;
  }
  if (engine === 'mysql' || engine === 'mariadb') {
    return database ? `${quoteIdent(engine, database)}.${qTable}` : qTable;
  }
  if (engine === 'postgres') {
    const sch = schema || 'public';
    return `${quoteIdent(engine, sch)}.${qTable}`;
  }
  if (engine === 'mssql') {
    const sch = schema || 'dbo';
    return database
      ? `${quoteIdent(engine, database)}.${quoteIdent(engine, sch)}.${qTable}`
      : `${quoteIdent(engine, sch)}.${qTable}`;
  }
  if (engine === 'oracle') {
    return schema ? `${quoteIdent(engine, schema)}.${qTable}` : qTable;
  }
  return qTable;
}

export function formatSqlLiteral(engine: DatabaseEngine, value: unknown): string {
  if (value === null || value === undefined) return 'NULL';

  if (typeof value === 'boolean') {
    if (engine === 'postgres' || engine === 'mysql' || engine === 'mariadb') {
      return value ? 'TRUE' : 'FALSE';
    }
    return value ? '1' : '0';
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'NULL';
    return String(value);
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (value instanceof Date) {
    const iso = value.toISOString().replace('T', ' ').replace('Z', '');
    return `'${iso}'`;
  }

  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const hex = Buffer.from(value).toString('hex');
    if (engine === 'mssql') return `0x${hex}`;
    if (engine === 'postgres') return `'\\x${hex}'::bytea`;
    return `X'${hex}'`;
  }

  if (typeof value === 'object') {
    const json = JSON.stringify(value);
    return escapeSqlString(engine, json);
  }

  return escapeSqlString(engine, String(value));
}

export function escapeSqlString(engine: DatabaseEngine, text: string): string {
  if (engine === 'mysql' || engine === 'mariadb') {
    const escaped = text
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\0/g, '\\0')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r');
    return `'${escaped}'`;
  }
  return `'${text.replace(/'/g, "''")}'`;
}

export function escapeLikePattern(text: string): string {
  return text.replace(/!/g, '!!').replace(/%/g, '!%').replace(/_/g, '!_');
}

export function buildPaginationClause(
  engine: DatabaseEngine,
  limit: number,
  offset: number,
  hasOrderBy: boolean
): string {
  const safeLimit = Math.max(1, Math.floor(limit));
  const safeOffset = Math.max(0, Math.floor(offset));

  if (engine === 'mssql') {
    const orderPrefix = hasOrderBy ? '' : 'ORDER BY (SELECT NULL) ';
    return `${orderPrefix}OFFSET ${safeOffset} ROWS FETCH NEXT ${safeLimit} ROWS ONLY`;
  }
  if (engine === 'oracle') {
    return `OFFSET ${safeOffset} ROWS FETCH NEXT ${safeLimit} ROWS ONLY`;
  }
  return `LIMIT ${safeLimit} OFFSET ${safeOffset}`;
}

export function getEngineTypes(engine: DatabaseEngine): string[] {
  switch (engine) {
    case 'sqlite':
      return ['INTEGER', 'TEXT', 'REAL', 'BLOB', 'NUMERIC', 'BOOLEAN', 'DATETIME'];
    case 'mysql':
    case 'mariadb':
      return [
        'INT',
        'BIGINT',
        'SMALLINT',
        'TINYINT',
        'VARCHAR',
        'CHAR',
        'TEXT',
        'LONGTEXT',
        'DECIMAL',
        'DOUBLE',
        'FLOAT',
        'BOOLEAN',
        'DATE',
        'DATETIME',
        'TIMESTAMP',
        'JSON',
        'BLOB',
      ];
    case 'postgres':
      return [
        'INTEGER',
        'BIGINT',
        'SMALLINT',
        'SERIAL',
        'BIGSERIAL',
        'VARCHAR',
        'TEXT',
        'CHAR',
        'NUMERIC',
        'DOUBLE PRECISION',
        'REAL',
        'BOOLEAN',
        'DATE',
        'TIMESTAMP',
        'TIMESTAMPTZ',
        'JSONB',
        'UUID',
        'BYTEA',
      ];
    case 'mssql':
      return [
        'INT',
        'BIGINT',
        'SMALLINT',
        'TINYINT',
        'BIT',
        'NVARCHAR',
        'VARCHAR',
        'NTEXT',
        'DECIMAL',
        'FLOAT',
        'DATE',
        'DATETIME2',
        'UNIQUEIDENTIFIER',
        'VARBINARY',
      ];
    case 'oracle':
      return [
        'NUMBER',
        'INTEGER',
        'VARCHAR2',
        'NVARCHAR2',
        'CHAR',
        'CLOB',
        'DATE',
        'TIMESTAMP',
        'FLOAT',
        'BLOB',
        'RAW',
      ];
    default:
      return ['STRING', 'NUMBER', 'BOOLEAN', 'OBJECT', 'ARRAY', 'DATE'];
  }
}
