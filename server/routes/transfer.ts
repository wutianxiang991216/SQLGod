import { Router } from 'express';
import type {
  ExportFormat,
  FilterCondition,
  ImportExecuteRequest,
  ImportFormat,
  SortRule,
} from '../../shared/types';
import { deploySyncStatements } from '../core/dataSync';
import {
  dumpDatabaseSql,
  exportRows,
  parseImportFile,
  splitSqlStatements,
} from '../core/importExport';
import { connectionManager } from '../drivers/connectionManager';

export const transferRouter = Router();

transferRouter.post('/export', async (req, res, next) => {
  try {
    const {
      connectionId,
      database,
      tableName,
      schema,
      format,
      filters,
      sorts,
      columns,
      includeStructure,
      includeHeader,
    } = req.body as {
      connectionId: string;
      database: string;
      tableName: string;
      schema?: string;
      format: ExportFormat;
      filters?: FilterCondition[];
      sorts?: SortRule[];
      columns?: string[];
      includeStructure?: boolean;
      includeHeader?: boolean;
    };

    const driver = await connectionManager.getOrOpenDriver(connectionId);
    const data = await driver.queryTableData(
      database,
      tableName,
      {
        page: 1,
        pageSize: 10000,
        filters,
        sorts,
        columns,
      },
      schema
    );

    let ddl: string | undefined;
    if (format === 'sql' && includeStructure) {
      const struct = await driver.getTableStructure(database, tableName, schema);
      ddl = struct.ddl;
    }

    const colList =
      columns && columns.length > 0 ? columns : data.columns.map((c) => c.name);
    const out = exportRows(
      format,
      tableName,
      driver.engine,
      database,
      colList,
      data.rows,
      { ddl, includeHeader }
    );

    res.json({
      filename: `${tableName}.${out.extension}`,
      mimeType: out.mimeType,
      contentBase64: out.buffer.toString('base64'),
      rowCount: data.rows.length,
      sizeBytes: out.buffer.byteLength,
    });
  } catch (err) {
    next(err);
  }
});

transferRouter.post('/import/preview', (req, res, next) => {
  try {
    const { format, contentBase64, hasHeader, delimiter } = req.body as {
      format: ImportFormat;
      contentBase64: string;
      hasHeader?: boolean;
      delimiter?: string;
    };
    const parsed = parseImportFile(format, contentBase64, { hasHeader, delimiter });
    res.json(parsed.preview);
  } catch (err) {
    next(err);
  }
});

transferRouter.post('/import/execute', async (req, res, next) => {
  try {
    const body = req.body as ImportExecuteRequest;
    const driver = await connectionManager.getOrOpenDriver(body.connectionId);
    const parsed = parseImportFile(body.format, body.contentBase64, {
      hasHeader: body.hasHeader,
      delimiter: body.delimiter,
    });

    if (body.mode === 'replace') {
      await driver.truncateTable(body.database, body.tableName);
    }

    const mappingEntries = Object.entries(body.columnMapping || {}).filter(
      ([, targetCol]) => Boolean(targetCol)
    );
    const inserts: Record<string, unknown>[] = [];
    for (const rawRow of parsed.allRows) {
      const mapped: Record<string, unknown> = {};
      for (const [srcCol, targetCol] of mappingEntries) {
        let val = rawRow[srcCol];
        if (val === '') val = null;
        mapped[targetCol] = val ?? null;
      }
      if (Object.keys(mapped).length > 0) {
        inserts.push(mapped);
      }
    }

    const batchSize = 200;
    let imported = 0;
    const errors: string[] = [];

    for (let i = 0; i < inserts.length; i += batchSize) {
      const chunk = inserts.slice(i, i + batchSize);
      try {
        const resMut = await driver.mutateTableRows(body.database, body.tableName, {
          inserts: chunk,
          updates: [],
          deletes: [],
          keyColumns: [],
        });
        imported += resMut.inserted;
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }

    res.json({
      totalRows: inserts.length,
      imported,
      failed: inserts.length - imported,
      errors,
    });
  } catch (err) {
    next(err);
  }
});

transferRouter.post('/dump-sql', async (req, res, next) => {
  try {
    const { connectionId, database, tables, includeStructure, includeData } =
      req.body as {
        connectionId: string;
        database: string;
        tables?: string[];
        includeStructure?: boolean;
        includeData?: boolean;
      };
    const driver = await connectionManager.getOrOpenDriver(connectionId);
    const sql = await dumpDatabaseSql(driver, database, {
      tables,
      includeStructure: includeStructure !== false,
      includeData: includeData !== false,
    });
    res.json({
      filename: `${database}_dump.sql`,
      sql,
    });
  } catch (err) {
    next(err);
  }
});

transferRouter.post('/execute-sql', async (req, res, next) => {
  try {
    const { connectionId, database, sql, useTransaction } = req.body as {
      connectionId: string;
      database: string;
      sql: string;
      useTransaction?: boolean;
    };
    const driver = await connectionManager.getOrOpenDriver(connectionId);
    const statements = splitSqlStatements(sql || '');
    const result = await deploySyncStatements(
      driver,
      database,
      statements,
      Boolean(useTransaction),
      false
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});
