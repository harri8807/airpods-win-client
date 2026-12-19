const { app, BrowserWindow, Tray, Menu, ipcMain, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { NativeBridge } = require('./bridge');
const { createTrayIcon } = require('./trayIcon');
const { checkForUpdates, downloadAndInstallUpdate } = require('./updater');
const { resolveLanguage, t, localizeNativeText } = require('../shared/i18n');
const pkg = require('../../package.json');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const SETTINGS_PATH = path.join(app.getPath('userData'), 'airpods-win-settings.json');

function isMsixPackage() {
  if (process.windowsStore) return true;
  const exePath = String(process.execPath || '').toLowerCase();
  if (exePath.includes('\\windowsapps\\')) return true;
  return false;
}

const IS_STORE_BUILD = isMsixPackage();

const DEFAULT_SETTINGS = {
  inEarDetection: true,
  autoSwitchAudio: true,
  showPopupOnLidOpen: true,
  rssiThreshold: -82,
  launchAtStartup: false,
  popupAutoHideSec: 8,
  theme: 'dark',
  language: 'auto',
  autoCheckUpdate: true,
  githubRepo: 'harri8807/airpods-win-client',
  deviceTypeOverrides: {},
};

function getCurrentLang() {
  return resolveLanguage(settings.language, app.getLocale());
}

function getEnrichedSettings() {
  const systemLocale = app.getLocale();
  const authorName =
    typeof pkg.author === 'string'
      ? pkg.author
      : (pkg.author && pkg.author.name) || 'o_mesut';
  const authorUrl =
    (pkg.author && typeof pkg.author === 'object' && pkg.author.url) ||
    'https://x.com/o_mesut_';
  return {
    ...settings,
    systemLocale,
    resolvedLanguage: resolveLanguage(settings.language, systemLocale),
    appVersion: pkg.version || app.getVersion(),
    author: authorName,
    authorUrl,
    latestUpdate: latestUpdateInfo,
    isStoreBuild: IS_STORE_BUILD,
  };
}

let latestUpdateInfo = null;

let settings = { ...DEFAULT_SETTINGS };
let tray = null;
let dashboardWin = null;
let popupWin = null;
let wizardWin = null;
let bridge = null;
let isQuitting = false;
let latestBleState = null;
let latestBtDevices = [];
let latestAudioDevices = [];
let popupHideTimer = null;

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
      settings = { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(patch = {}) {
  settings = { ...settings, ...patch };
  try {
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2), 'utf-8');
  } catch {}

  if ('launchAtStartup' in patch && app.isPackaged) {
    try {
      app.setLoginItemSettings({ openAtLogin: Boolean(settings.launchAtStartup) });
    } catch {}
  }

  if (bridge && bridge.ready) {
    bridge.call('set_config', {
      inEarDetection: settings.inEarDetection,
      autoSwitchAudio: settings.autoSwitchAudio,
      rssiThreshold: settings.rssiThreshold,
    }).catch(() => {});
  }

  broadcast('app:settingsChanged', getEnrichedSettings());
  updateTrayMenu();
  return getEnrichedSettings();
}

function broadcast(channel, payload) {
  [dashboardWin, popupWin, wizardWin].forEach((win) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  });
}

function createDashboardWindow() {
  if (dashboardWin && !dashboardWin.isDestroyed()) {
    dashboardWin.show();
    dashboardWin.focus();
    return;
  }

  dashboardWin = new BrowserWindow({
    width: 440,
    height: 680,
    minWidth: 400,
    minHeight: 560,
    frame: false,
    transparent: true,
    resizable: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  dashboardWin.loadFile(path.join(PROJECT_ROOT, 'src', 'renderer', 'dashboard.html'));

  dashboardWin.once('ready-to-show', () => {
    dashboardWin.show();
  });

  dashboardWin.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      dashboardWin.hide();
    }
  });
}

