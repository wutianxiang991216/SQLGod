import { Router } from 'express';
import { analyzeSqlRisk } from '../core/sqlSafety';

let _formatSql: ((sql: string, cfg?: Record<string, unknown>) => string) | null = null;
function getSqlFormatter() {
  if (!_formatSql) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    _formatSql = require('sql-formatter').format;
  }
  return _formatSql!;
}
import { isDmEngine, isMysqlFamily, isOracleFamily, isPostgresFamily } from '../../shared/engines';
import type { DatabaseEngine } from '../../shared/types';
import { connectionManager } from '../drivers/connectionManager';
import {
  appendQueryHistory,
  clearQueryHistory,
  deleteFilterPreset,
  deleteSavedQuery,
  deleteSqlSnippet,
  getConnectionWithSecrets,
  listFilterPresets,
  listQueryHistory,
  listSavedQueries,
  listSqlSnippets,
  saveFilterPreset,
  saveSavedQuery,
  saveSqlSnippet,
} from '../store/connectionStore';

export const queryRouter = Router();

function toSqlFormatterDialect(
  engine?: DatabaseEngine
): 'sql' | 'mysql' | 'mariadb' | 'postgresql' | 'sqlite' | 'tsql' | 'plsql' {
  if (!engine) return 'sql';
  if (engine === 'mariadb') return 'mariadb';
  if (isMysqlFamily(engine)) return 'mysql';
  if (isPostgresFamily(engine)) return 'postgresql';
  if (engine === 'sqlite') return 'sqlite';
  if (engine === 'mssql') return 'tsql';
  if (isOracleFamily(engine) || isDmEngine(engine)) return 'plsql';
  return 'sql';
}

queryRouter.post('/execute', async (req, res, next) => {
  try {
    const { connectionId, database, sql } = req.body as {
      connectionId: string;
      database: string;
      sql: string;
    };
    const connMeta = getConnectionWithSecrets(connectionId);
    if (connMeta?.readOnly && analyzeSqlRisk(sql || '').isWrite) {
      res.status(403).json({
        error:
          '该连接已开启「只读保护模式」，已拦截写入/DDL 操作。如需修改请先解除只读锁。',
      });
      return;
    }
    const driver = await connectionManager.getOrOpenDriver(connectionId);
    const start = Date.now();
    const results = await driver.executeSql(database || 'main', sql || '');
    const totalDurationMs = Date.now() - start;

    const firstError = results.find((r) => r.error)?.error;
    const totalRows = results.reduce((sum, r) => sum + (r.rows?.length || 0), 0);

    appendQueryHistory({
      connectionId,
      connectionName: connMeta?.name || connectionId,
      database: database || 'main',
      sql: (sql || '').slice(0, 4000),
      status: firstError ? 'error' : 'success',
      durationMs: totalDurationMs,
      rowCount: totalRows,
      error: firstError,
    });

    res.json({ results, totalDurationMs });
  } catch (err) {
    next(err);
  }
});

queryRouter.post('/explain', async (req, res, next) => {
  try {
    const { connectionId, database, sql } = req.body as {
      connectionId: string;
      database: string;
      sql: string;
    };
    const driver = await connectionManager.getOrOpenDriver(connectionId);
    const explain = await driver.explainSql(database || 'main', sql || '');
    res.json(explain);
  } catch (err) {
    next(err);
  }
});

queryRouter.post('/format', (req, res) => {
  const { sql, engine } = req.body as { sql: string; engine?: DatabaseEngine };
  try {
    const formatted = getSqlFormatter()(sql || '', {
      language: toSqlFormatterDialect(engine),
      tabWidth: 2,
      keywordCase: 'upper',
    });
    res.json({ formatted });
  } catch {
    res.json({ formatted: sql || '' });
  }
});

queryRouter.get('/saved', (_req, res) => {
  res.json({ queries: listSavedQueries() });
});

queryRouter.post('/saved', (req, res) => {
  const saved = saveSavedQuery(req.body);
  res.json(saved);
});

queryRouter.delete('/saved/:id', (req, res) => {
  const ok = deleteSavedQuery(String(req.params.id));
  res.json({ ok });
});

queryRouter.get('/history', (_req, res) => {
  res.json({ history: listQueryHistory() });
});

queryRouter.delete('/history', (_req, res) => {
  clearQueryHistory();
  res.json({ ok: true });
});

queryRouter.get('/filter-presets', (_req, res) => {
  res.json({ presets: listFilterPresets() });
});

queryRouter.post('/filter-presets', (req, res) => {
  const preset = saveFilterPreset(req.body);
  res.json(preset);
});

queryRouter.delete('/filter-presets/:id', (req, res) => {
  const ok = deleteFilterPreset(String(req.params.id));
  res.json({ ok });
});

queryRouter.get('/snippets', (_req, res) => {
  res.json({ snippets: listSqlSnippets() });
});

queryRouter.post('/snippets', (req, res) => {
  const snippet = saveSqlSnippet(req.body);
  res.status(201).json(snippet);
});

queryRouter.delete('/snippets/:id', (req, res) => {
  const ok = deleteSqlSnippet(String(req.params.id));
  res.json({ ok });
});
