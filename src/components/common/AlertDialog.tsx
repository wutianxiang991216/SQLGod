import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, HelpCircle, PencilLine } from 'lucide-react';
import {
  getCurrentDialog,
  resolveCurrentDialog,
  subscribeDialog,
  type DialogRequest,
} from '../../utils/dialog';

export const AlertDialog: React.FC = () => {
  const [dialog, setDialog] = useState<DialogRequest | null>(() => getCurrentDialog());
  const [inputValue, setInputValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const cardRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    setDialog(getCurrentDialog());
    return subscribeDialog((next) => {
      setDialog(next);
    });
  }, []);

  useEffect(() => {
    if (!dialog) {
      setInputValue('');
      setError(null);
      return;
    }

    setError(null);
    if (dialog.kind === 'prompt') {
      setInputValue(dialog.options.defaultValue ?? '');
    } else {
      setInputValue('');
    }

    const raf = window.requestAnimationFrame(() => {
      if (dialog.kind === 'prompt') {
        const inputEl = inputRef.current;
        if (inputEl) {
          inputEl.focus();
          if (dialog.options.defaultValue) {
            inputEl.select();
          }
        }
      } else if (dialog.options.destructive) {
        cancelBtnRef.current?.focus();
      } else {
        confirmBtnRef.current?.focus();
      }
    });

    return () => window.cancelAnimationFrame(raf);
  }, [dialog]);

  const handleCancel = useCallback(() => {
    if (!dialog) return;
    resolveCurrentDialog(dialog.kind === 'confirm' ? false : null);
  }, [dialog]);

  const handleConfirm = useCallback(() => {
    if (!dialog) return;
    if (dialog.kind === 'confirm') {
      resolveCurrentDialog(true);
      return;
    }

    const validationError = dialog.options.validate?.(inputValue) ?? null;
    if (validationError) {
      setError(validationError);
      inputRef.current?.focus();
      return;
    }
    resolveCurrentDialog(inputValue);
  }, [dialog, inputValue]);

  useEffect(() => {
    if (!dialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleCancel();
        return;
      }
      if (e.key === 'Tab' && cardRef.current) {
        const focusables = Array.from(
          cardRef.current.querySelectorAll<HTMLElement>(
            'input:not(:disabled), button:not(:disabled)'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [dialog, handleCancel]);

  if (!dialog) return null;

  const isPrompt = dialog.kind === 'prompt';
  const isDestructive = dialog.kind === 'confirm' && Boolean(dialog.options.destructive);
  const cancelLabel = dialog.options.cancelLabel || '取消';
  const confirmLabel = dialog.options.confirmLabel || '确定';

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/35 flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          e.stopPropagation();
        }
      }}
    >
      <div
        ref={cardRef}
        data-testid="alert-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={dialog.options.message ? messageId : undefined}
        className="nv-glass nv-sheet-in w-full max-w-[360px] rounded-[14px] p-5 text-[12px] select-none"
        style={{ color: 'var(--nv-text)' }}
      >
        <div className="flex flex-col items-center text-center">
          <div
            className="w-10 h-10 rounded-[11px] flex items-center justify-center mb-3"
            style={{
              background: isDestructive
                ? 'var(--nv-diff-delete-bg)'
                : 'var(--nv-accent-soft)',
              color: isDestructive ? 'var(--nv-red)' : 'var(--nv-accent)',
            }}
          >
            {isDestructive ? (
              <AlertTriangle size={20} strokeWidth={1.75} />
            ) : isPrompt ? (
              <PencilLine size={19} strokeWidth={1.75} />
            ) : (
              <HelpCircle size={20} strokeWidth={1.75} />
            )}
          </div>

          <h2
            id={titleId}
            className="text-[14px] font-semibold leading-snug tracking-tight"
            style={{ color: 'var(--nv-text)' }}
          >
            {dialog.options.title}
          </h2>

          {dialog.options.message && (
            <p
              id={messageId}
              className="mt-1.5 text-[12px] leading-relaxed break-words"
              style={{ color: 'var(--nv-text-secondary)' }}
            >
              {dialog.options.message}
            </p>
          )}
        </div>

        {isPrompt && (
          <div className="mt-3.5">
            <input
              ref={inputRef}
              data-testid="alert-dialog-input"
              type="text"
              value={inputValue}
              placeholder={dialog.options.placeholder}
              onChange={(e) => {
                const next = e.target.value;
                setInputValue(next);
                if (error) {
                  setError(dialog.options.validate?.(next) ?? null);
                }
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  handleConfirm();
                }
              }}
              className="nv-input w-full !h-7 text-[12px]"
              style={
                error
                  ? {
                      borderColor: 'var(--nv-red)',
                      boxShadow: '0 0 0 2px color-mix(in srgb, var(--nv-red) 22%, transparent)',
                    }
                  : undefined
              }
            />
            {error && (
              <p
                className="mt-1.5 text-[11px] leading-snug"
                style={{ color: 'var(--nv-red)' }}
              >
                {error}
              </p>
            )}
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            ref={cancelBtnRef}
            type="button"
            data-testid="alert-dialog-cancel"
            onClick={handleCancel}
            className="nv-btn !h-7 w-full justify-center"
          >
            {cancelLabel}
          </button>

          <button
            ref={confirmBtnRef}
            type="button"
            data-testid="alert-dialog-confirm"
            onClick={handleConfirm}
            className={`nv-btn !h-7 w-full justify-center ${
              isDestructive ? '' : 'nv-btn-primary'
            }`}
            style={
              isDestructive
                ? {
                    background: 'var(--nv-red)',
                    borderColor: 'var(--nv-red)',
                    color: '#ffffff',
                    boxShadow: '0 1px 2px rgba(255, 59, 48, 0.25)',
                  }
                : undefined
            }
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
