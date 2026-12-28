const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopBridge', {
  updateTrayTooltip: (text) => ipcRenderer.send('tray:update', text),
  notify: (title, body) => ipcRenderer.send('notify', { title, body }),
  loadCredentials: () => ipcRenderer.invoke('credentials:load'),
  saveCredentials: (credentials) => ipcRenderer.invoke('credentials:save', credentials),
  clearCredentials: () => ipcRenderer.invoke('credentials:clear'),
  openWebPortal: (url) => ipcRenderer.invoke('portal:open', url),
});
