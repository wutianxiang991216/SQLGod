import fs from 'fs';
import path from 'path';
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
import type { DatabaseDriver } from './types';

interface SqlitePrepared {
  all: (...params: unknown[]) => Record<string, unknown>[];
  run: (...params: unknown[]) => { changes?: number; lastInsertRowid?: number | bigint };
}

interface SqliteBackend {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqlitePrepared;
  close: () => void;
}

function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(row)) {
    const val = row[key];
    out[key] = typeof val === 'bigint' ? Number(val) : val;
  }
  return out;
}

async function openSqliteBackend(filePath: string): Promise<SqliteBackend> {
  if (filePath !== ':memory:') {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const nodeSqlite = require('node:sqlite') as {
      DatabaseSync: new (p: string) => {
        exec: (s: string) => void;
        prepare: (s: string) => {
          all: (...params: unknown[]) => Record<string, unknown>[];
          run: (...params: unknown[]) => { changes: number; lastInsertRowid: number | bigint };
        };
        close: () => void;
      };
    };
    const db = new nodeSqlite.DatabaseSync(filePath);
    return {
      exec: (sql) => db.exec(sql),
      prepare: (sql) => {
        const stmt = db.prepare(sql);
        return {
          all: (...params) => stmt.all(...params).map(normalizeRow),
          run: (...params) => stmt.run(...params),
        };
      },
      close: () => db.close(),
    };
  } catch {
    // Fallback to sql.js with automatic flush to disk
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const initSqlJs = require('sql.js') as () => Promise<{
      Database: new (data?: Uint8Array) => {
        exec: (sql: string, params?: unknown[]) => { columns: string[]; values: unknown[][] }[];
        run: (sql: string, params?: unknown[]) => void;
        getRowsModified: () => number;
        export: () => Uint8Array;
        close: () => void;
      };
    }>;
    const SQL = await initSqlJs();
    const existing =
      filePath !== ':memory:' && fs.existsSync(filePath)
        ? new Uint8Array(fs.readFileSync(filePath))
        : undefined;
    const db = new SQL.Database(existing);

    const persist = () => {
      if (filePath !== ':memory:') {
        fs.writeFileSync(filePath, Buffer.from(db.export()));
      }
    };

    return {
      exec: (sql) => {
        db.run(sql);
        persist();
      },
      prepare: (sql) => ({
        all: (...params) => {
          const res = db.exec(sql, params as unknown[]);
          if (!res || res.length === 0) return [];
          const { columns, values } = res[0];
          return values.map((arr) => {
            const row: Record<string, unknown> = {};
            columns.forEach((c, idx) => {
              row[c] = arr[idx];
            });
            return row;
          });
        },
        run: (...params) => {
          db.run(sql, params as unknown[]);
          const changes = db.getRowsModified();
          const lastRes = db.exec('SELECT last_insert_rowid() AS id');
          const lastId = lastRes[0]?.values?.[0]?.[0];
          persist();
          return {
            changes,
            lastInsertRowid: typeof lastId === 'number' ? lastId : 0,
          };
        },
      }),
      close: () => {
        persist();
        db.close();
      },
    };
  }
}

function isRowReturningSql(sql: string): boolean {
  const trimmed = sql.trim().replace(/^(\/\*[\s\S]*?\*\/|--.*$\n?)*/gm, '').trim();
  const upper = trimmed.toUpperCase();
  return (
    upper.startsWith('SELECT') ||
    upper.startsWith('PRAGMA') ||
    upper.startsWith('EXPLAIN') ||
    upper.startsWith('WITH') ||
    /\bRETURNING\b/i.test(upper)
  );
}

export class SqliteDriver implements DatabaseDriver {
  readonly engine = 'sqlite' as const;
  private db: SqliteBackend | null = null;
  private readonly filePath: string;

  constructor(private readonly config: ConnectionConfig) {
    this.filePath = config.filePath || config.database || ':memory:';
  }

