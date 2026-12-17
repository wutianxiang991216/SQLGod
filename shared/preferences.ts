export interface FontSettings {
  uiFontFamily: string;
  uiFontSize: number;
  editorFontFamily: string;
  editorFontSize: number;
  gridFontFamily: string;
  gridFontSize: number;
}

export interface UserPreferences {
  theme?: 'light' | 'dark';
  uiZoom?: number;
  sidebarWidth?: number;
  infoPaneWidth?: number;
  fontSettings?: Partial<FontSettings>;
  autoCheckUpdates?: boolean;
  skippedUpdateVersion?: string | null;
}

export const DEFAULT_FONT_SETTINGS: FontSettings = {
  uiFontFamily:
    '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro SC", "PingFang SC", "Segoe UI Variable", "Microsoft YaHei UI", system-ui, sans-serif',
  uiFontSize: 12,
  editorFontFamily:
    '"SF Mono", "JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace',
  editorFontSize: 13,
  gridFontFamily:
    '"SF Mono", "JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace',
  gridFontSize: 12,
};

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanFont(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

export function normalizeFontSettings(raw?: Partial<FontSettings> | null): FontSettings {
  return {
    uiFontFamily: cleanFont(raw?.uiFontFamily, DEFAULT_FONT_SETTINGS.uiFontFamily),
    uiFontSize: clampInt(raw?.uiFontSize, DEFAULT_FONT_SETTINGS.uiFontSize, 11, 16),
    editorFontFamily: cleanFont(raw?.editorFontFamily, DEFAULT_FONT_SETTINGS.editorFontFamily),
    editorFontSize: clampInt(raw?.editorFontSize, DEFAULT_FONT_SETTINGS.editorFontSize, 11, 22),
    gridFontFamily: cleanFont(raw?.gridFontFamily, DEFAULT_FONT_SETTINGS.gridFontFamily),
    gridFontSize: clampInt(raw?.gridFontSize, DEFAULT_FONT_SETTINGS.gridFontSize, 10, 18),
  };
}

function clampFiniteInt(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function cleanOptionalFont(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Validate and clamp an untrusted preferences payload or persisted file object.
 */
export function sanitizePreferencesPatch(raw: unknown): UserPreferences {
  if (!isPlainObject(raw)) return {};
  const out: UserPreferences = {};

  if (raw.theme === 'light' || raw.theme === 'dark') {
    out.theme = raw.theme;
  }

  if (typeof raw.uiZoom === 'number' && Number.isFinite(raw.uiZoom)) {
    const clampedZoom = Math.max(0.75, Math.min(1.5, raw.uiZoom));
    out.uiZoom = Math.round(clampedZoom * 100) / 100;
  }

  const sideW = clampFiniteInt(raw.sidebarWidth, 176, 460);
  if (sideW !== undefined) out.sidebarWidth = sideW;

  const infoW = clampFiniteInt(raw.infoPaneWidth, 176, 420);
  if (infoW !== undefined) out.infoPaneWidth = infoW;

  if (isPlainObject(raw.fontSettings)) {
    const fsRaw = raw.fontSettings;
    const fsOut: Partial<FontSettings> = {};

    const uiFam = cleanOptionalFont(fsRaw.uiFontFamily);
    if (uiFam !== undefined) fsOut.uiFontFamily = uiFam;
    const uiSize = clampFiniteInt(fsRaw.uiFontSize, 11, 16);
    if (uiSize !== undefined) fsOut.uiFontSize = uiSize;

    const edFam = cleanOptionalFont(fsRaw.editorFontFamily);
    if (edFam !== undefined) fsOut.editorFontFamily = edFam;
    const edSize = clampFiniteInt(fsRaw.editorFontSize, 11, 22);
    if (edSize !== undefined) fsOut.editorFontSize = edSize;

    const grFam = cleanOptionalFont(fsRaw.gridFontFamily);
    if (grFam !== undefined) fsOut.gridFontFamily = grFam;
    const grSize = clampFiniteInt(fsRaw.gridFontSize, 10, 18);
    if (grSize !== undefined) fsOut.gridFontSize = grSize;

    if (Object.keys(fsOut).length > 0) {
      out.fontSettings = fsOut;
    }
  }

  if (typeof raw.autoCheckUpdates === 'boolean') {
    out.autoCheckUpdates = raw.autoCheckUpdates;
  }

  if (raw.skippedUpdateVersion === null) {
    out.skippedUpdateVersion = null;
  } else if (typeof raw.skippedUpdateVersion === 'string') {
    const trimmed = raw.skippedUpdateVersion.trim();
    out.skippedUpdateVersion = trimmed.length > 0 ? trimmed : null;
  }

  return out;
}
