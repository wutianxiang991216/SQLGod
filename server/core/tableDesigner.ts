import { isDmEngine, isMysqlFamily, isOracleFamily, isPostgresFamily } from '../../shared/engines';
import type {
  ColumnInfo,
  DatabaseEngine,
  ForeignKeyInfo,
  IndexInfo,
  TableStructure,
} from '../../shared/types';
import { escapeSqlString, quoteIdent, quoteTable } from './dialect';

function formatColumnType(engine: DatabaseEngine, col: ColumnInfo): string {
  const base = (col.rawType || col.type || 'TEXT').trim();
  if (base.includes('(')) return base;
  if (col.length && col.length > 0) {
    if (col.decimals !== undefined && col.decimals >= 0) {
      return `${base}(${col.length}, ${col.decimals})`;
    }
    return `${base}(${col.length})`;
  }
  if (
    (isMysqlFamily(engine) || isPostgresFamily(engine) || isDmEngine(engine)) &&
    base.toUpperCase() === 'VARCHAR'
  ) {
    return 'VARCHAR(255)';
  }
  return base;
}

function formatDefaultClause(engine: DatabaseEngine, col: ColumnInfo): string {
  if (col.defaultValue === undefined || col.defaultValue === null || col.defaultValue === '') {
    return '';
  }
  const v = String(col.defaultValue).trim();
  const upper = v.toUpperCase();
  if (
    upper === 'CURRENT_TIMESTAMP' ||
    upper === 'NOW()' ||
    upper === 'NULL' ||
    upper === 'TRUE' ||
    upper === 'FALSE' ||
    /^-?\d+(\.\d+)?$/.test(v) ||
    (v.startsWith("'") && v.endsWith("'")) ||
    v.startsWith('(')
  ) {
    return ` DEFAULT ${v}`;
  }
  return ` DEFAULT ${escapeSqlString(engine, v)}`;
}

function buildColumnDefinition(
  engine: DatabaseEngine,
  col: ColumnInfo,
  singlePkInline: boolean
): string {
  const qName = quoteIdent(engine, col.name);
  let colType = formatColumnType(engine, col);

  if (isPostgresFamily(engine) && col.autoIncrement) {
    colType = colType.toUpperCase().includes('BIG') ? 'BIGSERIAL' : 'SERIAL';
  }

  let parts = `${qName} ${colType}`;

  if (engine === 'sqlite' && col.primaryKey && singlePkInline) {
    parts += ' PRIMARY KEY';
    if (col.autoIncrement) {
      parts += ' AUTOINCREMENT';
    }
  }

  if (!col.nullable && !(engine === 'sqlite' && col.primaryKey && singlePkInline)) {
    parts += ' NOT NULL';
  }

  if (col.autoIncrement && isMysqlFamily(engine)) {
    parts += ' AUTO_INCREMENT';
  } else if (col.autoIncrement && (engine === 'mssql' || isDmEngine(engine))) {
    parts += ' IDENTITY(1,1)';
  }

  parts += formatDefaultClause(engine, col);

  if (isMysqlFamily(engine) && col.comment) {
    parts += ` COMMENT ${escapeSqlString(engine, col.comment)}`;
  }

  return parts;
}

function buildForeignKeyClause(engine: DatabaseEngine, fk: ForeignKeyInfo): string {
  const cols = fk.columns.map((c) => quoteIdent(engine, c)).join(', ');
  const refTable = quoteIdent(engine, fk.referencedTable);
  const refCols = fk.referencedColumns.map((c) => quoteIdent(engine, c)).join(', ');
  const constraintPrefix = fk.name ? `CONSTRAINT ${quoteIdent(engine, fk.name)} ` : '';
  let sql = `${constraintPrefix}FOREIGN KEY (${cols}) REFERENCES ${refTable} (${refCols})`;
  if (fk.onDelete) sql += ` ON DELETE ${fk.onDelete}`;
  if (fk.onUpdate) sql += ` ON UPDATE ${fk.onUpdate}`;
  return sql;
}