  async connect(): Promise<void> {
    if (this.db) return;
    if (this.filePath !== ':memory:' && !fs.existsSync(this.filePath)) {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    }
    this.db = await openSqliteBackend(this.filePath);
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  private ensureDb(): SqliteBackend {
    if (!this.db) throw new Error('SQLite connection is not open');
    return this.db;
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  async ping(): Promise<{ version: string; latencyMs: number }> {
    const start = Date.now();
    await this.connect();
    const rows = this.ensureDb().prepare('SELECT sqlite_version() AS v').all();
    const version = String(rows[0]?.v || '3.x');
    return { version: `SQLite ${version}`, latencyMs: Date.now() - start };
  }

  async listDatabases(): Promise<DatabaseInfo[]> {
    await this.connect();
    const rows = this.ensureDb().prepare('PRAGMA database_list').all();
    const tables = this.ensureDb()
      .prepare(
        "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
      )
      .all();
    const tableCount = Number(tables[0]?.cnt || 0);
    const sizeBytes =
      this.filePath !== ':memory:' && fs.existsSync(this.filePath)
        ? fs.statSync(this.filePath).size
        : 0;

    return rows.map((r) => ({
      name: String(r.name || 'main'),
      sizeBytes: String(r.name) === 'main' ? sizeBytes : undefined,
      tableCount: String(r.name) === 'main' ? tableCount : undefined,
    }));
  }

  async createDatabase(name: string): Promise<void> {
    await this.connect();
    if (this.filePath === ':memory:') return;
    const baseDir = path.dirname(this.filePath);
    const cleanName = name.endsWith('.sqlite') || name.endsWith('.db') ? name : `${name}.sqlite`;
    const newPath = path.join(baseDir, cleanName);
    const handle = await openSqliteBackend(newPath);
    handle.close();
  }

  async getDatabaseSummary(database: string): Promise<DatabaseSummary> {
    await this.connect();
    const db = this.ensureDb();
    const schemaPrefix =
      database && database !== 'main' ? `${quoteIdent('sqlite', database)}.` : '';

    const tableRows = db
      .prepare(
        `SELECT name, sql FROM ${schemaPrefix}sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
      )
      .all();

    const tables: TableInfo[] = tableRows.map((t) => {
      const tName = String(t.name);
      let rowCount = 0;
      try {
        const cntRows = db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM ${quoteTable('sqlite', database, tName)}`
          )
          .all();
        rowCount = Number(cntRows[0]?.cnt || 0);
      } catch {
        rowCount = 0;
      }
      return {
        name: tName,
        type: 'table',
        rowCount,
        engine: 'SQLite',
      };
    });

    const viewRows = db
      .prepare(
        `SELECT name, sql FROM ${schemaPrefix}sqlite_master WHERE type='view' ORDER BY name`
      )
      .all();
    const views: ViewInfo[] = viewRows.map((v) => ({
      name: String(v.name),
      definition: v.sql ? String(v.sql) : undefined,
    }));

    const trigRows = db
      .prepare(
        `SELECT name, tbl_name, sql FROM ${schemaPrefix}sqlite_master WHERE type='trigger' ORDER BY name`
      )
      .all();
    const triggers: TriggerInfo[] = trigRows.map((tr) => {
      const ddl = tr.sql ? String(tr.sql) : '';
      const match = ddl.match(/\b(BEFORE|AFTER|INSTEAD\s+OF)\s+(INSERT|UPDATE|DELETE)\b/i);
      return {
        name: String(tr.name),
        tableName: String(tr.tbl_name || ''),
        timing: match ? match[1].toUpperCase() : 'AFTER',
        event: match ? match[2].toUpperCase() : 'INSERT',
        statement: ddl,
        ddl,
      };
    });

