const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('airpodsAPI', {
  getStatus: () => ipcRenderer.invoke('bridge:getStatus'),
  listBtDevices: () => ipcRenderer.invoke('bridge:listBtDevices'),
  connectBt: (address) => ipcRenderer.invoke('bridge:connectBt', address),
  disconnectBt: (address) => ipcRenderer.invoke('bridge:disconnectBt', address),
  unpairBt: (id, address) => ipcRenderer.invoke('bridge:unpairBt', id, address),
  scanUnpaired: (timeout) => ipcRenderer.invoke('bridge:scanUnpaired', timeout),
  pairBt: (id) => ipcRenderer.invoke('bridge:pairBt', id),
  listAudioDevices: () => ipcRenderer.invoke('bridge:listAudioDevices'),
  setDefaultAudio: (id) => ipcRenderer.invoke('bridge:setDefaultAudio', id),
  getVolume: () => ipcRenderer.invoke('bridge:getVolume'),
  setVolume: (level) => ipcRenderer.invoke('bridge:setVolume', level),
  setMute: (muted) => ipcRenderer.invoke('bridge:setMute', muted),
  simulatePopup: (opts) => ipcRenderer.invoke('bridge:simulatePopup', opts),

  getSettings: () => ipcRenderer.invoke('app:getSettings'),
  saveSettings: (patch) => ipcRenderer.invoke('app:saveSettings', patch),
  checkUpdate: (repo) => ipcRenderer.invoke('app:checkUpdate', repo),
  installUpdate: (info) => ipcRenderer.invoke('app:installUpdate', info),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  openWizard: () => ipcRenderer.invoke('app:openWizard'),
  openDashboard: () => ipcRenderer.invoke('app:openDashboard'),
  closePopup: () => ipcRenderer.invoke('app:closePopup'),
  hideWindow: () => ipcRenderer.invoke('app:hideWindow'),
  minimizeWindow: () => ipcRenderer.invoke('app:minimizeWindow'),
  quitApp: () => ipcRenderer.invoke('app:quit'),

  onBleUpdate: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('ble:update', handler);
    return () => ipcRenderer.removeListener('ble:update', handler);
  },
  onPopupData: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('popup:data', handler);
    return () => ipcRenderer.removeListener('popup:data', handler);
  },
  onInEarAction: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('ble:inEarAction', handler);
    return () => ipcRenderer.removeListener('ble:inEarAction', handler);
  },
  onSettingsChanged: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('app:settingsChanged', handler);
    return () => ipcRenderer.removeListener('app:settingsChanged', handler);
  },
  onUpdateStatus: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('app:updateStatus', handler);
    return () => ipcRenderer.removeListener('app:updateStatus', handler);
  },
  onUpdateProgress: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('app:updateProgress', handler);
    return () => ipcRenderer.removeListener('app:updateProgress', handler);
  },
  onStatusSync: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('app:statusSync', handler);
    return () => ipcRenderer.removeListener('app:statusSync', handler);
  },
});