export function generateCreateTableStatements(
  engine: DatabaseEngine,
  database: string,
  structure: TableStructure
): string[] {
  const statements: string[] = [];
  const qTable = quoteTable(engine, database, structure.tableName, structure.schema);
  const pkCols = structure.columns.filter((c) => c.primaryKey);
  const singleSqliteAiPk =
    engine === 'sqlite' && pkCols.length === 1 && pkCols[0].autoIncrement;

  const lines: string[] = structure.columns.map((col) =>
    `  ${buildColumnDefinition(engine, col, singleSqliteAiPk)}`
  );

  if (pkCols.length > 0 && !singleSqliteAiPk) {
    const pkList = pkCols.map((c) => quoteIdent(engine, c.name)).join(', ');
    lines.push(`  PRIMARY KEY (${pkList})`);
  }

  for (const fk of structure.foreignKeys || []) {
    if (fk.columns.length > 0 && fk.referencedTable && fk.referencedColumns.length > 0) {
      lines.push(`  ${buildForeignKeyClause(engine, fk)}`);
    }
  }

  let createSql = `CREATE TABLE ${qTable} (\n${lines.join(',\n')}\n)`;
  if (isMysqlFamily(engine)) {
    if (structure.engine && engine === 'mysql') createSql += ` ENGINE=${structure.engine}`;
    if (structure.comment) createSql += ` COMMENT=${escapeSqlString(engine, structure.comment)}`;
  }
  statements.push(`${createSql};`);

  for (const idx of structure.indexes || []) {
    if (idx.primary) continue;
    if (idx.columns.length === 0) continue;
    const uniqueKw = idx.unique ? 'UNIQUE ' : '';
    const qIdx = quoteIdent(engine, idx.name);
    const cols = idx.columns.map((c) => quoteIdent(engine, c)).join(', ');
    statements.push(`CREATE ${uniqueKw}INDEX ${qIdx} ON ${qTable} (${cols});`);
  }

  return statements;
}

export function generateCreateTableDdl(
  engine: DatabaseEngine,
  database: string,
  structure: TableStructure
): string {
  return generateCreateTableStatements(engine, database, structure).join('\n');
}

function columnsEqual(a: ColumnInfo, b: ColumnInfo): boolean {
  return (
    a.name === b.name &&
    (a.rawType || a.type).toUpperCase() === (b.rawType || b.type).toUpperCase() &&
    (a.length || 0) === (b.length || 0) &&
    (a.decimals ?? -1) === (b.decimals ?? -1) &&
    a.nullable === b.nullable &&
    a.primaryKey === b.primaryKey &&
    a.autoIncrement === b.autoIncrement &&
    (a.defaultValue ?? null) === (b.defaultValue ?? null) &&
    (a.comment ?? '') === (b.comment ?? '')
  );
}

function indexesEqual(a: IndexInfo, b: IndexInfo): boolean {
  return (
    a.name === b.name &&
    Boolean(a.unique) === Boolean(b.unique) &&
    a.columns.join(',') === b.columns.join(',')
  );
}

function fksEqual(a: ForeignKeyInfo, b: ForeignKeyInfo): boolean {
  return (
    a.columns.join(',') === b.columns.join(',') &&
    a.referencedTable === b.referencedTable &&
    a.referencedColumns.join(',') === b.referencedColumns.join(',') &&
    (a.onDelete || '') === (b.onDelete || '') &&
    (a.onUpdate || '') === (b.onUpdate || '')
  );
}

