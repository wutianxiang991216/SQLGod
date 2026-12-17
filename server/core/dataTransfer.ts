import type {
  DataTransferLogItem,
  DataTransferRequest,
  DataTransferResponse,
  TableStructure,
} from '../../shared/types';
import type { DatabaseDriver } from '../drivers/types';
import { deploySyncStatements } from './dataSync';
import { quoteIdent, quoteTable } from './dialect';
import { generateCreateTableStatements } from './tableDesigner';

export async function executeDataTransfer(
  sourceDriver: DatabaseDriver,
  targetDriver: DatabaseDriver,
  req: DataTransferRequest
): Promise<DataTransferResponse> {
  const start = Date.now();
  const logs: DataTransferLogItem[] = [];
  const opts = req.options;
  const targetEngine = targetDriver.engine;

  const srcSummary = await sourceDriver.getDatabaseSummary(req.source.database);
  const srcTableMap = new Map(srcSummary.tables.map((t) => [t.name, t]));
  const srcViewMap = new Map(srcSummary.views.map((v) => [v.name, v]));

  let succeededTables = 0;
  let totalRows = 0;

  if (targetEngine === 'sqlite') {
    await targetDriver.executeSql(req.target.database, 'PRAGMA foreign_keys = OFF;').catch(() => {});
  } else if (targetEngine === 'mysql' || targetEngine === 'mariadb') {
    await targetDriver.executeSql(req.target.database, 'SET FOREIGN_KEY_CHECKS = 0;').catch(() => {});
  }

  try {
    for (const tableName of req.tables || []) {
      const tblInfo = srcTableMap.get(tableName);
      if (!tblInfo) {
        logs.push({
          objectName: tableName,
          objectType: 'table',
          status: 'error',
          rowsCopied: 0,
          message: '源表中不存在',
        });
        continue;
      }

      try {
        const srcStruct = await sourceDriver.getTableStructure(
          req.source.database,
          tableName,
          tblInfo.schema
        );

        const ddlStatements: string[] = [];
        if (opts.dropBeforeCreate) {
          ddlStatements.push(
            `DROP TABLE IF EXISTS ${quoteTable(targetEngine, req.target.database, tableName)};`
          );
        }

        if (opts.createTable) {
          const adaptedStruct: TableStructure = {
            ...srcStruct,
            indexes: opts.transferIndexes ? srcStruct.indexes : [],
            foreignKeys: opts.transferForeignKeys ? srcStruct.foreignKeys : [],
          };
          ddlStatements.push(
            ...generateCreateTableStatements(
              targetEngine,
              req.target.database,
              adaptedStruct
            )
          );
        }

        if (ddlStatements.length > 0) {
          const ddlDeploy = await deploySyncStatements(
            targetDriver,
            req.target.database,
            ddlStatements,
            false,
            false
          );
          if (ddlDeploy.failed > 0) {
            const firstErr = ddlDeploy.logs.find((l) => l.status === 'error');
            throw new Error(firstErr?.message || '建表 DDL 执行失败');
          }
        }

        let rowsCopied = 0;
        if (opts.transferData) {
          let page = 1;
          const pageSize = 500;
          while (true) {
            const dataPage = await sourceDriver.queryTableData(
              req.source.database,
              tableName,
              { page, pageSize },
              tblInfo.schema
            );
            if (dataPage.rows.length === 0) break;

            const mutRes = await targetDriver.mutateTableRows(
              req.target.database,
              tableName,
              {
                inserts: dataPage.rows,
                updates: [],
                deletes: [],
                keyColumns: [],
              }
            );
            rowsCopied += mutRes.inserted;
            if (dataPage.rows.length < pageSize) break;
            page++;
          }
        }

        succeededTables++;
        totalRows += rowsCopied;
        logs.push({
          objectName: tableName,
          objectType: 'table',
          status: 'success',
          rowsCopied,
          message: `传输成功 (${rowsCopied} 行)`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logs.push({
          objectName: tableName,
          objectType: 'table',
          status: 'error',
          rowsCopied: 0,
          message: msg,
        });
        if (!opts.continueOnError) break;
      }
    }

    for (const viewName of req.views || []) {
      const viewInfo = srcViewMap.get(viewName);
      if (!viewInfo || !viewInfo.definition) continue;
      try {
        const qView = quoteIdent(targetEngine, viewName);
        const createStmt = viewInfo.definition.trim().toUpperCase().startsWith('CREATE')
          ? `${viewInfo.definition.trim().replace(/;$/, '')};`
          : `CREATE VIEW ${qView} AS ${viewInfo.definition.trim().replace(/;$/, '')};`;
        await deploySyncStatements(
          targetDriver,
          req.target.database,
          [`DROP VIEW IF EXISTS ${qView};`, createStmt],
          false,
          false
        );
        logs.push({
          objectName: viewName,
          objectType: 'view',
          status: 'success',
          rowsCopied: 0,
          message: '视图传输成功',
        });
      } catch (err) {
        logs.push({
          objectName: viewName,
          objectType: 'view',
          status: 'error',
          rowsCopied: 0,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  } finally {
    if (targetEngine === 'sqlite') {
      await targetDriver.executeSql(req.target.database, 'PRAGMA foreign_keys = ON;').catch(() => {});
    } else if (targetEngine === 'mysql' || targetEngine === 'mariadb') {
      await targetDriver.executeSql(req.target.database, 'SET FOREIGN_KEY_CHECKS = 1;').catch(() => {});
    }
  }

  return {
    totalTables: (req.tables || []).length,
    succeededTables,
    totalRows,
    durationMs: Date.now() - start,
    logs,
  };
}
