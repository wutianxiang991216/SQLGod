import { app, ipcMain, type BrowserWindow } from 'electron';
import { autoUpdater, CancellationToken } from 'electron-updater';
import fs from 'fs';
import path from 'path';
import {
  compareVersions,
  formatNativeUpdaterError,
  getNativeUpdaterCapability,
  type NativeUpdateStatus,
  type UpdaterCapability,
} from '../shared/update';

export interface RegisterAutoUpdaterOptions {
  getMainWindow: () => BrowserWindow | null;
  onBeforeInstall: () => Promise<void>;
}

/**
 * Register electron-updater handlers and progress forwarding for supported installers
 * (Windows NSIS & Linux AppImage), cleanly leaving unsupported targets on Plan A.
 */
export function registerAutoUpdater(opts: RegisterAutoUpdaterOptions): void {
  const appUpdateYmlPath = process.resourcesPath
    ? path.join(process.resourcesPath, 'app-update.yml')
    : '';

  const capability: UpdaterCapability = getNativeUpdaterCapability({
    isElectron: true,
    isPackaged: app.isPackaged,
    platform: process.platform,
    isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
    isAppImage: Boolean(process.env.APPIMAGE),
    hasAppUpdateYml: Boolean(appUpdateYmlPath && fs.existsSync(appUpdateYmlPath)),
  });

  let currentStatus: NativeUpdateStatus = { phase: 'idle' };
  let activeToken: CancellationToken | null = null;
  let lastProgressSentAt = 0;
  let pendingVersion: string | undefined;
  let installing = false;

  const setStatus = (next: NativeUpdateStatus) => {
    currentStatus = next;
    const win = opts.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('updater:status', next);
    }
  };

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = null;

  if (capability.supported) {
    autoUpdater.on('update-available', (info) => {
      pendingVersion = info.version;
    });

    autoUpdater.on('download-progress', (progress) => {
      const now = Date.now();
      if (progress.percent < 100 && now - lastProgressSentAt < 150) {
        return;
      }
      lastProgressSentAt = now;
      setStatus({
        phase: 'downloading',
        version: pendingVersion,
        percent: progress.percent,
        transferred: progress.transferred,
        total: progress.total,
        bytesPerSecond: progress.bytesPerSecond,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      activeToken = null;
      setStatus({
        phase: 'downloaded',
        version: info.version || pendingVersion,
        percent: 100,
      });
    });

    autoUpdater.on('error', (err) => {
      if (activeToken?.cancelled) return;
      activeToken = null;
      setStatus({
        phase: 'error',
        version: pendingVersion,
        message: formatNativeUpdaterError(err),
      });
    });
  }

  ipcMain.handle('updater:getCapability', () => capability);
  ipcMain.handle('updater:getStatus', () => currentStatus);

  ipcMain.handle('updater:download', async () => {
    if (!capability.supported) {
      return { ok: false, status: currentStatus };
    }
    if (
      currentStatus.phase === 'checking' ||
      currentStatus.phase === 'downloading' ||
      currentStatus.phase === 'downloaded'
    ) {
      return { ok: true, status: currentStatus };
    }

    const token = new CancellationToken();
    activeToken = token;
    lastProgressSentAt = 0;
    setStatus({ phase: 'checking' });

    try {
      const checkRes = await autoUpdater.checkForUpdates();
      if (token.cancelled) {
        setStatus({ phase: 'idle' });
        return { ok: false, status: currentStatus };
      }

      const latestVer = checkRes?.updateInfo?.version;
      if (!latestVer || compareVersions(latestVer, app.getVersion()) <= 0) {
        activeToken = null;
        setStatus({
          phase: 'error',
          message: '未找到可用的自动更新清单（latest.yml），请稍后重试或改用浏览器下载。',
        });
        return { ok: false, status: currentStatus };
      }

      pendingVersion = latestVer;
      setStatus({
        phase: 'downloading',
        version: latestVer,
        percent: 0,
        transferred: 0,
        total: 0,
        bytesPerSecond: 0,
      });

      await autoUpdater.downloadUpdate(token);
      return { ok: true, status: currentStatus };
    } catch (err) {
      if (token.cancelled) {
        activeToken = null;
        setStatus({ phase: 'idle' });
        return { ok: false, status: currentStatus };
      }
      activeToken = null;
      setStatus({
        phase: 'error',
        version: pendingVersion,
        message: formatNativeUpdaterError(err),
      });
      return { ok: false, status: currentStatus };
    }
  });

  ipcMain.handle('updater:cancel', () => {
    if (activeToken) {
      activeToken.cancel();
      activeToken = null;
    }
    if (currentStatus.phase === 'checking' || currentStatus.phase === 'downloading') {
      setStatus({ phase: 'idle' });
    }
    return { ok: true };
  });

  ipcMain.handle('updater:install', async () => {
    if (!capability.supported || currentStatus.phase !== 'downloaded' || installing) {
      return { ok: false };
    }
    installing = true;
    try {
      await opts.onBeforeInstall();
      autoUpdater.quitAndInstall(true, true);
      return { ok: true };
    } catch (err) {
      installing = false;
      setStatus({
        phase: 'error',
        version: pendingVersion,
        message: formatNativeUpdaterError(err),
      });
      return { ok: false };
    }
  });
}
