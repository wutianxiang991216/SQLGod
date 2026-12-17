import type { ConnectionColor } from './types';

export interface ConnectionColorPreset {
  id: ConnectionColor;
  label: string;
  hex: string;
  hint?: string;
  shortLabel?: string;
}

export const CONNECTION_COLOR_PRESETS: readonly ConnectionColorPreset[] = [
  { id: 'none', label: '无颜色', hex: 'transparent' },
  { id: 'red', label: '红色', hex: '#ef4444', hint: '生产 / 高危', shortLabel: '生产' },
  { id: 'orange', label: '橙色', hex: '#f97316', hint: '预发布', shortLabel: '预发' },
  { id: 'yellow', label: '黄色', hex: '#eab308', hint: '注意', shortLabel: '注意' },
  { id: 'green', label: '绿色', hex: '#22c55e', hint: '开发 / 本地', shortLabel: '本地' },
  { id: 'cyan', label: '青色', hex: '#06b6d4', hint: '联调', shortLabel: '联调' },
  { id: 'blue', label: '蓝色', hex: '#3b82f6', hint: '测试', shortLabel: '测试' },
  { id: 'purple', label: '紫色', hex: '#8b5cf6', hint: '只读 / 报表', shortLabel: '报表' },
  { id: 'pink', label: '粉色', hex: '#ec4899', hint: '临时', shortLabel: '临时' },
];

export const CONNECTION_COLOR_HEX: Record<string, string> = Object.fromEntries(
  CONNECTION_COLOR_PRESETS.map((p) => [p.id, p.hex])
);

const PRESET_MAP = new Map<string, ConnectionColorPreset>(
  CONNECTION_COLOR_PRESETS.map((p) => [p.id, p])
);

/** Normalize preset color name or #rgb / #rrggbb hex string; returns null if invalid. */
export function normalizeConnectionColor(raw?: string): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none') return 'none';

  const lower = trimmed.toLowerCase();
  if (PRESET_MAP.has(lower)) {
    return lower;
  }

  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }

  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return lower;
  }

  return null;
}

/** Resolve normalized color to a concrete #rrggbb hex color, or null for none/invalid. */
export function resolveConnectionColorHex(color?: string): string | null {
  const normalized = normalizeConnectionColor(color);
  if (!normalized || normalized === 'none') return null;
  const preset = PRESET_MAP.get(normalized);
  if (preset) return preset.hex;
  return normalized;
}

/** Return the default environment badge label for a preset color, or null for custom/none. */
export function getPresetShortLabel(color?: string): string | null {
  const normalized = normalizeConnectionColor(color);
  if (!normalized || normalized === 'none') return null;
  return PRESET_MAP.get(normalized)?.shortLabel ?? null;
}

/** Resolve effective tab badge label: explicit colorLabel ('' hides), or preset default. */
export function resolveConnectionBadgeLabel(
  color?: string,
  colorLabel?: string
): string | null {
  if (!resolveConnectionColorHex(color)) return null;
  if (colorLabel !== undefined) {
    const trimmed = colorLabel.trim();
    return trimmed ? trimmed.slice(0, 12) : null;
  }
  return getPresetShortLabel(color);
}

/** Return localized display label for a preset or custom connection color. */
export function getConnectionColorLabel(color?: string): string {
  const normalized = normalizeConnectionColor(color);
  if (!normalized || normalized === 'none') return '无颜色';
  const preset = PRESET_MAP.get(normalized);
  if (preset) return preset.label;
  return `自定义 (${normalized.toUpperCase()})`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const match = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(hex.trim());
  if (!match) return null;
  return {
    r: parseInt(match[1], 16),
    g: parseInt(match[2], 16),
    b: parseInt(match[3], 16),
  };
}

export function blendHex(hexA: string, hexB: string, weightA: number): string {
  const w = Math.max(0, Math.min(1, weightA));
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return hexB;
  const mix = (va: number, vb: number) =>
    Math.round(va * w + vb * (1 - w))
      .toString(16)
      .padStart(2, '0');
  return `#${mix(a.r, b.r)}${mix(a.g, b.g)}${mix(a.b, b.b)}`;
}

export interface ConnectionColorStyles {
  hex: string;
  rowBg: string;
  rowBgHover: string;
  rowBgSelected: string;
  rowBorder: string;
  rowBorderSelected: string;
  rowText: string;
  guideBorder: string;
  tabBgActive: string;
  tabBgInactive: string;
  tabBorder: string;
  barBg: string;
  barBorder: string;
  dotHalo: string;
  hairline: string;
  glowTop: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
}

/** Compute deterministic Navicat-style visual color tokens across sidebar, tabs, and chrome. */
export function getConnectionColorStyles(
  color: string | undefined,
  theme: 'light' | 'dark'
): ConnectionColorStyles | null {
  const hex = resolveConnectionColorHex(color);
  if (!hex) return null;
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const { r, g, b } = rgb;
  const rgba = (alpha: number) => `rgba(${r}, ${g}, ${b}, ${alpha})`;

  if (theme === 'dark') {
    return {
      hex,
      rowBg: rgba(0.27),
      rowBgHover: rgba(0.35),
      rowBgSelected: rgba(0.44),
      rowBorder: rgba(0.48),
      rowBorderSelected: rgba(0.85),
      rowText: blendHex(hex, '#f8fafc', 0.24),
      guideBorder: rgba(0.58),
      tabBgActive: rgba(0.26),
      tabBgInactive: rgba(0.15),
      tabBorder: rgba(0.52),
      barBg: rgba(0.20),
      barBorder: rgba(0.58),
      dotHalo: rgba(0.28),
      hairline: rgba(0.45),
      glowTop: rgba(0.25),
      badgeBg: rgba(0.20),
      badgeBorder: rgba(0.36),
      badgeText: blendHex(hex, '#f8fafc', 0.42),
    };
  }

  return {
    hex,
    rowBg: rgba(0.19),
    rowBgHover: rgba(0.26),
    rowBgSelected: rgba(0.34),
    rowBorder: rgba(0.38),
    rowBorderSelected: rgba(0.78),
    rowText: blendHex(hex, '#111827', 0.30),
    guideBorder: rgba(0.50),
    tabBgActive: rgba(0.16),
    tabBgInactive: rgba(0.09),
    tabBorder: rgba(0.42),
    barBg: rgba(0.13),
    barBorder: rgba(0.48),
    dotHalo: rgba(0.22),
    hairline: rgba(0.36),
    glowTop: rgba(0.14),
    badgeBg: rgba(0.14),
    badgeBorder: rgba(0.30),
    badgeText: blendHex(hex, '#111827', 0.42),
  };
}
