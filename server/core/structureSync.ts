import type {
  ColumnInfo,
  ForeignKeyInfo,
  IndexInfo,
  StructureObjectDiff,
  StructureSyncCompareResponse,
  StructureSyncRequest,
  TableStructure,
} from '../../shared/types';
import type { DatabaseDriver } from '../drivers/types';
import { quoteIdent, quoteTable } from './dialect';
import {
  generateAlterTableStatements,
  generateCreateTableStatements,
} from './tableDesigner';

function normalizeSqlWhitespace(sql?: string): string {
  return (sql || '').replace(/\s+/g, ' ').trim();
}

function columnSignature(col: ColumnInfo): string {
  return `${col.name}|${(col.rawType || col.type).toUpperCase()}|${col.nullable ? 'NULL' : 'NOT_NULL'}|${col.primaryKey ? 'PK' : ''}|${col.autoIncrement ? 'AI' : ''}|${col.defaultValue ?? ''}`;
}

function indexSignature(idx: IndexInfo): string {
  return `${idx.name}|${idx.unique ? 'U' : 'N'}|${idx.columns.join(',')}`;
}

function fkSignature(fk: ForeignKeyInfo): string {
  return `${fk.columns.join(',')}->${fk.referencedTable}(${fk.referencedColumns.join(',')})|${fk.onDelete || ''}|${fk.onUpdate || ''}`;
}

