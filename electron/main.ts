import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
  type BrowserWindowConstructorOptions,
} from 'electron';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { isSafeHttpsUrl } from '../shared/update';
import { connectionManager } from '../server/drivers/connectionManager';
import { stopAutomationScheduler } from '../server/core/automationManager';
import { startServer } from '../server/index';
import { registerAutoUpdater } from './updater';
import {
  attachWindowStateTracker,
  getSavedWindowBackgroundColor,
  loadWindowState,
  WINDOW_MIN_HEIGHT,
  WINDOW_MIN_WIDTH,
} from './windowState';

const isMac = process.platform === 'darwin';
const isLinux = process.platform === 'linux';
const PREFERRED_ELECTRON_PORT = 17381;
const MAX_OPEN_FILE_CONTENT_BYTES = 64 * 1024 * 1024;
app.setName('SQLGod');

let mainWindow: BrowserWindow | null = null;
let backendServer: http.Server | null = null;
let backendPort: number | null = null;
let creatingWindow: Promise<void> | null = null;
let isQuitting = false;
let cleanupPromise: Promise<void> | null = null;

function cleanupResources(): Promise<void> {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    try {
      stopAutomationScheduler();
    } catch {
      // ignore scheduler stop errors on exit
    }
    try {
      await connectionManager.closeAll();
    } catch {
      // ignore connection close errors on exit
    }
    const srv = backendServer;
    backendServer = null;
    backendPort = null;
    if (srv) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1500);
        srv.close(() => {
          clearTimeout(timer);
          resolve();
        });
        if (typeof srv.closeAllConnections === 'function') {
          srv.closeAllConnections();
        }
      });
    }
  })();
  return cleanupPromise;
}

