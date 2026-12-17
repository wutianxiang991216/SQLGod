import { contextBridge, ipcRenderer, webFrame } from 'electron';

export interface FileDialogOptions {
  title?: string;
  filters?: { name: string; extensions: string[] }[];
  defaultPath?: string;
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
  setZoomFactor: (factor: number) =>
    webFrame.setZoomFactor(Math.max(0.75, Math.min(1.5, factor))),
  getZoomFactor: () => webFrame.getZoomFactor(),
});
