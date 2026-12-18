import {
  isSafeHttpsUrl,
  type NativeUpdateStatus,
  type UpdaterCapability,
} from '../../shared/update';

export interface ElectronUpdaterBridge {
  getCapability: () => Promise<UpdaterCapability>;
  getStatus: () => Promise<NativeUpdateStatus>;
  download: () => Promise<{ ok: boolean; status: NativeUpdateStatus }>;
  cancel: () => Promise<{ ok: boolean }>;
  install: () => Promise<{ ok: boolean }>;
  onStatus: (listener: (status: NativeUpdateStatus) => void) => () => void;
}

export interface ElectronApiBridge {
  isElectron: boolean;
  platform?: string;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;
  openFileDialog: (opts?: {
    title?: string;
    filters?: { name: string; extensions: string[] }[];
    defaultPath?: string;
    includeContent?: boolean;
  }) => Promise<{ filePath: string; name: string; contentBase64: string } | null>;
  saveFileDialog: (opts?: {
    title?: string;
    defaultPath?: string;
    filters?: { name: string; extensions: string[] }[];
    contentBase64?: string;
  }) => Promise<{ filePath: string } | null>;
  openDirectoryDialog?: (opts?: {
    title?: string;
    defaultPath?: string;
  }) => Promise<string | null>;
  setZoomFactor?: (factor: number) => void;
  getZoomFactor?: () => number;
  openExternal?: (url: string) => Promise<boolean>;
  onCheckForUpdates?: (listener: () => void) => () => void;
  updater?: ElectronUpdaterBridge;
}

declare global {
  interface Window {
    electronAPI?: ElectronApiBridge;
  }
}

export async function apiFetch<T>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const errMsg =
      (data as { error?: string })?.error || `HTTP ${res.status} ${res.statusText}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function saveDownloadedFile(
  filename: string,
  contentBase64: string,
  mimeType: string
): Promise<void> {
  if (window.electronAPI?.saveFileDialog) {
    await window.electronAPI.saveFileDialog({
      defaultPath: filename,
      contentBase64,
    });
    return;
  }
  const binary = atob(contentBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function saveTextFile(filename: string, content: string): Promise<void> {
  const bytes = new TextEncoder().encode(content);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(binary);
  await saveDownloadedFile(filename, b64, 'text/plain;charset=utf-8');
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!isSafeHttpsUrl(url)) return;
  if (window.electronAPI?.openExternal) {
    await window.electronAPI.openExternal(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