function installMacApplicationMenu(): void {
  if (!isMac) return;
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'SQLGod',
      submenu: [
        { role: 'about', label: '关于 SQLGod' },
        {
          label: '检查更新...',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              if (mainWindow.isMinimized()) mainWindow.restore();
              mainWindow.focus();
              mainWindow.webContents.send('app:check-for-updates');
            } else {
              void createMainWindow();
            }
          },
        },
        { type: 'separator' },
        { role: 'services', label: '服务' },
        { type: 'separator' },
        { role: 'hide', label: '隐藏 SQLGod' },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: '退出 SQLGod' },
      ],
    },
    { role: 'editMenu', label: '编辑' },
    {
      label: '视图',
      submenu: [
        // Intentionally omit reload/forceReload/zoom so Cmd+R runs SQL and zoom stays managed by the app
        { role: 'toggleDevTools', label: '切换开发者工具' },
        { role: 'togglefullscreen', label: '进入/退出全屏' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        { type: 'separator' },
        { role: 'front', label: '前置全部窗口' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function startEmbeddedServer(distDir: string) {
  try {
    return await startServer(PREFERRED_ELECTRON_PORT, distDir);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'EADDRINUSE' || code === 'EACCES') {
      return startServer(0, distDir);
    }
    throw err;
  }
}

async function createMainWindow(): Promise<void> {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    return;
  }
  if (creatingWindow) return creatingWindow;

  creatingWindow = (async () => {
    const isDev = process.env.VITE_DEV_SERVER_URL !== undefined || process.argv.includes('--dev');
    const baseAppPath = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..', '..');
    let targetUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';

    if (!isDev) {
      if (!backendServer || backendPort === null) {
        const distDir = path.join(baseAppPath, 'dist');
        const started = await startEmbeddedServer(distDir);
        backendServer = started.server;
        backendPort = started.port;
      }
      targetUrl = `http://127.0.0.1:${backendPort}`;
    }

    const initialState = loadWindowState();
    const backgroundColor = getSavedWindowBackgroundColor();
    const windowOptions: BrowserWindowConstructorOptions = {
      width: initialState.width,
      height: initialState.height,
      ...(initialState.x !== undefined && initialState.y !== undefined
        ? { x: initialState.x, y: initialState.y }
        : {}),
      minWidth: WINDOW_MIN_WIDTH,
      minHeight: WINDOW_MIN_HEIGHT,
      show: false,
      title: 'SQLGod',
      icon: path.join(baseAppPath, 'build', 'icon.png'),
      backgroundColor,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: true,
      },
      ...(isMac
        ? {
            titleBarStyle: 'hiddenInset',
            trafficLightPosition: { x: 12, y: 10 },
          }
        : {
            frame: false,
            titleBarStyle: 'hidden',
          }),
    };

    mainWindow = new BrowserWindow(windowOptions);
    const tracker = attachWindowStateTracker(mainWindow, initialState);

    let revealed = false;
    let revealFallbackTimer: NodeJS.Timeout | null = null;
    const revealWindow = () => {
      if (revealed) return;
      revealed = true;
      if (revealFallbackTimer) {
        clearTimeout(revealFallbackTimer);
        revealFallbackTimer = null;
      }
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (initialState.isMaximized && !mainWindow.isMaximized()) {
        mainWindow.maximize();
      }
      tracker.markRevealed();
      if (!mainWindow.isVisible()) {
        mainWindow.show();
      }
    };

    mainWindow.once('ready-to-show', revealWindow);
    revealFallbackTimer = setTimeout(revealWindow, 3500);
    revealFallbackTimer.unref?.();

    mainWindow.on('closed', () => {
      if (revealFallbackTimer) {
        clearTimeout(revealFallbackTimer);
        revealFallbackTimer = null;
      }
      tracker.dispose();
      mainWindow = null;
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isSafeHttpsUrl(url)) {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    });
    await mainWindow.loadURL(targetUrl);
  })().finally(() => {
    creatingWindow = null;
  });

  return creatingWindow;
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

ipcMain.handle('shell:openExternal', async (_event, rawUrl: unknown) => {
  if (isSafeHttpsUrl(rawUrl)) {
    await shell.openExternal(rawUrl);
    return true;
  }
  return false;
});

ipcMain.handle(
  'dialog:openFile',
  async (
    _event,
    opts?: {
      title?: string;
      filters?: { name: string; extensions: string[] }[];
      defaultPath?: string;
      includeContent?: boolean;
    }
  ) => {
    const res = await dialog.showOpenDialog({
      title: opts?.title || '选择文件',
      defaultPath: opts?.defaultPath || undefined,
      properties: ['openFile'],
      filters: opts?.filters,
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    const name = path.basename(filePath);
    if (opts?.includeContent === false) {
      return {
        filePath,
        name,
        contentBase64: '',
      };
    }
    const stat = fs.statSync(filePath);
    if (stat.size > MAX_OPEN_FILE_CONTENT_BYTES) {
      throw new Error('文件过大（超过 64 MB），请拆分后再导入');
    }
    return {
      filePath,
      name,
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

ipcMain.handle(
  'dialog:openDirectory',
  async (_event, opts?: { title?: string; defaultPath?: string }) => {
    const res = await dialog.showOpenDialog({
      title: opts?.title || '选择同步文件夹',
      defaultPath: opts?.defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  }
);

registerAutoUpdater({
  getMainWindow: () => mainWindow,
  onBeforeInstall: async () => {
    isQuitting = true;
    await cleanupResources();
  },
});

if (!isMac) {
  app.disableHardwareAcceleration();
}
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
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } else {
      void createMainWindow();
    }
  });

  app.whenReady().then(() => {
    installMacApplicationMenu();
    if (isMac) {
      const baseAppPath = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..', '..');
      const iconPath = path.join(baseAppPath, 'build', 'icon.png');
      if (fs.existsSync(iconPath)) {
        app.dock?.setIcon(iconPath);
      }
    } else if (isLinux) {
      Menu.setApplicationMenu(null);
      if (typeof app.setDesktopName === 'function') {
        app.setDesktopName('sqlgod.desktop');
      }
    }
    void createMainWindow();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('before-quit', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    isQuitting = true;
    void cleanupResources().finally(() => {
      app.quit();
    });
  });

  app.on('window-all-closed', () => {
    if (!isMac) {
      app.quit();
    }
  });
}