function createPopupWindow() {
  if (popupWin && !popupWin.isDestroyed()) return popupWin;

  const { workArea } = screen.getPrimaryDisplay();
  const width = 360;
  const height = 278;
  const x = Math.round(workArea.x + workArea.width - width - 20);
  const y = Math.round(workArea.y + workArea.height - height - 20);

  popupWin = new BrowserWindow({
    width,
    height,
    x,
    y,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    focusable: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  popupWin.setAlwaysOnTop(true, 'floating');
  popupWin.loadFile(path.join(PROJECT_ROOT, 'src', 'renderer', 'popup.html'));
  return popupWin;
}

function showPopupWithData(data) {
  const win = createPopupWindow();
  const { workArea } = screen.getPrimaryDisplay();
  const width = 360;
  const height = 278;
  win.setBounds({
    x: Math.round(workArea.x + workArea.width - width - 20),
    y: Math.round(workArea.y + workArea.height - height - 20),
    width,
    height,
  });

  const sendData = () => {
    if (!win.isDestroyed()) {
      win.webContents.send('popup:data', {
        bleState: data.state,
        simulated: Boolean(data.simulated),
        btDevices: latestBtDevices,
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      win.showInactive();
      win.moveTop();
    }
  };

  if (win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', sendData);
  } else {
    sendData();
  }

  if (popupHideTimer) clearTimeout(popupHideTimer);
  const hideMs = Math.max(4, settings.popupAutoHideSec || 8) * 1000;
  popupHideTimer = setTimeout(() => {
    if (popupWin && !popupWin.isDestroyed()) {
      popupWin.hide();
    }
  }, hideMs);
}

function createWizardWindow() {
  if (wizardWin && !wizardWin.isDestroyed()) {
    wizardWin.show();
    wizardWin.focus();
    return;
  }

  wizardWin = new BrowserWindow({
    width: 490,
    height: 600,
    frame: false,
    transparent: true,
    resizable: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  wizardWin.loadFile(path.join(PROJECT_ROOT, 'src', 'renderer', 'wizard.html'));
  wizardWin.once('ready-to-show', () => wizardWin.show());
  wizardWin.on('closed', () => {
    wizardWin = null;
  });
}

function formatBatterySummary(ble, lang) {
  if (!ble) return null;
  const parts = [];
  if (ble.leftBattery != null) parts.push(t(lang, 'trayBattL', { v: ble.leftBattery }));
  if (ble.rightBattery != null) parts.push(t(lang, 'trayBattR', { v: ble.rightBattery }));
  if (ble.hasCase && ble.caseBattery != null) parts.push(t(lang, 'trayBattC', { v: ble.caseBattery }));
  const model = localizeNativeText(ble.modelName, lang);
  return parts.length ? `${model} · ${parts.join('  ')}` : model;
}

function isRealAppleDevice(d) {
  if (!d) return false;
  if (typeof d.isApple === 'boolean') return d.isApple;
  return Boolean(d.isAppleAudio);
}

function hasConnectedAppleDevice() {
  return latestBtDevices.some((d) => isRealAppleDevice(d) && d.connected);
}

function hasConnectedAudioDevice() {
  return latestBtDevices.some((d) => (d.isApple || d.isAudioDevice || d.isAppleAudio) && d.connected);
}

function updateTrayMenu() {
  if (!tray) return;

  const lang = getCurrentLang();
  const hasConnectedApple = hasConnectedAppleDevice();
  const hasConnectedAny = hasConnectedAudioDevice();
  tray.setImage(createTrayIcon(hasConnectedAny));

  let battLine = hasConnectedApple ? formatBatterySummary(latestBleState, lang) : null;
  if (!battLine && hasConnectedAny) {
    const activeGeneric = latestBtDevices.find((d) => d.connected && (d.isAudioDevice || d.isAppleAudio));
    if (activeGeneric) {
      battLine = activeGeneric.batteryLevel != null
        ? `${activeGeneric.name} · ${activeGeneric.batteryLevel}%`
        : activeGeneric.name;
    }
  }
  tray.setToolTip(
    battLine ? `${t(lang, 'appName')}\n${battLine}` : t(lang, 'trayTooltipDefault')
  );

  const audioDevices = latestBtDevices.filter((d) => d.isApple || d.isAudioDevice || d.isAppleAudio);
  const deviceItems = audioDevices.length
    ? audioDevices.map((dev) => ({
        label: `${dev.connected ? t(lang, 'trayConnectedPrefix') : t(lang, 'trayDisconnectedPrefix')}  ${dev.name} (${dev.connected ? t(lang, 'trayClickDisconnect') : t(lang, 'trayClickConnect')})`,
        click: async () => {
          try {
            if (dev.connected) {
              await bridge.call('disconnect_bt', { address: dev.address });
            } else {
              await bridge.call('connect_bt', { address: dev.address });
            }
            await refreshDevicesSilent();
          } catch {}
        },
      }))
    : [{ label: t(lang, 'trayNoPaired'), enabled: false }];

  const audioSubmenu = latestAudioDevices.length
    ? latestAudioDevices.map((a) => ({
        label: `${a.isDefault ? '✓ ' : '   '}${a.name}`,
        click: async () => {
          try {
            await bridge.call('set_default_audio', { id: a.id });
            await refreshDevicesSilent();
          } catch {}
        },
      }))
    : [{ label: t(lang, 'trayNoAudio'), enabled: false }];

  const template = [
    ...(battLine ? [{ label: battLine, enabled: false }, { type: 'separator' }] : []),
    ...deviceItems,
    { type: 'separator' },
    { label: t(lang, 'trayAudioMenu'), submenu: audioSubmenu },
    { label: t(lang, 'trayOpenDashboard'), click: () => createDashboardWindow() },
    { label: t(lang, 'trayOpenWizard'), click: () => createWizardWindow() },
    {
      label: t(lang, 'trayPreviewPopup'),
      click: async () => {
        try {
          await bridge.call('simulate_popup', {});
        } catch {}
      },
    },
    { type: 'separator' },
    {
      label: t(lang, 'trayInEar'),
      type: 'checkbox',
      checked: settings.inEarDetection,
      click: (item) => saveSettings({ inEarDetection: item.checked }),
    },
    {
      label: t(lang, 'trayAutoPopup'),
      type: 'checkbox',
      checked: settings.showPopupOnLidOpen,
      click: (item) => saveSettings({ showPopupOnLidOpen: item.checked }),
    },
    { type: 'separator' },
    {
      label: t(lang, 'trayQuit'),
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ];

  tray.setContextMenu(Menu.buildFromTemplate(template));
}

async function refreshDevicesSilent() {
  if (!bridge || !bridge.ready) return;
  try {
    const status = await bridge.call('get_status');
    if (status) {
      latestBtDevices = status.btDevices || [];
      latestAudioDevices = status.audioDevices || [];
      const connected = hasConnectedAppleDevice();
      if (!connected) {
        latestBleState = null;
      } else if (status.bleState) {
        latestBleState = status.bleState;
      }
      bridge.call('set_config', { hasConnectedDevice: connected }).catch(() => {});
      updateTrayMenu();
      broadcast('app:statusSync', {
        btDevices: latestBtDevices,
        audioDevices: latestAudioDevices,
        volume: status.volume || null,
        bleState: latestBleState,
      });
    }
  } catch {}
}

function setupTray() {
  tray = new Tray(createTrayIcon(false));
  tray.setToolTip(t(getCurrentLang(), 'appName'));
  tray.on('click', () => {
    if (dashboardWin && !dashboardWin.isDestroyed() && dashboardWin.isVisible()) {
      dashboardWin.hide();
    } else {
      createDashboardWindow();
    }
  });
  updateTrayMenu();
}

function setupBridge() {
  bridge = new NativeBridge(PROJECT_ROOT);

  bridge.on('ready', async () => {
    await bridge.call('set_config', {
      inEarDetection: settings.inEarDetection,
      autoSwitchAudio: settings.autoSwitchAudio,
      rssiThreshold: settings.rssiThreshold,
    }).catch(() => {});
    await refreshDevicesSilent();
  });

  bridge.on('ble_state', (data) => {
    if (data.simulated) {
      // Preview popup only — never overwrite real dashboard BLE state
      showPopupWithData(data);
      return;
    }

    const connected = hasConnectedAppleDevice();
    if (connected) {
      latestBleState = data.state;
      broadcast('ble:update', data);
      updateTrayMenu();
    }

    // Show lid-open popup if connected OR if an AirPods case is opened right next to the PC (RSSI >= -55)
    if (data.lidJustOpened && settings.showPopupOnLidOpen && (connected || (data.state && data.state.rssi >= -55))) {
      showPopupWithData(data);
    }
  });

  bridge.on('in_ear_action', (data) => {
    broadcast('ble:inEarAction', data);
  });

  bridge.start();
}

function setupIPC() {
  ipcMain.handle('bridge:getStatus', async () => {
    const status = await bridge.call('get_status');
    latestBtDevices = status.btDevices || [];
    latestAudioDevices = status.audioDevices || [];
    if (status.bleState) latestBleState = status.bleState;
    updateTrayMenu();
    return status;
  });

  ipcMain.handle('bridge:listBtDevices', async () => {
    const devs = await bridge.call('list_bt_devices');
    latestBtDevices = devs || [];
    updateTrayMenu();
    return latestBtDevices;
  });

  ipcMain.handle('bridge:connectBt', async (_e, address) => {
    const res = await bridge.call('connect_bt', { address }, 20000);
    setTimeout(() => refreshDevicesSilent(), 1200);
    return res;
  });

  ipcMain.handle('bridge:disconnectBt', async (_e, address) => {
    const res = await bridge.call('disconnect_bt', { address }, 15000);
    setTimeout(() => refreshDevicesSilent(), 1000);
    return res;
  });

  ipcMain.handle('bridge:unpairBt', async (_e, id, address) => {
    const res = await bridge.call('unpair_bt', { id, address }, 20000);
    setTimeout(() => refreshDevicesSilent(), 800);
    return res;
  });

  ipcMain.handle('bridge:scanUnpaired', async (_e, timeout = 6) => {
    return bridge.call('scan_unpaired', { timeout }, (timeout + 10) * 1000);
  });

  ipcMain.handle('bridge:pairBt', async (_e, id) => {
    const res = await bridge.call('pair_bt', { id }, 25000);
    await refreshDevicesSilent();
    return res;
  });

  ipcMain.handle('bridge:listAudioDevices', async () => {
    const devs = await bridge.call('list_audio_devices');
    latestAudioDevices = devs || [];
    updateTrayMenu();
    return latestAudioDevices;
  });

  ipcMain.handle('bridge:setDefaultAudio', async (_e, id) => {
    const res = await bridge.call('set_default_audio', { id });
    await refreshDevicesSilent();
    return res;
  });

  ipcMain.handle('bridge:getVolume', async () => {
    return bridge.call('get_volume');
  });

  ipcMain.handle('bridge:setVolume', async (_e, level) => {
    return bridge.call('set_volume', { level });
  });

  ipcMain.handle('bridge:setMute', async (_e, muted) => {
    return bridge.call('set_mute', { muted: Boolean(muted) });
  });

  ipcMain.handle('bridge:simulatePopup', async (_e, opts = {}) => {
    return bridge.call('simulate_popup', opts);
  });

  ipcMain.handle('app:getSettings', () => getEnrichedSettings());
  ipcMain.handle('app:saveSettings', (_e, patch) => saveSettings(patch));
  ipcMain.handle('app:checkUpdate', async (_e, repoOverride) => {
    if (IS_STORE_BUILD) {
      return {
        ok: false,
        storeManaged: true,
        error: getCurrentLang() === 'zh'
          ? 'Microsoft Store 版本由应用商店自动更新'
          : 'Updates are managed by Microsoft Store',
      };
    }
    const repo = repoOverride || settings.githubRepo || 'harri8807/airpods-win-client';
    const res = await checkForUpdates({
      repo,
      currentVersion: pkg.version || app.getVersion(),
      lang: getCurrentLang(),
    });
    if (res.ok) {
      latestUpdateInfo = res;
      broadcast('app:updateStatus', res);
    }
    return res;
  });
  ipcMain.handle('app:installUpdate', async (_e, updateInfo) => {
    if (IS_STORE_BUILD) {
      return {
        ok: false,
        storeManaged: true,
        error: getCurrentLang() === 'zh'
          ? 'Microsoft Store 版本由应用商店自动更新'
          : 'Updates are managed by Microsoft Store',
      };
    }
    const info = updateInfo || latestUpdateInfo;
    const res = await downloadAndInstallUpdate(info, PROJECT_ROOT, (progress) => {
      broadcast('app:updateProgress', progress);
    }, getCurrentLang());
    if (res && res.ok && res.shouldQuit) {
      setTimeout(() => {
        isQuitting = true;
        if (bridge) bridge.stop();
        app.quit();
      }, 600);
    }
    return res;
  });
  ipcMain.handle('app:openExternal', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      return shell.openExternal(url);
    }
    return null;
  });
  ipcMain.handle('app:openWizard', () => createWizardWindow());
  ipcMain.handle('app:openDashboard', () => createDashboardWindow());

  ipcMain.handle('app:closePopup', () => {
    if (popupHideTimer) clearTimeout(popupHideTimer);
    if (popupWin && !popupWin.isDestroyed()) popupWin.hide();
  });

  ipcMain.handle('app:hideWindow', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win && !win.isDestroyed()) win.hide();
  });

  ipcMain.handle('app:minimizeWindow', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win && !win.isDestroyed()) win.minimize();
  });

  ipcMain.handle('app:quit', () => {
    isQuitting = true;
    app.quit();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    createDashboardWindow();
  });

  app.whenReady().then(() => {
    loadSettings();
    setupIPC();
    setupBridge();
    setupTray();
    createDashboardWindow();
    createPopupWindow();

    setInterval(() => refreshDevicesSilent(), 10000);

    // Silent auto-check for GitHub updates 8s after launch (disabled in Microsoft Store / MSIX builds)
    if (!IS_STORE_BUILD && settings.autoCheckUpdate) {
      setTimeout(async () => {
        try {
          const res = await checkForUpdates({
            repo: settings.githubRepo || 'harri8807/airpods-win-client',
            currentVersion: pkg.version || app.getVersion(),
          });
          if (res.ok) {
            latestUpdateInfo = res;
            broadcast('app:updateStatus', res);
          }
        } catch {}
      }, 8000);
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (bridge) bridge.stop();
  });

  app.on('window-all-closed', (e) => {
    // Keep running in system tray
    e.preventDefault();
  });
}