    return {
      database: database || 'main',
      tables,
      views,
      functions: [],
      triggers,
    };
  }

  async getTableStructure(
    database: string,
    table: string
  ): Promise<TableStructure> {
    await this.connect();
    const db = this.ensureDb();
    const qTable = quoteIdent('sqlite', table);

    const masterRows = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name = ?")
      .all(table);
    const tableSql = masterRows[0]?.sql ? String(masterRows[0].sql) : '';
    const hasAutoInc = /\bAUTOINCREMENT\b/i.test(tableSql);

    let colRows: Record<string, unknown>[] = [];
    try {
      colRows = db.prepare(`PRAGMA table_xinfo(${qTable})`).all();
    } catch {
      colRows = db.prepare(`PRAGMA table_info(${qTable})`).all();
    }

    const columns: ColumnInfo[] = colRows
      .filter((c) => Number(c.hidden || 0) === 0)
      .map((c, idx) => {
        const rawType = String(c.type || 'TEXT');
        const match = rawType.match(/^([A-Za-z0-9_ ]+?)\((\d+)(?:\s*,\s*(\d+))?\)$/);
        const isPk = Number(c.pk || 0) > 0;
        return {
          name: String(c.name),
          type: match ? match[1].trim().toUpperCase() : rawType.toUpperCase() || 'TEXT',
          rawType,
          length: match ? Number(match[2]) : undefined,
          decimals: match && match[3] ? Number(match[3]) : undefined,
          nullable: Number(c.notnull || 0) === 0 && !isPk,
          primaryKey: isPk,
          autoIncrement: isPk && hasAutoInc,
          defaultValue: c.dflt_value !== null && c.dflt_value !== undefined ? String(c.dflt_value) : null,
          ordinalPosition: idx + 1,
        };
      });

    const idxListRows = db.prepare(`PRAGMA index_list(${qTable})`).all();
    const indexes: IndexInfo[] = [];
    for (const idxRow of idxListRows) {
      const idxName = String(idxRow.name);
      const origin = String(idxRow.origin || '');
      const idxColsRows = db
        .prepare(`PRAGMA index_info(${quoteIdent('sqlite', idxName)})`)
        .all();
      const idxCols = idxColsRows
        .map((r) => String(r.name || ''))
        .filter((n) => n.length > 0);
      indexes.push({
        name: idxName,
        columns: idxCols,
        unique: Number(idxRow.unique || 0) === 1,
        primary: origin === 'pk' || idxName.startsWith('sqlite_autoindex_'),
        type: 'BTREE',
      });
    }

    const fkRows = db.prepare(`PRAGMA foreign_key_list(${qTable})`).all();
    const fkGrouped = new Map<number, ForeignKeyInfo>();
    for (const r of fkRows) {
      const id = Number(r.id);
      const existing = fkGrouped.get(id);
      if (existing) {
        existing.columns.push(String(r.from));
        existing.referencedColumns.push(String(r.to));
      } else {
        fkGrouped.set(id, {
          name: `fk_${table}_${id}`,
          columns: [String(r.from)],
          referencedTable: String(r.table),
          referencedColumns: [String(r.to)],
          onDelete: r.on_delete ? String(r.on_delete) : undefined,
          onUpdate: r.on_update ? String(r.on_update) : undefined,
        });
      }
    }

    const trigRows = db
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE type='trigger' AND tbl_name = ?"
      )
      .all(table);
    const triggers: TriggerInfo[] = trigRows.map((tr) => {
      const ddl = tr.sql ? String(tr.sql) : '';
      return {
        name: String(tr.name),
        tableName: table,
        timing: 'AFTER',
        event: 'INSERT',
        statement: ddl,
        ddl,
      };
    });

    const idxSqlRows = db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name = ? AND sql IS NOT NULL"
      )
      .all(table);
    const ddlParts = [tableSql ? `${tableSql};` : '']
      .concat(idxSqlRows.map((r) => `${String(r.sql)};`))
      .filter(Boolean);

    return {
      tableName: table,
      engine: 'SQLite',
      columns,
      indexes,
      foreignKeys: Array.from(fkGrouped.values()),
      triggers,
      ddl: ddlParts.join('\n'),
    };
  }

  async queryTableData(
    database: string,
    table: string,
    req: TableDataQueryRequest
  ): Promise<TableDataQueryResponse> {
    await this.connect();
    const start = Date.now();
    const db = this.ensureDb();
    const structure = await this.getTableStructure(database, table);
    const qTable = quoteTable('sqlite', database, table);

    const compiled = compileSqlFilter('sqlite', req.filters || [], req.sorts || []);
    const page = Math.max(1, req.page || 1);
    const pageSize = Math.max(1, Math.min(10000, req.pageSize || 100));
    const offset = (page - 1) * pageSize;

    const selectCols =
      req.columns && req.columns.length > 0
        ? req.columns.map((c) => quoteIdent('sqlite', c)).join(', ')
        : '*';

    const countSql = `SELECT COUNT(*) AS total FROM ${qTable} ${compiled.whereSql}`.trim();
    const countRows = db.prepare(countSql).all(...compiled.params);
    const totalCount = Number(countRows[0]?.total || 0);

    const pagination = buildPaginationClause(
      'sqlite',
      pageSize,
      offset,
      Boolean(compiled.orderBySql)
    );
    const dataSql = `SELECT ${selectCols} FROM ${qTable} ${compiled.whereSql} ${compiled.orderBySql} ${pagination}`
      .replace(/\s+/g, ' ')
      .trim();
    const rows = db.prepare(dataSql).all(...compiled.params);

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
      rows,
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
    const db = this.ensureDb();
    const qTable = quoteTable('sqlite', database, table);
    const executedSqls: string[] = [];

    let inserted = 0;
    let updated = 0;
    let deleted = 0;

    db.exec('BEGIN TRANSACTION;');
    try {
      for (const row of batch.inserts || []) {
        const cols = Object.keys(row).filter((k) => row[k] !== undefined);
        if (cols.length === 0) {
          const sql = `INSERT INTO ${qTable} DEFAULT VALUES`;
          db.prepare(sql).run();
          executedSqls.push(`${sql};`);
        } else {
          const colsSql = cols.map((c) => quoteIdent('sqlite', c)).join(', ');
          const placeholders = cols.map(() => '?').join(', ');
          const values = cols.map((c) => row[c]);
          const sql = `INSERT INTO ${qTable} (${colsSql}) VALUES (${placeholders})`;
          db.prepare(sql).run(...values);
          const litVals = cols
            .map((c) => formatSqlLiteral('sqlite', row[c]))
            .join(', ');
          executedSqls.push(`INSERT INTO ${qTable} (${colsSql}) VALUES (${litVals});`);
        }
        inserted++;
      }

      for (const item of batch.updates || []) {
        const changeCols = Object.keys(item.changes);
        if (changeCols.length === 0) continue;

        const keyEntries = Object.entries(item.key);
        if (keyEntries.length === 0) {
          throw new Error('Cannot update row without key columns');
        }

        const setClause = changeCols
          .map((c) => `${quoteIdent('sqlite', c)} = ?`)
          .join(', ');
        const whereParts: string[] = [];
        const whereParams: unknown[] = [];
        const wherePreviewParts: string[] = [];

        for (const [k, v] of keyEntries) {
          const qk = quoteIdent('sqlite', k);
          if (v === null || v === undefined) {
            whereParts.push(`${qk} IS NULL`);
            wherePreviewParts.push(`${qk} IS NULL`);
          } else {
            whereParts.push(`${qk} = ?`);
            whereParams.push(v);
            wherePreviewParts.push(`${qk} = ${formatSqlLiteral('sqlite', v)}`);
          }
        }

        const sql = `UPDATE ${qTable} SET ${setClause} WHERE ${whereParts.join(' AND ')}`;
        const setParams = changeCols.map((c) => item.changes[c]);
        db.prepare(sql).run(...setParams, ...whereParams);

        const setPreview = changeCols
          .map((c) => `${quoteIdent('sqlite', c)} = ${formatSqlLiteral('sqlite', item.changes[c])}`)
          .join(', ');
        executedSqls.push(
          `UPDATE ${qTable} SET ${setPreview} WHERE ${wherePreviewParts.join(' AND ')};`
        );
        updated++;
      }

      for (const keyObj of batch.deletes || []) {
        const keyEntries = Object.entries(keyObj);
        if (keyEntries.length === 0) {
          throw new Error('Cannot delete row without key columns');
        }
        const whereParts: string[] = [];
        const whereParams: unknown[] = [];
        const wherePreviewParts: string[] = [];

        for (const [k, v] of keyEntries) {
          const qk = quoteIdent('sqlite', k);
          if (v === null || v === undefined) {
            whereParts.push(`${qk} IS NULL`);
            wherePreviewParts.push(`${qk} IS NULL`);
          } else {
            whereParts.push(`${qk} = ?`);
            whereParams.push(v);
            wherePreviewParts.push(`${qk} = ${formatSqlLiteral('sqlite', v)}`);
          }
        }

        const sql = `DELETE FROM ${qTable} WHERE ${whereParts.join(' AND ')}`;
        db.prepare(sql).run(...whereParams);
        executedSqls.push(
          `DELETE FROM ${qTable} WHERE ${wherePreviewParts.join(' AND ')};`
        );
        deleted++;
      }

      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }

    return { inserted, updated, deleted, executedSqls };
  }

  async executeSql(
    _database: string,
    sql: string,
    params?: unknown[]
  ): Promise<QueryResultSet[]> {
    await this.connect();
    const db = this.ensureDb();
    const statements = params && params.length > 0 ? [sql] : splitSqlStatements(sql);
    const results: QueryResultSet[] = [];

    for (const stmtSql of statements) {
      const start = Date.now();
      try {
        if (isRowReturningSql(stmtSql)) {
          const rows =
            params && params.length > 0
              ? db.prepare(stmtSql).all(...params)
              : db.prepare(stmtSql).all();
          const colNames = rows.length > 0 ? Object.keys(rows[0]) : [];
          results.push({
            columns: colNames.map((name) => ({ name })),
            rows,
            durationMs: Date.now() - start,
            sql: stmtSql,
            message: `${rows.length} row(s) returned`,
          });
        } else {
          const upper = stmtSql.trim().toUpperCase();
          if (
            upper === 'BEGIN' ||
            upper === 'BEGIN TRANSACTION' ||
            upper === 'COMMIT' ||
            upper === 'ROLLBACK' ||
            upper.startsWith('PRAGMA ')
          ) {
            db.exec(stmtSql);
            results.push({
              columns: [],
              rows: [],
              affectedRows: 0,
              durationMs: Date.now() - start,
              sql: stmtSql,
              message: 'OK',
            });
          } else {
            const info =
              params && params.length > 0
                ? db.prepare(stmtSql).run(...params)
                : db.prepare(stmtSql).run();
            results.push({
              columns: [],
              rows: [],
              affectedRows: info.changes ?? 0,
              insertId:
                info.lastInsertRowid !== undefined
                  ? Number(info.lastInsertRowid)
                  : undefined,
              durationMs: Date.now() - start,
              sql: stmtSql,
              message: `Affected rows: ${info.changes ?? 0}`,
            });
          }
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

    return results;
  }

  async explainSql(_database: string, sql: string): Promise<ExplainResult> {
    await this.connect();
    const start = Date.now();
    const stmts = splitSqlStatements(sql);
    const targetSql = stmts[0] || sql;
    const rows = this.ensureDb()
      .prepare(`EXPLAIN QUERY PLAN ${targetSql}`)
      .all();
    const columns = rows.length > 0 ? Object.keys(rows[0]) : ['id', 'parent', 'notused', 'detail'];
    const planText = rows
      .map((r) => `${r.id ?? ''}|${r.parent ?? ''}|${r.detail ?? JSON.stringify(r)}`)
      .join('\n');

    return {
      sql: targetSql,
      planText,
      rows,
      columns,
      durationMs: Date.now() - start,
    };
  }

  async dropTable(database: string, table: string): Promise<void> {
    await this.connect();
    this.ensureDb().exec(`DROP TABLE IF EXISTS ${quoteTable('sqlite', database, table)};`);
  }

  async truncateTable(database: string, table: string): Promise<void> {
    await this.connect();
    this.ensureDb().exec(`DELETE FROM ${quoteTable('sqlite', database, table)};`);
  }

  async duplicateTable(
    database: string,
    sourceTable: string,
    newTableName: string,
    withData: boolean
  ): Promise<void> {
    await this.connect();
    const qNew = quoteTable('sqlite', database, newTableName);
    const qSrc = quoteTable('sqlite', database, sourceTable);
    const whereClause = withData ? '' : ' WHERE 1=0';
    this.ensureDb().exec(`CREATE TABLE ${qNew} AS SELECT * FROM ${qSrc}${whereClause};`);
  }
}
