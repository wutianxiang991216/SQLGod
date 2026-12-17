import fs from 'fs';
import { Pool } from 'pg';
import { getEngineDefaults, isPostgresFamily } from '../../shared/engines';
import type {
  ColumnInfo,
  ConnectionConfig,
  DatabaseEngine,
  DatabaseInfo,
  DatabaseSummary,
  ExplainResult,
  ForeignKeyInfo,
  FunctionInfo,
  IndexInfo,
  QueryResultSet,
  RowMutationBatch,
  RowMutationResult,
  TableDataQueryRequest,
  TableDataQueryResponse,
  TableInfo,
  TableStructure,
  TriggerInfo,
  ViewInfo,
} from '../../shared/types';
import {
  buildPaginationClause,
  formatSqlLiteral,
  quoteIdent,
  quoteTable,
} from '../core/dialect';
import { compileSqlFilter } from '../core/filterCompiler';
import { splitSqlStatements } from '../core/importExport';
import { generateCreateTableDdl } from '../core/tableDesigner';
import { createSshTunnel, type SshTunnelHandle } from './sshTunnel';
import type { DatabaseDriver } from './types';

const PG_EXCLUDED_SCHEMAS_SQL = `('pg_catalog', 'information_schema', 'sys_catalog', 'sys', 'sysmac', 'anon', 'cstore', 'dbe_perf', 'dbe_pldeveloper', 'dbe_pldebugger', 'dbe_sql_util', 'pkg_service', 'snapshot', 'blockchain', 'db4ai', 'sqladvisor')`;

export class PostgresDriver implements DatabaseDriver {
  readonly engine: DatabaseEngine;
  private pools = new Map<string, Pool>();
  private tunnel: SshTunnelHandle | null = null;
  private effectiveHost = '127.0.0.1';
  private effectivePort = 5432;

  constructor(private readonly config: ConnectionConfig) {
    this.engine = isPostgresFamily(config.engine) ? config.engine : 'postgres';
  }

  private defaultDatabase(): string {
    return this.config.database || getEngineDefaults(this.engine).database || 'postgres';
  }

  async connect(): Promise<void> {
    if (this.pools.size > 0) return;

    this.effectiveHost = this.config.host || '127.0.0.1';
    this.effectivePort = this.config.port || getEngineDefaults(this.engine).port || 5432;

    if (this.config.ssh?.enabled) {
      this.tunnel = await createSshTunnel(
        this.config.ssh,
        this.effectiveHost,
        this.effectivePort
      );
      this.effectiveHost = this.tunnel.localHost;
      this.effectivePort = this.tunnel.localPort;
    }

    this.getPoolForDatabase(this.defaultDatabase());
  }

  private getPoolForDatabase(database: string): Pool {
    const dbKey = database || this.defaultDatabase();
    const existing = this.pools.get(dbKey);
    if (existing) return existing;

    const ssl = this.config.ssl?.enabled
      ? {
          rejectUnauthorized: this.config.ssl.rejectUnauthorized !== false,
          ca: this.config.ssl.ca ? fs.readFileSync(this.config.ssl.ca, 'utf8') : undefined,
          cert: this.config.ssl.cert ? fs.readFileSync(this.config.ssl.cert, 'utf8') : undefined,
          key: this.config.ssl.key ? fs.readFileSync(this.config.ssl.key, 'utf8') : undefined,
        }
      : undefined;

    const pool = new Pool({
      host: this.effectiveHost,
      port: this.effectivePort,
      user: this.config.username || getEngineDefaults(this.engine).username || 'postgres',
      password: this.config.password || '',
      database: dbKey,
      ssl,
      connectionTimeoutMillis: this.config.options?.connectTimeout || 10000,
      max: 5,
    });
    this.pools.set(dbKey, pool);
    return pool;
  }

  async close(): Promise<void> {
    for (const pool of this.pools.values()) {
      await pool.end();
    }
    this.pools.clear();
    if (this.tunnel) {
      await this.tunnel.close();
      this.tunnel = null;
    }
  }

