const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('brogaardDesktop', {
  isDesktop: true,
  platform: process.platform,
  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  checkForUpdates: () => ipcRenderer.invoke('desktop:check-updates'),
  downloadUpdate: () => ipcRenderer.invoke('desktop:download-update'),
  installUpdate: () => ipcRenderer.invoke('desktop:install-update'),
  openReleasesPage: () => ipcRenderer.invoke('desktop:open-releases'),
  setServerMode: (payload) => ipcRenderer.invoke('desktop:set-server-mode', payload),
  setPreferences: (patch) => ipcRenderer.invoke('desktop:set-preferences', patch),
  onUpdateStatus: (listener) => {
    if (typeof listener !== 'function') return () => {};
    const handler = (_event, state) => {
      listener(state);
    };
    ipcRenderer.on('desktop:update-status', handler);
    return () => {
      ipcRenderer.removeListener('desktop:update-status', handler);
    };
  }
});
