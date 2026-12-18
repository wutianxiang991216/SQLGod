import { Router } from 'express';
import type {
  DataDictionaryRequest,
  DataGenRequest,
  DataTransferRequest,
  DatabaseEngine,
  EntityCodeRequest,
  ErModelDocument,
} from '../../shared/types';
import { runAutomationJob, syncAutomationScheduler } from '../core/automationManager';
import { generateEntityCode } from '../core/codeGenerator';
import {
  createBackup,
  deleteBackup,
  listBackups,
  readBackupSql,
  restoreBackup,
} from '../core/backupManager';
import { generateDataDictionary } from '../core/dataDictionary';
import {
  executeDataGeneration,
  inferColumnGenerators,
  previewGeneratedRows,
} from '../core/dataGenerator';
import { executeDataTransfer } from '../core/dataTransfer';
import { forwardEngineerErDdl, reverseEngineerErModel } from '../core/erModeler';
import {
  collectServerMonitorSnapshot,
  killServerProcess,
} from '../core/serverMonitor';
import {
  applyUserChange,
  listDbUsers,
  previewUserSql,
  type UserActionPayload,
} from '../core/userManager';
import { connectionManager } from '../drivers/connectionManager';
import { getConnectionWithSecrets } from '../store/connectionStore';
import {
  deleteAutomationJob,
  deleteChart,
  deleteErModel,
  listAutomationJobs,
  listAutomationLogs,
  listCharts,
  listErModels,
  saveAutomationJob,
  saveChart,
  saveErModel,
} from '../store/premiumStore';

export const premiumRouter = Router();

// 1. ER Model Designer
premiumRouter.get('/er/:connId/:db', async (req, res, next) => {
  try {
    const connId = String(req.params.connId);
    const db = String(req.params.db);
    const driver = await connectionManager.getOrOpenDriver(connId);
    const model = await reverseEngineerErModel(driver, db, connId);
    res.json(model);
  } catch (err) {
    next(err);
  }
});

premiumRouter.post('/er/forward-sql', (req, res, next) => {
  try {
    const { model, targetEngine, targetDatabase } = req.body as {
      model: ErModelDocument;
      targetEngine?: DatabaseEngine;
      targetDatabase?: string;
    };
    res.json(forwardEngineerErDdl(model, targetEngine, targetDatabase || 'main'));
  } catch (err) {
    next(err);
  }
});

premiumRouter.get('/models', (_req, res) => {
  res.json({ models: listErModels() });
});

premiumRouter.post('/models', (req, res) => {
  res.json(saveErModel(req.body));
});

premiumRouter.delete('/models/:id', (req, res) => {
  res.json({ ok: deleteErModel(String(req.params.id)) });
});

