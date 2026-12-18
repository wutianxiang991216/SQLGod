export interface ConfirmDialogOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export interface PromptDialogOptions {
  title: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  validate?: (value: string) => string | null;
}

export type DialogRequest =
  | {
      id: number;
      kind: 'confirm';
      options: ConfirmDialogOptions;
    }
  | {
      id: number;
      kind: 'prompt';
      options: PromptDialogOptions;
    };

type DialogQueueEntry =
  | {
      id: number;
      kind: 'confirm';
      options: ConfirmDialogOptions;
      resolve: (value: boolean) => void;
    }
  | {
      id: number;
      kind: 'prompt';
      options: PromptDialogOptions;
      resolve: (value: string | null) => void;
    };

let nextDialogId = 0;
let activeEntry: DialogQueueEntry | null = null;
let activePublicRequest: DialogRequest | null = null;
const pendingQueue: DialogQueueEntry[] = [];
const listeners = new Set<(dialog: DialogRequest | null) => void>();

function toPublicRequest(entry: DialogQueueEntry | null): DialogRequest | null {
  if (!entry) return null;
  if (entry.kind === 'confirm') {
    return { id: entry.id, kind: 'confirm', options: entry.options };
  }
  return { id: entry.id, kind: 'prompt', options: entry.options };
}

function emit(): void {
  activePublicRequest = toPublicRequest(activeEntry);
  for (const listener of listeners) {
    listener(activePublicRequest);
  }
}

function enqueueDialog(entry: DialogQueueEntry): void {
  if (!activeEntry) {
    activeEntry = entry;
    emit();
  } else {
    pendingQueue.push(entry);
  }
}

export function confirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    enqueueDialog({
      id: ++nextDialogId,
      kind: 'confirm',
      options,
      resolve,
    });
  });
}

export function promptDialog(options: PromptDialogOptions): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    enqueueDialog({
      id: ++nextDialogId,
      kind: 'prompt',
      options,
      resolve,
    });
  });
}

export function hasOpenDialog(): boolean {
  return activeEntry !== null;
}

export function getCurrentDialog(): DialogRequest | null {
  return activePublicRequest;
}

export function subscribeDialog(
  listener: (dialog: DialogRequest | null) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resolveCurrentDialog(result: boolean | string | null): void {
  if (!activeEntry) return;
  const settled = activeEntry;
  activeEntry = pendingQueue.shift() ?? null;
  emit();
  if (settled.kind === 'confirm') {
    settled.resolve(Boolean(result));
  } else {
    settled.resolve(typeof result === 'string' ? result : null);
  }
}
