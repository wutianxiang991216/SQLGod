import { Router } from 'express';
import {
  checkForUpdates,
  getAppVersionInfo,
  getReleasesPageUrl,
} from '../core/updateChecker';
import {
  readUserPreferences,
  saveUserPreferencesPatch,
} from '../store/preferencesStore';

export const systemRouter = Router();

systemRouter.get('/info', (_req, res) => {
  res.json(getAppVersionInfo());
});

systemRouter.get('/preferences', (_req, res) => {
  res.json({ preferences: readUserPreferences() });
});

systemRouter.put('/preferences', (req, res) => {
  res.json({ preferences: saveUserPreferencesPatch(req.body) });
});

systemRouter.get('/update-check', async (req, res) => {
  const force = req.query.force === '1' || req.query.force === 'true';
  try {
    const result = await checkForUpdates({ force });
    res.json(result);
  } catch (err) {
    const info = getAppVersionInfo();
    res.status(502).json({
      error: err instanceof Error ? err.message : String(err),
      currentVersion: info.version,
      releaseUrl: getReleasesPageUrl(),
    });
  }
});
