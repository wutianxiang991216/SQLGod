export const UI_ZOOM_MIN = 0.75;
export const UI_ZOOM_MAX = 1.5;
export const UI_ZOOM_PRESETS = [0.75, 0.85, 0.9, 1, 1.1, 1.25, 1.4, 1.5] as const;

export function clampUiZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const clamped = Math.max(UI_ZOOM_MIN, Math.min(UI_ZOOM_MAX, value));
  return Math.round(clamped * 100) / 100;
}

export function stepUiZoom(current: number, direction: 'in' | 'out'): number {
  const z = clampUiZoom(current);
  if (direction === 'in') {
    const next = UI_ZOOM_PRESETS.find((p) => p > z + 0.005);
    return next ?? UI_ZOOM_MAX;
  }
  for (let i = UI_ZOOM_PRESETS.length - 1; i >= 0; i -= 1) {
    if (UI_ZOOM_PRESETS[i] < z - 0.005) {
      return UI_ZOOM_PRESETS[i];
    }
  }
  return UI_ZOOM_MIN;
}

export function getCssZoomFactor(uiZoom: number): number {
  if (typeof window !== 'undefined' && typeof window.electronAPI?.setZoomFactor === 'function') {
    return 1;
  }
  return clampUiZoom(uiZoom);
}

export function applyUiZoom(uiZoom: number): void {
  const z = clampUiZoom(uiZoom);
  if (typeof window !== 'undefined' && typeof window.electronAPI?.setZoomFactor === 'function') {
    window.electronAPI.setZoomFactor(z);
    if (typeof document !== 'undefined') {
      document.documentElement.style.zoom = '';
    }
  } else if (typeof document !== 'undefined') {
    document.documentElement.style.zoom = z === 1 ? '' : String(z);
  }
  if (typeof window !== 'undefined' && typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }
}

export function computeResponsivePanelWidths(opts: {
  viewportWidth: number;
  showSidebar: boolean;
  showInfoPane: boolean;
  preferredSidebarWidth: number;
  preferredInfoPaneWidth: number;
  minMainWidth?: number;
}): { effectiveSidebarWidth: number; effectiveInfoPaneWidth: number } {
  const {
    viewportWidth,
    showSidebar,
    showInfoPane,
    preferredSidebarWidth,
    preferredInfoPaneWidth,
    minMainWidth = 420,
  } = opts;

  if (!showSidebar && !showInfoPane) {
    return { effectiveSidebarWidth: 0, effectiveInfoPaneWidth: 0 };
  }

  let side = showSidebar ? Math.max(0, preferredSidebarWidth) : 0;
  let info = showInfoPane ? Math.max(0, preferredInfoPaneWidth) : 0;

  const minMain = Math.min(
    minMainWidth,
    Math.max(260, Math.floor(viewportWidth * 0.52))
  );
  const budget = Math.max(0, viewportWidth - minMain - 8);

  if (side + info <= budget) {
    return { effectiveSidebarWidth: side, effectiveInfoPaneWidth: info };
  }

  if (showInfoPane && side + info > budget) {
    const excess = side + info - budget;
    info = Math.max(176, info - excess);
  }

  if (showSidebar && side + info > budget) {
    const excess = side + info - budget;
    side = Math.max(176, side - excess);
  }

  if (side + info > budget) {
    const total = side + info;
    const ratio = total > 0 ? budget / total : 1;
    if (showSidebar) {
      side = Math.max(140, Math.floor(side * ratio));
    }
    if (showInfoPane) {
      info = Math.max(140, Math.floor(info * ratio));
    }
  }

  return {
    effectiveSidebarWidth: side,
    effectiveInfoPaneWidth: info,
  };
}

export function computeCursorAnchoredZoom(opts: {
  oldZoom: number;
  newZoom: number;
  cursorOffsetX: number;
  cursorOffsetY: number;
  scrollLeft: number;
  scrollTop: number;
}): { scrollLeft: number; scrollTop: number } {
  const safeOld = opts.oldZoom > 0 ? opts.oldZoom : 1;
  const wx = (opts.scrollLeft + opts.cursorOffsetX) / safeOld;
  const wy = (opts.scrollTop + opts.cursorOffsetY) / safeOld;
  return {
    scrollLeft: Math.max(0, Math.round(wx * opts.newZoom - opts.cursorOffsetX)),
    scrollTop: Math.max(0, Math.round(wy * opts.newZoom - opts.cursorOffsetY)),
  };
}

export function computeErFitTransform(
  nodes: { x: number; y: number; columns: unknown[] }[],
  viewportW: number,
  viewportH: number
): { zoom: number; scrollLeft: number; scrollTop: number } {
  if (nodes.length === 0 || viewportW <= 0 || viewportH <= 0) {
    return { zoom: 1, scrollLeft: 0, scrollTop: 0 };
  }

  const nodeWidth = 250;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    const nodeHeight = 36 + Math.max(1, n.columns.length) * 24 + 12;
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + nodeWidth > maxX) maxX = n.x + nodeWidth;
    if (n.y + nodeHeight > maxY) maxY = n.y + nodeHeight;
  }

  const pad = 40;
  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);
  const availW = Math.max(120, viewportW - pad * 2);
  const availH = Math.max(120, viewportH - pad * 2);

  const rawZoom = Math.min(availW / contentW, availH / contentH);
  const clamped = Math.max(0.35, Math.min(1.25, rawZoom));
  const zoom = Math.round(clamped * 100) / 100;

  const centerX = ((minX + maxX) / 2) * zoom;
  const centerY = ((minY + maxY) / 2) * zoom;

  return {
    zoom,
    scrollLeft: Math.max(0, Math.round(centerX - viewportW / 2)),
    scrollTop: Math.max(0, Math.round(centerY - viewportH / 2)),
  };
}
