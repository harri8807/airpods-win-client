const $ = (id) => document.getElementById(id);

let currentBtDevices = [];
let currentAudioDevices = [];
let currentBleState = null;
let currentTheme = 'dark';
let latestUpdateInfo = null;
let toastTimer = null;

function applyTheme(theme) {
  currentTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', currentTheme);
  const toggleBtn = $('btnToggleTheme');
  if (toggleBtn) {
    toggleBtn.textContent = currentTheme === 'light' ? '🌙' : '☀️';
    toggleBtn.title = currentTheme === 'light' ? '切换到深色模式' : '切换到浅色模式';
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

function renderHero() {
  const appleBt = currentBtDevices.find((d) => d.isAppleAudio);
  const connected = Boolean(appleBt && appleBt.connected);
  // Only show live BLE battery/status when a paired AirPods device is actively connected
  const ble = connected ? currentBleState : null;

  $('brandDot').className = `brand-dot ${connected ? '' : 'idle'}`;

  if (connected && ble) {
    $('heroModelName').textContent = appleBt.name;
    const modelPrefix = `${ble.modelName} · `;
    $('heroSubtitle').textContent = ble.lidOpen
      ? `${modelPrefix}已检测开盖 · 信号 ${ble.rssi} dBm`
      : `${modelPrefix}实时电量同步 · 信号 ${ble.rssi} dBm`;
    $('heroIllustration').innerHTML = window.AirPodsIcons.airpodsSVG(ble.modelType, ble.lidOpen);
  } else if (appleBt) {
    $('heroModelName').textContent = appleBt.name;
    $('heroSubtitle').textContent = connected
      ? '已连接 · 等待电量广播同步'
      : '设备未连接 · 点击下方按钮一键连接';
    $('heroIllustration').innerHTML = window.AirPodsIcons.airpodsSVG('airpods_pro', true);
  } else {
    $('heroModelName').textContent = '未连接 AirPods';
    $('heroSubtitle').textContent = '点击下方“首次配对 AirPods”开始连接';
    $('heroIllustration').innerHTML = window.AirPodsIcons.airpodsSVG('airpods_pro', true);
  }

  const pill = $('heroStatusPill');
  if (connected) {
    pill.textContent = '已连接';
    pill.className = 'status-pill connected';
  } else if (appleBt) {
    pill.textContent = '未连接';
    pill.className = 'status-pill';
  } else {
    pill.textContent = '未配对';
    pill.className = 'status-pill';
  }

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

  const primaryBtn = $('btnPrimaryConnect');
  if (!appleBt) {
    primaryBtn.textContent = '首次配对 AirPods';
    primaryBtn.className = 'btn btn-primary';
    primaryBtn.onclick = () => window.airpodsAPI.openWizard();
  } else if (connected) {
    primaryBtn.textContent = `断开 ${appleBt.name}`;
    primaryBtn.className = 'btn btn-danger';
    primaryBtn.onclick = () => toggleBtConnection(appleBt);
  } else {
    primaryBtn.textContent = `一键连接 ${appleBt.name}`;
    primaryBtn.className = 'btn btn-primary';
    primaryBtn.onclick = () => toggleBtConnection(appleBt);
  }
}

async function toggleBtConnection(dev) {
  try {
    showToast(dev.connected ? `正在断开 ${dev.name}…` : `正在连接 ${dev.name}…`);
    if (dev.connected) {
      await window.airpodsAPI.disconnectBt(dev.address);
      showToast(`已断开 ${dev.name}`);
    } else {
      await window.airpodsAPI.connectBt(dev.address);
      showToast(`已连接 ${dev.name}`);
    }
    setTimeout(refreshAll, 1200);
  } catch (err) {
    showToast(`操作失败：${err.message || '请检查蓝牙是否开启'}`);
  }
}

async function forgetBtDevice(dev) {
  const confirmed = window.confirm(
    `确定要忘记并删除「${dev.name}」的蓝牙配对吗？\n删除后需要重新进入配对模式才能连接。`
  );
  if (!confirmed) return;

  try {
    showToast(`正在忘记 ${dev.name}…`);
    await window.airpodsAPI.unpairBt(dev.id, dev.address);
    showToast(`已忘记设备：${dev.name}`);
    setTimeout(refreshAll, 900);
  } catch (err) {
    const cleanMsg = String(err.message || err).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '');
    showToast(`忘记失败：${cleanMsg || '请重试'}`);
  }
}

function renderBtDevices() {
  const list = $('btList');
  if (!currentBtDevices.length) {
    list.innerHTML = `<div class="empty-hint">暂未发现已配对蓝牙设备，点击右上角“+ 配对新耳机”开始配对</div>`;
    return;
  }

  list.innerHTML = '';
  currentBtDevices.forEach((dev) => {
    const row = document.createElement('div');
    row.className = `list-item ${dev.connected ? 'active' : ''}`;
    row.innerHTML = `
      <div class="item-left">
        <div class="item-icon">${dev.isAppleAudio ? '🎧' : '📶'}</div>
        <div class="item-meta">
          <div class="item-name">${escapeHtml(dev.name)}</div>
          <div class="item-sub">${dev.connected ? '已连接' : '已配对 · 未连接'} · ${escapeHtml(dev.address)}</div>
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">
        <button class="btn btn-xs btn-toggle ${dev.connected ? 'btn-danger' : 'btn-primary'}">
          ${dev.connected ? '断开' : '连接'}
        </button>
        <button class="btn btn-xs btn-secondary btn-forget" title="从 Windows 蓝牙中取消配对">
          忘记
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
    list.innerHTML = `<div class="empty-hint">未检测到可用音频输出设备</div>`;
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
          <div class="item-sub">${dev.isDefault ? '当前默认输出' : '点击设为默认输出'}</div>
        </div>
      </div>
      <span style="font-size:14px;color:${dev.isDefault ? '#0a84ff' : 'transparent'};font-weight:700;">✓</span>
    `;
    row.addEventListener('click', async () => {
      if (dev.isDefault) return;
      try {
        await window.airpodsAPI.setDefaultAudio(dev.id);
        showToast(`已切换音频输出：${dev.name}`);
        await refreshAudioOnly();
      } catch (err) {
        showToast(`切换失败：${err.message}`);
      }
    });
    list.appendChild(row);
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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
  if (rssi == null) return '<span class="badge-tag">无信号</span>';
  if (rssi >= -55) return `<span class="badge-tag green">${rssi} dBm · 极佳</span>`;
  if (rssi >= -68) return `<span class="badge-tag blue">${rssi} dBm · 良好</span>`;
  return `<span class="badge-tag orange">${rssi} dBm · 较弱</span>`;
}

function formatPodDetail(batt, charging, inEar) {
  if (batt == null) return '<span style="color:var(--text-tertiary)">未上报 / 休眠</span>';
  const parts = [`<b>${batt}%</b>`];
  if (charging) parts.push('<span class="badge-tag green">⚡ 充电中</span>');
  if (inEar === true) parts.push('<span class="badge-tag blue">入耳佩戴</span>');
  else if (inEar === false) parts.push('<span class="badge-tag">未佩戴</span>');
  return parts.join(' ');
}

function renderDetails() {
  const appleBt = currentBtDevices.find((d) => d.isAppleAudio) || currentBtDevices[0] || null;
  const connected = Boolean(appleBt && appleBt.connected);
  const ble = connected ? currentBleState : null;

  // 1. Identity & Hardware
  const idRows = [
    kvRow('设备名称', escapeHtml(appleBt ? appleBt.name : (ble ? ble.modelName : '未连接'))),
    kvRow('识别型号', escapeHtml(ble ? ble.modelName : '等待 BLE 广播识别')),
    kvRow('硬件型号 ID', escapeHtml(ble ? ble.modelId : '--'), true),
    kvRow(
      '连接状态',
      appleBt && appleBt.connected
        ? '<span class="badge-tag green">经典蓝牙已连接</span>'
        : (appleBt ? '<span class="badge-tag">已配对 · 未连接</span>' : '<span class="badge-tag">未配对</span>')
    ),
    kvRow('经典蓝牙 MAC', escapeHtml(appleBt ? appleBt.address : '--'), true),
    kvRow('BLE 广播地址 (RPA)', escapeHtml(ble ? ble.address : '--'), true),
    kvRow('厂商标识', escapeHtml(appleBt ? (appleBt.appleVendorId || '0x004C (Apple Inc.)') : (ble ? '0x004C (Apple Inc.)' : '--'))),
    kvRow('蓝牙设备类 (CoD)', escapeHtml(appleBt ? (appleBt.classLabel || '--') : '--')),
    kvRow('系统设备 ID', escapeHtml(appleBt ? appleBt.id : '--'), true),
  ];
  $('detailsIdentity').innerHTML = idRows.join('');

  // 2. Live BLE Telemetry & Sensors
  if (ble) {
    const syncTime = new Date(ble.timestamp * 1000).toLocaleTimeString('zh-CN', { hour12: false });
    $('detailsBleAge').textContent = `同步于 ${syncTime}`;
    const sensorRows = [
      kvRow('信号强度 (RSSI)', rssiQualityBadge(ble.rssi)),
      kvRow('左耳状态', formatPodDetail(ble.leftBattery, ble.leftCharging, ble.leftInEar)),
      kvRow('右耳状态', formatPodDetail(ble.rightBattery, ble.rightCharging, ble.rightInEar)),
      kvRow(
        '充电盒状态',
        ble.hasCase
          ? (ble.caseBattery != null
              ? `<b>${ble.caseBattery}%</b> ${ble.caseBatteryCached ? '<span class="badge-tag">取出前缓存</span>' : (ble.caseCharging ? '<span class="badge-tag green">⚡ 充电中</span>' : '<span class="badge-tag">实时</span>')}`
              : '<span style="color:var(--text-tertiary)">耳机放回充电盒或开盖后即可读取</span>')
          : '无充电盒'
      ),
      kvRow(
        '盒盖状态',
        !ble.caseConnected
          ? '<span class="badge-tag">耳机已取出（未在盒内）</span>'
          : (ble.lidOpen
              ? `<span class="badge-tag blue">已打开</span> <span class="badge-tag">计数 #${ble.lidCounter}</span>`
              : `<span class="badge-tag">已合盖</span> <span class="badge-tag">计数 #${ble.lidCounter}</span>`)
      ),
      kvRow('当前主广播耳', escapeHtml(ble.broadcastSide || '--')),
      kvRow('协议状态字节', `${escapeHtml(ble.statusHex || '--')} / Lid ${escapeHtml(ble.lidHex || '--')}`, true),
    ];
    $('detailsSensors').innerHTML = sensorRows.join('');
    const spacedHex = (ble.rawHex || '').replace(/(.{2})/g, '$1 ').trim();
    $('detailsRawHex').textContent = spacedHex || '--';
  } else {
    $('detailsBleAge').textContent = connected ? '等待广播' : '未连接';
    $('detailsSensors').innerHTML = connected
      ? `<div class="empty-hint">已连接，正在等待实时 BLE 电量广播…</div>`
      : `<div class="empty-hint">当前设备未连接，已暂停刷新状态（连接后自动恢复）</div>`;
    $('detailsRawHex').textContent = connected
      ? '暂未收到 BLE 广播帧（打开耳机盒盖或佩戴耳机即可捕获）'
      : '设备未连接，未采集 BLE 广播帧';
  }

  // 3. Associated Audio Endpoints
  const relatedAudio = currentAudioDevices.filter((a) => a.isAppleAudio);
  const audioSource = relatedAudio.length ? relatedAudio : currentAudioDevices;
  if (!audioSource.length) {
    $('detailsAudio').innerHTML = `<div class="empty-hint">未检测到可用音频通道</div>`;
  } else {
    $('detailsAudio').innerHTML = audioSource
      .map((a) =>
        kvRow(
          a.isDefault ? '★ 默认输出通道' : (a.name.toLowerCase().includes('hands-free') ? 'HFP 通话通道' : '音频输出通道'),
          `${escapeHtml(a.name)}<div style="font-size:10.5px;color:var(--text-tertiary);font-family:Consolas,monospace;margin-top:2px;">${escapeHtml(a.id)}</div>`
        )
      )
      .join('');
  }
}

async function refreshAudioOnly() {
  try {
    currentAudioDevices = await window.airpodsAPI.listAudioDevices();
    renderAudioDevices();
    renderDetails();
  } catch {}
}

async function refreshAll() {
  try {
    const status = await window.airpodsAPI.getStatus();
    currentBtDevices = status.btDevices || [];
    currentAudioDevices = status.audioDevices || [];
    if (status.bleState) currentBleState = status.bleState;
    renderHero();
    renderBtDevices();
    renderAudioDevices();
    renderDetails();
  } catch {}
}

function renderUpdateInfo(info) {
  if (!info) return;
  latestUpdateInfo = info;
  const banner = $('updateBanner');

  if (!info.ok) {
    banner.classList.remove('show');
    return;
  }

  if (info.hasUpdate) {
    $('updateBannerTitle').textContent = `发现新版本 v${info.latestVersion}`;
    $('updateBannerSub').textContent = info.asset
      ? `安装包：${info.asset.name}（点击自动下载更新）`
      : '点击即可在线拉取更新或前往 GitHub 下载';
    if (info.notes) {
      $('updateNotes').textContent = info.notes;
      $('updateNotes').style.display = 'block';
    } else {
      $('updateNotes').style.display = 'none';
    }
    banner.classList.add('show');
  } else {
    banner.classList.remove('show');
  }
}

async function loadSettings() {
  const s = await window.airpodsAPI.getSettings();
  $('optInEar').checked = Boolean(s.inEarDetection);
  $('optPopup').checked = Boolean(s.showPopupOnLidOpen);
  $('optAutoAudio').checked = Boolean(s.autoSwitchAudio);
  $('optStartup').checked = Boolean(s.launchAtStartup);
  $('optAutoUpdate').checked = s.autoCheckUpdate !== false;
  applyTheme(s.theme || 'dark');

  const ver = s.appVersion || '1.0.1';
  const author = s.author || 'Huangsh';
  $('appVersionBadge').textContent = `v${ver}`;
  $('aboutVersion').textContent = `v${ver}`;
  $('aboutAuthor').textContent = author;
  $('footerVersion').textContent = `AirPods 伴侣 · v${ver} · Author: ${author}`;

  if (s.latestUpdate) {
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

function bindEvents() {
  $('tabControlBtn').addEventListener('click', () => switchTab('control'));
  $('tabDetailsBtn').addEventListener('click', () => switchTab('details'));
  $('btnRefreshDetails').addEventListener('click', async () => {
    await refreshAll();
    showToast('已刷新设备详情');
  });
  $('btnCopyHex').addEventListener('click', async () => {
    const hex = currentBleState && currentBleState.rawHex ? currentBleState.rawHex : '';
    if (!hex) {
      showToast('暂无可复制的 BLE 广播帧');
      return;
    }
    try {
      await navigator.clipboard.writeText(hex);
      showToast('已复制原始 BLE Hex 帧');
    } catch {
      showToast('复制失败');
    }
  });

  $('btnToggleTheme').addEventListener('click', () => {
    const next = currentTheme === 'light' ? 'dark' : 'light';
    applyTheme(next);
    window.airpodsAPI.saveSettings({ theme: next });
    showToast(next === 'light' ? '已切换至浅色主题' : '已切换至深色主题');
  });
  $('btnThemeDark').addEventListener('click', () => {
    applyTheme('dark');
    window.airpodsAPI.saveSettings({ theme: 'dark' });
    showToast('已切换至深色主题');
  });
  $('btnThemeLight').addEventListener('click', () => {
    applyTheme('light');
    window.airpodsAPI.saveSettings({ theme: 'light' });
    showToast('已切换至浅色主题');
  });

  $('btnMinimize').addEventListener('click', () => window.airpodsAPI.minimizeWindow());
  $('btnHide').addEventListener('click', () => window.airpodsAPI.hideWindow());
  $('btnOpenWizard').addEventListener('click', () => window.airpodsAPI.openWizard());
  $('btnRefreshBt').addEventListener('click', async () => {
    showToast('正在刷新蓝牙设备…');
    await refreshAll();
  });
  $('btnRefreshAudio').addEventListener('click', async () => {
    await refreshAudioOnly();
    showToast('已刷新音频设备');
  });
  $('btnPreviewPopup').addEventListener('click', async () => {
    try {
      await window.airpodsAPI.simulatePopup({});
      showToast('已在屏幕右下角弹出 AirPods 卡片');
    } catch (err) {
      showToast('预览失败：' + err.message);
    }
  });

  $('optInEar').addEventListener('change', (e) => {
    window.airpodsAPI.saveSettings({ inEarDetection: e.target.checked });
    showToast(e.target.checked ? '已开启入耳检测' : '已关闭入耳检测');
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
    btn.textContent = '检查中…';
    try {
      const res = await window.airpodsAPI.checkUpdate('harri8807/airpods-win-client');
      renderUpdateInfo(res);
      if (!res.ok) {
        showToast(res.error || '检查更新失败');
      } else if (res.hasUpdate) {
        showToast(`发现新版本 v${res.latestVersion}！`);
      } else {
        showToast(res.message || '当前已是最新版本');
      }
    } catch (err) {
      showToast(`检查更新失败：${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '检查更新';
    }
  });

  $('btnBannerInstall').addEventListener('click', async () => {
    const btn = $('btnBannerInstall');
    btn.disabled = true;
    btn.textContent = '更新中…';
    $('updateProgressTrack').classList.add('show');
    $('updateProgressFill').style.width = '8%';
    try {
      const res = await window.airpodsAPI.installUpdate(latestUpdateInfo);
      if (res && res.ok) {
        $('updateProgressFill').style.width = '100%';
        showToast(res.message || '更新完成');
      } else {
        showToast((res && res.error) || '更新失败');
      }
    } catch (err) {
      showToast(`在线更新失败：${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '在线更新';
    }
  });

  window.airpodsAPI.onUpdateStatus((info) => {
    renderUpdateInfo(info);
  });

  window.airpodsAPI.onUpdateProgress((p) => {
    if (p && typeof p.percent === 'number') {
      $('updateProgressTrack').classList.add('show');
      $('updateProgressFill').style.width = `${p.percent}%`;
      $('btnBannerInstall').textContent = `下载中 ${p.percent}%`;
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
    renderHero();
    renderBtDevices();
    renderAudioDevices();
    renderDetails();
  });

  window.airpodsAPI.onInEarAction((data) => {
    if (data.inEar) {
      showToast('检测到重新佩戴，已恢复播放');
    } else {
      showToast('检测到摘下耳机，已自动暂停');
    }
  });

  window.airpodsAPI.onSettingsChanged((s) => {
    $('optInEar').checked = Boolean(s.inEarDetection);
    $('optPopup').checked = Boolean(s.showPopupOnLidOpen);
    $('optAutoAudio').checked = Boolean(s.autoSwitchAudio);
    $('optStartup').checked = Boolean(s.launchAtStartup);
    if (s.theme) applyTheme(s.theme);
  });
}

(async function init() {
  renderHero();
  bindEvents();
  await loadSettings();
  await refreshAll();
})();
