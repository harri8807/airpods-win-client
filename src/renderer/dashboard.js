const $ = (id) => document.getElementById(id);
const i18n = window.AirPodsI18n;

let currentBtDevices = [];
let currentAudioDevices = [];
let currentBleState = null;
let currentTheme = 'dark';
let currentLangPref = 'auto';
let currentLang = i18n.resolveLanguage('auto');
let currentVersion = '1.0.4';
let currentAuthor = 'o_mesut';
let currentAuthorUrl = 'https://x.com/o_mesut_';
let deviceTypeOverrides = {};
let currentVolume = null;
let currentVolumeMuted = false;
let isDraggingVolume = false;
let lastVolumeSentAt = 0;
let volumeThrottleTimer = null;
let latestUpdateInfo = null;
let toastTimer = null;

function tr(key, vars) {
  return i18n.t(currentLang, key, vars);
}

function locNative(text) {
  return i18n.localizeNativeText(text, currentLang);
}

function applyLanguage(pref, resolvedLang) {
  currentLangPref = pref || 'auto';
  currentLang = resolvedLang || i18n.resolveLanguage(currentLangPref);
  document.documentElement.lang = currentLang === 'zh' ? 'zh-CN' : 'en';
  document.title = tr('appName');

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    el.textContent = tr(key);
  });

  $('btnMinimize').title = tr('minimize');
  $('btnHide').title = tr('hideToTray');
  $('btnQuickLang').textContent = currentLang === 'zh' ? '中' : 'EN';
  $('btnQuickLang').title = tr('switchLangTooltip');
  $('btnToggleTheme').title = currentTheme === 'light' ? tr('switchToDark') : tr('switchToLight');

  $('btnLangAuto').className = `btn btn-xs ${currentLangPref === 'auto' ? 'btn-primary' : 'btn-secondary'}`;
  $('btnLangEn').className = `btn btn-xs ${currentLangPref === 'en' ? 'btn-primary' : 'btn-secondary'}`;
  $('btnLangZh').className = `btn btn-xs ${currentLangPref === 'zh' ? 'btn-primary' : 'btn-secondary'}`;

  $('footerVersion').textContent = tr('footerText', { ver: currentVersion, author: currentAuthor });

  renderHero();
  renderBtDevices();
  renderAudioDevices();
  renderVolume();
  renderDetails();
  if (latestUpdateInfo) renderUpdateInfo(latestUpdateInfo);
}

function applyTheme(theme) {
  currentTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', currentTheme);
  const toggleBtn = $('btnToggleTheme');
  if (toggleBtn) {
    toggleBtn.textContent = currentTheme === 'light' ? '🌙' : '☀️';
    toggleBtn.title = currentTheme === 'light' ? tr('switchToDark') : tr('switchToLight');
  }
  const btnDark = $('btnThemeDark');
  const btnLight = $('btnThemeLight');
  if (btnDark && btnLight) {
    btnDark.className = `btn btn-xs ${currentTheme === 'dark' ? 'btn-primary' : 'btn-secondary'}`;
    btnLight.className = `btn btn-xs ${currentTheme === 'light' ? 'btn-primary' : 'btn-secondary'}`;
  }
}

function showToast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isDeviceApple(dev) {
  if (!dev) return false;
  if (typeof dev.isApple === 'boolean') return dev.isApple;
  return Boolean(dev.isAppleAudio);
}

function getDeviceType(dev) {
  if (!dev) return 'airpods';
  if (isDeviceApple(dev)) return 'airpods';
  const mac = dev.address;
  if (mac && deviceTypeOverrides && deviceTypeOverrides[mac]) {
    return deviceTypeOverrides[mac];
  }
  if (dev.deviceType) return dev.deviceType;
  return dev.isAudioDevice ? 'headphones' : 'other';
}

async function toggleGenericDeviceType(dev) {
  if (!dev || !dev.address || isDeviceApple(dev)) return;
  const cur = getDeviceType(dev);
  const next = cur === 'speaker' ? 'headphones' : 'speaker';
  deviceTypeOverrides = { ...deviceTypeOverrides, [dev.address]: next };
  await window.airpodsAPI.saveSettings({ deviceTypeOverrides });
  renderHero();
  renderBtDevices();
  renderDetails();
}

function getPrimaryBtDevice() {
  return (
    currentBtDevices.find((d) => isDeviceApple(d) && d.connected) ||
    currentBtDevices.find((d) => (d.isAudioDevice || d.isAppleAudio) && d.connected) ||
    currentBtDevices.find((d) => isDeviceApple(d)) ||
    currentBtDevices.find((d) => d.isAudioDevice || d.isAppleAudio) ||
    null
  );
}

