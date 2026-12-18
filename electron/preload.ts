import { contextBridge, ipcRenderer, webFrame } from 'electron';

export interface FileDialogOptions {
  title?: string;
  filters?: { name: string; extensions: string[] }[];
  defaultPath?: string;
  includeContent?: boolean;
}

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  openFileDialog: (opts?: FileDialogOptions) =>
    ipcRenderer.invoke('dialog:openFile', opts),
  saveFileDialog: (opts?: FileDialogOptions & { contentBase64?: string }) =>
    ipcRenderer.invoke('dialog:saveFile', opts),
  openDirectoryDialog: (opts?: { title?: string; defaultPath?: string }) =>
    ipcRenderer.invoke('dialog:openDirectory', opts),
  setZoomFactor: (factor: number) =>
    webFrame.setZoomFactor(Math.max(0.75, Math.min(1.5, factor))),
  getZoomFactor: () => webFrame.getZoomFactor(),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  onCheckForUpdates: (listener: () => void) => {
    const handler = () => listener();
    ipcRenderer.on('app:check-for-updates', handler);
    return () => {
      ipcRenderer.removeListener('app:check-for-updates', handler);
    };
  },
  updater: {
    getCapability: () => ipcRenderer.invoke('updater:getCapability'),
    getStatus: () => ipcRenderer.invoke('updater:getStatus'),
    download: () => ipcRenderer.invoke('updater:download'),
    cancel: () => ipcRenderer.invoke('updater:cancel'),
    install: () => ipcRenderer.invoke('updater:install'),
    onStatus: (listener: (status: unknown) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, status: unknown) => listener(status);
      ipcRenderer.on('updater:status', handler);
      return () => {
        ipcRenderer.removeListener('updater:status', handler);
      };
    },
  },
});