  async ping(): Promise<{ version: string; latencyMs: number }> {
    const start = Date.now();
    try {
      await this.connect();
      const pool = this.getPoolForDatabase(this.defaultDatabase());
      const res = await pool.query('SELECT version() AS v');
      const raw = String(res.rows[0]?.v || getEngineDefaults(this.engine).label);
      return {
        version: raw.split(',').slice(0, 1).join(''),
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        this.engine !== 'postgres' &&
        /authentication|sasl|password|md5|sha256|sm3|unsupported/i.test(msg)
      ) {
        throw new Error(
          `${msg}（提示：${getEngineDefaults(this.engine).label} 需运行在 PostgreSQL 兼容模式或启用 md5 认证 password_encryption_type=1）`
        );
      }
      throw err;
    }
  }

  async listDatabases(): Promise<DatabaseInfo[]> {
    await this.connect();
    const pool = this.getPoolForDatabase(this.defaultDatabase());
    const res = await pool.query<{ name: string; size_bytes: string }>(
      `SELECT datname AS name, pg_database_size(datname)::text AS size_bytes
       FROM pg_database
       WHERE datistemplate = false
       ORDER BY datname`
    );
    return res.rows.map((r) => ({
      name: r.name,
      sizeBytes: r.size_bytes ? Number(r.size_bytes) : undefined,
    }));
  }

  async createDatabase(name: string): Promise<void> {
    await this.connect();
    const pool = this.getPoolForDatabase(this.defaultDatabase());
    await pool.query(`CREATE DATABASE ${quoteIdent(this.engine, name)}`);
  }

  async getDatabaseSummary(database: string): Promise<DatabaseSummary> {
    await this.connect();
    const pool = this.getPoolForDatabase(database);
    const engineLabel = getEngineDefaults(this.engine).label;

    const tablesRes = await pool.query<{
      name: string;
      schema: string;
      row_count: string;
    }>(
      `SELECT c.relname AS name, n.nspname AS schema, GREATEST(c.reltuples, 0)::bigint::text AS row_count
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind IN ('r', 'p')
         AND n.nspname NOT IN ${PG_EXCLUDED_SCHEMAS_SQL}
         AND n.nspname NOT LIKE 'pg_temp%' AND n.nspname NOT LIKE 'pg_toast%'
       ORDER BY n.nspname, c.relname`
    );

    const tables: TableInfo[] = tablesRes.rows.map((r) => ({
      name: r.name,
      schema: r.schema,
      type: 'table',
      rowCount: Number(r.row_count || 0),
      engine: engineLabel,
    }));

    const viewsRes = await pool.query<{
      name: string;
      schema: string;
      definition: string;
    }>(
      `SELECT table_name AS name, table_schema AS schema, view_definition AS definition
       FROM information_schema.views
       WHERE table_schema NOT IN ${PG_EXCLUDED_SCHEMAS_SQL}
       ORDER BY table_schema, table_name`
    );
    const views: ViewInfo[] = viewsRes.rows.map((v) => ({
      name: v.name,
      schema: v.schema,
      definition: v.definition,
    }));

    const funcsRes = await pool.query<{
      name: string;
      schema: string;
      type: string;
      return_type: string;
    }>(
      `SELECT routine_name AS name, routine_schema AS schema, routine_type AS type, data_type AS return_type
       FROM information_schema.routines
       WHERE routine_schema NOT IN ${PG_EXCLUDED_SCHEMAS_SQL}
       ORDER BY routine_name`
    );
    const functions: FunctionInfo[] = funcsRes.rows.map((f) => ({
      name: f.name,
      schema: f.schema,
      type: f.type,
      returnType: f.return_type,
    }));

    const trigRes = await pool.query<{
      name: string;
      timing: string;
      event: string;
      table_name: string;
      stmt: string;
    }>(
      `SELECT trigger_name AS name, action_timing AS timing, event_manipulation AS event,
              event_object_table AS table_name, action_statement AS stmt
       FROM information_schema.triggers
       WHERE trigger_schema NOT IN ${PG_EXCLUDED_SCHEMAS_SQL}
       ORDER BY trigger_name`
    );
    const triggers: TriggerInfo[] = trigRes.rows.map((t) => ({
      name: t.name,
      timing: t.timing,
      event: t.event,
      tableName: t.table_name,
      statement: t.stmt,
    }));

    return { database, tables, views, functions, triggers };
  }

