import { describe, expect, it } from 'vitest';
import {
  CONNECTION_COLOR_PRESETS,
  blendHex,
  getConnectionColorLabel,
  getConnectionColorStyles,
  getPresetShortLabel,
  hexToRgb,
  normalizeConnectionColor,
  resolveConnectionBadgeLabel,
  resolveConnectionColorHex,
} from '../shared/connectionColors';

function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const norm = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * norm(rgb.r) + 0.7152 * norm(rgb.g) + 0.0722 * norm(rgb.b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const [bright, dark] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (bright + 0.05) / (dark + 0.05);
}

describe('connectionColors', () => {
  it('normalizes preset names, #rgb, #rrggbb, and rejects unsafe values', () => {
    expect(normalizeConnectionColor('none')).toBe('none');
    expect(normalizeConnectionColor('')).toBe('none');
    expect(normalizeConnectionColor(' RED ')).toBe('red');
    expect(normalizeConnectionColor('#f0a')).toBe('#ff00aa');
    expect(normalizeConnectionColor('#1A2B3C')).toBe('#1a2b3c');
    expect(normalizeConnectionColor(undefined)).toBeNull();
    expect(normalizeConnectionColor('rgb(255,0,0)')).toBeNull();
    expect(normalizeConnectionColor('red; background:url(x)')).toBeNull();
    expect(normalizeConnectionColor('#12345')).toBeNull();
  });

  it('resolves hex colors and localized labels accurately', () => {
    expect(resolveConnectionColorHex('none')).toBeNull();
    expect(resolveConnectionColorHex(undefined)).toBeNull();
    expect(resolveConnectionColorHex('bad')).toBeNull();
    expect(resolveConnectionColorHex('red')).toBe('#ef4444');
    expect(resolveConnectionColorHex('#ABC')).toBe('#aabbcc');

    expect(getConnectionColorLabel(undefined)).toBe('无颜色');
    expect(getConnectionColorLabel('none')).toBe('无颜色');
    expect(getConnectionColorLabel('orange')).toBe('橙色');
    expect(getConnectionColorLabel('#abc')).toBe('自定义 (#AABBCC)');
  });

  it('resolves preset, custom, and explicitly hidden badge labels', () => {
    expect(getPresetShortLabel('red')).toBe('生产');
    expect(getPresetShortLabel('#1a2b3c')).toBeNull();
    expect(getPresetShortLabel('none')).toBeNull();

    expect(resolveConnectionBadgeLabel('none', '生产')).toBeNull();
    expect(resolveConnectionBadgeLabel(undefined, '生产')).toBeNull();
    expect(resolveConnectionBadgeLabel('red', undefined)).toBe('生产');
    expect(resolveConnectionBadgeLabel('blue', undefined)).toBe('测试');
    expect(resolveConnectionBadgeLabel('red', '')).toBeNull();
    expect(resolveConnectionBadgeLabel('red', '   ')).toBeNull();
    expect(resolveConnectionBadgeLabel('red', '  WMS核心  ')).toBe('WMS核心');
    expect(resolveConnectionBadgeLabel('#1a2b3c', undefined)).toBeNull();
    expect(resolveConnectionBadgeLabel('#1a2b3c', '核心')).toBe('核心');
    expect(resolveConnectionBadgeLabel('red', '123456789012345')).toBe('123456789012');
  });

  it('builds readable light and dark styles with >= 4.5 contrast on rows and badges', () => {
    expect(getConnectionColorStyles('none', 'light')).toBeNull();
    expect(getConnectionColorStyles(undefined, 'dark')).toBeNull();

    for (const preset of CONNECTION_COLOR_PRESETS) {
      if (preset.id === 'none') continue;
      const light = getConnectionColorStyles(preset.id, 'light');
      const dark = getConnectionColorStyles(preset.id, 'dark');
      expect(light).not.toBeNull();
      expect(dark).not.toBeNull();

      // Sidebar row contrast
      const lightTintBg = blendHex(preset.hex, '#f2f2f5', 0.19);
      const darkTintBg = blendHex(preset.hex, '#1e1e20', 0.27);
      expect(contrastRatio(light!.rowText, '#f2f2f5')).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(light!.rowText, lightTintBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(dark!.rowText, '#1e1e20')).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(dark!.rowText, darkTintBg)).toBeGreaterThanOrEqual(4.5);

      // Tab badge contrast over composited badgeBg (#ffffff light @ 0.14, #2c2c2e dark @ 0.20)
      const lightBadgeComp = blendHex(preset.hex, '#ffffff', 0.14);
      const darkBadgeComp = blendHex(preset.hex, '#2c2c2e', 0.20);
      expect(contrastRatio(light!.badgeText, lightBadgeComp)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(dark!.badgeText, darkBadgeComp)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
