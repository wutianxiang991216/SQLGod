import { screen, type BrowserWindow, type Rectangle } from 'electron';
import fs from 'fs';
import path from 'path';
import { getAppDataDir } from '../server/store/appData';
import { readUserPreferences } from '../server/store/preferencesStore';

export const WINDOW_MIN_WIDTH = 820;
export const WINDOW_MIN_HEIGHT = 560;
const SAVE_DEBOUNCE_MS = 350;
const THEME_BG_LIGHT = '#f3f4f6';
const THEME_BG_DARK = '#18181a';

export interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized: boolean;
}

export function getWindowStateFile(): string {
  return path.join(getAppDataDir(), 'window-state.json');
}

/**
 * Resolves the initial BrowserWindow backgroundColor from persisted user theme
 * so native window paint matches React's first frame without flash.
 */
export function getSavedWindowBackgroundColor(): string {
  try {
    const prefs = readUserPreferences();
    const theme = prefs.theme === 'light' ? 'light' : 'dark';
    return theme === 'light' ? THEME_BG_LIGHT : THEME_BG_DARK;
  } catch {
    return THEME_BG_DARK;
  }
}

function getDefaultWindowBounds(): WindowState {
  const wa = screen.getPrimaryDisplay().workArea;
  const width =
    wa.width >= 960
      ? Math.min(1440, Math.max(960, wa.width - 40))
      : Math.max(WINDOW_MIN_WIDTH, wa.width);
  const height =
    wa.height >= 620
      ? Math.min(900, Math.max(620, wa.height - 40))
      : Math.max(WINDOW_MIN_HEIGHT, wa.height);
  return {
    width,
    height,
    isMaximized: false,
  };
}

function clampToWorkArea(
  rawW: number,
  rawH: number,
  wa: Rectangle,
  rawX?: number,
  rawY?: number
): Pick<WindowState, 'width' | 'height' | 'x' | 'y'> {
  const width =
    wa.width >= WINDOW_MIN_WIDTH
      ? Math.min(Math.max(WINDOW_MIN_WIDTH, rawW), wa.width)
      : WINDOW_MIN_WIDTH;
  const height =
    wa.height >= WINDOW_MIN_HEIGHT
      ? Math.min(Math.max(WINDOW_MIN_HEIGHT, rawH), wa.height)
      : WINDOW_MIN_HEIGHT;

  if (rawX === undefined || rawY === undefined) {
    return { width, height };
  }

  const maxX = wa.x + Math.max(0, wa.width - width);
  const maxY = wa.y + Math.max(0, wa.height - height);
  return {
    width,
    height,
    x: Math.min(Math.max(Math.round(rawX), wa.x), maxX),
    y: Math.min(Math.max(Math.round(rawY), wa.y), maxY),
  };
}

function findMatchingDisplayWorkArea(
  x: number,
  y: number,
  width: number,
  height: number
): Rectangle | null {
  const minVisibleW = Math.min(160, width);
  const minVisibleH = Math.min(120, height);
  let bestWorkArea: Rectangle | null = null;
  let bestOverlapArea = 0;

  for (const display of screen.getAllDisplays()) {
    const wa = display.workArea;
    const overlapX = Math.max(0, Math.min(x + width, wa.x + wa.width) - Math.max(x, wa.x));
    const overlapY = Math.max(0, Math.min(y + height, wa.y + wa.height) - Math.max(y, wa.y));
    const titleBarReachable = y >= wa.y - 16 && y <= wa.y + wa.height - 60;
    if (overlapX >= minVisibleW && overlapY >= minVisibleH && titleBarReachable) {
      const area = overlapX * overlapY;
      if (area > bestOverlapArea) {
        bestOverlapArea = area;
        bestWorkArea = wa;
      }
    }
  }

  return bestWorkArea;
}

/**
 * Loads saved window bounds and validates them against currently connected displays
 * so disconnected monitors never strand the window off-screen.
 */
