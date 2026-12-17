import type {
  DataDiffRow,
  DataSyncCompareResponse,
  DataSyncRequest,
  DatabaseEngine,
  SyncDeployLogItem,
  SyncDeployResponse,
  TableDataDiff,
} from '../../shared/types';
import type { DatabaseDriver } from '../drivers/types';
import { formatSqlLiteral, quoteIdent, quoteTable } from './dialect';

function normalizeCell(
  val: unknown,
  ignoreCase: boolean,
  trimStrings: boolean
): string {
  if (val === null || val === undefined) return '__NULL__';
  if (typeof val === 'boolean') return `bool:${val ? 1 : 0}`;
  if (typeof val === 'number') return `num:${val}`;
  if (typeof val === 'bigint') return `num:${val.toString()}`;
  if (val instanceof Date) return `date:${val.toISOString()}`;
  if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
    return `bin:${Buffer.from(val).toString('hex')}`;
  }
  if (typeof val === 'object') return `json:${JSON.stringify(val)}`;
  let s = String(val);
  if (trimStrings) s = s.trim();
  if (ignoreCase) s = s.toLowerCase();
  return `str:${s}`;
}

function buildRowKey(
  row: Record<string, unknown>,
  keyColumns: string[],
  ignoreCase: boolean,
  trimStrings: boolean
): string {
  return keyColumns
    .map((col) => normalizeCell(row[col], ignoreCase, trimStrings))
    .join('||');
}

function buildWhereKeyClause(
  engine: DatabaseEngine,
  row: Record<string, unknown>,
  keyColumns: string[]
): string {
  return keyColumns
    .map((col) => {
      const val = row[col];
      const qCol = quoteIdent(engine, col);
      if (val === null || val === undefined) return `${qCol} IS NULL`;
      return `${qCol} = ${formatSqlLiteral(engine, val)}`;
    })
    .join(' AND ');
}

function buildInsertSql(
  engine: DatabaseEngine,
  database: string,
  table: string,
  columns: string[],
  row: Record<string, unknown>,
  schema?: string
): string {
  const qTable = quoteTable(engine, database, table, schema);
  const colsSql = columns.map((c) => quoteIdent(engine, c)).join(', ');
  const valsSql = columns.map((c) => formatSqlLiteral(engine, row[c])).join(', ');
  return `INSERT INTO ${qTable} (${colsSql}) VALUES (${valsSql});`;
}

function buildUpdateSql(
  engine: DatabaseEngine,
  database: string,
  table: string,
  changedCols: string[],
  sourceRow: Record<string, unknown>,
  targetRow: Record<string, unknown>,
  keyColumns: string[],
  schema?: string
): string {
  const qTable = quoteTable(engine, database, table, schema);
  const sets = changedCols
    .map((c) => `${quoteIdent(engine, c)} = ${formatSqlLiteral(engine, sourceRow[c])}`)
    .join(', ');
  const where = buildWhereKeyClause(engine, targetRow, keyColumns);
  return `UPDATE ${qTable} SET ${sets} WHERE ${where};`;
}

function buildDeleteSql(
  engine: DatabaseEngine,
  database: string,
  table: string,
  targetRow: Record<string, unknown>,
  keyColumns: string[],
  schema?: string
): string {
  const qTable = quoteTable(engine, database, table, schema);
  const where = buildWhereKeyClause(engine, targetRow, keyColumns);
  return `DELETE FROM ${qTable} WHERE ${where};`;
}