export function generateAlterTableStatements(
  engine: DatabaseEngine,
  database: string,
  original: TableStructure,
  draft: TableStructure
): string[] {
  const statements: string[] = [];
  const qOrigTable = quoteTable(engine, database, original.tableName, original.schema);
  const qDraftTable = quoteTable(engine, database, draft.tableName, draft.schema);

  const origCols = new Map(original.columns.map((c) => [c.name, c]));
  const draftCols = new Map(draft.columns.map((c) => [c.name, c]));

  const addedCols = draft.columns.filter((c) => !origCols.has(c.name));
  const droppedCols = original.columns.filter((c) => !draftCols.has(c.name));
  const modifiedCols = draft.columns.filter((c) => {
    const prev = origCols.get(c.name);
    return prev && !columnsEqual(prev, c);
  });

  const pkChanged =
    original.columns
      .filter((c) => c.primaryKey)
      .map((c) => c.name)
      .join(',') !==
    draft.columns
      .filter((c) => c.primaryKey)
      .map((c) => c.name)
      .join(',');

  const origFks = (original.foreignKeys || []).filter((f) => f.columns.length > 0);
  const draftFks = (draft.foreignKeys || []).filter((f) => f.columns.length > 0);
  const fksChanged =
    origFks.length !== draftFks.length ||
    origFks.some((fk, idx) => !draftFks[idx] || !fksEqual(fk, draftFks[idx]));

  const tableRenamed = original.tableName !== draft.tableName;

  if (engine === 'sqlite') {
    const needsRebuild =
      modifiedCols.length > 0 ||
      pkChanged ||
      fksChanged ||
      droppedCols.some((c) =>
        (original.indexes || []).some((idx) => idx.columns.includes(c.name))
      );

    if (needsRebuild) {
      const tmpName = `__tmp_rebuild_${draft.tableName}_${Date.now().toString(36)}`;
      const tmpStructure: TableStructure = {
        ...draft,
        tableName: tmpName,
        indexes: [],
      };
      const commonCols = draft.columns
        .filter((c) => origCols.has(c.name))
        .map((c) => quoteIdent(engine, c.name));

      statements.push('PRAGMA foreign_keys=OFF;');
      statements.push('BEGIN TRANSACTION;');
      statements.push(...generateCreateTableStatements(engine, database, tmpStructure));

      if (commonCols.length > 0) {
        const selectExprs = draft.columns
          .filter((c) => origCols.has(c.name))
          .map((c) => quoteIdent(engine, c.name))
          .join(', ');
        statements.push(
          `INSERT INTO ${quoteIdent(engine, tmpName)} (${selectExprs}) SELECT ${selectExprs} FROM ${qOrigTable};`
        );
      }

      statements.push(`DROP TABLE ${qOrigTable};`);
      statements.push(
        `ALTER TABLE ${quoteIdent(engine, tmpName)} RENAME TO ${quoteIdent(engine, draft.tableName)};`
      );

      for (const idx of draft.indexes || []) {
        if (idx.primary || idx.columns.length === 0) continue;
        const uniqueKw = idx.unique ? 'UNIQUE ' : '';
        statements.push(
          `CREATE ${uniqueKw}INDEX ${quoteIdent(engine, idx.name)} ON ${quoteIdent(engine, draft.tableName)} (${idx.columns.map((c) => quoteIdent(engine, c)).join(', ')});`
        );
      }

      statements.push('COMMIT;');
      statements.push('PRAGMA foreign_keys=ON;');
      return statements;
    }

    if (tableRenamed) {
      statements.push(
        `ALTER TABLE ${qOrigTable} RENAME TO ${quoteIdent(engine, draft.tableName)};`
      );
    }

    for (const col of droppedCols) {
      statements.push(
        `ALTER TABLE ${qDraftTable} DROP COLUMN ${quoteIdent(engine, col.name)};`
      );
    }

    for (const col of addedCols) {
      statements.push(
        `ALTER TABLE ${qDraftTable} ADD COLUMN ${buildColumnDefinition(engine, col, false)};`
      );
    }
  } else {
    if (tableRenamed) {
      if (engine === 'mssql') {
        statements.push(
          `EXEC sp_rename '${original.tableName}', '${draft.tableName}';`
        );
      } else {
        statements.push(
          `ALTER TABLE ${qOrigTable} RENAME TO ${quoteIdent(engine, draft.tableName)};`
        );
      }
    }

    for (const col of droppedCols) {
      statements.push(
        `ALTER TABLE ${qDraftTable} DROP COLUMN ${quoteIdent(engine, col.name)};`
      );
    }

    for (const col of addedCols) {
      const addKw = isOracleFamily(engine) || isDmEngine(engine) ? 'ADD' : 'ADD COLUMN';
      statements.push(
        `ALTER TABLE ${qDraftTable} ${addKw} ${buildColumnDefinition(engine, col, false)};`
      );
    }

    for (const col of modifiedCols) {
      if (isMysqlFamily(engine)) {
        statements.push(
          `ALTER TABLE ${qDraftTable} MODIFY COLUMN ${buildColumnDefinition(engine, col, false)};`
        );
      } else if (isPostgresFamily(engine)) {
        const qCol = quoteIdent(engine, col.name);
        statements.push(
          `ALTER TABLE ${qDraftTable} ALTER COLUMN ${qCol} TYPE ${formatColumnType(engine, col)};`
        );
        statements.push(
          `ALTER TABLE ${qDraftTable} ALTER COLUMN ${qCol} ${col.nullable ? 'DROP NOT NULL' : 'SET NOT NULL'};`
        );
      } else if (engine === 'mssql') {
        statements.push(
          `ALTER TABLE ${qDraftTable} ALTER COLUMN ${quoteIdent(engine, col.name)} ${formatColumnType(engine, col)} ${col.nullable ? 'NULL' : 'NOT NULL'};`
        );
      } else if (isOracleFamily(engine) || isDmEngine(engine)) {
        statements.push(
          `ALTER TABLE ${qDraftTable} MODIFY (${buildColumnDefinition(engine, col, false)});`
        );
      }
    }

    if (pkChanged) {
      const nextPks = draft.columns.filter((c) => c.primaryKey).map((c) => quoteIdent(engine, c.name));
      if (isMysqlFamily(engine)) {
        if (original.columns.some((c) => c.primaryKey)) {
          statements.push(`ALTER TABLE ${qDraftTable} DROP PRIMARY KEY;`);
        }
        if (nextPks.length > 0) {
          statements.push(`ALTER TABLE ${qDraftTable} ADD PRIMARY KEY (${nextPks.join(', ')});`);
        }
      }
    }

    if (fksChanged) {
      const origFkMap = new Map(origFks.map((f) => [f.name, f]));
      const draftFkMap = new Map(draftFks.map((f) => [f.name, f]));
      for (const fk of origFks) {
        const match = draftFkMap.get(fk.name);
        if (!match || !fksEqual(fk, match)) {
          const dropKw = isMysqlFamily(engine) ? 'DROP FOREIGN KEY' : 'DROP CONSTRAINT';
          statements.push(`ALTER TABLE ${qDraftTable} ${dropKw} ${quoteIdent(engine, fk.name)};`);
        }
      }
      for (const fk of draftFks) {
        const match = origFkMap.get(fk.name);
        if (!match || !fksEqual(match, fk)) {
          statements.push(`ALTER TABLE ${qDraftTable} ADD ${buildForeignKeyClause(engine, fk)};`);
        }
      }
    }
  }

  // Index diffs (non-primary)
  const origIdxMap = new Map(
    (original.indexes || []).filter((i) => !i.primary).map((i) => [i.name, i])
  );
  const draftIdxMap = new Map(
    (draft.indexes || []).filter((i) => !i.primary).map((i) => [i.name, i])
  );

  for (const idx of origIdxMap.values()) {
    const next = draftIdxMap.get(idx.name);
    if (!next || !indexesEqual(idx, next)) {
      if (isMysqlFamily(engine) || engine === 'mssql') {
        statements.push(`DROP INDEX ${quoteIdent(engine, idx.name)} ON ${qDraftTable};`);
      } else {
        statements.push(`DROP INDEX IF EXISTS ${quoteIdent(engine, idx.name)};`);
      }
    }
  }

  for (const idx of draftIdxMap.values()) {
    const prev = origIdxMap.get(idx.name);
    if ((!prev || !indexesEqual(prev, idx)) && idx.columns.length > 0) {
      const uniqueKw = idx.unique ? 'UNIQUE ' : '';
      const cols = idx.columns.map((c) => quoteIdent(engine, c)).join(', ');
      statements.push(
        `CREATE ${uniqueKw}INDEX ${quoteIdent(engine, idx.name)} ON ${qDraftTable} (${cols});`
      );
    }
  }

  return statements;
}

export function generateAlterTableDdl(
  engine: DatabaseEngine,
  database: string,
  original: TableStructure,
  draft: TableStructure
): string {
  return generateAlterTableStatements(engine, database, original, draft).join('\n');
}
