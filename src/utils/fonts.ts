export interface FontSettings {
  uiFontFamily: string;
  uiFontSize: number;
  editorFontFamily: string;
  editorFontSize: number;
  gridFontFamily: string;
  gridFontSize: number;
}

export interface FontPresetOption {
  id: string;
  label: string;
  value: string;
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

export const UI_FONT_PRESETS: FontPresetOption[] = [
  {
    id: 'system',
    label: '系统默认 (Apple / 微软雅黑)',
    value: DEFAULT_FONT_SETTINGS.uiFontFamily,
  },
  {
    id: 'yahei',
    label: '微软雅黑 UI (Microsoft YaHei UI)',
    value: '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
  },
  {
    id: 'pingfang',
    label: '苹方 / 思源黑体 (PingFang / Noto Sans SC)',
    value: '"PingFang SC", "Noto Sans SC", "Source Han Sans SC", "Microsoft YaHei UI", sans-serif',
  },
  {
    id: 'segoe',
    label: 'Segoe UI Variable',
    value: '"Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", sans-serif',
  },
  {
    id: 'serif',
    label: '宋体 / 衬线体 (SimSun / Serif)',
    value: '"SimSun", "Songti SC", Georgia, serif',
  },
  {
    id: 'mono',
    label: '等宽风格 (JetBrains Mono / Consolas)',
    value: '"JetBrains Mono", "Cascadia Code", Consolas, "Microsoft YaHei UI", monospace',
  },
];

export const MONO_FONT_PRESETS: FontPresetOption[] = [
  {
    id: 'system_mono',
    label: '系统等宽 (SF Mono / Consolas)',
    value: DEFAULT_FONT_SETTINGS.editorFontFamily,
  },
  {
    id: 'jetbrains',
    label: 'JetBrains Mono',
    value: '"JetBrains Mono", "Cascadia Code", Consolas, "Microsoft YaHei UI", monospace',
  },
  {
    id: 'cascadia',
    label: 'Cascadia Code',
    value: '"Cascadia Code", "Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace',
  },
  {
    id: 'consolas',
    label: 'Consolas',
    value: 'Consolas, "Microsoft YaHei UI", monospace',
  },
  {
    id: 'fira',
    label: 'Fira Code',
    value: '"Fira Code", "JetBrains Mono", Consolas, "Microsoft YaHei UI", monospace',
  },
  {
    id: 'courier',
    label: 'Courier New',
    value: '"Courier New", "SimSun", monospace',
  },
  {
    id: 'yahei_grid',
    label: '微软雅黑（非等宽中文友好）',
    value: '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
  },
];

const STORAGE_KEY = 'nv_font_settings';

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

export function loadFontSettings(): FontSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_FONT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FONT_SETTINGS };
    return normalizeFontSettings(JSON.parse(raw) as Partial<FontSettings>);
  } catch {
    return { ...DEFAULT_FONT_SETTINGS };
  }
}

export function saveFontSettings(settings: FontSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeFontSettings(settings)));
  } catch {
    // ignore storage quota errors
  }
}

export function applyFontSettings(settings: FontSettings): void {
  if (typeof document === 'undefined') return;
  const s = normalizeFontSettings(settings);
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--nv-font-ui', s.uiFontFamily);
  rootStyle.setProperty('--nv-font-ui-size', `${s.uiFontSize}px`);
  rootStyle.setProperty('--nv-font-mono', s.editorFontFamily);
  rootStyle.setProperty('--nv-font-grid', s.gridFontFamily);
  rootStyle.setProperty('--nv-font-grid-size', `${s.gridFontSize}px`);
}
