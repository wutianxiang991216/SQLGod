import { Router } from 'express';
import { connectionManager } from '../drivers/connectionManager';

export const redisRouter = Router();

redisRouter.get('/:connId/:db/keys', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    if (!driver.listRedisKeys) {
      res.status(400).json({ error: 'Connection is not Redis' });
      return;
    }
    const result = await driver.listRedisKeys(
      String(req.params.db),
      String(req.query.pattern || '*'),
      String(req.query.cursor || '0'),
      Number(req.query.count || 200),
      req.query.type ? String(req.query.type) : undefined
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

redisRouter.get('/:connId/:db/key', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    if (!driver.getRedisKeyDetail) {
      res.status(400).json({ error: 'Connection is not Redis' });
      return;
    }
    const key = String(req.query.key || '');
    const detail = await driver.getRedisKeyDetail(String(req.params.db), key);
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

redisRouter.post('/:connId/:db/key', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    if (!driver.setRedisKey) {
      res.status(400).json({ error: 'Connection is not Redis' });
      return;
    }
    await driver.setRedisKey(String(req.params.db), req.body);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

redisRouter.delete('/:connId/:db/key', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    if (!driver.deleteRedisKey) {
      res.status(400).json({ error: 'Connection is not Redis' });
      return;
    }
    await driver.deleteRedisKey(String(req.params.db), String(req.query.key || ''));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

redisRouter.post('/:connId/:db/command', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    if (!driver.runRedisCommand) {
      res.status(400).json({ error: 'Connection is not Redis' });
      return;
    }
    const result = await driver.runRedisCommand(
      String(req.params.db),
      String(req.body?.command || '')
    );
    res.json({ result });
  } catch (err) {
    next(err);
  }
});