export function loadWindowState(): WindowState {
  const defaults = getDefaultWindowBounds();
  const primaryWa = screen.getPrimaryDisplay().workArea;

  let parsed: unknown = null;
  try {
    const file = getWindowStateFile();
    if (!fs.existsSync(file)) return defaults;
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) return defaults;
    parsed = JSON.parse(raw);
  } catch {
    return defaults;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return defaults;
  }

  const record = parsed as Record<string, unknown>;
  const isMaximized = Boolean(record.isMaximized);
  const rawW =
    typeof record.width === 'number' && Number.isFinite(record.width)
      ? Math.round(record.width)
      : defaults.width;
  const rawH =
    typeof record.height === 'number' && Number.isFinite(record.height)
      ? Math.round(record.height)
      : defaults.height;

  const hasCoords =
    typeof record.x === 'number' &&
    Number.isFinite(record.x) &&
    typeof record.y === 'number' &&
    Number.isFinite(record.y);

  if (!hasCoords) {
    return {
      ...clampToWorkArea(rawW, rawH, primaryWa),
      isMaximized,
    };
  }

  const rawX = Math.round(record.x as number);
  const rawY = Math.round(record.y as number);
  const matchedWa = findMatchingDisplayWorkArea(rawX, rawY, rawW, rawH);

  if (matchedWa) {
    return {
      ...clampToWorkArea(rawW, rawH, matchedWa, rawX, rawY),
      isMaximized,
    };
  }

  // Saved display is disconnected or window is off-screen: center cleanly on primary display.
  const clampedPrimary = clampToWorkArea(rawW, rawH, primaryWa);
  return {
    width: clampedPrimary.width,
    height: clampedPrimary.height,
    x: primaryWa.x + Math.max(0, Math.round((primaryWa.width - clampedPrimary.width) / 2)),
    y: primaryWa.y + Math.max(0, Math.round((primaryWa.height - clampedPrimary.height) / 2)),
    isMaximized,
  };
}

function writeWindowState(state: WindowState): void {
  const file = getWindowStateFile();
  const payload: WindowState = {
    width: Math.max(WINDOW_MIN_WIDTH, Math.round(state.width)),
    height: Math.max(WINDOW_MIN_HEIGHT, Math.round(state.height)),
    ...(typeof state.x === 'number' && Number.isFinite(state.x) ? { x: Math.round(state.x) } : {}),
    ...(typeof state.y === 'number' && Number.isFinite(state.y) ? { y: Math.round(state.y) } : {}),
    isMaximized: Boolean(state.isMaximized),
  };

  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const serialized = JSON.stringify(payload, null, 2);
    const tmpFile = `${file}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmpFile, serialized, 'utf8');
      fs.renameSync(tmpFile, file);
    } catch {
      try {
        fs.writeFileSync(file, serialized, 'utf8');
      } finally {
        fs.rmSync(tmpFile, { force: true });
      }
    }
  } catch {
    // Ignore window state write errors so exit is never blocked.
  }
}

export interface WindowStateTracker {
  markRevealed: () => void;
  dispose: () => void;
}

/**
 * Tracks resize/move/maximize changes (debounced 350ms) and flushes on window close.
 */
export function attachWindowStateTracker(
  win: BrowserWindow,
  initialState: WindowState
): WindowStateTracker {
  const state: WindowState = { ...initialState };
  let revealed = false;
  let saveTimer: NodeJS.Timeout | null = null;

  const captureCurrentBounds = () => {
    if (!revealed || win.isDestroyed()) return;
    const maximized = win.isMaximized();
    state.isMaximized = maximized;

    const bounds =
      !maximized && !win.isMinimized() && !win.isFullScreen()
        ? win.getBounds()
        : typeof win.getNormalBounds === 'function'
          ? win.getNormalBounds()
          : null;

    if (bounds && bounds.width >= WINDOW_MIN_WIDTH && bounds.height >= WINDOW_MIN_HEIGHT) {
      state.width = bounds.width;
      state.height = bounds.height;
      state.x = bounds.x;
      state.y = bounds.y;
    }
  };

  const scheduleSave = () => {
    captureCurrentBounds();
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      captureCurrentBounds();
      writeWindowState(state);
    }, SAVE_DEBOUNCE_MS);
    saveTimer.unref?.();
  };

  const flush = () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    captureCurrentBounds();
    writeWindowState(state);
  };

  const clearPendingTimer = () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  };

  win.once('show', () => {
    revealed = true;
  });
  win.on('resize', scheduleSave);
  win.on('move', scheduleSave);
  win.on('maximize', scheduleSave);
  win.on('unmaximize', scheduleSave);
  win.on('close', flush);
  win.on('closed', clearPendingTimer);

  return {
    markRevealed: () => {
      revealed = true;
    },
    dispose: clearPendingTimer,
  };
}
