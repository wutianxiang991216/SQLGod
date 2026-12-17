import oracledb, { type Pool as OraclePool } from 'oracledb';
import type {
  ColumnInfo,
  ConnectionConfig,
  DatabaseEngine,
  DatabaseInfo,
  DatabaseSummary,
  ExplainResult,
  ForeignKeyInfo,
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

export class OracleDriver implements DatabaseDriver {
  readonly engine: DatabaseEngine;
  private pool: OraclePool | null = null;
  private tunnel: SshTunnelHandle | null = null;

  constructor(private readonly config: ConnectionConfig) {
    this.engine = config.engine === 'oceanbase_oracle' ? 'oceanbase_oracle' : 'oracle';
  }

  async connect(): Promise<void> {
    if (this.pool) return;

    let host = this.config.host || '127.0.0.1';
    let port = this.config.port || (this.engine === 'oceanbase_oracle' ? 2881 : 1521);

    if (this.config.ssh?.enabled) {
      this.tunnel = await createSshTunnel(this.config.ssh, host, port);
      host = this.tunnel.localHost;
      port = this.tunnel.localPort;
    }

    const connectString =
      this.config.connectMode === 'sid' && this.config.sid
        ? `(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=${host})(PORT=${port}))(CONNECT_DATA=(SID=${this.config.sid})))`
        : `${host}:${port}/${this.config.serviceName || this.config.database || 'ORCL'}`;

    this.pool = await oracledb.createPool({
      user: this.config.username || (this.engine === 'oceanbase_oracle' ? 'SYS@oracle' : 'system'),
      password: this.config.password || '',
      connectString,
      poolMin: 1,
      poolMax: 4,
      connectTimeout: Math.ceil((this.config.options?.connectTimeout || 10000) / 1000),
    });
  }

  private ensurePool(): OraclePool {
    if (!this.pool) throw new Error('Oracle connection is not open');
    return this.pool;
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.close(2);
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
    const conn = await this.ensurePool().getConnection();
    try {
      const res = await conn.execute<{ BANNER: string }>(
        'SELECT BANNER FROM V$VERSION WHERE ROWNUM = 1',
        [],
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
      );
      return {
        version: String(res.rows?.[0]?.BANNER || 'Oracle Database'),
        latencyMs: Date.now() - start,
      };
    } catch {
      return { version: 'Oracle Database', latencyMs: Date.now() - start };
    } finally {
      await conn.close();
    }
  }

  async listDatabases(): Promise<DatabaseInfo[]> {
    await this.connect();
    const schema = (
      this.config.serviceName ||
      this.config.sid ||
      this.config.username ||
      'USER'
    ).toUpperCase();
    return [{ name: schema }];
  }

  async createDatabase(_name: string): Promise<void> {
    throw new Error('Creating Oracle databases/PDBs directly is not supported via client');
  }

  async getDatabaseSummary(database: string): Promise<DatabaseSummary> {
    await this.connect();
    const conn = await this.ensurePool().getConnection();
    try {
      const tRes = await conn.execute<{ TABLE_NAME: string; NUM_ROWS: number | null }>(
        'SELECT TABLE_NAME, NUM_ROWS FROM USER_TABLES ORDER BY TABLE_NAME',
        [],
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
      );
      const tables: TableInfo[] = (tRes.rows || []).map((r) => ({
        name: r.TABLE_NAME,
        type: 'table',
        rowCount: r.NUM_ROWS ?? undefined,
        engine: this.engine === 'oceanbase_oracle' ? 'OceanBase Oracle' : 'Oracle',
      }));

      const vRes = await conn.execute<{ VIEW_NAME: string; TEXT: string }>(
        'SELECT VIEW_NAME, TEXT FROM USER_VIEWS ORDER BY VIEW_NAME',
        [],
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
      );
      const views: ViewInfo[] = (vRes.rows || []).map((v) => ({
        name: v.VIEW_NAME,
        definition: v.TEXT,
      }));

      const trRes = await conn.execute<{
        TRIGGER_NAME: string;
        TRIGGER_TYPE: string;
        TRIGGERING_EVENT: string;
        TABLE_NAME: string;
        TRIGGER_BODY: string;
      }>(
        'SELECT TRIGGER_NAME, TRIGGER_TYPE, TRIGGERING_EVENT, TABLE_NAME, TRIGGER_BODY FROM USER_TRIGGERS ORDER BY TRIGGER_NAME',
        [],
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
      );
      const triggers: TriggerInfo[] = (trRes.rows || []).map((t) => ({
        name: t.TRIGGER_NAME,
        timing: t.TRIGGER_TYPE,
        event: t.TRIGGERING_EVENT,
        tableName: t.TABLE_NAME,
        statement: t.TRIGGER_BODY || '',
      }));

      return { database, tables, views, functions: [], triggers };
    } finally {
      await conn.close();
    }
  }

  async getTableStructure(database: string, table: string): Promise<TableStructure> {
    await this.connect();
    const conn = await this.ensurePool().getConnection();
    try {
      const pkRes = await conn.execute<{ COLUMN_NAME: string }>(
        `SELECT cols.COLUMN_NAME
         FROM USER_CONSTRAINTS cons
         JOIN USER_CONS_COLUMNS cols ON cons.CONSTRAINT_NAME = cols.CONSTRAINT_NAME
         WHERE cons.CONSTRAINT_TYPE = 'P' AND cons.TABLE_NAME = :t`,
        { t: table },
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
      );
      const pkSet = new Set((pkRes.rows || []).map((r) => r.COLUMN_NAME));

      const colRes = await conn.execute<{
        COLUMN_NAME: string;
        DATA_TYPE: string;
        DATA_LENGTH: number;
        DATA_PRECISION: number | null;
        DATA_SCALE: number | null;
        NULLABLE: string;
        DATA_DEFAULT: string | null;
        COLUMN_ID: number;
      }>(
        `SELECT COLUMN_NAME, DATA_TYPE, DATA_LENGTH, DATA_PRECISION, DATA_SCALE, NULLABLE, DATA_DEFAULT, COLUMN_ID
         FROM USER_TAB_COLUMNS
         WHERE TABLE_NAME = :t
         ORDER BY COLUMN_ID`,
        { t: table },
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
      );

      const columns: ColumnInfo[] = (colRes.rows || []).map((c) => ({
        name: c.COLUMN_NAME,
        type: c.DATA_TYPE,
        rawType: c.DATA_LENGTH ? `${c.DATA_TYPE}(${c.DATA_LENGTH})` : c.DATA_TYPE,
        length: c.DATA_PRECISION ?? c.DATA_LENGTH ?? undefined,
        decimals: c.DATA_SCALE ?? undefined,
        nullable: c.NULLABLE === 'Y',
        primaryKey: pkSet.has(c.COLUMN_NAME),
        autoIncrement: false,
        defaultValue: c.DATA_DEFAULT,
        ordinalPosition: c.COLUMN_ID,
      }));

      const idxRes = await conn.execute<{
        INDEX_NAME: string;
        UNIQUENESS: string;
        COLUMN_NAME: string;
      }>(
        `SELECT i.INDEX_NAME, i.UNIQUENESS, ic.COLUMN_NAME
         FROM USER_INDEXES i
         JOIN USER_IND_COLUMNS ic ON i.INDEX_NAME = ic.INDEX_NAME
         WHERE i.TABLE_NAME = :t
         ORDER BY i.INDEX_NAME, ic.COLUMN_POSITION`,
        { t: table },
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
      );
      const idxMap = new Map<string, IndexInfo>();
      for (const r of idxRes.rows || []) {
        const ex = idxMap.get(r.INDEX_NAME);
        if (ex) ex.columns.push(r.COLUMN_NAME);
        else {
          idxMap.set(r.INDEX_NAME, {
            name: r.INDEX_NAME,
            columns: [r.COLUMN_NAME],
            unique: r.UNIQUENESS === 'UNIQUE',
            type: 'BTREE',
          });
        }
      }

      const struct: TableStructure = {
        tableName: table,
        engine: this.engine === 'oceanbase_oracle' ? 'OceanBase Oracle' : 'Oracle',
        columns,
        indexes: Array.from(idxMap.values()),
        foreignKeys: [] as ForeignKeyInfo[],
        triggers: [],
        ddl: '',
      };
      struct.ddl = generateCreateTableDdl(this.engine, database, struct);
      return struct;
    } finally {
      await conn.close();
    }
  }

  async queryTableData(
    database: string,
    table: string,
    req: TableDataQueryRequest
  ): Promise<TableDataQueryResponse> {
    await this.connect();
    const start = Date.now();
    const conn = await this.ensurePool().getConnection();
    try {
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

      const binds: Record<string, unknown> = {};
      compiled.params.forEach((v, i) => {
        binds[`p${i + 1}`] = v;
      });

      const countRes = await conn.execute<{ TOTAL: number }>(
        `SELECT COUNT(*) AS TOTAL FROM ${qTable} ${compiled.whereSql}`.trim(),
        binds,
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
      );
      const totalCount = Number(countRes.rows?.[0]?.TOTAL || 0);

      const pagination = buildPaginationClause(
        this.engine,
        pageSize,
        offset,
        Boolean(compiled.orderBySql)
      );
      const dataSql = `SELECT ${selectCols} FROM ${qTable} ${compiled.whereSql} ${compiled.orderBySql} ${pagination}`
        .replace(/\s+/g, ' ')
        .trim();
      const dataRes = await conn.execute<Record<string, unknown>>(dataSql, binds, {
        outFormat: oracledb.OUT_FORMAT_OBJECT,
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
    } finally {
      await conn.close();
    }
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

    try {
      for (const row of batch.inserts || []) {
        const cols = Object.keys(row).filter((k) => row[k] !== undefined);
        const binds: Record<string, unknown> = {};
        cols.forEach((c, idx) => {
          binds[`p${idx + 1}`] = row[c];
        });
        const colsSql = cols.map((c) => quoteIdent(this.engine, c)).join(', ');
        const ph = cols.map((_, idx) => `:p${idx + 1}`).join(', ');
        await conn.execute(`INSERT INTO ${qTable} (${colsSql}) VALUES (${ph})`, binds);
        executedSqls.push(
          `INSERT INTO ${qTable} (${colsSql}) VALUES (${cols.map((c) => formatSqlLiteral(this.engine, row[c])).join(', ')});`
        );
        inserted++;
      }

      for (const item of batch.updates || []) {
        const changeCols = Object.keys(item.changes);
        if (changeCols.length === 0) continue;
        const binds: Record<string, unknown> = {};
        let idx = 1;
        const sets = changeCols.map((c) => {
          const key = `p${idx++}`;
          binds[key] = item.changes[c];
          return `${quoteIdent(this.engine, c)} = :${key}`;
        });
        const wheres: string[] = [];
        for (const [k, v] of Object.entries(item.key)) {
          const qk = quoteIdent(this.engine, k);
          if (v === null || v === undefined) wheres.push(`${qk} IS NULL`);
          else {
            const key = `p${idx++}`;
            binds[key] = v;
            wheres.push(`${qk} = :${key}`);
          }
        }
        await conn.execute(
          `UPDATE ${qTable} SET ${sets.join(', ')} WHERE ${wheres.join(' AND ')}`,
          binds
        );
        executedSqls.push(`UPDATE ${qTable} ...;`);
        updated++;
      }

      for (const keyObj of batch.deletes || []) {
        const binds: Record<string, unknown> = {};
        let idx = 1;
        const wheres: string[] = [];
        for (const [k, v] of Object.entries(keyObj)) {
          const qk = quoteIdent(this.engine, k);
          if (v === null || v === undefined) wheres.push(`${qk} IS NULL`);
          else {
            const key = `p${idx++}`;
            binds[key] = v;
            wheres.push(`${qk} = :${key}`);
          }
        }
        await conn.execute(
          `DELETE FROM ${qTable} WHERE ${wheres.join(' AND ')}`,
          binds
        );
        executedSqls.push(`DELETE FROM ${qTable} ...;`);
        deleted++;
      }

      await conn.commit();
      return { inserted, updated, deleted, executedSqls };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      await conn.close();
    }
  }

  async executeSql(
    _database: string,
    sql: string,
    params?: unknown[]
  ): Promise<QueryResultSet[]> {
    await this.connect();
    const conn = await this.ensurePool().getConnection();
    const statements = params && params.length > 0 ? [sql] : splitSqlStatements(sql);
    const results: QueryResultSet[] = [];
    try {
      for (const stmtSql of statements) {
        const start = Date.now();
        try {
          const binds: Record<string, unknown> = {};
          (params || []).forEach((v, idx) => {
            binds[`p${idx + 1}`] = v;
          });
          const res = await conn.execute<Record<string, unknown>>(stmtSql, binds, {
            outFormat: oracledb.OUT_FORMAT_OBJECT,
            autoCommit: true,
          });
          const cols = res.metaData?.map((m) => ({ name: m.name })) || [];
          const rows = res.rows || [];
          results.push({
            columns: cols,
            rows,
            affectedRows: cols.length === 0 ? res.rowsAffected ?? 0 : undefined,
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
    } finally {
      await conn.close();
    }
    return results;
  }

  async explainSql(database: string, sql: string): Promise<ExplainResult> {
    await this.connect();
    const start = Date.now();
    const targetSql = splitSqlStatements(sql)[0] || sql;
    await this.executeSql(database, `EXPLAIN PLAN FOR ${targetSql}`);
    const planRes = await this.executeSql(
      database,
      'SELECT PLAN_TABLE_OUTPUT FROM TABLE(DBMS_XPLAN.DISPLAY())'
    );
    const rows = planRes[0]?.rows || [];
    const planText = rows
      .map((r) => String(r.PLAN_TABLE_OUTPUT || Object.values(r)[0] || ''))
      .join('\n');
    return {
      sql: targetSql,
      planText,
      rows,
      columns: planRes[0]?.columns.map((c) => c.name) || ['PLAN_TABLE_OUTPUT'],
      durationMs: Date.now() - start,
    };
  }

  async dropTable(database: string, table: string): Promise<void> {
    await this.executeSql(database, `DROP TABLE ${quoteTable(this.engine, database, table)}`);
  }

  async truncateTable(database: string, table: string): Promise<void> {
    await this.executeSql(
      database,
      `TRUNCATE TABLE ${quoteTable(this.engine, database, table)}`
    );
  }

  async duplicateTable(
    database: string,
    sourceTable: string,
    newTableName: string,
    withData: boolean
  ): Promise<void> {
    const qNew = quoteTable(this.engine, database, newTableName);
    const qSrc = quoteTable(this.engine, database, sourceTable);
    await this.executeSql(
      database,
      `CREATE TABLE ${qNew} AS SELECT * FROM ${qSrc}${withData ? '' : ' WHERE 1=0'}`
    );
  }
}
