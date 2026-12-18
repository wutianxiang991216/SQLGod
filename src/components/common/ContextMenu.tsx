import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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

type NavMode = 'pointer' | 'keyboard';

const ContextMenuPanel: React.FC<{
  items: ContextMenuItem[];
  onClose: () => void;
  zoom: number;
  isTopActive: boolean;
  navMode: NavMode;
  onNavModeChange: (mode: NavMode) => void;
  autoFocusFirst?: boolean;
  onRequestCloseSub?: () => void;
  testId?: string;
  panelRef?: React.RefObject<HTMLDivElement | null>;
  style?: React.CSSProperties;
  className?: string;
  onLayoutMeasured?: (size: { width: number; height: number }) => void;
}> = ({
  items,
  onClose,
  zoom,
  isTopActive,
  navMode,
  onNavModeChange,
  autoFocusFirst = false,
  onRequestCloseSub,
  testId,
  panelRef,
  style,
  className,
  onLayoutMeasured,
}) => {
  const localRef = useRef<HTMLDivElement>(null);
  const resolvedRef = panelRef || localRef;
  const enabledItems = useMemo(
    () => items.filter((item) => !item.divider && !item.disabled),
    [items]
  );

  const [activeItemId, setActiveItemId] = useState<string | null>(() =>
    autoFocusFirst ? enabledItems[0]?.id ?? null : null
  );
  const [openSubId, setOpenSubId] = useState<string | null>(null);
  const [subOpenedByKeyboard, setSubOpenedByKeyboard] = useState(false);
  const [subPos, setSubPos] = useState<{ openLeft: boolean; topOffset: number }>({
    openLeft: false,
    topOffset: -4,
  });
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const subPanelRef = useRef<HTMLDivElement | null>(null);

  const isPanelInteractive = isTopActive && openSubId === null;

  useEffect(() => {
    if (
      activeItemId !== null &&
      !enabledItems.some((item) => item.id === activeItemId)
    ) {
      setActiveItemId(autoFocusFirst ? enabledItems[0]?.id ?? null : null);
    }
  }, [activeItemId, enabledItems, autoFocusFirst]);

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

  useEffect(() => {
    if (!isPanelInteractive) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }

      if (e.key === 'ArrowLeft' && onRequestCloseSub) {
        e.preventDefault();
        e.stopPropagation();
        onNavModeChange('keyboard');
        onRequestCloseSub();
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (enabledItems.length === 0) return;
        onNavModeChange('keyboard');

        const currentIndex = enabledItems.findIndex((item) => item.id === activeItemId);
        let nextIndex: number;
        if (currentIndex === -1) {
          nextIndex = e.key === 'ArrowDown' ? 0 : enabledItems.length - 1;
        } else {
          const step = e.key === 'ArrowDown' ? 1 : -1;
          nextIndex = (currentIndex + step + enabledItems.length) % enabledItems.length;
        }
        const nextId = enabledItems[nextIndex].id;
        setActiveItemId(nextId);
        buttonRefs.current[nextId]?.scrollIntoView({ block: 'nearest' });
        return;
      }

      if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        if (enabledItems.length === 0) return;
        onNavModeChange('keyboard');
        const nextId =
          e.key === 'Home' ? enabledItems[0].id : enabledItems[enabledItems.length - 1].id;
        setActiveItemId(nextId);
        buttonRefs.current[nextId]?.scrollIntoView({ block: 'nearest' });
        return;
      }

      const activeItem = enabledItems.find((item) => item.id === activeItemId);
      if (!activeItem) return;

      const hasChildren = Boolean(activeItem.children && activeItem.children.length > 0);

      if (e.key === 'ArrowRight') {
        if (hasChildren) {
          e.preventDefault();
          e.stopPropagation();
          onNavModeChange('keyboard');
          setSubOpenedByKeyboard(true);
          setSubPos({ openLeft: false, topOffset: -4 });
          setOpenSubId(activeItem.id);
        }
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (hasChildren) {
          onNavModeChange('keyboard');
          setSubOpenedByKeyboard(true);
          setSubPos({ openLeft: false, topOffset: -4 });
          setOpenSubId(activeItem.id);
          return;
        }
        if (activeItem.onClick) {
          activeItem.onClick();
          onClose();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    isPanelInteractive,
    enabledItems,
    activeItemId,
    onClose,
    onNavModeChange,
    onRequestCloseSub,
  ]);

  return (
    <div
      ref={resolvedRef}
      role="menu"
      data-testid={testId}
      data-keyboard-nav={navMode === 'keyboard' ? 'true' : 'false'}
      style={{
        color: 'var(--nv-text)',
        ...style,
      }}
      className={`nv-menu-glass nv-popover-in min-w-[216px] rounded-[10px] p-1 text-[12px] select-none ${className || ''}`}
      onMouseLeave={() => {
        if (openSubId === null && navMode === 'pointer') {
          setActiveItemId(null);
        }
      }}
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
              role="separator"
              style={{ borderTop: '1px solid var(--nv-border-light)' }}
              className="mx-2 my-1"
            />
          );
        }

        const hasChildren = Boolean(item.children && item.children.length > 0);
        const isSubOpen = hasChildren && openSubId === item.id;
        const isHighlighted = !item.disabled && activeItemId === item.id;
        const iconSlot =
          item.icon !== undefined
            ? item.icon
            : item.checked
              ? <Check size={12} className="shrink-0" />
              : null;

        const handlePointerOverItem = () => {
          if (navMode !== 'pointer') {
            onNavModeChange('pointer');
          }
          setActiveItemId(item.disabled ? null : item.id);
          if (hasChildren && !item.disabled) {
            if (openSubId !== item.id) {
              setSubOpenedByKeyboard(false);
              setSubPos({ openLeft: false, topOffset: -4 });
              setOpenSubId(item.id);
            }
          } else if (openSubId !== null) {
            setOpenSubId(null);
          }
        };

        return (
          <div
            key={item.id}
            ref={(node) => {
              rowRefs.current[item.id] = node;
            }}
            className="relative"
            onMouseEnter={handlePointerOverItem}
            onMouseMove={() => {
              if (navMode !== 'pointer') {
                onNavModeChange('pointer');
                setActiveItemId(item.disabled ? null : item.id);
              }
            }}
          >
            <button
              ref={(node) => {
                buttonRefs.current[item.id] = node;
              }}
              type="button"
              role="menuitem"
              data-testid={`ctx-item-${item.id}`}
              disabled={item.disabled}
              onClick={() => {
                if (item.disabled) return;
                if (hasChildren) {
                  setSubOpenedByKeyboard(false);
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
              } ${isHighlighted || isSubOpen ? 'nv-menu-item-active' : ''} ${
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
                  isTopActive={isTopActive && isSubOpen}
                  navMode={navMode}
                  onNavModeChange={onNavModeChange}
                  autoFocusFirst={subOpenedByKeyboard}
                  onRequestCloseSub={() => {
                    setSubOpenedByKeyboard(false);
                    setOpenSubId(null);
                  }}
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
}> = React.memo(({ x, y, items, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const uiZoom = useAppStore((s) => s.uiZoom);
  const z = getCssZoomFactor(uiZoom);
  const [navMode, setNavMode] = useState<NavMode>('pointer');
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
    const onViewportChange = () => onClose();

    window.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('blur', onViewportChange);
    return () => {
      window.removeEventListener('mousedown', onDown);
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
      isTopActive={true}
      navMode={navMode}
      onNavModeChange={setNavMode}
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
});
