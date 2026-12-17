import dmdb from 'dmdb';
import type {
  ColumnInfo,
  ConnectionConfig,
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

function pickCol<T = unknown>(row: Record<string, unknown>, key: string): T | undefined {
  if (key in row) return row[key] as T;
  const upper = key.toUpperCase();
  if (upper in row) return row[upper] as T;
  const lower = key.toLowerCase();
  if (lower in row) return row[lower] as T;
  return undefined;
}

const DM_SYSTEM_SCHEMAS = new Set(['SYS', 'SYSAUDITOR', 'SYSSSO', 'CTISYS', 'SYSJOB']);

export class DmDriver implements DatabaseDriver {
  readonly engine = 'dm' as const;
  private conn: dmdb.Connection | null = null;
  private tunnel: SshTunnelHandle | null = null;
  private effectiveHost = '127.0.0.1';
  private effectivePort = 5236;
  private opChain: Promise<void> = Promise.resolve();

  constructor(private readonly config: ConnectionConfig) {}

  private defaultOwner(): string {
    return (this.config.database || this.config.username || 'SYSDBA').trim() || 'SYSDBA';
  }

  private async openPhysicalConnection(): Promise<dmdb.Connection> {
    if (!Array.isArray(dmdb.fetchAsString) || !dmdb.fetchAsString.includes(dmdb.CLOB)) {
      dmdb.fetchAsString = [dmdb.CLOB];
    }
    const attrs: dmdb.ConnectionAttributes = {
      connectString: `${this.effectiveHost}:${this.effectivePort}`,
      user: this.config.username || 'SYSDBA',
      password: this.config.password || '',
      schema: this.config.database?.trim() || undefined,
      connectTimeout: this.config.options?.connectTimeout || 10000,
      autoCommit: false,
      columnNameCase: 'upper',
    };
    return dmdb.getConnection(attrs);
  }

  async connect(): Promise<void> {
    if (this.conn) return;

    this.effectiveHost = this.config.host || '127.0.0.1';
    this.effectivePort = this.config.port || 5236;

    if (this.config.ssh?.enabled) {
      this.tunnel = await createSshTunnel(
        this.config.ssh,
        this.effectiveHost,
        this.effectivePort
      );
      this.effectiveHost = this.tunnel.localHost;
      this.effectivePort = this.tunnel.localPort;
    }

    this.conn = await this.openPhysicalConnection();
  }

  private runSerialized<T>(fn: (conn: dmdb.Connection) => Promise<T>): Promise<T> {
    const task = this.opChain.then(async () => {
      await this.connect();
      try {
        return await fn(this.conn!);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/closed|reset|broken|ECONN|socket|connection/i.test(msg)) {
          try {
            await this.conn?.close();
          } catch {
            // ignore stale close error
          }
          this.conn = await this.openPhysicalConnection();
          return fn(this.conn);
        }
        throw err;
      }
    });
    this.opChain = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }

  async close(): Promise<void> {
    if (this.conn) {
      try {
        await this.conn.close();
      } catch {
        // ignore close error
      }
      this.conn = null;
    }
    if (this.tunnel) {
      await this.tunnel.close();
      this.tunnel = null;
    }
  }

  async ping(): Promise<{ version: string; latencyMs: number }> {
    const start = Date.now();
    return this.runSerialized(async (conn) => {
      try {
        const res = await conn.execute<Record<string, unknown>>(
          'SELECT BANNER FROM V$VERSION WHERE ROWNUM = 1',
          [],
          { outFormat: dmdb.OUT_FORMAT_OBJECT }
        );
        const banner = pickCol<string>(res.rows?.[0] || {}, 'BANNER');
        return {
          version: banner ? String(banner) : 'DM8 Database',
          latencyMs: Date.now() - start,
        };
      } catch {
        const res = await conn.execute<Record<string, unknown>>(
          'SELECT ID_CODE() AS VER',
          [],
          { outFormat: dmdb.OUT_FORMAT_OBJECT }
        );
        const ver = pickCol<string>(res.rows?.[0] || {}, 'VER');
        return {
          version: ver ? `DM ${ver}` : 'DM8 Database',
          latencyMs: Date.now() - start,
        };
      }
    });
  }

  async listDatabases(): Promise<DatabaseInfo[]> {
    return this.runSerialized(async (conn) => {
      try {
        const res = await conn.execute<Record<string, unknown>>(
          `SELECT DISTINCT OBJECT_NAME AS NAME
           FROM ALL_OBJECTS
           WHERE OBJECT_TYPE = 'SCH'
           ORDER BY OBJECT_NAME`,
          [],
          { outFormat: dmdb.OUT_FORMAT_OBJECT }
        );
        const schemas = (res.rows || [])
          .map((r) => String(pickCol(r, 'NAME') || ''))
          .filter((name) => name && !DM_SYSTEM_SCHEMAS.has(name.toUpperCase()))
          .map((name) => ({ name }));
        if (schemas.length > 0) return schemas;
      } catch {
        // Fallback to configured owner below
      }
      return [{ name: this.defaultOwner().toUpperCase() }];
    });
  }

  async createDatabase(name: string): Promise<void> {
    await this.runSerialized(async (conn) => {
      await conn.execute(`CREATE SCHEMA ${quoteIdent('dm', name)}`, [], { autoCommit: true });
    });
  }

  async getDatabaseSummary(database: string): Promise<DatabaseSummary> {
    const owner = database || this.defaultOwner();
    return this.runSerialized(async (conn) => {
      const tRes = await conn.execute<Record<string, unknown>>(
        `SELECT t.TABLE_NAME, t.NUM_ROWS, c.COMMENTS
         FROM ALL_TABLES t
         LEFT JOIN ALL_TAB_COMMENTS c
           ON c.OWNER = t.OWNER AND c.TABLE_NAME = t.TABLE_NAME
         WHERE t.OWNER = ?
         ORDER BY t.TABLE_NAME`,
        [owner],
        { outFormat: dmdb.OUT_FORMAT_OBJECT }
      );
      const tables: TableInfo[] = (tRes.rows || []).map((r) => ({
        name: String(pickCol(r, 'TABLE_NAME') || ''),
        schema: owner,
        type: 'table',
        rowCount:
          pickCol(r, 'NUM_ROWS') !== null && pickCol(r, 'NUM_ROWS') !== undefined
            ? Number(pickCol(r, 'NUM_ROWS'))
            : undefined,
        comment: pickCol(r, 'COMMENTS') ? String(pickCol(r, 'COMMENTS')) : undefined,
        engine: 'DM8',
      }));

      let views: ViewInfo[] = [];
      try {
        const vRes = await conn.execute<Record<string, unknown>>(
          `SELECT VIEW_NAME, TEXT FROM ALL_VIEWS WHERE OWNER = ? ORDER BY VIEW_NAME`,
          [owner],
          { outFormat: dmdb.OUT_FORMAT_OBJECT }
        );
        views = (vRes.rows || []).map((v) => ({
          name: String(pickCol(v, 'VIEW_NAME') || ''),
          schema: owner,
          definition: pickCol(v, 'TEXT') ? String(pickCol(v, 'TEXT')) : undefined,
        }));
      } catch {
        views = [];
      }

      let functions: FunctionInfo[] = [];
      try {
        const fRes = await conn.execute<Record<string, unknown>>(
          `SELECT OBJECT_NAME, OBJECT_TYPE
           FROM ALL_OBJECTS
           WHERE OWNER = ? AND OBJECT_TYPE IN ('FUNCTION', 'PROCEDURE')
           ORDER BY OBJECT_NAME`,
          [owner],
          { outFormat: dmdb.OUT_FORMAT_OBJECT }
        );
        functions = (fRes.rows || []).map((f) => ({
          name: String(pickCol(f, 'OBJECT_NAME') || ''),
          schema: owner,
          type: String(pickCol(f, 'OBJECT_TYPE') || 'FUNCTION'),
        }));
      } catch {
        functions = [];
      }

      let triggers: TriggerInfo[] = [];
      try {
        const trRes = await conn.execute<Record<string, unknown>>(
          `SELECT TRIGGER_NAME, TRIGGER_TYPE, TRIGGERING_EVENT, TABLE_NAME, TRIGGER_BODY
           FROM ALL_TRIGGERS
           WHERE TABLE_OWNER = ?
           ORDER BY TRIGGER_NAME`,
          [owner],
          { outFormat: dmdb.OUT_FORMAT_OBJECT }
        );
        triggers = (trRes.rows || []).map((t) => ({
          name: String(pickCol(t, 'TRIGGER_NAME') || ''),
          timing: String(pickCol(t, 'TRIGGER_TYPE') || ''),
          event: String(pickCol(t, 'TRIGGERING_EVENT') || ''),
          tableName: String(pickCol(t, 'TABLE_NAME') || ''),
          statement: String(pickCol(t, 'TRIGGER_BODY') || ''),
        }));
      } catch {
        triggers = [];
      }

      return { database: owner, tables, views, functions, triggers };
    });
  }

  private async fetchTableStructure(
    conn: dmdb.Connection,
    database: string,
    table: string,
    schema?: string
  ): Promise<TableStructure> {
    const owner = schema || database || this.defaultOwner();

    const pkRes = await conn.execute<Record<string, unknown>>(
      `SELECT cols.COLUMN_NAME
       FROM ALL_CONSTRAINTS cons
       JOIN ALL_CONS_COLUMNS cols
         ON cons.OWNER = cols.OWNER AND cons.CONSTRAINT_NAME = cols.CONSTRAINT_NAME
       WHERE cons.CONSTRAINT_TYPE = 'P' AND cons.OWNER = ? AND cons.TABLE_NAME = ?`,
      [owner, table],
      { outFormat: dmdb.OUT_FORMAT_OBJECT }
    );
    const pkSet = new Set((pkRes.rows || []).map((r) => String(pickCol(r, 'COLUMN_NAME') || '')));

    const colRes = await conn.execute<Record<string, unknown>>(
      `SELECT c.COLUMN_NAME, c.DATA_TYPE, c.DATA_LENGTH, c.DATA_PRECISION, c.DATA_SCALE,
              c.NULLABLE, c.DATA_DEFAULT, c.COLUMN_ID, cc.COMMENTS
       FROM ALL_TAB_COLUMNS c
       LEFT JOIN ALL_COL_COMMENTS cc
         ON cc.OWNER = c.OWNER AND cc.TABLE_NAME = c.TABLE_NAME AND cc.COLUMN_NAME = c.COLUMN_NAME
       WHERE c.OWNER = ? AND c.TABLE_NAME = ?
       ORDER BY c.COLUMN_ID`,
      [owner, table],
      { outFormat: dmdb.OUT_FORMAT_OBJECT }
    );

    const columns: ColumnInfo[] = (colRes.rows || []).map((c, idx) => {
      const name = String(pickCol(c, 'COLUMN_NAME') || '');
      const dataType = String(pickCol(c, 'DATA_TYPE') || 'VARCHAR');
      const dataLen = pickCol<number>(c, 'DATA_LENGTH');
      const prec = pickCol<number | null>(c, 'DATA_PRECISION');
      const scale = pickCol<number | null>(c, 'DATA_SCALE');
      const rawDefault = pickCol<string | null>(c, 'DATA_DEFAULT');
      const colId = pickCol<number>(c, 'COLUMN_ID');
      const comment = pickCol<string | null>(c, 'COMMENTS');
      return {
        name,
        type: dataType,
        rawType: dataLen ? `${dataType}(${dataLen})` : dataType,
        length: prec ?? dataLen ?? undefined,
        decimals: scale ?? undefined,
        nullable: String(pickCol(c, 'NULLABLE') || 'Y') === 'Y',
        primaryKey: pkSet.has(name),
        autoIncrement: false,
        defaultValue: rawDefault ?? null,
        comment: comment ? String(comment) : undefined,
        ordinalPosition: Number(colId ?? idx + 1),
      };
    });

    const idxRes = await conn.execute<Record<string, unknown>>(
      `SELECT i.INDEX_NAME, i.UNIQUENESS, ic.COLUMN_NAME
       FROM ALL_INDEXES i
       JOIN ALL_IND_COLUMNS ic
         ON i.OWNER = ic.INDEX_OWNER AND i.INDEX_NAME = ic.INDEX_NAME
       WHERE i.TABLE_OWNER = ? AND i.TABLE_NAME = ?
       ORDER BY i.INDEX_NAME, ic.COLUMN_POSITION`,
      [owner, table],
      { outFormat: dmdb.OUT_FORMAT_OBJECT }
    );
    const idxMap = new Map<string, IndexInfo>();
    for (const r of idxRes.rows || []) {
      const idxName = String(pickCol(r, 'INDEX_NAME') || '');
      const colName = String(pickCol(r, 'COLUMN_NAME') || '');
      if (!idxName || !colName) continue;
      const ex = idxMap.get(idxName);
      if (ex) ex.columns.push(colName);
      else {
        idxMap.set(idxName, {
          name: idxName,
          columns: [colName],
          unique: String(pickCol(r, 'UNIQUENESS') || '') === 'UNIQUE',
          type: 'BTREE',
        });
      }
    }

    const struct: TableStructure = {
      tableName: table,
      schema: owner,
      engine: 'DM8',
      columns,
      indexes: Array.from(idxMap.values()),
      foreignKeys: [] as ForeignKeyInfo[],
      triggers: [],
      ddl: '',
    };
    struct.ddl = generateCreateTableDdl('dm', owner, struct);
    return struct;
  }

  async getTableStructure(
    database: string,
    table: string,
    schema?: string
  ): Promise<TableStructure> {
    return this.runSerialized((conn) => this.fetchTableStructure(conn, database, table, schema));
  }

  async queryTableData(
    database: string,
    table: string,
    req: TableDataQueryRequest,
    schema?: string
  ): Promise<TableDataQueryResponse> {
    const start = Date.now();
    return this.runSerialized(async (conn) => {
      const owner = schema || database || this.defaultOwner();
      const structure = await this.fetchTableStructure(conn, database, table, owner);
      const qTable = quoteTable('dm', database, table, owner);
      const compiled = compileSqlFilter('dm', req.filters || [], req.sorts || []);

      const page = Math.max(1, req.page || 1);
      const pageSize = Math.max(1, Math.min(10000, req.pageSize || 100));
      const offset = (page - 1) * pageSize;

      const selectCols =
        req.columns && req.columns.length > 0
          ? req.columns.map((c) => quoteIdent('dm', c)).join(', ')
          : '*';

      const countRes = await conn.execute<Record<string, unknown>>(
        `SELECT COUNT(*) AS TOTAL FROM ${qTable} ${compiled.whereSql}`.trim(),
        compiled.params,
        { outFormat: dmdb.OUT_FORMAT_OBJECT }
      );
      const totalCount = Number(pickCol(countRes.rows?.[0] || {}, 'TOTAL') || 0);

      const pagination = buildPaginationClause(
        'dm',
        pageSize,
        offset,
        Boolean(compiled.orderBySql)
      );
      const dataSql = `SELECT ${selectCols} FROM ${qTable} ${compiled.whereSql} ${compiled.orderBySql} ${pagination}`
        .replace(/\s+/g, ' ')
        .trim();
      const dataRes = await conn.execute<Record<string, unknown>>(dataSql, compiled.params, {
        outFormat: dmdb.OUT_FORMAT_OBJECT,
      });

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
        rows: dataRes.rows || [],
        totalCount,
        page,
        pageSize,
        durationMs: Date.now() - start,
        executedSql: previewSql,
        filterSqlPreview: compiled.previewWhereSql,
      };
    });
  }

  async mutateTableRows(
    database: string,
    table: string,
    batch: RowMutationBatch,
    schema?: string
  ): Promise<RowMutationResult> {
    const owner = schema || database || this.defaultOwner();
    const qTable = quoteTable('dm', database, table, owner);
    const executedSqls: string[] = [];
    let inserted = 0;
    let updated = 0;
    let deleted = 0;

    return this.runSerialized(async (conn) => {
      try {
        for (const row of batch.inserts || []) {
          const cols = Object.keys(row).filter((k) => row[k] !== undefined);
          const params = cols.map((c) => row[c]);
          const colsSql = cols.map((c) => quoteIdent('dm', c)).join(', ');
          const ph = cols.map(() => '?').join(', ');
          await conn.execute(`INSERT INTO ${qTable} (${colsSql}) VALUES (${ph})`, params, {
            autoCommit: false,
          });
          executedSqls.push(
            `INSERT INTO ${qTable} (${colsSql}) VALUES (${cols.map((c) => formatSqlLiteral('dm', row[c])).join(', ')});`
          );
          inserted++;
        }

        for (const item of batch.updates || []) {
          const changeCols = Object.keys(item.changes);
          if (changeCols.length === 0) continue;
          const params: unknown[] = [];
          const sets = changeCols.map((c) => {
            params.push(item.changes[c]);
            return `${quoteIdent('dm', c)} = ?`;
          });
          const wheres: string[] = [];
          for (const [k, v] of Object.entries(item.key)) {
            const qk = quoteIdent('dm', k);
            if (v === null || v === undefined) {
              wheres.push(`${qk} IS NULL`);
            } else {
              params.push(v);
              wheres.push(`${qk} = ?`);
            }
          }
          await conn.execute(
            `UPDATE ${qTable} SET ${sets.join(', ')} WHERE ${wheres.join(' AND ')}`,
            params,
            { autoCommit: false }
          );
          executedSqls.push(`UPDATE ${qTable} ...;`);
          updated++;
        }

        for (const keyObj of batch.deletes || []) {
          const params: unknown[] = [];
          const wheres: string[] = [];
          for (const [k, v] of Object.entries(keyObj)) {
            const qk = quoteIdent('dm', k);
            if (v === null || v === undefined) {
              wheres.push(`${qk} IS NULL`);
            } else {
              params.push(v);
              wheres.push(`${qk} = ?`);
            }
          }
          await conn.execute(`DELETE FROM ${qTable} WHERE ${wheres.join(' AND ')}`, params, {
            autoCommit: false,
          });
          executedSqls.push(`DELETE FROM ${qTable} ...;`);
          deleted++;
        }

        await conn.commit();
        return { inserted, updated, deleted, executedSqls };
      } catch (err) {
        await conn.rollback().catch(() => {});
        throw err;
      }
    });
  }

  async executeSql(
    _database: string,
    sql: string,
    params?: unknown[]
  ): Promise<QueryResultSet[]> {
    const statements = params && params.length > 0 ? [sql] : splitSqlStatements(sql);
    const results: QueryResultSet[] = [];
    return this.runSerialized(async (conn) => {
      for (const stmtSql of statements) {
        const start = Date.now();
        try {
          const res = await conn.execute<Record<string, unknown>>(stmtSql, params || [], {
            outFormat: dmdb.OUT_FORMAT_OBJECT,
            autoCommit: true,
          });
          const cols =
            (res.metaData as dmdb.Metadata[] | undefined)?.map((m) => ({ name: m.name })) || [];
          const rows = res.rows || [];
          results.push({
            columns: cols,
            rows,
            affectedRows: cols.length === 0 ? (res.rowsAffected ?? 0) : undefined,
            durationMs: Date.now() - start,
            sql: stmtSql,
            message:
              cols.length > 0
                ? `${rows.length} row(s) returned`
                : `Affected rows: ${res.rowsAffected ?? 0}`,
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
    });
  }

  async explainSql(database: string, sql: string): Promise<ExplainResult> {
    const start = Date.now();
    const targetSql = splitSqlStatements(sql)[0] || sql;
    const res = await this.executeSql(database, `EXPLAIN ${targetSql}`);
    const first = res[0];
    if (first?.error) {
      throw new Error(first.error);
    }
    const rows = first?.rows || [];
    const planText = rows
      .map((r) => String(Object.values(r)[0] ?? ''))
      .join('\n');
    return {
      sql: targetSql,
      planText,
      rows,
      columns: first?.columns.map((c) => c.name) || ['EXPLAIN'],
      durationMs: Date.now() - start,
    };
  }

  async dropTable(database: string, table: string, schema?: string): Promise<void> {
    await this.executeSql(database, `DROP TABLE ${quoteTable('dm', database, table, schema)}`);
  }

  async truncateTable(database: string, table: string, schema?: string): Promise<void> {
    await this.executeSql(database, `TRUNCATE TABLE ${quoteTable('dm', database, table, schema)}`);
  }

  async duplicateTable(
    database: string,
    sourceTable: string,
    newTableName: string,
    withData: boolean,
    schema?: string
  ): Promise<void> {
    const qNew = quoteTable('dm', database, newTableName, schema);
    const qSrc = quoteTable('dm', database, sourceTable, schema);
    await this.executeSql(
      database,
      `CREATE TABLE ${qNew} AS SELECT * FROM ${qSrc}${withData ? '' : ' WHERE 1=0'}`
    );
  }
}
