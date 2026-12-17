import { Router } from 'express';
import { getEngineTypes } from '../core/dialect';
import { connectionManager } from '../drivers/connectionManager';

export const objectsRouter = Router();

objectsRouter.get('/:connId/databases', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const databases = await driver.listDatabases();
    res.json({ databases, engine: driver.engine, types: getEngineTypes(driver.engine) });
  } catch (err) {
    next(err);
  }
});

objectsRouter.post('/:connId/databases', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Database name is required' });
      return;
    }
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    await driver.createDatabase(name);
    res.status(201).json({ ok: true, name });
  } catch (err) {
    next(err);
  }
});

objectsRouter.get('/:connId/:db/summary', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const summary = await driver.getDatabaseSummary(String(req.params.db));
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

objectsRouter.get('/:connId/:db/tables/:table/structure', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const schema = req.query.schema ? String(req.query.schema) : undefined;
    const structure = await driver.getTableStructure(
      String(req.params.db),
      String(req.params.table),
      schema
    );
    res.json(structure);
  } catch (err) {
    next(err);
  }
});

objectsRouter.get('/:connId/:db/tables/:table/ddl', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const schema = req.query.schema ? String(req.query.schema) : undefined;
    const structure = await driver.getTableStructure(
      String(req.params.db),
      String(req.params.table),
      schema
    );
    res.json({ ddl: structure.ddl });
  } catch (err) {
    next(err);
  }
});

objectsRouter.delete('/:connId/:db/tables/:table', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const schema = req.query.schema ? String(req.query.schema) : undefined;
    await driver.dropTable(String(req.params.db), String(req.params.table), schema);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

objectsRouter.post('/:connId/:db/tables/:table/truncate', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const schema = req.body?.schema ? String(req.body.schema) : undefined;
    await driver.truncateTable(String(req.params.db), String(req.params.table), schema);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

objectsRouter.post('/:connId/:db/tables/:table/duplicate', async (req, res, next) => {
  try {
    const newTableName = String(req.body?.newTableName || '').trim();
    if (!newTableName) {
      res.status(400).json({ error: 'newTableName is required' });
      return;
    }
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    await driver.duplicateTable(
      String(req.params.db),
      String(req.params.table),
      newTableName,
      req.body?.withData !== false,
      req.body?.schema ? String(req.body.schema) : undefined
    );
    res.json({ ok: true, tableName: newTableName });
  } catch (err) {
    next(err);
  }
});
