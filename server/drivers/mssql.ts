import { Connection, Request, TYPES } from 'tedious';
import type {
  ColumnInfo,
  ConnectionConfig,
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

function inferTediousType(val: unknown) {
  if (typeof val === 'number') {
    return Number.isInteger(val) ? TYPES.Int : TYPES.Float;
  }
  if (typeof val === 'boolean') return TYPES.Bit;
  if (val instanceof Date) return TYPES.DateTime2;
  if (Buffer.isBuffer(val)) return TYPES.VarBinary;
  return TYPES.NVarChar;
}

export class MssqlDriver implements DatabaseDriver {
  readonly engine = 'mssql' as const;
  private tunnel: SshTunnelHandle | null = null;
  private effectiveHost = '127.0.0.1';
  private effectivePort = 1433;
  private connected = false;

  constructor(private readonly config: ConnectionConfig) {}

  async connect(): Promise<void> {
    if (this.connected) return;
    this.effectiveHost = this.config.host || '127.0.0.1';
    this.effectivePort = this.config.port || 1433;

    if (this.config.ssh?.enabled) {
      this.tunnel = await createSshTunnel(
        this.config.ssh,
        this.effectiveHost,
        this.effectivePort
      );
      this.effectiveHost = this.tunnel.localHost;
      this.effectivePort = this.tunnel.localPort;
    }

    // Verify handshake
    await this.runRaw(this.config.database || 'master', 'SELECT 1 AS ok');
    this.connected = true;
  }

  async close(): Promise<void> {
    this.connected = false;
    if (this.tunnel) {
      await this.tunnel.close();
      this.tunnel = null;
    }
  }

  private async runRaw(
    database: string,
    sql: string,
    params: unknown[] = []
  ): Promise<{
    columns: { name: string }[];
    rows: Record<string, unknown>[];
    rowCount: number;
  }> {
    return new Promise((resolve, reject) => {
      const conn = new Connection({
        server: this.effectiveHost,
        authentication: {
          type: 'default',
          options: {
            userName: this.config.username || 'sa',
            password: this.config.password || '',
          },
        },
        options: {
          port: this.config.options?.instanceName ? undefined : this.effectivePort,
          instanceName: this.config.options?.instanceName,
          database: database || this.config.database || 'master',
          encrypt: this.config.options?.encrypt ?? this.config.ssl?.enabled ?? false,
          trustServerCertificate:
            this.config.options?.trustServerCertificate ?? true,
          connectTimeout: this.config.options?.connectTimeout || 10000,
          rowCollectionOnRequestCompletion: false,
        },
      });

      conn.on('error', (err) => {
        reject(err);
      });

      conn.on('connect', (err) => {
        if (err) {
          reject(err);
          return;
        }
        const rows: Record<string, unknown>[] = [];
        let colNames: { name: string }[] = [];

        const req = new Request(sql, (reqErr, rowCount) => {
          conn.close();
          if (reqErr) {
            reject(reqErr);
          } else {
            resolve({
              columns: colNames,
              rows,
              rowCount: rowCount ?? rows.length,
            });
          }
        });

        params.forEach((val, idx) => {
          req.addParameter(
            `p${idx + 1}`,
            inferTediousType(val),
            val === undefined ? null : val
          );
        });

        req.on('columnMetadata', (columnsMeta) => {
          const metaArr = Array.isArray(columnsMeta) ? columnsMeta : [columnsMeta];
          colNames = metaArr.map((m) => ({ name: String(m.colName) }));
        });

        req.on('row', (columns) => {
          const obj: Record<string, unknown> = {};
          for (const col of columns) {
            obj[col.metadata.colName] = col.value;
          }
          rows.push(obj);
        });

        conn.execSql(req);
      });

      conn.connect();
    });
  }

  async ping(): Promise<{ version: string; latencyMs: number }> {
    const start = Date.now();
    await this.connect();
    const res = await this.runRaw(
      this.config.database || 'master',
      'SELECT @@VERSION AS v'
    );
    const ver = String(res.rows[0]?.v || 'SQL Server').split('\n')[0];
    return { version: ver, latencyMs: Date.now() - start };
  }

  async listDatabases(): Promise<DatabaseInfo[]> {
    await this.connect();
    const res = await this.runRaw(
      'master',
      'SELECT name FROM sys.databases ORDER BY name'
    );
    return res.rows.map((r) => ({ name: String(r.name) }));
  }

  async createDatabase(name: string): Promise<void> {
    await this.connect();
    await this.runRaw('master', `CREATE DATABASE ${quoteIdent('mssql', name)}`);
  }

  async getDatabaseSummary(database: string): Promise<DatabaseSummary> {
    await this.connect();
    const tRes = await this.runRaw(
      database,
      `SELECT t.name, s.name AS schemaName, SUM(p.rows) AS rowCount
       FROM sys.tables t
       JOIN sys.schemas s ON s.schema_id = t.schema_id
       LEFT JOIN sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
       WHERE t.is_ms_shipped = 0
       GROUP BY t.name, s.name
       ORDER BY s.name, t.name`
    );

    const tables: TableInfo[] = tRes.rows.map((r) => ({
      name: String(r.name),
      schema: String(r.schemaName || 'dbo'),
      type: 'table',
      rowCount: Number(r.rowCount || 0),
      engine: 'SQL Server',
    }));

    const vRes = await this.runRaw(
      database,
      `SELECT v.name, s.name AS schemaName, m.definition
       FROM sys.views v
       JOIN sys.schemas s ON s.schema_id = v.schema_id
       LEFT JOIN sys.sql_modules m ON m.object_id = v.object_id
       ORDER BY s.name, v.name`
    );
    const views: ViewInfo[] = vRes.rows.map((v) => ({
      name: String(v.name),
      schema: String(v.schemaName || 'dbo'),
      definition: v.definition ? String(v.definition) : undefined,
    }));

    const trRes = await this.runRaw(
      database,
      `SELECT tr.name, OBJECT_NAME(tr.parent_id) AS tableName, m.definition
       FROM sys.triggers tr
       LEFT JOIN sys.sql_modules m ON m.object_id = tr.object_id
       WHERE tr.is_ms_shipped = 0`
    );
    const triggers: TriggerInfo[] = trRes.rows.map((tr) => ({
      name: String(tr.name),
      timing: 'AFTER',
      event: 'INSERT',
      tableName: String(tr.tableName || ''),
      statement: tr.definition ? String(tr.definition) : '',
    }));

    return { database, tables, views, functions: [], triggers };
  }

  async getTableStructure(
    database: string,
    table: string,
    schema = 'dbo'
  ): Promise<TableStructure> {
    await this.connect();
    const colRes = await this.runRaw(
      database,
      `SELECT
        c.name AS colName,
        ty.name AS dataType,
        c.max_length AS maxLen,
        c.precision AS numPrec,
        c.scale AS numScale,
        c.is_nullable AS isNullable,
        c.is_identity AS isIdentity,
        dc.definition AS defaultVal,
        c.column_id AS ordinalPosition,
        CASE WHEN ic.column_id IS NOT NULL THEN 1 ELSE 0 END AS isPk
       FROM sys.columns c
       JOIN sys.types ty ON c.user_type_id = ty.user_type_id
       JOIN sys.tables t ON c.object_id = t.object_id
       JOIN sys.schemas s ON t.schema_id = s.schema_id
       LEFT JOIN sys.default_constraints dc ON c.default_object_id = dc.object_id
       LEFT JOIN sys.indexes pk ON pk.object_id = t.object_id AND pk.is_primary_key = 1
       LEFT JOIN sys.index_columns ic ON ic.object_id = pk.object_id AND ic.index_id = pk.index_id AND ic.column_id = c.column_id
       WHERE t.name = @p1 AND s.name = @p2
       ORDER BY c.column_id`,
      [table, schema]
    );

    const columns: ColumnInfo[] = colRes.rows.map((c) => ({
      name: String(c.colName),
      type: String(c.dataType || '').toUpperCase(),
      rawType: String(c.dataType || '').toUpperCase(),
      length: Number(c.maxLen || 0) > 0 ? Number(c.maxLen) : undefined,
      decimals: Number(c.numScale || 0) > 0 ? Number(c.numScale) : undefined,
      nullable: Boolean(c.isNullable),
      primaryKey: Number(c.isPk) === 1,
      autoIncrement: Boolean(c.isIdentity),
      defaultValue: c.defaultVal ? String(c.defaultVal) : null,
      ordinalPosition: Number(c.ordinalPosition || 0),
    }));

    const idxRes = await this.runRaw(
      database,
      `SELECT i.name AS idxName, i.is_unique AS isUnique, i.is_primary_key AS isPrimary,
              c.name AS colName
       FROM sys.indexes i
       JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
       JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
       JOIN sys.tables t ON i.object_id = t.object_id
       JOIN sys.schemas s ON t.schema_id = s.schema_id
       WHERE t.name = @p1 AND s.name = @p2 AND i.name IS NOT NULL
       ORDER BY i.name, ic.key_ordinal`,
      [table, schema]
    );
    const idxMap = new Map<string, IndexInfo>();
    for (const r of idxRes.rows) {
      const name = String(r.idxName);
      const ex = idxMap.get(name);
      if (ex) ex.columns.push(String(r.colName));
      else {
        idxMap.set(name, {
          name,
          columns: [String(r.colName)],
          unique: Boolean(r.isUnique),
          primary: Boolean(r.isPrimary),
          type: 'BTREE',
        });
      }
    }

    const fkRes = await this.runRaw(
      database,
      `SELECT fk.name AS fkName, pc.name AS colName, rt.name AS refTable, rc.name AS refCol,
              fk.delete_referential_action_desc AS delRule, fk.update_referential_action_desc AS updRule
       FROM sys.foreign_keys fk
       JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
       JOIN sys.tables pt ON fkc.parent_object_id = pt.object_id
       JOIN sys.schemas ps ON pt.schema_id = ps.schema_id
       JOIN sys.columns pc ON fkc.parent_object_id = pc.object_id AND fkc.parent_column_id = pc.column_id
       JOIN sys.tables rt ON fkc.referenced_object_id = rt.object_id
       JOIN sys.columns rc ON fkc.referenced_object_id = rc.object_id AND fkc.referenced_column_id = rc.column_id
       WHERE pt.name = @p1 AND ps.name = @p2`,
      [table, schema]
    );
    const fkMap = new Map<string, ForeignKeyInfo>();
    for (const r of fkRes.rows) {
      const name = String(r.fkName);
      const ex = fkMap.get(name);
      if (ex) {
        ex.columns.push(String(r.colName));
        ex.referencedColumns.push(String(r.refCol));
      } else {
        fkMap.set(name, {
          name,
          columns: [String(r.colName)],
          referencedTable: String(r.refTable),
          referencedColumns: [String(r.refCol)],
          onDelete: String(r.delRule || 'NO_ACTION').replace('_', ' '),
          onUpdate: String(r.updRule || 'NO_ACTION').replace('_', ' '),
        });
      }
    }

    const struct: TableStructure = {
      tableName: table,
      schema,
      engine: 'SQL Server',
      columns,
      indexes: Array.from(idxMap.values()),
      foreignKeys: Array.from(fkMap.values()),
      triggers: [],
      ddl: '',
    };
    struct.ddl = generateCreateTableDdl('mssql', database, struct);
    return struct;
  }

  async queryTableData(
    database: string,
    table: string,
    req: TableDataQueryRequest,
    schema = 'dbo'
  ): Promise<TableDataQueryResponse> {
    await this.connect();
    const start = Date.now();
    const structure = await this.getTableStructure(database, table, schema);
    const qTable = quoteTable('mssql', database, table, schema);
    const compiled = compileSqlFilter('mssql', req.filters || [], req.sorts || []);

    const page = Math.max(1, req.page || 1);
    const pageSize = Math.max(1, Math.min(10000, req.pageSize || 100));
    const offset = (page - 1) * pageSize;

    const selectCols =
      req.columns && req.columns.length > 0
        ? req.columns.map((c) => quoteIdent('mssql', c)).join(', ')
        : '*';

    const countRes = await this.runRaw(
      database,
      `SELECT COUNT(*) AS total FROM ${qTable} ${compiled.whereSql}`.trim(),
      compiled.params
    );
    const totalCount = Number(countRes.rows[0]?.total || 0);

    const pagination = buildPaginationClause(
      'mssql',
      pageSize,
      offset,
      Boolean(compiled.orderBySql)
    );
    const dataSql = `SELECT ${selectCols} FROM ${qTable} ${compiled.whereSql} ${compiled.orderBySql} ${pagination}`
      .replace(/\s+/g, ' ')
      .trim();
    const dataRes = await this.runRaw(database, dataSql, compiled.params);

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
      rows: dataRes.rows,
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
    schema = 'dbo'
  ): Promise<RowMutationResult> {
    await this.connect();
    const qTable = quoteTable('mssql', database, table, schema);
    const executedSqls: string[] = [];
    let inserted = 0;
    let updated = 0;
    let deleted = 0;

    for (const row of batch.inserts || []) {
      const cols = Object.keys(row).filter((k) => row[k] !== undefined);
      const colsSql = cols.map((c) => quoteIdent('mssql', c)).join(', ');
      const ph = cols.map((_, i) => `@p${i + 1}`).join(', ');
      await this.runRaw(
        database,
        `INSERT INTO ${qTable} (${colsSql}) VALUES (${ph})`,
        cols.map((c) => row[c])
      );
      executedSqls.push(
        `INSERT INTO ${qTable} (${colsSql}) VALUES (${cols.map((c) => formatSqlLiteral('mssql', row[c])).join(', ')});`
      );
      inserted++;
    }

    for (const item of batch.updates || []) {
      const changeCols = Object.keys(item.changes);
      if (changeCols.length === 0) continue;
      const params: unknown[] = [];
      const sets = changeCols.map((c) => {
        params.push(item.changes[c]);
        return `${quoteIdent('mssql', c)} = @p${params.length}`;
      });
      const wheres: string[] = [];
      for (const [k, v] of Object.entries(item.key)) {
        const qk = quoteIdent('mssql', k);
        if (v === null || v === undefined) wheres.push(`${qk} IS NULL`);
        else {
          params.push(v);
          wheres.push(`${qk} = @p${params.length}`);
        }
      }
      await this.runRaw(
        database,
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
        const qk = quoteIdent('mssql', k);
        if (v === null || v === undefined) wheres.push(`${qk} IS NULL`);
        else {
          params.push(v);
          wheres.push(`${qk} = @p${params.length}`);
        }
      }
      await this.runRaw(
        database,
        `DELETE FROM ${qTable} WHERE ${wheres.join(' AND ')}`,
        params
      );
      executedSqls.push(`DELETE FROM ${qTable} ...;`);
      deleted++;
    }

    return { inserted, updated, deleted, executedSqls };
  }

  async executeSql(
    database: string,
    sql: string,
    params?: unknown[]
  ): Promise<QueryResultSet[]> {
    await this.connect();
    const statements = params && params.length > 0 ? [sql] : splitSqlStatements(sql);
    const results: QueryResultSet[] = [];

    for (const stmtSql of statements) {
      const start = Date.now();
      try {
        const res = await this.runRaw(database, stmtSql, params || []);
        results.push({
          columns: res.columns,
          rows: res.rows,
          affectedRows: res.columns.length === 0 ? res.rowCount : undefined,
          durationMs: Date.now() - start,
          sql: stmtSql,
          message:
            res.columns.length > 0
              ? `${res.rows.length} row(s) returned`
              : `Affected rows: ${res.rowCount}`,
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
    const res = await this.executeSql(
      database,
      `SET SHOWPLAN_TEXT ON;\n${targetSql};\nSET SHOWPLAN_TEXT OFF;`
    );
    const planRes = res[1] || res[0];
    return {
      sql: targetSql,
      planText: JSON.stringify(planRes?.rows || [], null, 2),
      rows: planRes?.rows || [],
      columns: planRes?.columns.map((c) => c.name) || [],
      durationMs: Date.now() - start,
    };
  }

  async dropTable(database: string, table: string, schema = 'dbo'): Promise<void> {
    await this.connect();
    await this.runRaw(
      database,
      `DROP TABLE IF EXISTS ${quoteTable('mssql', database, table, schema)}`
    );
  }

  async truncateTable(database: string, table: string, schema = 'dbo'): Promise<void> {
    await this.connect();
    await this.runRaw(
      database,
      `TRUNCATE TABLE ${quoteTable('mssql', database, table, schema)}`
    );
  }

  async duplicateTable(
    database: string,
    sourceTable: string,
    newTableName: string,
    withData: boolean,
    schema = 'dbo'
  ): Promise<void> {
    await this.connect();
    const qNew = quoteTable('mssql', database, newTableName, schema);
    const qSrc = quoteTable('mssql', database, sourceTable, schema);
    await this.runRaw(
      database,
      `SELECT * INTO ${qNew} FROM ${qSrc}${withData ? '' : ' WHERE 1=0'}`
    );
  }
}
