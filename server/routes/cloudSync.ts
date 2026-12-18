import { Router } from 'express';
import type { CloudSyncConfig, CloudSyncDirection } from '../../shared/cloudSync';
import {
  getCloudSyncStatus,
  restoreCloudSyncBackup,
  runCloudSync,
  testCloudSync,
} from '../core/cloudSyncManager';
import {
  listPreSyncBackups,
  resetCloudSyncConfig,
  saveCloudSyncConfig,
} from '../store/cloudSyncStore';

export const cloudSyncRouter = Router();

cloudSyncRouter.get('/status', (_req, res) => {
  res.json(getCloudSyncStatus());
});

cloudSyncRouter.put('/config', (req, res) => {
  try {
    const patch = (req.body || {}) as Partial<CloudSyncConfig>;
    saveCloudSyncConfig(patch);
    res.json(getCloudSyncStatus());
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

cloudSyncRouter.delete('/config', (_req, res) => {
  resetCloudSyncConfig();
  res.json(getCloudSyncStatus());
});

cloudSyncRouter.post('/test', async (req, res) => {
  const draft = (req.body || undefined) as Partial<CloudSyncConfig> | undefined;
  const result = await testCloudSync(draft);
  res.json(result);
});

cloudSyncRouter.post('/run', async (req, res) => {
  const rawDirection = req.body?.direction;
  const direction: CloudSyncDirection =
    rawDirection === 'push' || rawDirection === 'pull' ? rawDirection : 'sync';
  try {
    const { result, state } = await runCloudSync(direction);
    res.json({
      result,
      state,
      backupCount: listPreSyncBackups().length,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

cloudSyncRouter.get('/backups', (_req, res) => {
  res.json({ backups: listPreSyncBackups() });
});

cloudSyncRouter.post('/backups/restore', async (req, res) => {
  const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
  if (!fileName) {
    return res.status(400).json({ error: '缺少要恢复的备份文件名' });
  }
  try {
    const result = await restoreCloudSyncBackup(fileName);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});