export async function compareData(
  sourceDriver: DatabaseDriver,
  targetDriver: DatabaseDriver,
  req: DataSyncRequest
): Promise<DataSyncCompareResponse> {
  const start = Date.now();
  const maxRows = req.options.maxRowsPerTable ?? 5000;

  const [sourceSummary, targetSummary] = await Promise.all([
    sourceDriver.getDatabaseSummary(req.source.database),
    targetDriver.getDatabaseSummary(req.target.database),
  ]);

  const targetTableMap = new Map(
    targetSummary.tables.map((t) => [t.name.toLowerCase(), t])
  );
  const sourceTables = sourceSummary.tables.filter((t) => {
    if (req.tables && req.tables.length > 0) {
      return req.tables.includes(t.name);
    }
    return targetTableMap.has(t.name.toLowerCase());
  });

  const tableDiffs: TableDataDiff[] = [];

  for (const srcTableInfo of sourceTables) {
    const tgtTableInfo = targetTableMap.get(srcTableInfo.name.toLowerCase());
    if (!tgtTableInfo) continue;

    const [srcStruct, tgtStruct] = await Promise.all([
      sourceDriver.getTableStructure(
        req.source.database,
        srcTableInfo.name,
        srcTableInfo.schema
      ),
      targetDriver.getTableStructure(
        req.target.database,
        tgtTableInfo.name,
        tgtTableInfo.schema
      ),
    ]);

    const srcColNames = srcStruct.columns.map((c) => c.name);
    const tgtColSet = new Set(tgtStruct.columns.map((c) => c.name));
    const commonColumns = srcColNames.filter((c) => tgtColSet.has(c));

    if (commonColumns.length === 0) {
      continue;
    }

    const pkCols = srcStruct.columns
      .filter((c) => c.primaryKey && tgtColSet.has(c.name))
      .map((c) => c.name);
    const overrideKeys = req.keyOverrides?.[srcTableInfo.name]?.filter((k) =>
      commonColumns.includes(k)
    );
    const hasPrimaryKey = pkCols.length > 0 || Boolean(overrideKeys?.length);
    const keyColumns =
      overrideKeys && overrideKeys.length > 0
        ? overrideKeys
        : pkCols.length > 0
          ? pkCols
          : [commonColumns[0]];

    const [srcData, tgtData] = await Promise.all([
      sourceDriver.queryTableData(
        req.source.database,
        srcTableInfo.name,
        {
          page: 1,
          pageSize: maxRows,
          sorts: keyColumns.map((k) => ({ field: k, direction: 'ASC' })),
        },
        srcTableInfo.schema
      ),
      targetDriver.queryTableData(
        req.target.database,
        tgtTableInfo.name,
        {
          page: 1,
          pageSize: maxRows,
          sorts: keyColumns.map((k) => ({ field: k, direction: 'ASC' })),
        },
        tgtTableInfo.schema
      ),
    ]);

    const { ignoreCase, trimStrings, includeInsert, includeUpdate, includeDelete } =
      req.options;

    const srcMap = new Map<string, Record<string, unknown>>();
    for (const row of srcData.rows) {
      const rk = buildRowKey(row, keyColumns, ignoreCase, trimStrings);
      srcMap.set(rk, row);
    }

    const tgtMap = new Map<string, Record<string, unknown>>();
    for (const row of tgtData.rows) {
      const rk = buildRowKey(row, keyColumns, ignoreCase, trimStrings);
      tgtMap.set(rk, row);
    }

    const nonKeyCols = commonColumns.filter((c) => !keyColumns.includes(c));
    const diffRows: DataDiffRow[] = [];
    let identicalCount = 0;
    let insertCount = 0;
    let updateCount = 0;
    let deleteCount = 0;

    for (const [rk, sRow] of srcMap.entries()) {
      const tRow = tgtMap.get(rk);
      if (!tRow) {
        insertCount++;
        if (includeInsert) {
          diffRows.push({
            id: `${srcTableInfo.name}:ins:${rk}`,
            rowKey: rk,
            status: 'insert',
            sourceRow: sRow,
            changedColumns: commonColumns,
            sql: buildInsertSql(
              targetDriver.engine,
              req.target.database,
              tgtTableInfo.name,
              commonColumns,
              sRow,
              tgtTableInfo.schema
            ),
          });
        }
      } else {
        const changedColumns = nonKeyCols.filter(
          (col) =>
            normalizeCell(sRow[col], ignoreCase, trimStrings) !==
            normalizeCell(tRow[col], ignoreCase, trimStrings)
        );
        if (changedColumns.length === 0) {
          identicalCount++;
        } else {
          updateCount++;
          if (includeUpdate) {
            diffRows.push({
              id: `${srcTableInfo.name}:upd:${rk}`,
              rowKey: rk,
              status: 'update',
              sourceRow: sRow,
              targetRow: tRow,
              changedColumns,
              sql: buildUpdateSql(
                targetDriver.engine,
                req.target.database,
                tgtTableInfo.name,
                changedColumns,
                sRow,
                tRow,
                keyColumns,
                tgtTableInfo.schema
              ),
            });
          }
        }
      }
    }

    for (const [rk, tRow] of tgtMap.entries()) {
      if (!srcMap.has(rk)) {
        deleteCount++;
        if (includeDelete) {
          diffRows.push({
            id: `${srcTableInfo.name}:del:${rk}`,
            rowKey: rk,
            status: 'delete',
            targetRow: tRow,
            changedColumns: [],
            sql: buildDeleteSql(
              targetDriver.engine,
              req.target.database,
              tgtTableInfo.name,
              tRow,
              keyColumns,
              tgtTableInfo.schema
            ),
          });
        }
      }
    }

    let warning: string | undefined;
    if (!hasPrimaryKey) {
      warning = `Table has no primary key; matching by "${keyColumns[0]}"`;
    } else if (srcData.totalCount > maxRows || tgtData.totalCount > maxRows) {
      warning = `Truncated to first ${maxRows} rows per side`;
    }

    tableDiffs.push({
      tableName: srcTableInfo.name,
      keyColumns,
      columns: commonColumns,
      hasPrimaryKey,
      warning,
      identicalCount,
      insertCount,
      updateCount,
      deleteCount,
      rows: diffRows,
    });
  }

  return {
    tables: tableDiffs,
    summary: {
      totalTables: tableDiffs.length,
      insertCount: tableDiffs.reduce((acc, t) => acc + t.insertCount, 0),
      updateCount: tableDiffs.reduce((acc, t) => acc + t.updateCount, 0),
      deleteCount: tableDiffs.reduce((acc, t) => acc + t.deleteCount, 0),
      identicalCount: tableDiffs.reduce((acc, t) => acc + t.identicalCount, 0),
    },
    durationMs: Date.now() - start,
  };
}