function renderHero() {
  const primaryBt = getPrimaryBtDevice();
  const isApple = isDeviceApple(primaryBt);
  const devType = getDeviceType(primaryBt);
  const connected = Boolean(primaryBt && primaryBt.connected);
  const ble = connected && isApple ? currentBleState : null;

  $('brandDot').className = `brand-dot ${connected ? '' : 'idle'}`;

  if (connected && ble) {
    $('heroModelName').textContent = primaryBt.name;
    const modelPrefix = `${locNative(ble.modelName)} · `;
    $('heroSubtitle').textContent = ble.lidOpen
      ? tr('heroLidOpenSub', { prefix: modelPrefix, rssi: ble.rssi })
      : tr('heroLiveSyncSub', { prefix: modelPrefix, rssi: ble.rssi });
    $('heroIllustration').innerHTML = window.AirPodsIcons.airpodsSVG(ble.modelType, ble.lidOpen);
  } else if (primaryBt && isApple) {
    $('heroModelName').textContent = primaryBt.name;
    $('heroSubtitle').textContent = connected
      ? tr('heroConnectedWaitingSub')
      : tr('heroDisconnectedSub');
    $('heroIllustration').innerHTML = window.AirPodsIcons.airpodsSVG('airpods_pro', true);
  } else if (primaryBt) {
    $('heroModelName').textContent = primaryBt.name;
    if (devType === 'speaker') {
      $('heroSubtitle').textContent = connected
        ? tr('heroSpeakerConnectedSub')
        : tr('heroSpeakerDisconnectedSub');
      $('heroIllustration').innerHTML = window.AirPodsIcons.speakerSVG(connected);
    } else if (devType === 'headphones') {
      $('heroSubtitle').textContent = connected
        ? tr('heroHeadphonesConnectedSub')
        : tr('heroHeadphonesDisconnectedSub');
      $('heroIllustration').innerHTML = window.AirPodsIcons.headphonesSVG(connected);
    } else {
      $('heroSubtitle').textContent = connected
        ? tr('heroGenericConnectedSub')
        : tr('heroGenericDisconnectedSub');
      $('heroIllustration').innerHTML = window.AirPodsIcons.headphonesSVG(connected);
    }
  } else {
    $('heroModelName').textContent = tr('heroNotConnectedTitle');
    $('heroSubtitle').textContent = tr('heroNotConnectedSub');
    $('heroIllustration').innerHTML = window.AirPodsIcons.airpodsSVG('airpods_pro', true);
  }

  const pill = $('heroStatusPill');
  if (connected) {
    pill.textContent = tr('pillConnected');
    pill.className = 'status-pill connected';
  } else if (primaryBt) {
    pill.textContent = tr('pillDisconnected');
    pill.className = 'status-pill';
  } else {
    pill.textContent = tr('pillUnpaired');
    pill.className = 'status-pill';
  }

  const batteryRow = $('batteryRow');
  const singleBatteryRow = $('singleBatteryRow');

  if (!primaryBt || isApple) {
    batteryRow.style.display = '';
    singleBatteryRow.style.display = 'none';
    $('ringLeft').innerHTML = window.AirPodsIcons.batteryRingSVG(
      ble ? ble.leftBattery : null,
      Boolean(ble && ble.leftCharging)
    );
    $('ringRight').innerHTML = window.AirPodsIcons.batteryRingSVG(
      ble ? ble.rightBattery : null,
      Boolean(ble && ble.rightCharging)
    );
    $('ringCase').innerHTML = window.AirPodsIcons.batteryRingSVG(
      ble && ble.hasCase ? ble.caseBattery : null,
      Boolean(ble && ble.caseCharging)
    );
    $('inEarLeft').style.display = ble && ble.leftInEar ? 'inline-block' : 'none';
    $('inEarRight').style.display = ble && ble.rightInEar ? 'inline-block' : 'none';
  } else {
    batteryRow.style.display = 'none';
    const switchLabel = devType === 'speaker' ? tr('btnSwitchToHeadphones') : tr('btnSwitchToSpeaker');
    const switchBtnHtml = `<button id="btnToggleDevType" class="type-switch-chip" type="button">${escapeHtml(switchLabel)}</button>`;
    if (connected && primaryBt.batteryLevel != null) {
      singleBatteryRow.style.display = 'flex';
      singleBatteryRow.innerHTML = `
        <div class="batt-item">
          ${window.AirPodsIcons.batteryRingSVG(primaryBt.batteryLevel, false)}
          <div class="batt-label">${escapeHtml(tr('deviceBatteryLabel'))}</div>
          ${switchBtnHtml}
        </div>
      `;
    } else if (connected) {
      singleBatteryRow.style.display = 'flex';
      singleBatteryRow.innerHTML = `
        <div class="generic-audio-stack">
          <span class="generic-audio-note">${escapeHtml(tr('genericAudioNote'))}</span>
          ${switchBtnHtml}
        </div>
      `;
    } else {
      singleBatteryRow.style.display = 'flex';
      singleBatteryRow.innerHTML = switchBtnHtml;
    }
    const toggleBtn = $('btnToggleDevType');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => toggleGenericDeviceType(primaryBt));
    }
  }

  const primaryBtn = $('btnPrimaryConnect');
  if (!primaryBt) {
    primaryBtn.textContent = tr('btnFirstPair');
    primaryBtn.className = 'btn btn-primary';
    primaryBtn.onclick = () => window.airpodsAPI.openWizard();
  } else if (connected) {
    primaryBtn.textContent = tr('btnDisconnectName', { name: primaryBt.name });
    primaryBtn.className = 'btn btn-danger';
    primaryBtn.onclick = () => toggleBtConnection(primaryBt);
  } else {
    primaryBtn.textContent = tr('btnConnectName', { name: primaryBt.name });
    primaryBtn.className = 'btn btn-primary';
    primaryBtn.onclick = () => toggleBtConnection(primaryBt);
  }
}

