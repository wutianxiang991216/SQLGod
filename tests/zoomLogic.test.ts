import { describe, expect, it } from 'vitest';
import {
  UI_ZOOM_MAX,
  UI_ZOOM_MIN,
  clampUiZoom,
  computeCursorAnchoredZoom,
  computeErFitTransform,
  computeResponsivePanelWidths,
  stepUiZoom,
} from '../src/utils/zoom';

describe('Zoom & Responsive Scaling Helpers', () => {
  it('clamps and steps UI zoom across presets cleanly', () => {
    expect(clampUiZoom(0.2)).toBe(UI_ZOOM_MIN);
    expect(clampUiZoom(3)).toBe(UI_ZOOM_MAX);
    expect(clampUiZoom(Number.NaN)).toBe(1);
    expect(clampUiZoom(1.1234)).toBe(1.12);

    expect(stepUiZoom(1, 'in')).toBe(1.1);
    expect(stepUiZoom(1.1, 'in')).toBe(1.25);
    expect(stepUiZoom(1.5, 'in')).toBe(1.5);
    expect(stepUiZoom(1, 'out')).toBe(0.9);
    expect(stepUiZoom(0.9, 'out')).toBe(0.85);
    expect(stepUiZoom(0.75, 'out')).toBe(0.75);
  });

  it('preserves preferred panel widths on wide viewports and protects center workspace when narrow', () => {
    const wide = computeResponsivePanelWidths({
      viewportWidth: 1440,
      showSidebar: true,
      showInfoPane: true,
      preferredSidebarWidth: 248,
      preferredInfoPaneWidth: 240,
    });
    expect(wide).toEqual({ effectiveSidebarWidth: 248, effectiveInfoPaneWidth: 240 });

    const medium = computeResponsivePanelWidths({
      viewportWidth: 1024,
      showSidebar: true,
      showInfoPane: true,
      preferredSidebarWidth: 320,
      preferredInfoPaneWidth: 320,
    });
    expect(medium.effectiveSidebarWidth + medium.effectiveInfoPaneWidth).toBeLessThanOrEqual(
      1024 - 420 - 8
    );
    expect(medium.effectiveSidebarWidth).toBeGreaterThanOrEqual(176);
    expect(medium.effectiveInfoPaneWidth).toBeGreaterThanOrEqual(176);

    const narrow = computeResponsivePanelWidths({
      viewportWidth: 720,
      showSidebar: true,
      showInfoPane: true,
      preferredSidebarWidth: 248,
      preferredInfoPaneWidth: 240,
    });
    expect(narrow.effectiveSidebarWidth).toBeGreaterThanOrEqual(140);
    expect(narrow.effectiveInfoPaneWidth).toBeGreaterThanOrEqual(140);
    expect(narrow.effectiveSidebarWidth).toBeLessThan(248);
    expect(narrow.effectiveInfoPaneWidth).toBeLessThan(240);

    const collapsed = computeResponsivePanelWidths({
      viewportWidth: 720,
      showSidebar: false,
      showInfoPane: false,
      preferredSidebarWidth: 248,
      preferredInfoPaneWidth: 240,
    });
    expect(collapsed).toEqual({ effectiveSidebarWidth: 0, effectiveInfoPaneWidth: 0 });
  });

  it('anchors ER canvas scroll offsets to the world point under cursor', () => {
    const scroll = computeCursorAnchoredZoom({
      oldZoom: 1,
      newZoom: 1.5,
      cursorOffsetX: 300,
      cursorOffsetY: 200,
      scrollLeft: 120,
      scrollTop: 80,
    });
    // World coord under cursor: ((120+300)/1 = 420, (80+200)/1 = 280)
    // At 1.5x: (420*1.5 - 300 = 330, 280*1.5 - 200 = 220)
    expect(scroll).toEqual({ scrollLeft: 330, scrollTop: 220 });
  });

  it('fits ER diagram nodes inside viewport within zoom clamp bounds', () => {
    expect(computeErFitTransform([], 800, 600)).toEqual({
      zoom: 1,
      scrollLeft: 0,
      scrollTop: 0,
    });

    const largeLayout = computeErFitTransform(
      [
        { x: 40, y: 40, columns: new Array(6).fill({}) },
        { x: 1400, y: 1100, columns: new Array(8).fill({}) },
      ],
      900,
      620
    );
    expect(largeLayout.zoom).toBeGreaterThanOrEqual(0.35);
    expect(largeLayout.zoom).toBeLessThanOrEqual(1.25);
    expect(largeLayout.scrollLeft).toBeGreaterThanOrEqual(0);
    expect(largeLayout.scrollTop).toBeGreaterThanOrEqual(0);
  });
});
