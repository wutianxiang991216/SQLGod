import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FONT_SETTINGS,
  MONO_FONT_PRESETS,
  UI_FONT_PRESETS,
  normalizeFontSettings,
} from '../src/utils/fonts';

describe('Font Settings Normalization & Presets', () => {
  it('returns default font settings when input is missing or empty', () => {
    expect(normalizeFontSettings()).toEqual(DEFAULT_FONT_SETTINGS);
    expect(
      normalizeFontSettings({
        uiFontFamily: '   ',
        editorFontFamily: '',
        gridFontFamily: '  ',
      })
    ).toEqual(DEFAULT_FONT_SETTINGS);
  });

  it('clamps font sizes into safe UI, Editor, and Grid bounds', () => {
    const clamped = normalizeFontSettings({
      uiFontSize: 99,
      editorFontSize: 4,
      gridFontSize: 28,
    });
    expect(clamped.uiFontSize).toBe(16);
    expect(clamped.editorFontSize).toBe(11);
    expect(clamped.gridFontSize).toBe(18);

    const lowerClamped = normalizeFontSettings({
      uiFontSize: 6,
      editorFontSize: 40,
      gridFontSize: 5,
    });
    expect(lowerClamped.uiFontSize).toBe(11);
    expect(lowerClamped.editorFontSize).toBe(22);
    expect(lowerClamped.gridFontSize).toBe(10);
  });

  it('preserves custom system font names and validates preset lists', () => {
    const custom = normalizeFontSettings({
      uiFontFamily: '  "HarmonyOS Sans SC", sans-serif  ',
      editorFontFamily: 'Maple Mono',
      gridFontFamily: 'Fira Code',
      uiFontSize: 13.6,
      editorFontSize: 15.2,
      gridFontSize: 14,
    });
    expect(custom).toEqual({
      uiFontFamily: '"HarmonyOS Sans SC", sans-serif',
      uiFontSize: 14,
      editorFontFamily: 'Maple Mono',
      editorFontSize: 15,
      gridFontFamily: 'Fira Code',
      gridFontSize: 14,
    });

    expect(UI_FONT_PRESETS.length).toBeGreaterThanOrEqual(5);
    expect(MONO_FONT_PRESETS.length).toBeGreaterThanOrEqual(5);
    for (const p of [...UI_FONT_PRESETS, ...MONO_FONT_PRESETS]) {
      expect(p.id.trim().length).toBeGreaterThan(0);
      expect(p.label.trim().length).toBeGreaterThan(0);
      expect(p.value.trim().length).toBeGreaterThan(0);
    }
  });
});