async function toggleBtConnection(dev) {
  try {
    showToast(dev.connected ? tr('toastDisconnecting', { name: dev.name }) : tr('toastConnecting', { name: dev.name }));
    if (dev.connected) {
      await window.airpodsAPI.disconnectBt(dev.address);
      showToast(tr('toastDisconnected', { name: dev.name }));
    } else {
      await window.airpodsAPI.connectBt(dev.address);
      showToast(tr('toastConnected', { name: dev.name }));
    }
    setTimeout(refreshAll, 1200);
  } catch (err) {
    showToast(tr('toastActionFailed', { err: err.message || 'Bluetooth error' }));
  }
}

async function forgetBtDevice(dev) {
  const confirmed = window.confirm(tr('confirmForget', { name: dev.name }));
  if (!confirmed) return;

  try {
    showToast(tr('toastForgetting', { name: dev.name }));
    await window.airpodsAPI.unpairBt(dev.id, dev.address);
    showToast(tr('toastForgotten', { name: dev.name }));
    setTimeout(refreshAll, 900);
  } catch (err) {
    const cleanMsg = String(err.message || err).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '');
    showToast(tr('toastForgetFailed', { err: cleanMsg || 'Retry' }));
  }
}

function renderBtDevices() {
  const list = $('btList');
  if (!currentBtDevices.length) {
    list.innerHTML = `<div class="empty-hint">${escapeHtml(tr('emptyPaired'))}</div>`;
    return;
  }

  list.innerHTML = '';
  currentBtDevices.forEach((dev) => {
    const devType = getDeviceType(dev);
    const icon = devType === 'speaker' ? '🔊' : (devType === 'airpods' || devType === 'headphones' ? '🎧' : '📶');
    const battSuffix = dev.connected && !isDeviceApple(dev) && dev.batteryLevel != null ? ` · ${dev.batteryLevel}%` : '';
    const row = document.createElement('div');
    row.className = `list-item ${dev.connected ? 'active' : ''}`;
    row.innerHTML = `
      <div class="item-left">
        <div class="item-icon">${icon}</div>
        <div class="item-meta">
          <div class="item-name">${escapeHtml(dev.name)}</div>
          <div class="item-sub">${dev.connected ? tr('subConnected') : tr('subPairedDisconnected')}${battSuffix} · ${escapeHtml(dev.address)}</div>
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">
        <button class="btn btn-xs btn-toggle ${dev.connected ? 'btn-danger' : 'btn-primary'}">
          ${dev.connected ? tr('btnDisconnect') : tr('btnConnect')}
        </button>
        <button class="btn btn-xs btn-secondary btn-forget" title="${escapeHtml(tr('btnForgetTooltip'))}">
          ${tr('btnForget')}
        </button>
      </div>
    `;
    row.querySelector('.btn-toggle').addEventListener('click', () => toggleBtConnection(dev));
    row.querySelector('.btn-forget').addEventListener('click', () => forgetBtDevice(dev));
    list.appendChild(row);
  });
}

function renderAudioDevices() {
  const list = $('audioList');
  if (!currentAudioDevices.length) {
    list.innerHTML = `<div class="empty-hint">${escapeHtml(tr('emptyAudio'))}</div>`;
    return;
  }

  list.innerHTML = '';
  currentAudioDevices.forEach((dev) => {
    const row = document.createElement('div');
    row.className = `list-item clickable ${dev.isDefault ? 'active' : ''}`;
    row.innerHTML = `
      <div class="item-left">
        <div class="item-icon">${dev.isAppleAudio ? '🎧' : '🔊'}</div>
        <div class="item-meta">
          <div class="item-name">${escapeHtml(dev.name)}</div>
          <div class="item-sub">${dev.isDefault ? tr('audioDefault') : tr('audioClickSet')}</div>
        </div>
      </div>
      <span style="font-size:14px;color:${dev.isDefault ? '#0a84ff' : 'transparent'};font-weight:700;">✓</span>
    `;
    row.addEventListener('click', async () => {
      if (dev.isDefault) return;
      try {
        await window.airpodsAPI.setDefaultAudio(dev.id);
        showToast(tr('toastAudioSwitched', { name: dev.name }));
        await refreshAudioOnly();
      } catch (err) {
        showToast(tr('toastAudioSwitchFail', { err: err.message }));
      }
    });
    list.appendChild(row);
  });
}