export async function deploySyncStatements(
  targetDriver: DatabaseDriver,
  database: string,
  statements: string[],
  useTransaction: boolean,
  disableForeignKeys = false
): Promise<SyncDeployResponse> {
  const start = Date.now();
  const logs: SyncDeployLogItem[] = [];
  const cleanStmts = statements.map((s) => s.trim()).filter((s) => s.length > 0);

  let succeeded = 0;
  let failed = 0;

  if (disableForeignKeys) {
    try {
      if (targetDriver.engine === 'sqlite') {
        await targetDriver.executeSql(database, 'PRAGMA foreign_keys = OFF;');
      } else if (targetDriver.engine === 'mysql' || targetDriver.engine === 'mariadb') {
        await targetDriver.executeSql(database, 'SET FOREIGN_KEY_CHECKS = 0;');
      }
    } catch {
      // ignore if unsupported
    }
  }

  let inTx = false;
  if (
    useTransaction &&
    targetDriver.engine !== 'mongodb' &&
    targetDriver.engine !== 'redis' &&
    targetDriver.engine !== 'elasticsearch'
  ) {
    try {
      await targetDriver.executeSql(database, 'BEGIN;');
      inTx = true;
    } catch {
      inTx = false;
    }
  }

  try {
    for (let i = 0; i < cleanStmts.length; i++) {
      const sql = cleanStmts[i];
      try {
        const res = await targetDriver.executeSql(database, sql);
        const firstErr = res.find((r) => r.error)?.error;
        if (firstErr) {
          throw new Error(firstErr);
        }
        succeeded++;
        logs.push({ index: i + 1, sql, status: 'success', message: 'OK' });
      } catch (err) {
        failed++;
        const msg = err instanceof Error ? err.message : String(err);
        logs.push({ index: i + 1, sql, status: 'error', message: msg });
        if (inTx) {
          try {
            await targetDriver.executeSql(database, 'ROLLBACK;');
            inTx = false;
          } catch {
            // ignore rollback error
          }
          break;
        }
      }
    }

    if (inTx) {
      await targetDriver.executeSql(database, 'COMMIT;');
      inTx = false;
    }
  } finally {
    if (disableForeignKeys) {
      try {
        if (targetDriver.engine === 'sqlite') {
          await targetDriver.executeSql(database, 'PRAGMA foreign_keys = ON;');
        } else if (targetDriver.engine === 'mysql' || targetDriver.engine === 'mariadb') {
          await targetDriver.executeSql(database, 'SET FOREIGN_KEY_CHECKS = 1;');
        }
      } catch {
        // ignore
      }
    }
  }

  return {
    total: cleanStmts.length,
    succeeded,
    failed,
    durationMs: Date.now() - start,
    logs,
  };
}
