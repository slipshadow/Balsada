const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('museDesktop', {
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close'),
  setAlwaysOnTop: (flag) => ipcRenderer.send('win:alwaysOnTop', flag),
  setCompactMode: (compact) => ipcRenderer.send('win:compactMode', compact),
  pickModelFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  secretToken: () => ipcRenderer.invoke('secrets:token'),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
});