function kvRow(key, valHtml, mono = false) {
  return `
    <div class="kv-row">
      <span class="kv-key">${escapeHtml(key)}</span>
      <span class="kv-val ${mono ? 'mono' : ''}">${valHtml}</span>
    </div>
  `;
}

function rssiQualityBadge(rssi) {
  if (rssi == null) return `<span class="badge-tag">${escapeHtml(tr('valNoSignal'))}</span>`;
  if (rssi >= -55) return `<span class="badge-tag green">${escapeHtml(tr('valRssiExcellent', { rssi }))}</span>`;
  if (rssi >= -68) return `<span class="badge-tag blue">${escapeHtml(tr('valRssiGood', { rssi }))}</span>`;
  return `<span class="badge-tag orange">${escapeHtml(tr('valRssiWeak', { rssi }))}</span>`;
}

function formatPodDetail(batt, charging, inEar) {
  if (batt == null) return `<span style="color:var(--text-tertiary)">${escapeHtml(tr('valUnreported'))}</span>`;
  const parts = [`<b>${batt}%</b>`];
  if (charging) parts.push(`<span class="badge-tag green">${escapeHtml(tr('valCharging'))}</span>`);
  if (inEar === true) parts.push(`<span class="badge-tag blue">${escapeHtml(tr('valInEar'))}</span>`);
  else if (inEar === false) parts.push(`<span class="badge-tag">${escapeHtml(tr('valNotInEar'))}</span>`);
  return parts.join(' ');
}

function renderDetails() {
  const primaryBt = getPrimaryBtDevice() || currentBtDevices[0] || null;
  const isApple = isDeviceApple(primaryBt);
  const devType = getDeviceType(primaryBt);
  const connected = Boolean(primaryBt && primaryBt.connected);
  const ble = connected && isApple ? currentBleState : null;

  const typeLabel =
    devType === 'speaker'
      ? tr('valTypeSpeaker')
      : (devType === 'headphones' ? tr('valTypeHeadphones') : tr('valTypeGeneric'));

  const idRows = [
    kvRow(tr('kvDeviceName'), escapeHtml(primaryBt ? primaryBt.name : (ble ? locNative(ble.modelName) : tr('valNotConnected')))),
  ];

  if (isApple || !primaryBt) {
    idRows.push(
      kvRow(tr('kvModel'), escapeHtml(ble ? locNative(ble.modelName) : tr('valWaitingBle'))),
      kvRow(tr('kvModelId'), escapeHtml(ble ? ble.modelId : '--'), true)
    );
  } else {
    idRows.push(kvRow(tr('kvDeviceType'), escapeHtml(typeLabel)));
    if (connected && primaryBt.batteryLevel != null) {
      idRows.push(kvRow(tr('kvBattery'), `<b>${primaryBt.batteryLevel}%</b>`));
    }
  }

  idRows.push(
    kvRow(
      tr('kvConnStatus'),
      primaryBt && primaryBt.connected
        ? `<span class="badge-tag green">${escapeHtml(tr('valClassicConnected'))}</span>`
        : (primaryBt ? `<span class="badge-tag">${escapeHtml(tr('subPairedDisconnected'))}</span>` : `<span class="badge-tag">${escapeHtml(tr('pillUnpaired'))}</span>`)
    ),
    kvRow(tr('kvClassicMac'), escapeHtml(primaryBt ? primaryBt.address : '--'), true)
  );

  if (isApple || !primaryBt) {
    idRows.push(kvRow(tr('kvBleRpa'), escapeHtml(ble ? ble.address : '--'), true));
  }

  idRows.push(
    kvRow(tr('kvVendor'), escapeHtml(primaryBt ? locNative(primaryBt.appleVendorId || '0x004C (Apple Inc.)') : (ble ? '0x004C (Apple Inc.)' : '--'))),
    kvRow(tr('kvCod'), escapeHtml(primaryBt ? locNative(primaryBt.classLabel || '--') : '--')),
    kvRow(tr('kvSystemId'), escapeHtml(primaryBt ? primaryBt.id : '--'), true)
  );

  $('detailsIdentity').innerHTML = idRows.join('');

  const sensorsCard = $('cardDetailsSensors');
  const rawHexCard = $('cardDetailsRawHex');
  if (primaryBt && !isApple) {
    if (sensorsCard) sensorsCard.style.display = 'none';
    if (rawHexCard) rawHexCard.style.display = 'none';
  } else {
    if (sensorsCard) sensorsCard.style.display = '';
    if (rawHexCard) rawHexCard.style.display = '';
  }

  if (ble) {
    const syncTime = new Date(ble.timestamp * 1000).toLocaleTimeString(currentLang === 'zh' ? 'zh-CN' : 'en-US', { hour12: false });
    $('detailsBleAge').textContent = tr('valSyncAt', { time: syncTime });
    const sensorRows = [
      kvRow(tr('kvRssi'), rssiQualityBadge(ble.rssi)),
      kvRow(tr('kvLeftStatus'), formatPodDetail(ble.leftBattery, ble.leftCharging, ble.leftInEar)),
      kvRow(tr('kvRightStatus'), formatPodDetail(ble.rightBattery, ble.rightCharging, ble.rightInEar)),
      kvRow(
        tr('kvCaseStatus'),
        ble.hasCase
          ? (ble.caseBattery != null
              ? `<b>${ble.caseBattery}%</b> ${ble.caseBatteryCached ? `<span class="badge-tag">${escapeHtml(tr('valCached'))}</span>` : (ble.caseCharging ? `<span class="badge-tag green">${escapeHtml(tr('valCharging'))}</span>` : `<span class="badge-tag">${escapeHtml(tr('valRealtime'))}</span>`)}`
              : `<span style="color:var(--text-tertiary)">${escapeHtml(tr('valCaseNeedInCase'))}</span>`)
          : escapeHtml(tr('valNoCase'))
      ),
      kvRow(
        tr('kvLidStatus'),
        !ble.caseConnected
          ? `<span class="badge-tag">${escapeHtml(tr('valOutOfCase'))}</span>`
          : (ble.lidOpen
              ? `<span class="badge-tag blue">${escapeHtml(tr('valLidOpen'))}</span> <span class="badge-tag">${escapeHtml(tr('valLidCount', { n: ble.lidCounter }))}</span>`
              : `<span class="badge-tag">${escapeHtml(tr('valLidClosed'))}</span> <span class="badge-tag">${escapeHtml(tr('valLidCount', { n: ble.lidCounter }))}</span>`)
      ),
      kvRow(tr('kvBroadcastSide'), escapeHtml(locNative(ble.broadcastSide || '--'))),
      kvRow(tr('kvProtoBytes'), `${escapeHtml(ble.statusHex || '--')} / Lid ${escapeHtml(ble.lidHex || '--')}`, true),
    ];
    $('detailsSensors').innerHTML = sensorRows.join('');
    const spacedHex = (ble.rawHex || '').replace(/(.{2})/g, '$1 ').trim();
    $('detailsRawHex').textContent = spacedHex || '--';
  } else {
    $('detailsBleAge').textContent = connected ? tr('valWaitingBroadcast') : tr('valNotConnected');
    $('detailsSensors').innerHTML = connected
      ? `<div class="empty-hint">${escapeHtml(tr('emptySensorsConnected'))}</div>`
      : `<div class="empty-hint">${escapeHtml(tr('emptySensorsDisconnected'))}</div>`;
    $('detailsRawHex').textContent = connected ? tr('emptyHexConnected') : tr('emptyHexDisconnected');
  }

  const relatedAudio = currentAudioDevices.filter((a) => a.isAppleAudio);
  const audioSource = relatedAudio.length ? relatedAudio : currentAudioDevices;
  if (!audioSource.length) {
    $('detailsAudio').innerHTML = `<div class="empty-hint">${escapeHtml(tr('emptyAudioDetails'))}</div>`;
  } else {
    $('detailsAudio').innerHTML = audioSource
      .map((a) =>
        kvRow(
          a.isDefault ? tr('audioRoleDefault') : (a.name.toLowerCase().includes('hands-free') ? tr('audioRoleHfp') : tr('audioRoleStereo')),
          `${escapeHtml(a.name)}<div style="font-size:10.5px;color:var(--text-tertiary);font-family:Consolas,monospace;margin-top:2px;">${escapeHtml(a.id)}</div>`
        )
      )
      .join('');
  }
}

