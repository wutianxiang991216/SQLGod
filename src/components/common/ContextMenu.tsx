import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getCssZoomFactor } from '../../utils/zoom';

export interface ContextMenuItem {
  id: string;
  label?: string;
  shortcut?: string;
  icon?: React.ReactNode;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
  children?: ContextMenuItem[];
  onClick?: () => void;
}

const ContextMenuPanel: React.FC<{
  items: ContextMenuItem[];
  onClose: () => void;
  zoom: number;
  testId?: string;
  panelRef?: React.RefObject<HTMLDivElement | null>;
  style?: React.CSSProperties;
  className?: string;
  onLayoutMeasured?: (size: { width: number; height: number }) => void;
}> = ({
  items,
  onClose,
  zoom,
  testId,
  panelRef,
  style,
  className,
  onLayoutMeasured,
}) => {
  const localRef = useRef<HTMLDivElement>(null);
  const resolvedRef = panelRef || localRef;
  const [openSubId, setOpenSubId] = useState<string | null>(null);
  const [subPos, setSubPos] = useState<{ openLeft: boolean; topOffset: number }>({
    openLeft: false,
    topOffset: -4,
  });
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const subPanelRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = resolvedRef.current;
    if (!el || !onLayoutMeasured) return;
    onLayoutMeasured({
      width: el.offsetWidth || 216,
      height: el.offsetHeight || items.length * 28 + 8,
    });
  }, [items, resolvedRef, onLayoutMeasured]);

  useLayoutEffect(() => {
    if (!openSubId) return;
    const rowEl = rowRefs.current[openSubId];
    const subEl = subPanelRef.current;
    if (!rowEl || !subEl) return;

    const rowRect = rowEl.getBoundingClientRect();
    const subW = (subEl.offsetWidth || 200) * zoom;
    const subH = (subEl.offsetHeight || 160) * zoom;
    const margin = 8;

    const wouldOverflowRight = rowRect.right + subW + margin > window.innerWidth;
    const canOpenLeft = rowRect.left - subW - margin >= 0;
    const openLeft = wouldOverflowRight && canOpenLeft;

    let topOffset = -4;
    if (rowRect.top + subH > window.innerHeight - margin) {
      const overflowPx = rowRect.top + subH - (window.innerHeight - margin);
      const minOffset = (margin - rowRect.top) / zoom;
      topOffset = Math.max(minOffset, Math.round(-4 - overflowPx / zoom));
    }

    setSubPos((prev) =>
      prev.openLeft === openLeft && prev.topOffset === topOffset
        ? prev
        : { openLeft, topOffset }
    );
  }, [openSubId, zoom]);

  return (
    <div
      ref={resolvedRef}
      data-testid={testId}
      style={{
        color: 'var(--nv-text)',
        ...style,
      }}
      className={`nv-menu-glass min-w-[216px] rounded-[10px] p-1 text-[12px] select-none ${className || ''}`}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {items.map((item) => {
        if (item.divider) {
          return (
            <div
              key={item.id}
              style={{ borderTop: '1px solid var(--nv-border-light)' }}
              className="mx-2 my-1"
            />
          );
        }

        const hasChildren = Boolean(item.children && item.children.length > 0);
        const isSubOpen = hasChildren && openSubId === item.id;
        const iconSlot =
          item.icon !== undefined
            ? item.icon
            : item.checked
              ? <Check size={12} className="shrink-0" />
              : null;

        return (
          <div
            key={item.id}
            ref={(node) => {
              rowRefs.current[item.id] = node;
            }}
            className="relative"
            onMouseEnter={() => {
              if (hasChildren && !item.disabled) {
                setSubPos({ openLeft: false, topOffset: -4 });
                setOpenSubId(item.id);
              } else {
                setOpenSubId(null);
              }
            }}
          >
            <button
              type="button"
              data-testid={`ctx-item-${item.id}`}
              disabled={item.disabled}
              onClick={() => {
                if (item.disabled) return;
                if (hasChildren) {
                  setOpenSubId((prev) => (prev === item.id ? null : item.id));
                  return;
                }
                if (item.onClick) {
                  item.onClick();
                  onClose();
                }
              }}
              className={`nv-menu-item ${
                item.danger ? 'nv-menu-item-danger' : ''
              } ${isSubOpen ? 'nv-menu-item-active' : ''} ${
                item.disabled ? 'opacity-40 cursor-not-allowed' : ''
              }`}
              style={{
                color: item.danger ? 'var(--nv-red)' : 'var(--nv-text)',
              }}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-3.5 h-3.5 flex items-center justify-center opacity-85 shrink-0">
                  {iconSlot}
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                {item.icon !== undefined && item.checked && (
                  <Check size={12} className="shrink-0" />
                )}
                {item.shortcut && (
                  <span className="text-[10.5px] opacity-65 shrink-0">{item.shortcut}</span>
                )}
                {hasChildren && <ChevronRight size={12} className="opacity-65 shrink-0" />}
              </span>
            </button>

            {isSubOpen && item.children && (
              <div
                style={{
                  top: subPos.topOffset,
                  left: subPos.openLeft ? undefined : '100%',
                  right: subPos.openLeft ? '100%' : undefined,
                }}
                className={`absolute z-50 ${subPos.openLeft ? 'pr-1' : 'pl-1'}`}
              >
                <ContextMenuPanel
                  items={item.children}
                  onClose={onClose}
                  zoom={zoom}
                  panelRef={subPanelRef}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export const ContextMenu: React.FC<{
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}> = ({ x, y, items, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const uiZoom = useAppStore((s) => s.uiZoom);
  const z = getCssZoomFactor(uiZoom);
  const [measured, setMeasured] = useState<{ width: number; height: number }>({
    width: 224,
    height: items.length * 28 + 20,
  });

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onViewportChange = () => onClose();

    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('blur', onViewportChange);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('blur', onViewportChange);
    };
  }, [onClose]);

  const handleLayoutMeasured = useCallback(
    (size: { width: number; height: number }) => {
      setMeasured((prev) =>
        prev.width === size.width && prev.height === size.height ? prev : size
      );
    },
    []
  );

  const vw = window.innerWidth / z;
  const vh = window.innerHeight / z;
  const left = Math.max(6, Math.min(x / z, vw - measured.width - 6));
  const top = Math.max(6, Math.min(y / z, vh - measured.height - 6));

  return (
    <ContextMenuPanel
      items={items}
      onClose={onClose}
      zoom={z}
      testId="nv-context-menu"
      panelRef={ref}
      onLayoutMeasured={handleLayoutMeasured}
      className="fixed z-50"
      style={{
        left,
        top,
      }}
    />
  );
};
