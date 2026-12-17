import { Router } from 'express';
import { connectionManager } from '../drivers/connectionManager';
import { getConnectionWithSecrets } from '../store/connectionStore';

export const elasticsearchRouter = Router();

export function isEsRequestMutating(method: string, reqPath: string): boolean {
  const m = (method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD') return false;
  if (m === 'POST') {
    const cleanPath = reqPath.split('?')[0].replace(/\/+$/, '').toLowerCase();
    const readOnlySuffixes = [
      '/_search',
      '/_count',
      '/_msearch',
      '/_sql',
      '/_plugins/_sql',
      '/_validate/query',
      '/_explain',
      '/_analyze',
    ];
    return !readOnlySuffixes.some(
      (suffix) => cleanPath === suffix || cleanPath.endsWith(suffix)
    );
  }
  return true;
}

elasticsearchRouter.get('/:connId/overview', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    if (!driver.getEsClusterOverview) {
      res.status(400).json({ error: 'Connection is not Elasticsearch' });
      return;
    }
    res.json(await driver.getEsClusterOverview());
  } catch (err) {
    next(err);
  }
});

elasticsearchRouter.get('/:connId/index/:indexName', async (req, res, next) => {
  try {
    const driver = await connectionManager.getOrOpenDriver(String(req.params.connId));
    if (!driver.getEsIndexDetail) {
      res.status(400).json({ error: 'Connection is not Elasticsearch' });
      return;
    }
    res.json(await driver.getEsIndexDetail(String(req.params.indexName)));
  } catch (err) {
    next(err);
  }
});

elasticsearchRouter.post('/:connId/index', async (req, res, next) => {
  try {
    const connId = String(req.params.connId);
    const connMeta = getConnectionWithSecrets(connId);
    if (connMeta?.readOnly) {
      res.status(403).json({ error: '该连接已开启「只读保护模式」，禁止创建索引。' });
      return;
    }
    const driver = await connectionManager.getOrOpenDriver(connId);
    if (!driver.createEsIndex) {
      res.status(400).json({ error: 'Connection is not Elasticsearch' });
      return;
    }
    const { name, body } = (req.body || {}) as {
      name?: string;
      body?: Record<string, unknown>;
    };
    await driver.createEsIndex(String(name || ''), body);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

elasticsearchRouter.delete('/:connId/index/:indexName', async (req, res, next) => {
  try {
    const connId = String(req.params.connId);
    const connMeta = getConnectionWithSecrets(connId);
    if (connMeta?.readOnly) {
      res.status(403).json({ error: '该连接已开启「只读保护模式」，禁止删除索引。' });
      return;
    }
    const driver = await connectionManager.getOrOpenDriver(connId);
    if (driver.engine !== 'elasticsearch') {
      res.status(400).json({ error: 'Connection is not Elasticsearch' });
      return;
    }
    await driver.dropTable('indices', String(req.params.indexName));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

elasticsearchRouter.post('/:connId/request', async (req, res, next) => {
  try {
    const connId = String(req.params.connId);
    const { method = 'GET', path: reqPath = '/', body } = (req.body || {}) as {
      method?: string;
      path?: string;
      body?: unknown;
    };
    const connMeta = getConnectionWithSecrets(connId);
    if (connMeta?.readOnly && isEsRequestMutating(method, reqPath)) {
      res.status(403).json({ error: '该连接已开启「只读保护模式」，禁止执行写入类 REST 请求。' });
      return;
    }
    const driver = await connectionManager.getOrOpenDriver(connId);
    if (!driver.runEsRequest) {
      res.status(400).json({ error: 'Connection is not Elasticsearch' });
      return;
    }
    const result = await driver.runEsRequest(method, reqPath, body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