function renderVolume() {
  const ctrl = $('volumeControl');
  const slider = $('volumeSlider');
  const fill = $('volumeFill');
  const valEl = $('volumeValue');
  const muteBtn = $('btnVolumeMute');
  if (!ctrl || !slider || !fill || !valEl || !muteBtn) return;

  const hasVal = typeof currentVolume === 'number' && !Number.isNaN(currentVolume);
  const pct = hasVal ? Math.max(0, Math.min(100, Math.round(currentVolume))) : 0;
  const muted = Boolean(currentVolumeMuted);

  ctrl.classList.toggle('muted', muted || pct === 0);
  fill.style.width = `${pct}%`;
  slider.setAttribute('aria-valuenow', String(pct));

  if (!hasVal) {
    valEl.textContent = '--';
    muteBtn.textContent = '🔊';
  } else if (muted) {
    valEl.textContent = tr('volumeMuted');
    muteBtn.textContent = '🔇';
  } else {
    valEl.textContent = `${pct}%`;
    muteBtn.textContent = pct === 0 ? '🔇' : (pct <= 33 ? '🔈' : (pct <= 66 ? '🔉' : '🔊'));
  }
}

function applyVolumeFromState(vol) {
  if (!vol || !vol.ok || typeof vol.level !== 'number') return;
  if (isDraggingVolume) return;
  currentVolume = vol.level;
  currentVolumeMuted = Boolean(vol.muted);
  renderVolume();
}

