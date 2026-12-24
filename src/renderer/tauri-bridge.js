// Tauri 2 adapter implementing the exact window.airpodsAPI contract
// so dashboard.js, popup.js, and wizard.js run unmodified without Electron.
(function () {
  if (window.airpodsAPI || !window.__TAURI__) return;

  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;

  function makeListener(eventName) {
    return (cb) => {
      let unlistenFn = null;
      let cancelled = false;
      listen(eventName, (ev) => cb(ev.payload)).then((fn) => {
        if (cancelled) fn();
        else unlistenFn = fn;
      });
      return () => {
        cancelled = true;
        if (unlistenFn) unlistenFn();
      };
    };
  }

  window.airpodsAPI = {
    getStatus: () => invoke('bridge_get_status'),
    listBtDevices: () => invoke('bridge_list_bt_devices'),
    connectBt: (address) => invoke('bridge_connect_bt', { address }),
    disconnectBt: (address) => invoke('bridge_disconnect_bt', { address }),
    unpairBt: (id, address) => invoke('bridge_unpair_bt', { id: id || null, address: address || null }),
    scanUnpaired: (timeout) => invoke('bridge_scan_unpaired', { timeout: timeout || 6 }),
    pairBt: (id) => invoke('bridge_pair_bt', { id }),
    listAudioDevices: () => invoke('bridge_list_audio_devices'),
    setDefaultAudio: (id) => invoke('bridge_set_default_audio', { id }),
    getVolume: () => invoke('bridge_get_volume'),
    setVolume: (level) => invoke('bridge_set_volume', { level }),
    setMute: (muted) => invoke('bridge_set_mute', { muted: Boolean(muted) }),
    simulatePopup: (opts) => invoke('bridge_simulate_popup', { opts: opts || null }),

    getSettings: () => invoke('app_get_settings'),
    saveSettings: (patch) => invoke('app_save_settings', { patch: patch || {} }),
    checkUpdate: (repo) => invoke('app_check_update', { repoOverride: repo || null }),
    installUpdate: (info) => invoke('app_install_update', { updateInfo: info || null }),
    openExternal: (url) => invoke('app_open_external', { url }),
    openWizard: () => invoke('app_open_wizard'),
    openDashboard: () => invoke('app_open_dashboard'),
    closePopup: () => invoke('app_close_popup'),
    hideWindow: () => invoke('app_hide_window'),
    minimizeWindow: () => invoke('app_minimize_window'),
    quitApp: () => invoke('app_quit'),

    onBleUpdate: makeListener('ble:update'),
    onPopupData: makeListener('popup:data'),
    onInEarAction: makeListener('ble:inEarAction'),
    onSettingsChanged: makeListener('app:settingsChanged'),
    onUpdateStatus: makeListener('app:updateStatus'),
    onUpdateProgress: makeListener('app:updateProgress'),
    onStatusSync: makeListener('app:statusSync'),
  };
})();
