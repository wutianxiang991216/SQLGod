import fs from 'fs';
import mysql from 'mysql2/promise';
import { getEngineDefaults, isMysqlFamily } from '../../shared/engines';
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
import { createSshTunnel, type SshTunnelHandle } from './sshTunnel';
import type { DatabaseDriver } from './types';

export function buildMysqlPoolOptions(
  config: ConnectionConfig,
  host: string,
  port: number
): mysql.PoolOptions {
  let sslOpt: mysql.SslOptions | undefined;
  if (config.ssl?.enabled) {
    sslOpt = {
      rejectUnauthorized: config.ssl.rejectUnauthorized !== false,
      ca: config.ssl.ca ? fs.readFileSync(config.ssl.ca, 'utf8') : undefined,
      cert: config.ssl.cert ? fs.readFileSync(config.ssl.cert, 'utf8') : undefined,
      key: config.ssl.key ? fs.readFileSync(config.ssl.key, 'utf8') : undefined,
    };
  }

  const allowPublicKeyRetrieval =
    config.options?.allowPublicKeyRetrieval ?? Boolean(config.ssh?.enabled);

  return {
    host,
    port,
    user: config.username || 'root',
    password: config.password || '',
    database: config.database || undefined,
    ssl: sslOpt,
    allowPublicKeyRetrieval,
    connectTimeout: config.options?.connectTimeout || 10000,
    waitForConnections: true,
    connectionLimit: 5,
    supportBigNumbers: true,
    bigNumberStrings: false,
    dateStrings: true,
  };
}

export function formatMysqlError(err: unknown): Error {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? (err as { code?: unknown }).code
      : undefined;
  const rawMessage = err instanceof Error ? err.message : String(err);

  if (
    code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED' ||
    /allowPublicKeyRetrieval|PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED/i.test(rawMessage)
  ) {
    const wrapped = new Error(
      'MySQL 服务端使用 caching_sha2_password 认证，但当前未开启 SSL/TLS，驱动默认禁止在非加密通道获取服务端 RSA 公钥。请在「SSL」页签开启 SSL/TLS（内网自签证书可取消勾选“验证服务器证书”），或在「高级」页签勾选「允许非 SSL 连接获取服务端 RSA 公钥 (allowPublicKeyRetrieval)」后重试。'
    ) as Error & { code?: string };
    wrapped.code = 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED';
    return wrapped;
  }

  return err instanceof Error ? err : new Error(rawMessage);
}

export class MysqlDriver implements DatabaseDriver {
  readonly engine: DatabaseEngine;
  private pool: mysql.Pool | null = null;
  private tunnel: SshTunnelHandle | null = null;

  constructor(private readonly config: ConnectionConfig) {
    this.engine = isMysqlFamily(config.engine) ? config.engine : 'mysql';
  }

  async connect(): Promise<void> {
    if (this.pool) return;
    let host = this.config.host || '127.0.0.1';
    let port = this.config.port || getEngineDefaults(this.engine).port || 3306;

    if (this.config.ssh?.enabled) {
      this.tunnel = await createSshTunnel(this.config.ssh, host, port);
      host = this.tunnel.localHost;
      port = this.tunnel.localPort;
    }

    this.pool = mysql.createPool(buildMysqlPoolOptions(this.config, host, port));
  }