function sendVolumeThrottled(level, immediate = false) {
  const clamped = Math.max(0, Math.min(100, Math.round(level)));
  currentVolume = clamped;
  if (clamped > 0 && currentVolumeMuted) {
    currentVolumeMuted = false;
  }
  renderVolume();

  const now = Date.now();
  const elapsed = now - lastVolumeSentAt;
  if (immediate || elapsed >= 40) {
    clearTimeout(volumeThrottleTimer);
    volumeThrottleTimer = null;
    lastVolumeSentAt = now;
    window.airpodsAPI.setVolume(clamped).catch(() => {});
  } else if (!volumeThrottleTimer) {
    volumeThrottleTimer = setTimeout(() => {
      volumeThrottleTimer = null;
      lastVolumeSentAt = Date.now();
      window.airpodsAPI.setVolume(currentVolume).catch(() => {});
    }, 40 - elapsed);
  }
}

function bindVolumeEvents() {
  const ctrl = $('volumeControl');
  const slider = $('volumeSlider');
  const muteBtn = $('btnVolumeMute');
  if (!ctrl || !slider || !muteBtn) return;

  const calcLevelFromClientX = (clientX) => {
    const rect = slider.getBoundingClientRect();
    if (!rect.width) return currentVolume ?? 50;
    const ratio = (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(100, Math.round(ratio * 100)));
  };

  slider.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    isDraggingVolume = true;
    ctrl.classList.add('dragging');
    try {
      slider.setPointerCapture(e.pointerId);
    } catch {}
    sendVolumeThrottled(calcLevelFromClientX(e.clientX), true);
  });

  slider.addEventListener('pointermove', (e) => {
    if (!isDraggingVolume) return;
    sendVolumeThrottled(calcLevelFromClientX(e.clientX), false);
  });

  const finishDrag = (e) => {
    if (!isDraggingVolume) return;
    isDraggingVolume = false;
    ctrl.classList.remove('dragging');
    try {
      if (slider.hasPointerCapture(e.pointerId)) {
        slider.releasePointerCapture(e.pointerId);
      }
    } catch {}
    sendVolumeThrottled(calcLevelFromClientX(e.clientX), true);
  };

  slider.addEventListener('pointerup', finishDrag);
  slider.addEventListener('pointercancel', finishDrag);

  ctrl.addEventListener('wheel', (e) => {
    e.preventDefault();
    const base = typeof currentVolume === 'number' ? currentVolume : 50;
    const delta = e.deltaY < 0 ? 4 : -4;
    sendVolumeThrottled(base + delta, true);
  }, { passive: false });

  slider.addEventListener('keydown', (e) => {
    const base = typeof currentVolume === 'number' ? currentVolume : 50;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      sendVolumeThrottled(base + 2, true);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      sendVolumeThrottled(base - 2, true);
    } else if (e.key.toLowerCase() === 'm') {
      e.preventDefault();
      muteBtn.click();
    }
  });

  muteBtn.addEventListener('click', async () => {
    const nextMuted = !currentVolumeMuted;
    currentVolumeMuted = nextMuted;
    renderVolume();
    try {
      const res = await window.airpodsAPI.setMute(nextMuted);
      applyVolumeFromState(res);
    } catch {}
  });
}

async function refreshAudioOnly() {
  try {
    const [devs, vol] = await Promise.all([
      window.airpodsAPI.listAudioDevices(),
      window.airpodsAPI.getVolume().catch(() => null),
    ]);
    currentAudioDevices = devs || [];
    applyVolumeFromState(vol);
    renderAudioDevices();
    renderDetails();
  } catch {}
}

async function refreshAll() {
  try {
    const status = await window.airpodsAPI.getStatus();
    currentBtDevices = status.btDevices || [];
    currentAudioDevices = status.audioDevices || [];
    currentBleState = status.bleState || null;
    applyVolumeFromState(status.volume);
    renderHero();
    renderBtDevices();
    renderAudioDevices();
    renderVolume();
    renderDetails();
  } catch {}
}

function renderUpdateInfo(info) {
  if (!info) return;
  latestUpdateInfo = info;
  const banner = $('updateBanner');

  if (!info.ok || !info.hasUpdate) {
    banner.classList.remove('show');
    return;
  }

  $('updateBannerTitle').textContent = tr('updateFoundTitle', { ver: info.latestVersion });
  $('updateBannerSub').textContent = info.asset
    ? tr('updateFoundSubAsset', { name: info.asset.name })
    : tr('updateFoundSubFallback');
  if (info.notes) {
    $('updateNotes').textContent = info.notes;
    $('updateNotes').style.display = 'block';
  } else {
    $('updateNotes').style.display = 'none';
  }
  banner.classList.add('show');
}

