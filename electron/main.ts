import { app, BrowserWindow, dialog, ipcMain, screen } from 'electron';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { connectionManager } from '../server/drivers/connectionManager';
import { stopAutomationScheduler } from '../server/core/automationManager';
import { startServer } from '../server/index';

let mainWindow: BrowserWindow | null = null;
let backendServer: http.Server | null = null;

async function createMainWindow() {
  const isDev = process.env.VITE_DEV_SERVER_URL !== undefined || process.argv.includes('--dev');
  const baseAppPath = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..', '..');
  let targetUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';

  if (!isDev) {
    const distDir = path.join(baseAppPath, 'dist');
    const started = await startServer(0, distDir);
    backendServer = started.server;
    targetUrl = `http://127.0.0.1:${started.port}`;
  }

  const { width: waW, height: waH } = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: Math.min(1440, Math.max(960, waW - 40)),
    height: Math.min(900, Math.max(620, waH - 40)),
    minWidth: 820,
    minHeight: 560,
    title: 'SQLGod',
    icon: path.join(baseAppPath, 'build', 'icon.png'),
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#1e2228',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  await mainWindow.loadURL(targetUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('window:minimize', () => {
  mainWindow?.minimize();
});

ipcMain.handle('window:maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
  return mainWindow.isMaximized();
});

ipcMain.handle('window:close', () => {
  mainWindow?.close();
});

ipcMain.handle('window:isMaximized', () => {
  return mainWindow?.isMaximized() ?? false;
});

ipcMain.handle(
  'dialog:openFile',
  async (
    _event,
    opts?: { title?: string; filters?: { name: string; extensions: string[] }[] }
  ) => {
    const res = await dialog.showOpenDialog({
      title: opts?.title || '选择文件',
      properties: ['openFile'],
      filters: opts?.filters,
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    return {
      filePath,
      name: path.basename(filePath),
      contentBase64: fs.readFileSync(filePath).toString('base64'),
    };
  }
);

ipcMain.handle(
  'dialog:saveFile',
  async (
    _event,
    opts?: {
      title?: string;
      defaultPath?: string;
      filters?: { name: string; extensions: string[] }[];
      contentBase64?: string;
    }
  ) => {
    const res = await dialog.showSaveDialog({
      title: opts?.title || '保存文件',
      defaultPath: opts?.defaultPath,
      filters: opts?.filters,
    });
    if (res.canceled || !res.filePath) return null;
    if (opts?.contentBase64) {
      fs.writeFileSync(res.filePath, Buffer.from(opts.contentBase64, 'base64'));
    }
    return { filePath: res.filePath };
  }
);

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=384');
app.commandLine.appendSwitch('disk-cache-size', '16777216');
app.commandLine.appendSwitch(
  'disable-features',
  'MediaRouter,OptimizationHints,Translate,BackForwardCache'
);

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(createMainWindow);
}

app.on('window-all-closed', async () => {
  stopAutomationScheduler();
  await connectionManager.closeAll();
  if (backendServer) {
    backendServer.close();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