  async getTableStructure(
    database: string,
    table: string,
    schema = 'public'
  ): Promise<TableStructure> {
    await this.connect();
    const pool = this.getPoolForDatabase(database);

    const pkRes = await pool.query<{ column_name: string }>(
      `SELECT kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       WHERE tc.constraint_type = 'PRIMARY KEY'
         AND tc.table_schema = $1 AND tc.table_name = $2`,
      [schema, table]
    );
    const pkSet = new Set(pkRes.rows.map((r) => r.column_name));

    const colRes = await pool.query<{
      column_name: string;
      data_type: string;
      udt_name: string;
      is_nullable: string;
      column_default: string | null;
      character_maximum_length: number | null;
      numeric_precision: number | null;
      numeric_scale: number | null;
      ordinal_position: number;
    }>(
      `SELECT column_name, data_type, udt_name, is_nullable, column_default,
              character_maximum_length, numeric_precision, numeric_scale, ordinal_position
       FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2
       ORDER BY ordinal_position`,
      [schema, table]
    );

    const columns: ColumnInfo[] = colRes.rows.map((c) => {
      const def = c.column_default || '';
      const isSerial = def.includes('nextval(');
      const rawType = c.character_maximum_length
        ? `${c.udt_name}(${c.character_maximum_length})`
        : c.data_type;
      return {
        name: c.column_name,
        type: c.udt_name.toUpperCase(),
        rawType,
        length: c.character_maximum_length ?? c.numeric_precision ?? undefined,
        decimals: c.numeric_scale ?? undefined,
        nullable: c.is_nullable === 'YES',
        primaryKey: pkSet.has(c.column_name),
        autoIncrement: isSerial,
        defaultValue: c.column_default,
        ordinalPosition: c.ordinal_position,
      };
    });

    const idxRes = await pool.query<{
      indexname: string;
      indexdef: string;
    }>(
      `SELECT indexname, indexdef
       FROM pg_indexes
       WHERE schemaname = $1 AND tablename = $2`,
      [schema, table]
    );
    const indexes: IndexInfo[] = idxRes.rows.map((idx) => {
      const colMatch = idx.indexdef.match(/\(([^)]+)\)\s*$/);
      const cols = colMatch
        ? colMatch[1].split(',').map((s) => s.trim().replace(/^"|"$/g, ''))
        : [];
      return {
        name: idx.indexname,
        columns: cols,
        unique: /\bUNIQUE\b/i.test(idx.indexdef),
        primary: idx.indexname.endsWith('_pkey'),
        type: 'BTREE',
      };
    });

    const fkRes = await pool.query<{
      constraint_name: string;
      column_name: string;
      foreign_table_name: string;
      foreign_column_name: string;
      delete_rule: string;
      update_rule: string;
    }>(
      `SELECT tc.constraint_name, kcu.column_name,
              ccu.table_name AS foreign_table_name,
              ccu.column_name AS foreign_column_name,
              rc.delete_rule, rc.update_rule
       FROM information_schema.table_constraints AS tc
       JOIN information_schema.key_column_usage AS kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       JOIN information_schema.constraint_column_usage AS ccu
         ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
       JOIN information_schema.referential_constraints AS rc
         ON rc.constraint_name = tc.constraint_name AND rc.constraint_schema = tc.table_schema
       WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = $1 AND tc.table_name = $2`,
      [schema, table]
    );
    const fkMap = new Map<string, ForeignKeyInfo>();
    for (const r of fkRes.rows) {
      const existing = fkMap.get(r.constraint_name);
      if (existing) {
        existing.columns.push(r.column_name);
        existing.referencedColumns.push(r.foreign_column_name);
      } else {
        fkMap.set(r.constraint_name, {
          name: r.constraint_name,
          columns: [r.column_name],
          referencedTable: r.foreign_table_name,
          referencedColumns: [r.foreign_column_name],
          onDelete: r.delete_rule,
          onUpdate: r.update_rule,
        });
      }
    }

