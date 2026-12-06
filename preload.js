const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lkHost', {
  list: () => ipcRenderer.invoke('store:list'),
  load: id => ipcRenderer.invoke('store:load', id),
  save: (id, json) => ipcRenderer.invoke('store:save', id, json),
  remove: id => ipcRenderer.invoke('store:remove', id),
  dataDir: () => ipcRenderer.invoke('store:dataDir'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: obj => ipcRenderer.invoke('settings:set', obj),
  saveFile: opts => ipcRenderer.invoke('file:save', opts),
  openFile: opts => ipcRenderer.invoke('file:open', opts),
  openImage: () => ipcRenderer.invoke('file:openImage'),
  saveToFolder: opts => ipcRenderer.invoke('file:saveToFolder', opts),
  printPdf: opts => ipcRenderer.invoke('print:pdf', opts),
  print: () => ipcRenderer.invoke('print:print'),
  quit: () => ipcRenderer.invoke('app:quit'),
  zoom: d => ipcRenderer.invoke('app:zoom', d),
  openPath: p => ipcRenderer.invoke('app:openPath', p),
  info: () => ipcRenderer.invoke('app:info')
});
