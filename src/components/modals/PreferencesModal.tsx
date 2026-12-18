import React, { useEffect, useState } from 'react';
import { Minus, Moon, Plus, RotateCcw, Settings, Sun, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { hasOpenDialog } from '../../utils/dialog';
import {
  MONO_FONT_PRESETS,
  UI_FONT_PRESETS,
  type FontPresetOption,
} from '../../utils/fonts';

interface FontSectionCardProps {
  title: string;
  subtitle: string;
  presets: FontPresetOption[];
  fontFamily: string;
  fontSize: number;
  minSize: number;
  maxSize: number;
  placeholder: string;
  selectTestId: string;
  inputTestId: string;
  rangeTestId: string;
  onFontChange: (family: string) => void;
  onSizeChange: (size: number) => void;
  preview: React.ReactNode;
}

const FontSectionCard: React.FC<FontSectionCardProps> = ({
  title,
  subtitle,
  presets,
  fontFamily,
  fontSize,
  minSize,
  maxSize,
  placeholder,
  selectTestId,
  inputTestId,
  rangeTestId,
  onFontChange,
  onSizeChange,
  preview,
}) => {
  const [draftFamily, setDraftFamily] = useState(fontFamily);

  useEffect(() => {
    setDraftFamily(fontFamily);
  }, [fontFamily]);

  const matchedPreset = presets.find((p) => p.value === fontFamily);
  const selectValue = matchedPreset ? matchedPreset.id : '__custom__';

  return (
    <section
      className="p-3 rounded-[10px] border space-y-2.5"
      style={{
        background: 'var(--nv-bg-panel)',
        borderColor: 'var(--nv-border)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-semibold text-[12.5px]">{title}</div>
          <div className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
            {subtitle}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onSizeChange(Math.max(minSize, fontSize - 1))}
            disabled={fontSize <= minSize}
            className="nv-btn !h-6 !w-6 !px-0"
            title="减小字号"
          >
            <Minus size={11} />
          </button>
          <span className="nv-mono text-[11.5px] w-10 text-center font-medium">
            {fontSize}px
          </span>
          <button
            type="button"
            onClick={() => onSizeChange(Math.min(maxSize, fontSize + 1))}
            disabled={fontSize >= maxSize}
            className="nv-btn !h-6 !w-6 !px-0"
            title="增大字号"
          >
            <Plus size={11} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
        <div className="sm:col-span-5">
          <select
            data-testid={selectTestId}
            className="nv-select w-full"
            value={selectValue}
            onChange={(e) => {
              if (e.target.value === '__custom__') return;
              const picked = presets.find((p) => p.id === e.target.value);
              if (picked) {
                setDraftFamily(picked.value);
                onFontChange(picked.value);
              }
            }}
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            {!matchedPreset && <option value="__custom__">自定义字体...</option>}
          </select>
        </div>

        <div className="sm:col-span-7 flex items-center gap-2">
          <input
            data-testid={inputTestId}
            className="nv-input flex-1 min-w-0"
            value={draftFamily}
            placeholder={placeholder}
            onChange={(e) => {
              const val = e.target.value;
              setDraftFamily(val);
              if (val.trim().length > 0) {
                onFontChange(val);
              }
            }}
            onBlur={() => {
              if (!draftFamily.trim()) {
                setDraftFamily(fontFamily);
              }
            }}
          />
          <input
            data-testid={rangeTestId}
            type="range"
            min={minSize}
            max={maxSize}
            step={1}
            value={fontSize}
            onChange={(e) => onSizeChange(Number(e.target.value))}
            className="w-20 accent-[var(--nv-accent)] cursor-pointer shrink-0"
            title={`字号滑块 (${minSize}–${maxSize}px)`}
          />
        </div>
      </div>

      <div
        className="px-2.5 py-2 rounded-[7px] border nv-selectable overflow-hidden"
        style={{
          background: 'var(--nv-bg-surface)',
          borderColor: 'var(--nv-border-light)',
        }}
      >
        {preview}
      </div>
    </section>
  );
};

export const PreferencesModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const {
    theme,
    setTheme,
    uiZoom,
    zoomIn,
    zoomOut,
    resetZoom,
    fontSettings,
    updateFontSettings,
    resetFontSettings,
  } = useAppStore(
    useShallow((s) => ({
      theme: s.theme,
      setTheme: s.setTheme,
      uiZoom: s.uiZoom,
      zoomIn: s.zoomIn,
      zoomOut: s.zoomOut,
      resetZoom: s.resetZoom,
      fontSettings: s.fontSettings,
      updateFontSettings: s.updateFontSettings,
      resetFontSettings: s.resetFontSettings,
    }))
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented || hasOpenDialog()) {
          return;
        }
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="preferences-modal"
        className="nv-glass nv-sheet-in max-w-[660px] w-[92vw] max-h-[86vh] flex flex-col overflow-hidden rounded-[12px]"
        style={{ color: 'var(--nv-text)' }}
      >
        {/* Header */}
        <div
          className="px-4 py-3 border-b flex items-center justify-between shrink-0"
          style={{
            background: 'var(--nv-bg-toolbar)',
            borderColor: 'var(--nv-border)',
          }}
        >
          <span className="font-semibold text-[13.5px] flex items-center gap-2">
            <Settings size={15} style={{ color: 'var(--nv-accent)' }} />
            <span>偏好设置 — 外观与字体</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-6 h-6 rounded-[6px] flex items-center justify-center hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer"
            title="关闭 (Esc)"
          >
            <X size={14} />
          </button>
        </div>

        {/* Quick Appearance & Zoom Bar */}
        <div
          className="px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0"
          style={{
            background: 'var(--nv-bg-panel)',
            borderColor: 'var(--nv-border-light)',
          }}
        >
          <div className="flex items-center gap-2">
            <span className="text-[11.5px] font-medium" style={{ color: 'var(--nv-text-secondary)' }}>
              外观主题：
            </span>
            <div className="nv-segmented">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`nv-segmented-btn ${theme === 'light' ? 'active' : ''}`}
              >
                <Sun size={11} /> 浅色
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`nv-segmented-btn ${theme === 'dark' ? 'active' : ''}`}
              >
                <Moon size={11} /> 深色
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11.5px] font-medium" style={{ color: 'var(--nv-text-secondary)' }}>
              全局缩放：
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={zoomOut}
                disabled={uiZoom <= 0.75}
                className="nv-btn !h-6 !w-6 !px-0"
                title="缩小界面 (Ctrl+-)"
              >
                <Minus size={11} />
              </button>
              <button
                type="button"
                onClick={resetZoom}
                className="nv-btn !h-6 !px-2 nv-mono text-[11px]"
                title="点击重置缩放为 100% (Ctrl+0)"
              >
                {Math.round(uiZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={zoomIn}
                disabled={uiZoom >= 1.5}
                className="nv-btn !h-6 !w-6 !px-0"
                title="放大界面 (Ctrl+=)"
              >
                <Plus size={11} />
              </button>
            </div>
          </div>
        </div>

        {/* Font Sections */}
        <div
          className="flex-1 overflow-y-auto p-4 space-y-3"
          style={{ background: 'var(--nv-bg-surface)' }}
        >
          <FontSectionCard
            title="全局界面字体（UI）"
            subtitle="作用于菜单栏、连接树、标签页、按钮及检查器等界面文字"
            presets={UI_FONT_PRESETS}
            fontFamily={fontSettings.uiFontFamily}
            fontSize={fontSettings.uiFontSize}
            minSize={11}
            maxSize={16}
            placeholder="输入系统已安装字体名，如 Microsoft YaHei UI, HarmonyOS Sans SC"
            selectTestId="pref-ui-font-select"
            inputTestId="pref-ui-font-input"
            rangeTestId="pref-ui-size-range"
            onFontChange={(uiFontFamily) => updateFontSettings({ uiFontFamily })}
            onSizeChange={(uiFontSize) => updateFontSettings({ uiFontSize })}
            preview={
              <div
                style={{
                  fontFamily: fontSettings.uiFontFamily,
                  fontSize: `${fontSettings.uiFontSize}px`,
                }}
                className="truncate"
              >
                菜单 · 连接树 · 标签页 · 检查器属性 · SQLGod
              </div>
            }
          />

          <FontSectionCard
            title="SQL 编辑器字体（Monaco Editor）"
            subtitle="作用于新建查询与 SQL 编辑窗口代码区、DDL 预览"
            presets={MONO_FONT_PRESETS}
            fontFamily={fontSettings.editorFontFamily}
            fontSize={fontSettings.editorFontSize}
            minSize={11}
            maxSize={22}
            placeholder="输入等宽字体名，如 JetBrains Mono, Maple Mono, Consolas"
            selectTestId="pref-editor-font-select"
            inputTestId="pref-editor-font-input"
            rangeTestId="pref-editor-size-range"
            onFontChange={(editorFontFamily) => updateFontSettings({ editorFontFamily })}
            onSizeChange={(editorFontSize) => updateFontSettings({ editorFontSize })}
            preview={
              <div
                style={{
                  fontFamily: fontSettings.editorFontFamily,
                  fontSize: `${fontSettings.editorFontSize}px`,
                }}
                className="truncate"
              >
                SELECT id, name, total_amount FROM orders WHERE status = &apos;completed&apos;;
              </div>
            }
          />

          <FontSectionCard
            title="数据网格字体（数据表与查询结果）"
            subtitle="作用于打开表网格单元格及 SQL 查询结果表格"
            presets={MONO_FONT_PRESETS}
            fontFamily={fontSettings.gridFontFamily}
            fontSize={fontSettings.gridFontSize}
            minSize={10}
            maxSize={18}
            placeholder="输入网格字体名，如 Consolas, JetBrains Mono, Microsoft YaHei UI"
            selectTestId="pref-grid-font-select"
            inputTestId="pref-grid-font-input"
            rangeTestId="pref-grid-size-range"
            onFontChange={(gridFontFamily) => updateFontSettings({ gridFontFamily })}
            onSizeChange={(gridFontSize) => updateFontSettings({ gridFontSize })}
            preview={
              <div
                style={{
                  fontFamily: fontSettings.gridFontFamily,
                  fontSize: `${fontSettings.gridFontSize}px`,
                }}
                className="space-y-0.5"
              >
                <div className="flex items-center gap-4 truncate">
                  <span>#1001</span>
                  <span>orders</span>
                  <span>completed</span>
                  <span>¥299.50</span>
                </div>
                <div className="flex items-center gap-4 truncate opacity-80">
                  <span>#1002</span>
                  <span>orders</span>
                  <span>paid</span>
                  <span>¥188.00</span>
                </div>
              </div>
            }
          />
        </div>

        {/* Footer */}
        <div
          className="px-4 py-2.5 border-t flex items-center justify-between gap-2 shrink-0"
          style={{
            background: 'var(--nv-bg-toolbar)',
            borderColor: 'var(--nv-border)',
          }}
        >
          <span className="text-[11px]" style={{ color: 'var(--nv-text-muted)' }}>
            修改实时生效并自动保存至本地
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="pref-reset-fonts-btn"
              onClick={resetFontSettings}
              className="nv-btn"
            >
              <RotateCcw size={12} /> 恢复默认字体
            </button>
            <button
              type="button"
              data-testid="pref-close-btn"
              onClick={onClose}
              className="nv-btn nv-btn-primary"
            >
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
