import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { startAutomationScheduler, stopAutomationScheduler } from './core/automationManager';
import { ensureDemoDatabasesSeeded } from './core/demoSeeder';
import { connectionManager } from './drivers/connectionManager';
import { cloudSyncRouter } from './routes/cloudSync';
import { connectionsRouter } from './routes/connections';
import { dataRouter } from './routes/data';
import { elasticsearchRouter } from './routes/elasticsearch';
import { objectsRouter } from './routes/objects';
import { premiumRouter } from './routes/premium';
import { queryRouter } from './routes/query';
import { redisRouter } from './routes/redis';
import { syncRouter } from './routes/sync';
import { systemRouter } from './routes/system';
import { transferRouter } from './routes/transfer';
import { ensureDefaultAutomationSeeded, ensureDefaultChartsSeeded } from './store/premiumStore';

export function createApp(staticDistDir?: string) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'sqlgod', timestamp: Date.now() });
  });

  app.use('/api/connections', connectionsRouter);
  app.use('/api/objects', objectsRouter);
  app.use('/api/data', dataRouter);
  app.use('/api/query', queryRouter);
  app.use('/api/sync', syncRouter);
  app.use('/api/transfer', transferRouter);
  app.use('/api/redis', redisRouter);
  app.use('/api/es', elasticsearchRouter);
  app.use('/api/premium', premiumRouter);
  app.use('/api/system', systemRouter);
  app.use('/api/cloud-sync', cloudSyncRouter);

  if (staticDistDir && fs.existsSync(staticDistDir)) {
    app.use(express.static(staticDistDir));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      const indexFile = path.join(staticDistDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        next();
      }
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message });
  });

  return app;
}

export async function startServer(
  port = Number(process.env.PORT || 17380),
  staticDistDir?: string
): Promise<{ app: ReturnType<typeof createApp>; server: http.Server; port: number }> {
  await ensureDemoDatabasesSeeded();
  ensureDefaultChartsSeeded();
  ensureDefaultAutomationSeeded();
  startAutomationScheduler();
  const app = createApp(staticDistDir);

  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({ app, server, port: boundPort });
    });
    server.on('error', reject);
  });
}

if (require.main === module) {
  const distCandidate = path.resolve(__dirname, '..', '..', 'dist');
  const staticDir = fs.existsSync(distCandidate) ? distCandidate : undefined;
  startServer(Number(process.env.PORT || 17380), staticDir)
    .then(({ port }) => {
      console.log(`SQLGod API listening on http://127.0.0.1:${port}`);
    })
    .catch((err) => {
      console.error('Failed to start SQLGod API:', err);
      process.exit(1);
    });

  const shutdown = async () => {
    stopAutomationScheduler();
    await connectionManager.closeAll();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