    const struct: TableStructure = {
      tableName: table,
      schema,
      engine: getEngineDefaults(this.engine).label,
      columns,
      indexes,
      foreignKeys: Array.from(fkMap.values()),
      triggers: [],
      ddl: '',
    };
    struct.ddl = generateCreateTableDdl(this.engine, database, struct);
    return struct;
  }

  async queryTableData(
    database: string,
    table: string,
    req: TableDataQueryRequest,
    schema = 'public'
  ): Promise<TableDataQueryResponse> {
    await this.connect();
    const start = Date.now();
    const pool = this.getPoolForDatabase(database);
    const structure = await this.getTableStructure(database, table, schema);
    const qTable = quoteTable(this.engine, database, table, schema);

    const compiled = compileSqlFilter(this.engine, req.filters || [], req.sorts || []);
    const page = Math.max(1, req.page || 1);
    const pageSize = Math.max(1, Math.min(10000, req.pageSize || 100));
    const offset = (page - 1) * pageSize;

    const selectCols =
      req.columns && req.columns.length > 0
        ? req.columns.map((c) => quoteIdent(this.engine, c)).join(', ')
        : '*';

    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM ${qTable} ${compiled.whereSql}`.trim(),
      compiled.params
    );
    const totalCount = Number(countRes.rows[0]?.total || 0);

    const pagination = buildPaginationClause(
      this.engine,
      pageSize,
      offset,
      Boolean(compiled.orderBySql)
    );
    const dataSql = `SELECT ${selectCols} FROM ${qTable} ${compiled.whereSql} ${compiled.orderBySql} ${pagination}`
      .replace(/\s+/g, ' ')
      .trim();
    const dataRes = await pool.query(dataSql, compiled.params);

    const previewSql = `SELECT ${selectCols} FROM ${qTable} ${compiled.previewWhereSql} ${compiled.orderBySql} ${pagination}`
      .replace(/\s+/g, ' ')
      .trim();

    return {
      columns: structure.columns.map((c) => ({
        name: c.name,
        type: c.rawType || c.type,
        primaryKey: c.primaryKey,
        nullable: c.nullable,
      })),
      rows: dataRes.rows as Record<string, unknown>[],
      totalCount,
      page,
      pageSize,
      durationMs: Date.now() - start,
      executedSql: previewSql,
      filterSqlPreview: compiled.previewWhereSql,
    };
  }

  async mutateTableRows(
    database: string,
    table: string,
    batch: RowMutationBatch,
    schema = 'public'
  ): Promise<RowMutationResult> {
    await this.connect();
    const client = await this.getPoolForDatabase(database).connect();
    const qTable = quoteTable(this.engine, database, table, schema);
    const executedSqls: string[] = [];
    let inserted = 0;
    let updated = 0;
    let deleted = 0;

    await client.query('BEGIN');
    try {
      for (const row of batch.inserts || []) {
        const cols = Object.keys(row).filter((k) => row[k] !== undefined);
        const colsSql = cols.map((c) => quoteIdent(this.engine, c)).join(', ');
        const ph = cols.map((_, idx) => `$${idx + 1}`).join(', ');
        await client.query(
          `INSERT INTO ${qTable} (${colsSql}) VALUES (${ph})`,
          cols.map((c) => row[c])
        );
        executedSqls.push(
          `INSERT INTO ${qTable} (${colsSql}) VALUES (${cols.map((c) => formatSqlLiteral(this.engine, row[c])).join(', ')});`
        );
        inserted++;
      }

      for (const item of batch.updates || []) {
        const changeCols = Object.keys(item.changes);
        if (changeCols.length === 0) continue;
        const params: unknown[] = [];
        const sets = changeCols.map((c) => {
          params.push(item.changes[c]);
          return `${quoteIdent(this.engine, c)} = $${params.length}`;
        });
        const wheres: string[] = [];
        for (const [k, v] of Object.entries(item.key)) {
          const qk = quoteIdent(this.engine, k);
          if (v === null || v === undefined) {
            wheres.push(`${qk} IS NULL`);
          } else {
            params.push(v);
            wheres.push(`${qk} = $${params.length}`);
          }
        }
        await client.query(
          `UPDATE ${qTable} SET ${sets.join(', ')} WHERE ${wheres.join(' AND ')}`,
          params
        );
        executedSqls.push(`UPDATE ${qTable} ...;`);
        updated++;
      }

      for (const keyObj of batch.deletes || []) {
        const params: unknown[] = [];
        const wheres: string[] = [];
        for (const [k, v] of Object.entries(keyObj)) {
          const qk = quoteIdent(this.engine, k);
          if (v === null || v === undefined) {
            wheres.push(`${qk} IS NULL`);
          } else {
            params.push(v);
            wheres.push(`${qk} = $${params.length}`);
          }
        }
        await client.query(
          `DELETE FROM ${qTable} WHERE ${wheres.join(' AND ')}`,
          params
        );
        executedSqls.push(`DELETE FROM ${qTable} WHERE ...;`);
        deleted++;
      }

      await client.query('COMMIT');
      return { inserted, updated, deleted, executedSqls };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async executeSql(
    database: string,
    sql: string,
    params?: unknown[]
  ): Promise<QueryResultSet[]> {
    await this.connect();
    const pool = this.getPoolForDatabase(database);
    const statements = params && params.length > 0 ? [sql] : splitSqlStatements(sql);
    const results: QueryResultSet[] = [];

    for (const stmtSql of statements) {
      const start = Date.now();
      try {
        const res = await pool.query(stmtSql, params || []);
        const cols = res.fields?.map((f) => ({ name: f.name })) || [];
        results.push({
          columns: cols,
          rows: (res.rows as Record<string, unknown>[]) || [],
          affectedRows: cols.length === 0 ? res.rowCount ?? 0 : undefined,
          durationMs: Date.now() - start,
          sql: stmtSql,
          message:
            cols.length > 0
              ? `${res.rows.length} row(s) returned`
              : `Affected rows: ${res.rowCount ?? 0}`,
        });
      } catch (err) {
        results.push({
          columns: [],
          rows: [],
          durationMs: Date.now() - start,
          sql: stmtSql,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return results;
  }

  async explainSql(database: string, sql: string): Promise<ExplainResult> {
    await this.connect();
    const start = Date.now();
    const targetSql = splitSqlStatements(sql)[0] || sql;
    const res = await this.executeSql(database, `EXPLAIN ${targetSql}`);
    const first = res[0];
    if (first?.error) throw new Error(first.error);
    const planText = first.rows
      .map((r) => String(Object.values(r)[0] || ''))
      .join('\n');
    return {
      sql: targetSql,
      planText,
      rows: first.rows,
      columns: first.columns.map((c) => c.name),
      durationMs: Date.now() - start,
    };
  }

  async dropTable(database: string, table: string, schema = 'public'): Promise<void> {
    await this.connect();
    await this.getPoolForDatabase(database).query(
      `DROP TABLE IF EXISTS ${quoteTable(this.engine, database, table, schema)}`
    );
  }

  async truncateTable(database: string, table: string, schema = 'public'): Promise<void> {
    await this.connect();
    await this.getPoolForDatabase(database).query(
      `TRUNCATE TABLE ${quoteTable(this.engine, database, table, schema)}`
    );
  }

  async duplicateTable(
    database: string,
    sourceTable: string,
    newTableName: string,
    withData: boolean,
    schema = 'public'
  ): Promise<void> {
    await this.connect();
    const qNew = quoteTable(this.engine, database, newTableName, schema);
    const qSrc = quoteTable(this.engine, database, sourceTable, schema);
    await this.getPoolForDatabase(database).query(
      `CREATE TABLE ${qNew} AS SELECT * FROM ${qSrc}${withData ? '' : ' WITH NO DATA'}`
    );
  }
}