async function loadSettings() {
  const s = await window.airpodsAPI.getSettings();
  $('optInEar').checked = Boolean(s.inEarDetection);
  $('optPopup').checked = Boolean(s.showPopupOnLidOpen);
  $('optAutoAudio').checked = Boolean(s.autoSwitchAudio);
  $('optStartup').checked = Boolean(s.launchAtStartup);
  $('optAutoUpdate').checked = s.autoCheckUpdate !== false;

  currentVersion = s.appVersion || '1.0.4';
  currentAuthor = s.author || 'o_mesut';
  currentAuthorUrl = s.authorUrl || 'https://x.com/o_mesut_';
  deviceTypeOverrides = (s.deviceTypeOverrides && typeof s.deviceTypeOverrides === 'object') ? s.deviceTypeOverrides : {};
  $('appVersionBadge').textContent = `v${currentVersion}`;
  $('aboutVersion').textContent = `v${currentVersion}`;
  const aboutAuthorEl = $('aboutAuthor');
  aboutAuthorEl.textContent = currentAuthor;
  aboutAuthorEl.setAttribute('href', currentAuthorUrl);
  aboutAuthorEl.setAttribute('title', currentAuthorUrl);

  applyTheme(s.theme || 'dark');
  applyLanguage(s.language || 'auto', s.resolvedLanguage);

  if (s.isStoreBuild) {
    const autoUpdateRow = $('settingAutoUpdateRow');
    if (autoUpdateRow) autoUpdateRow.style.display = 'none';
    const checkBtn = $('btnCheckUpdate');
    if (checkBtn) checkBtn.style.display = 'none';
    const banner = $('updateBanner');
    if (banner) banner.style.display = 'none';
  } else if (s.latestUpdate) {
    renderUpdateInfo(s.latestUpdate);
  }
}

function switchTab(tab) {
  const isControl = tab === 'control';
  $('tabControlBtn').classList.toggle('active', isControl);
  $('tabDetailsBtn').classList.toggle('active', !isControl);
  $('panelControl').classList.toggle('active', isControl);
  $('panelDetails').classList.toggle('active', !isControl);
  if (!isControl) renderDetails();
}

function setLanguagePreference(pref) {
  window.airpodsAPI.saveSettings({ language: pref }).then((updated) => {
    applyLanguage(pref, updated && updated.resolvedLanguage);
    showToast(tr('toastLangChanged'));
  });
}

