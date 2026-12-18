import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';

export const ToastOverlay: React.FC = React.memo(() => {
  const { toasts, dismissToast } = useAppStore(
    useShallow((s) => ({
      toasts: s.toasts,
      dismissToast: s.dismissToast,
    }))
  );
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-8 right-4 z-[60] flex flex-col gap-2 max-w-[360px]">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="nv-glass nv-popover-in flex items-start gap-2.5 rounded-[12px] px-3.5 py-2.5 text-[12px]"
          style={{ color: 'var(--nv-text)' }}
        >
          <span
            className="mt-0.5 shrink-0 w-5 h-5 rounded-full flex items-center justify-center"
            style={{
              background:
                t.type === 'success'
                  ? 'var(--nv-diff-insert-bg)'
                  : t.type === 'error'
                    ? 'var(--nv-diff-delete-bg)'
                    : 'var(--nv-accent-soft)',
            }}
          >
            {t.type === 'success' ? (
              <CheckCircle2 size={13} style={{ color: 'var(--nv-green)' }} />
            ) : t.type === 'error' ? (
              <AlertCircle size={13} style={{ color: 'var(--nv-red)' }} />
            ) : (
              <Info size={13} style={{ color: 'var(--nv-accent)' }} />
            )}
          </span>
          <div className="flex-1 min-w-0">
            <div className="font-semibold" style={{ color: 'var(--nv-text)' }}>
              {t.title}
            </div>
            {t.message && (
              <div
                className="text-[11px] mt-0.5 break-words leading-snug"
                style={{ color: 'var(--nv-text-secondary)' }}
              >
                {t.message}
              </div>
            )}
          </div>
          <button
            onClick={() => dismissToast(t.id)}
            className="w-5 h-5 rounded-full flex items-center justify-center opacity-55 hover:opacity-100 hover:bg-[var(--nv-bg-toolbar-hover)] cursor-pointer transition-all"
            title="关闭"
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
});
