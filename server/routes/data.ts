import { Router } from 'express';
import type {
  RowMutationBatch,
  TableDataQueryRequest,
  TableStructure,
} from '../../shared/types';
import { deploySyncStatements } from '../core/dataSync';
import {
  generateAlterTableStatements,
  generateCreateTableStatements,
} from '../core/tableDesigner';
import { connectionManager } from '../drivers/connectionManager';
import { getConnectionWithSecrets } from '../store/connectionStore';

export const dataRouter = Router();

dataRouter.post('/:connId/:db/:table/query', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const body = (req.body || {}) as TableDataQueryRequest & { schema?: string };
    const result = await driver.queryTableData(
      String(req.params.db),
      String(req.params.table),
      {
        page: body.page || 1,
        pageSize: body.pageSize || 100,
        filters: body.filters || [],
        sorts: body.sorts || [],
        columns: body.columns,
      },
      body.schema
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

dataRouter.post('/:connId/:db/:table/mutate', async (req, res, next) => {
  try {
    const connId = String(req.params.connId);
    const connMeta = getConnectionWithSecrets(connId);
    if (connMeta?.readOnly) {
      res.status(403).json({
        error: '该连接已开启「只读保护模式」，禁止提交数据变更或修改表结构。',
      });
      return;
    }
    const driver = await connectionManager.getOrOpenDriver(connId);
    const body = (req.body || {}) as RowMutationBatch & { schema?: string };
    const result = await driver.mutateTableRows(
      String(req.params.db),
      String(req.params.table),
      {
        inserts: body.inserts || [],
        updates: body.updates || [],
        deletes: body.deletes || [],
        keyColumns: body.keyColumns || [],
      },
      body.schema
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

dataRouter.post('/:connId/:db/design/preview', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const { original, draft, isNew } = req.body as {
      original?: TableStructure;
      draft: TableStructure;
      isNew?: boolean;
    };
    const database = String(req.params.db);
    const statements =
      isNew || !original
        ? generateCreateTableStatements(driver.engine, database, draft)
        : generateAlterTableStatements(driver.engine, database, original, draft);
    res.json({ statements, sql: statements.join('\n') });
  } catch (err) {
    next(err);
  }
});

dataRouter.post('/:connId/:db/design/apply', async (req, res, next) => {
  try {
    const connId = String(req.params.connId);
    const connMeta = getConnectionWithSecrets(connId);
    if (connMeta?.readOnly) {
      res.status(403).json({
        error: '该连接已开启「只读保护模式」，禁止提交数据变更或修改表结构。',
      });
      return;
    }
    const driver = await connectionManager.getOrOpenDriver(connId);
    const { original, draft, isNew } = req.body as {
      original?: TableStructure;
      draft: TableStructure;
      isNew?: boolean;
    };
    const database = String(req.params.db);
    const statements =
      isNew || !original
        ? generateCreateTableStatements(driver.engine, database, draft)
        : generateAlterTableStatements(driver.engine, database, original, draft);

    if (statements.length === 0) {
      res.json({ total: 0, succeeded: 0, failed: 0, statements: [], logs: [] });
      return;
    }

    const hasInternalTx = statements.some((s) =>
      /^BEGIN\s+TRANSACTION/i.test(s.trim())
    );
    const deploy = await deploySyncStatements(
      driver,
      database,
      statements,
      !hasInternalTx,
      false
    );
    if (deploy.failed > 0) {
      const firstErr = deploy.logs.find((l) => l.status === 'error');
      res.status(400).json({
        error: firstErr?.message || 'Failed to apply table design changes',
        ...deploy,
        statements,
      });
      return;
    }
    res.json({ ...deploy, statements });
  } catch (err) {
    next(err);
  }
});