function bindEvents() {
  bindVolumeEvents();

  $('tabControlBtn').addEventListener('click', () => switchTab('control'));
  $('tabDetailsBtn').addEventListener('click', () => switchTab('details'));
  $('btnRefreshDetails').addEventListener('click', async () => {
    await refreshAll();
    showToast(tr('toastRefreshedDetails'));
  });
  $('btnCopyHex').addEventListener('click', async () => {
    const hex = currentBleState && currentBleState.rawHex ? currentBleState.rawHex : '';
    if (!hex) {
      showToast(tr('toastNoHex'));
      return;
    }
    try {
      await navigator.clipboard.writeText(hex);
      showToast(tr('toastHexCopied'));
    } catch {
      showToast(tr('toastCopyFail'));
    }
  });

  $('btnQuickLang').addEventListener('click', () => {
    const next = currentLang === 'zh' ? 'en' : 'zh';
    setLanguagePreference(next);
  });
  $('btnLangAuto').addEventListener('click', () => setLanguagePreference('auto'));
  $('btnLangEn').addEventListener('click', () => setLanguagePreference('en'));
  $('btnLangZh').addEventListener('click', () => setLanguagePreference('zh'));

  $('btnToggleTheme').addEventListener('click', () => {
    const next = currentTheme === 'light' ? 'dark' : 'light';
    applyTheme(next);
    window.airpodsAPI.saveSettings({ theme: next });
    showToast(next === 'light' ? tr('toastThemeLight') : tr('toastThemeDark'));
  });
  $('btnThemeDark').addEventListener('click', () => {
    applyTheme('dark');
    window.airpodsAPI.saveSettings({ theme: 'dark' });
    showToast(tr('toastThemeDark'));
  });
  $('btnThemeLight').addEventListener('click', () => {
    applyTheme('light');
    window.airpodsAPI.saveSettings({ theme: 'light' });
    showToast(tr('toastThemeLight'));
  });

  $('btnMinimize').addEventListener('click', () => window.airpodsAPI.minimizeWindow());
  $('btnHide').addEventListener('click', () => window.airpodsAPI.hideWindow());
  $('btnOpenWizard').addEventListener('click', () => window.airpodsAPI.openWizard());
  $('btnRefreshBt').addEventListener('click', async () => {
    showToast(tr('toastRefreshingBt'));
    await refreshAll();
  });
  $('btnRefreshAudio').addEventListener('click', async () => {
    await refreshAudioOnly();
    showToast(tr('toastRefreshedAudio'));
  });
  $('btnPreviewPopup').addEventListener('click', async () => {
    try {
      await window.airpodsAPI.simulatePopup({});
      showToast(tr('toastPopupShown'));
    } catch (err) {
      showToast(tr('toastPreviewFailed', { err: err.message }));
    }
  });

  $('optInEar').addEventListener('change', (e) => {
    window.airpodsAPI.saveSettings({ inEarDetection: e.target.checked });
    showToast(e.target.checked ? tr('toastInEarOn') : tr('toastInEarOff'));
  });
  $('optPopup').addEventListener('change', (e) => {
    window.airpodsAPI.saveSettings({ showPopupOnLidOpen: e.target.checked });
  });
  $('optAutoAudio').addEventListener('change', (e) => {
    window.airpodsAPI.saveSettings({ autoSwitchAudio: e.target.checked });
  });
  $('optStartup').addEventListener('change', (e) => {
    window.airpodsAPI.saveSettings({ launchAtStartup: e.target.checked });
  });
  $('optAutoUpdate').addEventListener('change', (e) => {
    window.airpodsAPI.saveSettings({ autoCheckUpdate: e.target.checked });
  });

  $('btnCheckUpdate').addEventListener('click', async () => {
    const btn = $('btnCheckUpdate');
    btn.disabled = true;
    btn.textContent = tr('btnChecking');
    try {
      const res = await window.airpodsAPI.checkUpdate('harri8807/airpods-win-client');
      renderUpdateInfo(res);
      if (!res.ok) {
        showToast(res.error || tr('toastCheckFail', { err: '' }));
      } else if (res.hasUpdate) {
        showToast(tr('toastUpdateFound', { ver: res.latestVersion }));
      } else {
        showToast(res.message || tr('toastUpToDate'));
      }
    } catch (err) {
      showToast(tr('toastCheckFail', { err: err.message }));
    } finally {
      btn.disabled = false;
      btn.textContent = tr('btnCheckUpdate');
    }
  });

  $('btnBannerBrowser').addEventListener('click', () => {
    const url =
      (latestUpdateInfo && latestUpdateInfo.asset && latestUpdateInfo.asset.downloadUrl) ||
      (latestUpdateInfo && latestUpdateInfo.htmlUrl) ||
      'https://github.com/harri8807/airpods-win-client/releases';
    window.airpodsAPI.openExternal(url);
  });

  $('aboutAuthor').addEventListener('click', (e) => {
    e.preventDefault();
    if (currentAuthorUrl) {
      window.airpodsAPI.openExternal(currentAuthorUrl);
    }
  });

  $('btnBannerInstall').addEventListener('click', async () => {
    const btn = $('btnBannerInstall');
    btn.disabled = true;
    btn.textContent = tr('btnUpdating');
    $('updateProgressTrack').classList.add('show');
    $('updateProgressFill').style.width = '4%';
    $('updateSpeedLine').style.display = 'block';
    $('updateSpeedLine').textContent = '';
    try {
      const res = await window.airpodsAPI.installUpdate(latestUpdateInfo);
      if (res && res.ok) {
        $('updateProgressFill').style.width = '100%';
        showToast(res.message || tr('toastUpdateDone'));
      } else {
        showToast((res && res.error) || tr('toastUpdateFail', { err: '' }));
      }
    } catch (err) {
      const cleanMsg = String(err.message || err).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '');
      showToast(tr('toastUpdateFail', { err: cleanMsg }));
    } finally {
      btn.disabled = false;
      btn.textContent = tr('btnUpdateNow');
    }
  });

  window.airpodsAPI.onUpdateStatus((info) => {
    renderUpdateInfo(info);
  });

  window.airpodsAPI.onUpdateProgress((p) => {
    if (p && typeof p.percent === 'number') {
      $('updateProgressTrack').classList.add('show');
      $('updateProgressFill').style.width = `${p.percent}%`;
      $('btnBannerInstall').textContent = tr('btnDownloading', { pct: p.percent });
      const speedLine = $('updateSpeedLine');
      speedLine.style.display = 'block';
      const src = p.sourceLabel ? ` · ${p.sourceLabel}` : '';
      speedLine.textContent = `${p.receivedMB || '0.0'} / ${p.totalMB || '?'} MB · ${p.speedText || ''}${src}`;
    }
  });

  window.airpodsAPI.onBleUpdate((data) => {
    currentBleState = data.state;
    renderHero();
    renderDetails();
  });

  window.airpodsAPI.onStatusSync((status) => {
    if (!status) return;
    if (Array.isArray(status.btDevices)) currentBtDevices = status.btDevices;
    if (Array.isArray(status.audioDevices)) currentAudioDevices = status.audioDevices;
    currentBleState = status.bleState || null;
    applyVolumeFromState(status.volume);
    renderHero();
    renderBtDevices();
    renderAudioDevices();
    renderDetails();
  });

  window.airpodsAPI.onInEarAction((data) => {
    showToast(data.inEar ? tr('toastInEarResumed') : tr('toastInEarPaused'));
  });

  window.airpodsAPI.onSettingsChanged((s) => {
    $('optInEar').checked = Boolean(s.inEarDetection);
    $('optPopup').checked = Boolean(s.showPopupOnLidOpen);
    $('optAutoAudio').checked = Boolean(s.autoSwitchAudio);
    $('optStartup').checked = Boolean(s.launchAtStartup);
    $('optAutoUpdate').checked = s.autoCheckUpdate !== false;
    if (s.theme) applyTheme(s.theme);
    if (s.language || s.resolvedLanguage) {
      applyLanguage(s.language || currentLangPref, s.resolvedLanguage);
    }
  });
}

(async function init() {
  bindEvents();
  await loadSettings();
  await refreshAll();
})();
