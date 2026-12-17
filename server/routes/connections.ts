import { Router } from 'express';
import { normalizeConnectionColor } from '../../shared/connectionColors';
import { connectionManager } from '../drivers/connectionManager';
import {
  createConnection,
  createConnectionFolder,
  deleteConnection,
  deleteConnectionFolder,
  duplicateConnection,
  listConnectionFolders,
  listConnectionsForClient,
  moveConnectionToFolder,
  renameConnectionFolder,
  resolveRuntimeConnection,
  updateConnection,
} from '../store/connectionStore';

export const connectionsRouter = Router();

connectionsRouter.get('/', (_req, res) => {
  res.json({
    connections: listConnectionsForClient(),
    folders: listConnectionFolders(),
    openIds: connectionManager.getOpenConnectionIds(),
  });
});

// Folder management routes MUST stay before /:id routes
connectionsRouter.get('/folders', (_req, res) => {
  res.json({ folders: listConnectionFolders() });
});

connectionsRouter.post('/folders', (req, res) => {
  const { path: folderPath } = req.body as { path: string };
  res.status(201).json({ folders: createConnectionFolder(folderPath || '') });
});

connectionsRouter.put('/folders/rename', (req, res) => {
  const { oldPath, newPath } = req.body as { oldPath: string; newPath: string };
  res.json(renameConnectionFolder(oldPath || '', newPath || ''));
});

connectionsRouter.delete('/folders', (req, res) => {
  const { path: folderPath } = req.body as { path: string };
  res.json(deleteConnectionFolder(folderPath || ''));
});

connectionsRouter.post('/', (req, res, next) => {
  try {
    const created = createConnection(req.body);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

connectionsRouter.put('/:id', async (req, res, next) => {
  try {
    const id = String(req.params.id);
    await connectionManager.invalidateConnection(id);
    const body = { ...(req.body || {}) } as Record<string, unknown>;
    if (body.colorLabel !== undefined && body.colorLabel !== null) {
      if (typeof body.colorLabel === 'string') {
        body.colorLabel = body.colorLabel.trim().slice(0, 12);
      } else {
        delete body.colorLabel;
      }
    }
    const updated = updateConnection(id, body);
    if (!updated) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

connectionsRouter.delete('/:id', async (req, res, next) => {
  try {
    const id = String(req.params.id);
    await connectionManager.closeConnection(id);
    const ok = deleteConnection(id);
    if (!ok) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

connectionsRouter.post('/test', async (req, res, next) => {
  try {
    const resolved = resolveRuntimeConnection(req.body || {});
    const result = await connectionManager.testConnection(resolved);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

connectionsRouter.post('/:id/open', async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const ping = await connectionManager.openConnection(id);
    res.json({ ok: true, ...ping });
  } catch (err) {
    next(err);
  }
});

connectionsRouter.post('/:id/close', async (req, res, next) => {
  try {
    const id = String(req.params.id);
    await connectionManager.closeConnection(id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

connectionsRouter.post('/:id/duplicate', (req, res, next) => {
  try {
    const copy = duplicateConnection(String(req.params.id));
    if (!copy) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    res.status(201).json(copy);
  } catch (err) {
    next(err);
  }
});

connectionsRouter.patch('/:id/folder', (req, res, next) => {
  try {
    const { group } = req.body as { group?: string };
    const updated = moveConnectionToFolder(String(req.params.id), group);
    if (!updated) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    res.json({ connection: updated, folders: listConnectionFolders() });
  } catch (err) {
    next(err);
  }
});

connectionsRouter.patch('/:id/readonly', (req, res, next) => {
  try {
    const { readOnly } = req.body as { readOnly: boolean };
    const updated = updateConnection(String(req.params.id), {
      readOnly: Boolean(readOnly),
    });
    if (!updated) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

connectionsRouter.patch('/:id/color', (req, res, next) => {
  try {
    const hasColor = req.body?.color !== undefined;
    const hasColorLabel = req.body?.colorLabel !== undefined;
    if (!hasColor && !hasColorLabel) {
      res.status(400).json({ error: 'Missing color or colorLabel' });
      return;
    }
    const patch: Record<string, unknown> = {};
    if (hasColor) {
      const normalized = normalizeConnectionColor(
        typeof req.body?.color === 'string' ? req.body.color : undefined
      );
      if (normalized === null) {
        res.status(400).json({ error: 'Invalid connection color' });
        return;
      }
      patch.color = normalized;
    }
    if (hasColorLabel) {
      if (req.body.colorLabel === null) {
        patch.colorLabel = null;
      } else if (typeof req.body.colorLabel === 'string') {
        patch.colorLabel = req.body.colorLabel.trim().slice(0, 12);
      } else {
        res.status(400).json({ error: 'Invalid colorLabel' });
        return;
      }
    }
    const updated = updateConnection(String(req.params.id), patch);
    if (!updated) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});