  private ensurePool(): mysql.Pool {
    if (!this.pool) throw new Error('MySQL connection is not open');
    return this.pool;
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.tunnel) {
      await this.tunnel.close();
      this.tunnel = null;
    }
  }

  async ping(): Promise<{ version: string; latencyMs: number }> {
    const start = Date.now();
    await this.connect();
    try {
      const [rows] = await this.ensurePool().query<mysql.RowDataPacket[]>(
        'SELECT VERSION() AS v'
      );
      return {
        version: String(rows[0]?.v || this.engine),
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      throw formatMysqlError(err);
    }
  }

  async listDatabases(): Promise<DatabaseInfo[]> {
    await this.connect();
    try {
      const [rows] = await this.ensurePool().query<mysql.RowDataPacket[]>(
        `SELECT
        SCHEMA_NAME AS name,
        DEFAULT_CHARACTER_SET_NAME AS charset
       FROM information_schema.SCHEMATA
       ORDER BY SCHEMA_NAME`
      );
      return rows.map((r) => ({
        name: String(r.name),
        charset: r.charset ? String(r.charset) : undefined,
      }));
    } catch (err) {
      throw formatMysqlError(err);
    }
  }

  async createDatabase(name: string): Promise<void> {
    await this.connect();
    const charsetClause =
      this.engine === 'doris' ? '' : ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci';
    await this.ensurePool().query(`CREATE DATABASE ${quoteIdent(this.engine, name)}${charsetClause}`);
  }

  async getDatabaseSummary(database: string): Promise<DatabaseSummary> {
    await this.connect();
    const pool = this.ensurePool();

    const [tableRows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT
        TABLE_NAME AS name,
        TABLE_TYPE AS tableType,
        ENGINE AS engine,
        TABLE_ROWS AS rowCount,
        DATA_LENGTH AS dataLength,
        TABLE_COMMENT AS comment,
        UPDATE_TIME AS updatedAt
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ?
       ORDER BY TABLE_NAME`,
      [database]
    );

    const tables: TableInfo[] = tableRows
      .filter((t) => String(t.tableType) === 'BASE TABLE')
      .map((t) => ({
        name: String(t.name),
        type: 'table',
        rowCount: t.rowCount !== null ? Number(t.rowCount) : undefined,
        dataLength: t.dataLength !== null ? Number(t.dataLength) : undefined,
        engine: t.engine ? String(t.engine) : undefined,
        comment: t.comment ? String(t.comment) : undefined,
        updatedAt: t.updatedAt ? String(t.updatedAt) : undefined,
      }));

    let views: ViewInfo[] = [];
    try {
      const [viewRows] = await pool.query<mysql.RowDataPacket[]>(
        `SELECT TABLE_NAME AS name, VIEW_DEFINITION AS def
         FROM information_schema.VIEWS
         WHERE TABLE_SCHEMA = ?
         ORDER BY TABLE_NAME`,
        [database]
      );
      views = viewRows.map((v) => ({
        name: String(v.name),
        definition: v.def ? String(v.def) : undefined,
      }));
    } catch {
      views = [];
    }

    let functions: FunctionInfo[] = [];
    try {
      const [routineRows] = await pool.query<mysql.RowDataPacket[]>(
        `SELECT ROUTINE_NAME AS name, ROUTINE_TYPE AS type, DTD_IDENTIFIER AS returnType, ROUTINE_DEFINITION AS def
         FROM information_schema.ROUTINES
         WHERE ROUTINE_SCHEMA = ?
         ORDER BY ROUTINE_NAME`,
        [database]
      );
      functions = routineRows.map((r) => ({
        name: String(r.name),
        type: String(r.type || 'FUNCTION'),
        returnType: r.returnType ? String(r.returnType) : undefined,
        definition: r.def ? String(r.def) : undefined,
      }));
    } catch {
      functions = [];
    }

    let triggers: TriggerInfo[] = [];
    try {
      const [trigRows] = await pool.query<mysql.RowDataPacket[]>(
        `SELECT TRIGGER_NAME AS name, ACTION_TIMING AS timing, EVENT_MANIPULATION AS event,
                EVENT_OBJECT_TABLE AS tableName, ACTION_STATEMENT AS stmt
         FROM information_schema.TRIGGERS
         WHERE TRIGGER_SCHEMA = ?
         ORDER BY TRIGGER_NAME`,
        [database]
      );
      triggers = trigRows.map((tr) => ({
        name: String(tr.name),
        timing: String(tr.timing),
        event: String(tr.event),
        tableName: String(tr.tableName),
        statement: String(tr.stmt || ''),
      }));
    } catch {
      triggers = [];
    }

    return { database, tables, views, functions, triggers };
  }

  async getTableStructure(database: string, table: string): Promise<TableStructure> {
    await this.connect();
    const pool = this.ensurePool();

    const [colRows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT COLUMN_NAME, DATA_TYPE, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY,
              EXTRA, COLUMN_DEFAULT, COLUMN_COMMENT, ORDINAL_POSITION,
              CHARACTER_MAXIMUM_LENGTH, NUMERIC_PRECISION, NUMERIC_SCALE
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
       ORDER BY ORDINAL_POSITION`,
      [database, table]
    );

    const columns: ColumnInfo[] = colRows.map((c) => {
      const colType = String(c.COLUMN_TYPE || c.DATA_TYPE || '');
      const lenMatch = colType.match(/\((\d+)(?:\s*,\s*(\d+))?\)/);
      return {
        name: String(c.COLUMN_NAME),
        type: String(c.DATA_TYPE || '').toUpperCase(),
        rawType: colType,
        length: lenMatch
          ? Number(lenMatch[1])
          : c.CHARACTER_MAXIMUM_LENGTH
            ? Number(c.CHARACTER_MAXIMUM_LENGTH)
            : c.NUMERIC_PRECISION
              ? Number(c.NUMERIC_PRECISION)
              : undefined,
        decimals: lenMatch?.[2]
          ? Number(lenMatch[2])
          : c.NUMERIC_SCALE !== null && c.NUMERIC_SCALE !== undefined
            ? Number(c.NUMERIC_SCALE)
            : undefined,
        nullable: String(c.IS_NULLABLE) === 'YES',
        primaryKey: String(c.COLUMN_KEY) === 'PRI',
        autoIncrement: String(c.EXTRA || '').toLowerCase().includes('auto_increment'),
        defaultValue:
          c.COLUMN_DEFAULT !== null && c.COLUMN_DEFAULT !== undefined
            ? String(c.COLUMN_DEFAULT)
            : null,
        comment: c.COLUMN_COMMENT ? String(c.COLUMN_COMMENT) : undefined,
        ordinalPosition: Number(c.ORDINAL_POSITION || 0),
      };
    });

    const idxMap = new Map<string, IndexInfo>();
    try {
      const [statRows] = await pool.query<mysql.RowDataPacket[]>(
        `SELECT INDEX_NAME, COLUMN_NAME, NON_UNIQUE, INDEX_TYPE, INDEX_COMMENT, SEQ_IN_INDEX
         FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
         ORDER BY INDEX_NAME, SEQ_IN_INDEX`,
        [database, table]
      );

      for (const r of statRows) {
        const name = String(r.INDEX_NAME);
        const existing = idxMap.get(name);
        if (existing) {
          existing.columns.push(String(r.COLUMN_NAME));
        } else {
          idxMap.set(name, {
            name,
            columns: [String(r.COLUMN_NAME)],
            unique: Number(r.NON_UNIQUE) === 0,
            primary: name === 'PRIMARY',
            type: r.INDEX_TYPE ? String(r.INDEX_TYPE) : 'BTREE',
            comment: r.INDEX_COMMENT ? String(r.INDEX_COMMENT) : undefined,
          });
        }
      }
    } catch {
      // Doris / compatible engines may omit STATISTICS
    }

    const fkMap = new Map<string, ForeignKeyInfo>();
    try {
      const [fkRows] = await pool.query<mysql.RowDataPacket[]>(
        `SELECT k.CONSTRAINT_NAME, k.COLUMN_NAME, k.REFERENCED_TABLE_NAME,
                k.REFERENCED_COLUMN_NAME, rc.DELETE_RULE, rc.UPDATE_RULE
         FROM information_schema.KEY_COLUMN_USAGE k
         LEFT JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
           ON rc.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
           AND rc.CONSTRAINT_NAME = k.CONSTRAINT_NAME
         WHERE k.TABLE_SCHEMA = ? AND k.TABLE_NAME = ? AND k.REFERENCED_TABLE_NAME IS NOT NULL
         ORDER BY k.CONSTRAINT_NAME, k.ORDINAL_POSITION`,
        [database, table]
      );

      for (const r of fkRows) {
        const name = String(r.CONSTRAINT_NAME);
        const existing = fkMap.get(name);
        if (existing) {
          existing.columns.push(String(r.COLUMN_NAME));
          existing.referencedColumns.push(String(r.REFERENCED_COLUMN_NAME));
        } else {
          fkMap.set(name, {
            name,
            columns: [String(r.COLUMN_NAME)],
            referencedTable: String(r.REFERENCED_TABLE_NAME),
            referencedColumns: [String(r.REFERENCED_COLUMN_NAME)],
            onDelete: r.DELETE_RULE ? String(r.DELETE_RULE) : undefined,
            onUpdate: r.UPDATE_RULE ? String(r.UPDATE_RULE) : undefined,
          });
        }
      }
    } catch {
      // Some engines do not populate foreign key metadata
    }

    let ddl = '';
    try {
      const [ddlRows] = await pool.query<mysql.RowDataPacket[]>(
        `SHOW CREATE TABLE ${quoteTable(this.engine, database, table)}`
      );
      ddl = String(ddlRows[0]?.['Create Table'] || '');
    } catch {
      ddl = '';
    }

    let trigRows: mysql.RowDataPacket[] = [];
    try {
      const [rows] = await pool.query<mysql.RowDataPacket[]>(
        `SELECT TRIGGER_NAME AS name, ACTION_TIMING AS timing, EVENT_MANIPULATION AS event,
                ACTION_STATEMENT AS stmt
         FROM information_schema.TRIGGERS
         WHERE TRIGGER_SCHEMA = ? AND EVENT_OBJECT_TABLE = ?`,
        [database, table]
      );
      trigRows = rows;
    } catch {
      trigRows = [];
    }

    return {
      tableName: table,
      columns,
      indexes: Array.from(idxMap.values()),
      foreignKeys: Array.from(fkMap.values()),
      triggers: trigRows.map((tr) => ({
        name: String(tr.name),
        timing: String(tr.timing),
        event: String(tr.event),
        tableName: table,
        statement: String(tr.stmt || ''),
      })),
      ddl,
    };
  }

  async queryTableData(
    database: string,
    table: string,
    req: TableDataQueryRequest
  ): Promise<TableDataQueryResponse> {
    await this.connect();
    const start = Date.now();
    const pool = this.ensurePool();
    const structure = await this.getTableStructure(database, table);
    const qTable = quoteTable(this.engine, database, table);

    const compiled = compileSqlFilter(this.engine, req.filters || [], req.sorts || []);
    const page = Math.max(1, req.page || 1);
    const pageSize = Math.max(1, Math.min(10000, req.pageSize || 100));
    const offset = (page - 1) * pageSize;

    const selectCols =
      req.columns && req.columns.length > 0
        ? req.columns.map((c) => quoteIdent(this.engine, c)).join(', ')
        : '*';

    const countSql = `SELECT COUNT(*) AS total FROM ${qTable} ${compiled.whereSql}`.trim();
    const [countRows] = await pool.query<mysql.RowDataPacket[]>(countSql, compiled.params);
    const totalCount = Number(countRows[0]?.total || 0);

    const pagination = buildPaginationClause(
      this.engine,
      pageSize,
      offset,
      Boolean(compiled.orderBySql)
    );
    const dataSql = `SELECT ${selectCols} FROM ${qTable} ${compiled.whereSql} ${compiled.orderBySql} ${pagination}`
      .replace(/\s+/g, ' ')
      .trim();
    const [rows] = await pool.query<mysql.RowDataPacket[]>(dataSql, compiled.params);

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
      rows: rows as Record<string, unknown>[],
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
    batch: RowMutationBatch
  ): Promise<RowMutationResult> {
    await this.connect();
    const conn = await this.ensurePool().getConnection();
    const qTable = quoteTable(this.engine, database, table);
    const executedSqls: string[] = [];
    let inserted = 0;
    let updated = 0;
    let deleted = 0;

    await conn.beginTransaction();
    try {
      for (const row of batch.inserts || []) {
        const cols = Object.keys(row).filter((k) => row[k] !== undefined);
        const colsSql = cols.map((c) => quoteIdent(this.engine, c)).join(', ');
        const placeholders = cols.map(() => '?').join(', ');
        const values = cols.map((c) => row[c]);
        await conn.query(`INSERT INTO ${qTable} (${colsSql}) VALUES (${placeholders})`, values);
        const litVals = cols.map((c) => formatSqlLiteral(this.engine, row[c])).join(', ');
        executedSqls.push(`INSERT INTO ${qTable} (${colsSql}) VALUES (${litVals});`);
        inserted++;
      }

      for (const item of batch.updates || []) {
        const changeCols = Object.keys(item.changes);
        if (changeCols.length === 0) continue;
        const keyEntries = Object.entries(item.key);
        const setClause = changeCols
          .map((c) => `${quoteIdent(this.engine, c)} = ?`)
          .join(', ');
        const whereParts: string[] = [];
        const whereParams: unknown[] = [];
        for (const [k, v] of keyEntries) {
          const qk = quoteIdent(this.engine, k);
          if (v === null || v === undefined) {
            whereParts.push(`${qk} IS NULL`);
          } else {
            whereParts.push(`${qk} = ?`);
            whereParams.push(v);
          }
        }
        await conn.query(
          `UPDATE ${qTable} SET ${setClause} WHERE ${whereParts.join(' AND ')}`,
          [...changeCols.map((c) => item.changes[c]), ...whereParams]
        );
        executedSqls.push(`UPDATE ${qTable} ...;`);
        updated++;
      }

      for (const keyObj of batch.deletes || []) {
        const keyEntries = Object.entries(keyObj);
        const whereParts: string[] = [];
        const whereParams: unknown[] = [];
        for (const [k, v] of keyEntries) {
          const qk = quoteIdent(this.engine, k);
          if (v === null || v === undefined) {
            whereParts.push(`${qk} IS NULL`);
          } else {
            whereParts.push(`${qk} = ?`);
            whereParams.push(v);
          }
        }
        await conn.query(
          `DELETE FROM ${qTable} WHERE ${whereParts.join(' AND ')}`,
          whereParams
        );
        executedSqls.push(`DELETE FROM ${qTable} WHERE ...;`);
        deleted++;
      }

      await conn.commit();
      return { inserted, updated, deleted, executedSqls };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async executeSql(
    database: string,
    sql: string,
    params?: unknown[]
  ): Promise<QueryResultSet[]> {
    await this.connect();
    const conn = await this.ensurePool().getConnection();
    const results: QueryResultSet[] = [];
    try {
      if (database) {
        await conn.query(`USE ${quoteIdent(this.engine, database)}`);
      }
      const statements = params && params.length > 0 ? [sql] : splitSqlStatements(sql);
      for (const stmtSql of statements) {
        const start = Date.now();
        try {
          const [res, fields] = await conn.query(stmtSql, params || []);
          if (Array.isArray(res)) {
            const rows = res as Record<string, unknown>[];
            const cols =
              fields && Array.isArray(fields)
                ? fields.map((f) => ({ name: f.name }))
                : rows[0]
                  ? Object.keys(rows[0]).map((name) => ({ name }))
                  : [];
            results.push({
              columns: cols,
              rows,
              durationMs: Date.now() - start,
              sql: stmtSql,
              message: `${rows.length} row(s) returned`,
            });
          } else {
            const header = res as mysql.ResultSetHeader;
            results.push({
              columns: [],
              rows: [],
              affectedRows: header.affectedRows,
              insertId: header.insertId,
              durationMs: Date.now() - start,
              sql: stmtSql,
              message: `Affected rows: ${header.affectedRows}`,
            });
          }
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
    } finally {
      conn.release();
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
    const cols = first?.columns.map((c) => c.name) || [];
    return {
      sql: targetSql,
      planText: JSON.stringify(first?.rows || [], null, 2),
      rows: first?.rows || [],
      columns: cols,
      durationMs: Date.now() - start,
    };
  }

  async dropTable(database: string, table: string): Promise<void> {
    await this.connect();
    await this.ensurePool().query(
      `DROP TABLE IF EXISTS ${quoteTable(this.engine, database, table)}`
    );
  }

  async truncateTable(database: string, table: string): Promise<void> {
    await this.connect();
    await this.ensurePool().query(
      `TRUNCATE TABLE ${quoteTable(this.engine, database, table)}`
    );
  }

  async duplicateTable(
    database: string,
    sourceTable: string,
    newTableName: string,
    withData: boolean
  ): Promise<void> {
    await this.connect();
    const qNew = quoteTable(this.engine, database, newTableName);
    const qSrc = quoteTable(this.engine, database, sourceTable);
    await this.ensurePool().query(`CREATE TABLE ${qNew} LIKE ${qSrc}`);
    if (withData) {
      await this.ensurePool().query(`INSERT INTO ${qNew} SELECT * FROM ${qSrc}`);
    }
  }
}
