import { Router } from 'express';
import type { DataSyncRequest, StructureSyncRequest } from '../../shared/types';
import { compareData, deploySyncStatements } from '../core/dataSync';
import { compareStructure } from '../core/structureSync';
import { connectionManager } from '../drivers/connectionManager';

export const syncRouter = Router();

syncRouter.post('/data/compare', async (req, res, next) => {
  try {
    const body = req.body as DataSyncRequest;
    const [sourceDriver, targetDriver] = await Promise.all([
      connectionManager.getOrOpenDriver(body.source.connectionId),
      connectionManager.getOrOpenDriver(body.target.connectionId),
    ]);
    const result = await compareData(sourceDriver, targetDriver, body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

syncRouter.post('/data/deploy', async (req, res, next) => {
  try {
    const { targetConnectionId, targetDatabase, statements, useTransaction } =
      req.body as {
        targetConnectionId: string;
        targetDatabase: string;
        statements: string[];
        useTransaction?: boolean;
      };
    const driver = await connectionManager.getOrOpenDriver(targetConnectionId);
    const result = await deploySyncStatements(
      driver,
      targetDatabase,
      statements || [],
      useTransaction !== false,
      true
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

syncRouter.post('/structure/compare', async (req, res, next) => {
  try {
    const body = req.body as StructureSyncRequest;
    const [sourceDriver, targetDriver] = await Promise.all([
      connectionManager.getOrOpenDriver(body.source.connectionId),
      connectionManager.getOrOpenDriver(body.target.connectionId),
    ]);
    const result = await compareStructure(sourceDriver, targetDriver, body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

syncRouter.post('/structure/deploy', async (req, res, next) => {
  try {
    const { targetConnectionId, targetDatabase, statements, useTransaction } =
      req.body as {
        targetConnectionId: string;
        targetDatabase: string;
        statements: string[];
        useTransaction?: boolean;
      };
    const driver = await connectionManager.getOrOpenDriver(targetConnectionId);
    const result = await deploySyncStatements(
      driver,
      targetDatabase,
      statements || [],
      useTransaction === true,
      false
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});