export async function compareStructure(
  sourceDriver: DatabaseDriver,
  targetDriver: DatabaseDriver,
  req: StructureSyncRequest
): Promise<StructureSyncCompareResponse> {
  const start = Date.now();
  const opts = req.options;
  const targetEngine = targetDriver.engine;

  const [srcSummary, tgtSummary] = await Promise.all([
    sourceDriver.getDatabaseSummary(req.source.database),
    targetDriver.getDatabaseSummary(req.target.database),
  ]);

  const objects: StructureObjectDiff[] = [];

  if (opts.compareTables) {
    const srcTables = new Map(srcSummary.tables.map((t) => [t.name, t]));
    const tgtTables = new Map(tgtSummary.tables.map((t) => [t.name, t]));

    for (const [name, srcInfo] of srcTables.entries()) {
      const tgtInfo = tgtTables.get(name);
      const srcStruct = await sourceDriver.getTableStructure(
        req.source.database,
        name,
        srcInfo.schema
      );

      if (!tgtInfo) {
        const filteredStruct: TableStructure = {
          ...srcStruct,
          indexes: opts.compareIndexes ? srcStruct.indexes : [],
          foreignKeys: opts.compareForeignKeys ? srcStruct.foreignKeys : [],
        };
        const stmts = generateCreateTableStatements(
          targetEngine,
          req.target.database,
          filteredStruct
        );
        objects.push({
          id: `table:${name}`,
          objectType: 'table',
          name,
          status: 'create',
          sourceDdl: srcStruct.ddl,
          targetDdl: '',
          statements: stmts,
          columnDiffs: srcStruct.columns.map((c) => `+ 字段 ${c.name} (${c.rawType || c.type})`),
          indexDiffs: (filteredStruct.indexes || [])
            .filter((i) => !i.primary)
            .map((i) => `+ 索引 ${i.name} (${i.columns.join(', ')})`),
          fkDiffs: (filteredStruct.foreignKeys || []).map(
            (f) => `+ 外键 (${f.columns.join(', ')}) -> ${f.referencedTable}`
          ),
        });
        continue;
      }

      const tgtStruct = await targetDriver.getTableStructure(
        req.target.database,
        tgtInfo.name,
        tgtInfo.schema
      );

      const srcColMap = new Map(srcStruct.columns.map((c) => [c.name, c]));
      const tgtColMap = new Map(tgtStruct.columns.map((c) => [c.name, c]));
      const columnDiffs: string[] = [];

      for (const sCol of srcStruct.columns) {
        const tCol = tgtColMap.get(sCol.name);
        if (!tCol) {
          columnDiffs.push(`+ 新增字段 ${sCol.name} (${sCol.rawType || sCol.type})`);
        } else if (columnSignature(sCol) !== columnSignature(tCol)) {
          columnDiffs.push(
            `~ 修改字段 ${sCol.name}: ${tCol.rawType || tCol.type} -> ${sCol.rawType || sCol.type}`
          );
        }
      }
      if (opts.includeDrops) {
        for (const tCol of tgtStruct.columns) {
          if (!srcColMap.has(tCol.name)) {
            columnDiffs.push(`- 删除字段 ${tCol.name}`);
          }
        }
      }

      const indexDiffs: string[] = [];
      if (opts.compareIndexes) {
        const srcIdxMap = new Map(
          srcStruct.indexes.filter((i) => !i.primary).map((i) => [i.name, i])
        );
        const tgtIdxMap = new Map(
          tgtStruct.indexes.filter((i) => !i.primary).map((i) => [i.name, i])
        );
        for (const sIdx of srcIdxMap.values()) {
          const tIdx = tgtIdxMap.get(sIdx.name);
          if (!tIdx) {
            indexDiffs.push(`+ 新增索引 ${sIdx.name} (${sIdx.columns.join(', ')})`);
          } else if (indexSignature(sIdx) !== indexSignature(tIdx)) {
            indexDiffs.push(`~ 修改索引 ${sIdx.name}`);
          }
        }
        if (opts.includeDrops) {
          for (const tIdx of tgtIdxMap.values()) {
            if (!srcIdxMap.has(tIdx.name)) {
              indexDiffs.push(`- 删除索引 ${tIdx.name}`);
            }
          }
        }
      }

      const fkDiffs: string[] = [];
      if (opts.compareForeignKeys) {
        const srcFkSigs = new Set(srcStruct.foreignKeys.map(fkSignature));
        const tgtFkSigs = new Set(tgtStruct.foreignKeys.map(fkSignature));
        for (const sFk of srcStruct.foreignKeys) {
          if (!tgtFkSigs.has(fkSignature(sFk))) {
            fkDiffs.push(`+ 新增外键 (${sFk.columns.join(', ')}) -> ${sFk.referencedTable}`);
          }
        }
        if (opts.includeDrops) {
          for (const tFk of tgtStruct.foreignKeys) {
            if (!srcFkSigs.has(fkSignature(tFk))) {
              fkDiffs.push(`- 删除外键 (${tFk.columns.join(', ')}) -> ${tFk.referencedTable}`);
            }
          }
        }
      }

      const mergedColumns: ColumnInfo[] = [...srcStruct.columns];
      if (!opts.includeDrops) {
        for (const tCol of tgtStruct.columns) {
          if (!srcColMap.has(tCol.name)) {
            mergedColumns.push(tCol);
          }
        }
      }

      let mergedIndexes = tgtStruct.indexes;
      if (opts.compareIndexes) {
        mergedIndexes = [...srcStruct.indexes];
        if (!opts.includeDrops) {
          const srcIdxNames = new Set(srcStruct.indexes.map((i) => i.name));
          for (const tIdx of tgtStruct.indexes) {
            if (!srcIdxNames.has(tIdx.name)) {
              mergedIndexes.push(tIdx);
            }
          }
        }
      }

      let mergedFks = tgtStruct.foreignKeys;
      if (opts.compareForeignKeys) {
        mergedFks = [...srcStruct.foreignKeys];
        if (!opts.includeDrops) {
          const srcSigs = new Set(srcStruct.foreignKeys.map(fkSignature));
          for (const tFk of tgtStruct.foreignKeys) {
            if (!srcSigs.has(fkSignature(tFk))) {
              mergedFks.push(tFk);
            }
          }
        }
      }

      const draftStruct: TableStructure = {
        ...tgtStruct,
        columns: mergedColumns,
        indexes: mergedIndexes,
        foreignKeys: mergedFks,
      };

      const hasDiffs =
        columnDiffs.length > 0 || indexDiffs.length > 0 || fkDiffs.length > 0;
      const statements = hasDiffs
        ? generateAlterTableStatements(
            targetEngine,
            req.target.database,
            tgtStruct,
            draftStruct
          )
        : [];

      objects.push({
        id: `table:${name}`,
        objectType: 'table',
        name,
        status: hasDiffs ? 'alter' : 'identical',
        sourceDdl: srcStruct.ddl,
        targetDdl: tgtStruct.ddl,
        statements,
        columnDiffs,
        indexDiffs,
        fkDiffs,
      });
    }

    if (opts.includeDrops) {
      for (const [name, tgtInfo] of tgtTables.entries()) {
        if (!srcTables.has(name)) {
          const tgtStruct = await targetDriver.getTableStructure(
            req.target.database,
            name,
            tgtInfo.schema
          );
          const qTable = quoteTable(
            targetEngine,
            req.target.database,
            name,
            tgtInfo.schema
          );
          objects.push({
            id: `table:${name}`,
            objectType: 'table',
            name,
            status: 'drop',
            sourceDdl: '',
            targetDdl: tgtStruct.ddl,
            statements: [`DROP TABLE IF EXISTS ${qTable};`],
            columnDiffs: [`- 删除表 ${name}`],
            indexDiffs: [],
            fkDiffs: [],
          });
        }
      }
    }
  }

  if (opts.compareViews) {
    const srcViews = new Map(srcSummary.views.map((v) => [v.name, v]));
    const tgtViews = new Map(tgtSummary.views.map((v) => [v.name, v]));

    for (const [name, srcView] of srcViews.entries()) {
      const tgtView = tgtViews.get(name);
      const srcDef = srcView.definition || '';
      const createStmt = srcDef.trim().toUpperCase().startsWith('CREATE')
        ? `${srcDef.trim().replace(/;$/, '')};`
        : `CREATE VIEW ${quoteIdent(targetEngine, name)} AS ${srcDef.trim().replace(/;$/, '')};`;

      if (!tgtView) {
        objects.push({
          id: `view:${name}`,
          objectType: 'view',
          name,
          status: 'create',
          sourceDdl: createStmt,
          targetDdl: '',
          statements: [createStmt],
          columnDiffs: [`+ 新建视图 ${name}`],
          indexDiffs: [],
          fkDiffs: [],
        });
      } else {
        const tgtDef = tgtView.definition || '';
        const same =
          normalizeSqlWhitespace(srcDef) === normalizeSqlWhitespace(tgtDef);
        objects.push({
          id: `view:${name}`,
          objectType: 'view',
          name,
          status: same ? 'identical' : 'alter',
          sourceDdl: srcDef,
          targetDdl: tgtDef,
          statements: same
            ? []
            : [
                `DROP VIEW IF EXISTS ${quoteTable(targetEngine, req.target.database, name, tgtView.schema)};`,
                createStmt,
              ],
          columnDiffs: same ? [] : [`~ 重建视图 ${name} (定义已变更)`],
          indexDiffs: [],
          fkDiffs: [],
        });
      }
    }

    if (opts.includeDrops) {
      for (const [name, tgtView] of tgtViews.entries()) {
        if (!srcViews.has(name)) {
          objects.push({
            id: `view:${name}`,
            objectType: 'view',
            name,
            status: 'drop',
            sourceDdl: '',
            targetDdl: tgtView.definition || '',
            statements: [
              `DROP VIEW IF EXISTS ${quoteTable(targetEngine, req.target.database, name, tgtView.schema)};`,
            ],
            columnDiffs: [`- 删除视图 ${name}`],
            indexDiffs: [],
            fkDiffs: [],
          });
        }
      }
    }
  }

  if (opts.compareTriggers) {
    const srcTrigs = new Map(srcSummary.triggers.map((t) => [t.name, t]));
    const tgtTrigs = new Map(tgtSummary.triggers.map((t) => [t.name, t]));

    for (const [name, srcTrig] of srcTrigs.entries()) {
      const tgtTrig = tgtTrigs.get(name);
      const ddl = (srcTrig.ddl || srcTrig.statement || '').trim();
      const createStmt = ddl ? `${ddl.replace(/;$/, '')};` : '';

      if (!tgtTrig) {
        objects.push({
          id: `trigger:${name}`,
          objectType: 'trigger',
          name,
          status: 'create',
          sourceDdl: createStmt,
          targetDdl: '',
          statements: createStmt ? [createStmt] : [],
          columnDiffs: [`+ 新建触发器 ${name}`],
          indexDiffs: [],
          fkDiffs: [],
        });
      } else {
        const tgtDdl = (tgtTrig.ddl || tgtTrig.statement || '').trim();
        const same =
          normalizeSqlWhitespace(ddl) === normalizeSqlWhitespace(tgtDdl);
        objects.push({
          id: `trigger:${name}`,
          objectType: 'trigger',
          name,
          status: same ? 'identical' : 'alter',
          sourceDdl: ddl,
          targetDdl: tgtDdl,
          statements: same
            ? []
            : [
                `DROP TRIGGER IF EXISTS ${quoteIdent(targetEngine, name)};`,
                ...(createStmt ? [createStmt] : []),
              ],
          columnDiffs: same ? [] : [`~ 重建触发器 ${name}`],
          indexDiffs: [],
          fkDiffs: [],
        });
      }
    }

    if (opts.includeDrops) {
      for (const [name, tgtTrig] of tgtTrigs.entries()) {
        if (!srcTrigs.has(name)) {
          objects.push({
            id: `trigger:${name}`,
            objectType: 'trigger',
            name,
            status: 'drop',
            sourceDdl: '',
            targetDdl: tgtTrig.ddl || tgtTrig.statement || '',
            statements: [`DROP TRIGGER IF EXISTS ${quoteIdent(targetEngine, name)};`],
            columnDiffs: [`- 删除触发器 ${name}`],
            indexDiffs: [],
            fkDiffs: [],
          });
        }
      }
    }
  }

  return {
    objects,
    summary: {
      createCount: objects.filter((o) => o.status === 'create').length,
      alterCount: objects.filter((o) => o.status === 'alter').length,
      dropCount: objects.filter((o) => o.status === 'drop').length,
      identicalCount: objects.filter((o) => o.status === 'identical').length,
    },
    durationMs: Date.now() - start,
  };
}