// 2. Cross-DB Data Transfer
premiumRouter.post('/transfer/execute', async (req, res, next) => {
  try {
    const body = req.body as DataTransferRequest;
    const [sd, td] = await Promise.all([
      connectionManager.getOrOpenDriver(body.source.connectionId),
      connectionManager.getOrOpenDriver(body.target.connectionId),
    ]);
    const result = await executeDataTransfer(sd, td, body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// 3. Smart Data Generator
premiumRouter.get('/datagen/:connId/:db/:table/infer', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const struct = await driver.getTableStructure(
      String(req.params.db),
      String(req.params.table)
    );
    res.json({ rules: inferColumnGenerators(struct) });
  } catch (err) {
    next(err);
  }
});

premiumRouter.post('/datagen/preview', async (req, res, next) => {
  try {
    const { connectionId, database, rules, rowCount } = req.body as DataGenRequest;
    const driver = await connectionManager.getOrOpenDriver(connectionId);
    const rows = await previewGeneratedRows(driver, database, rules, rowCount || 15);
    res.json({ rows });
  } catch (err) {
    next(err);
  }
});

premiumRouter.post('/datagen/execute', async (req, res, next) => {
  try {
    const body = req.body as DataGenRequest;
    const driver = await connectionManager.getOrOpenDriver(body.connectionId);
    const result = await executeDataGeneration(
      driver,
      body.database,
      body.tableName,
      body.rules,
      body.rowCount,
      Boolean(body.truncateFirst)
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// 4. BI Charts & Dashboards
premiumRouter.get('/charts', (_req, res) => {
  res.json({ charts: listCharts() });
});

premiumRouter.post('/charts', (req, res) => {
  res.json(saveChart(req.body));
});

premiumRouter.delete('/charts/:id', (req, res) => {
  res.json({ ok: deleteChart(String(req.params.id)) });
});

// 5. Server Monitor
premiumRouter.get('/monitor/:connId', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const db = req.query.database ? String(req.query.database) : 'main';
    const snap = await collectServerMonitorSnapshot(driver, db);
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

premiumRouter.post('/monitor/:connId/kill', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const { database, pid } = req.body as { database?: string; pid: string };
    await killServerProcess(driver, database || 'main', pid);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// 6. Backup & Restore
premiumRouter.get('/backups', (req, res) => {
  const connId = req.query.connectionId ? String(req.query.connectionId) : undefined;
  res.json({ backups: listBackups(connId) });
});

premiumRouter.post('/backups/create', async (req, res, next) => {
  try {
    const { connectionId, database, name, tables, comment } = req.body as {
      connectionId: string;
      database: string;
      name?: string;
      tables?: string[];
      comment?: string;
    };
    const meta = getConnectionWithSecrets(connectionId);
    if (!meta) {
      res.status(404).json({ error: '连接不存在' });
      return;
    }
    const driver = await connectionManager.getOrOpenDriver(connectionId);
    const snap = await createBackup(driver, meta, database || 'main', {
      name,
      tables,
      comment,
    });
    res.status(201).json(snap);
  } catch (err) {
    next(err);
  }
});

premiumRouter.get('/backups/:id/sql', (req, res, next) => {
  try {
    res.json(readBackupSql(String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

premiumRouter.post('/backups/:id/restore', async (req, res, next) => {
  try {
    const { targetConnectionId, targetDatabase, useTransaction } = req.body as {
      targetConnectionId?: string;
      targetDatabase?: string;
      useTransaction?: boolean;
    };
    const { snapshot } = readBackupSql(String(req.params.id));
    const connId = targetConnectionId || snapshot.connectionId;
    const db = targetDatabase || snapshot.database;
    const driver = await connectionManager.getOrOpenDriver(connId);
    const result = await restoreBackup(
      driver,
      snapshot.id,
      db,
      Boolean(useTransaction)
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

premiumRouter.delete('/backups/:id', (req, res) => {
  res.json({ ok: deleteBackup(String(req.params.id)) });
});

// 7. Automation Batch Jobs
premiumRouter.get('/automation/jobs', (_req, res) => {
  res.json({ jobs: listAutomationJobs() });
});

premiumRouter.post('/automation/jobs', (req, res) => {
  const saved = saveAutomationJob(req.body);
  syncAutomationScheduler();
  res.json(saved);
});

premiumRouter.delete('/automation/jobs/:id', (req, res) => {
  const ok = deleteAutomationJob(String(req.params.id));
  if (ok) {
    syncAutomationScheduler();
  }
  res.json({ ok });
});

premiumRouter.post('/automation/jobs/:id/run', async (req, res, next) => {
  try {
    const log = await runAutomationJob(String(req.params.id));
    res.json(log);
  } catch (err) {
    next(err);
  }
});

premiumRouter.get('/automation/logs', (_req, res) => {
  res.json({ logs: listAutomationLogs() });
});

// 8. User & Privilege Management
premiumRouter.get('/users/:connId', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    res.json(await listDbUsers(driver));
  } catch (err) {
    next(err);
  }
});

premiumRouter.post('/users/:connId/preview', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const { action, payload } = req.body as {
      action: 'create' | 'grant' | 'drop';
      payload: UserActionPayload;
    };
    const statements = previewUserSql(driver.engine, action, payload);
    res.json({ statements, sql: statements.join('\n') });
  } catch (err) {
    next(err);
  }
});

premiumRouter.post('/users/:connId/apply', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    const { action, payload } = req.body as {
      action: 'create' | 'grant' | 'drop';
      payload: UserActionPayload;
    };
    res.json(await applyUserChange(driver, action, payload));
  } catch (err) {
    next(err);
  }
});

// 9. Data Dictionary Generator
premiumRouter.post('/dictionary/generate', async (req, res, next) => {
  try {
    const body = req.body as DataDictionaryRequest;
    const driver = await connectionManager.getOrOpenDriver(body.connectionId);
    res.json(await generateDataDictionary(driver, body));
  } catch (err) {
    next(err);
  }
});

// 10. Entity Code Generator (TS / Java / Go / Python / Prisma)
premiumRouter.post('/codegen', async (req, res, next) => {
  try {
    const body = req.body as EntityCodeRequest;
    const driver = await connectionManager.getOrOpenDriver(body.connectionId);
    const struct = await driver.getTableStructure(
      body.database || 'main',
      body.tableName,
      body.schema
    );
    res.json(
      generateEntityCode(struct, body.lang || 'typescript', {
        camelCase: body.camelCase,
        packageName: body.packageName,
        includeComments: body.includeComments,
      })
    );
  } catch (err) {
    next(err);
  }
});
