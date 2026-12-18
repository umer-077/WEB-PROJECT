const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('brewDesktop', {
  isElectron: true,
  getAutoStart: () => ipcRenderer.invoke('app:get-autostart'),
  setAutoStart: enabled => ipcRenderer.invoke('app:set-autostart', Boolean(enabled)),
});
