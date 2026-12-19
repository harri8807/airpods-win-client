const $ = (id) => document.getElementById(id);
const i18n = window.AirPodsI18n;

let latestAppleBt = null;
let lastPayload = null;
let currentLang = i18n.resolveLanguage('auto');

function tr(key, vars) {
  return i18n.t(currentLang, key, vars);
}

function applyLanguage(pref, resolvedLang) {
  currentLang = resolvedLang || i18n.resolveLanguage(pref || 'auto');
  document.documentElement.lang = currentLang === 'zh' ? 'zh-CN' : 'en';
  document.title = tr('appTitlePopup');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = tr(el.getAttribute('data-i18n'));
  });
  $('btnClosePop').title = tr('close');
  if (lastPayload) renderPopup(lastPayload);
}

function renderPopup(payload) {
  lastPayload = payload;
  const ble = payload.bleState;
  const btDevices = payload.btDevices || [];
  latestAppleBt = btDevices.find((d) => d.isApple) || btDevices.find((d) => d.isAppleAudio) || null;

  $('popTitle').textContent = latestAppleBt
    ? latestAppleBt.name
    : (ble ? i18n.localizeNativeText(ble.modelName, currentLang) : 'AirPods');
  $('popBadge').style.display = payload.simulated ? 'inline-block' : 'none';

  $('popIllustration').innerHTML = window.AirPodsIcons.airpodsSVG(
    ble ? ble.modelType : 'airpods_pro',
    ble ? ble.lidOpen : true
  );

  $('popLeft').innerHTML = window.AirPodsIcons.batteryRingSVG(
    ble ? ble.leftBattery : null,
    Boolean(ble && ble.leftCharging)
  );
  $('popRight').innerHTML = window.AirPodsIcons.batteryRingSVG(
    ble ? ble.rightBattery : null,
    Boolean(ble && ble.rightCharging)
  );
  if (ble && !ble.hasCase) {
    $('popCaseWrap').style.display = 'none';
  } else {
    $('popCaseWrap').style.display = 'flex';
    $('popCase').innerHTML = window.AirPodsIcons.batteryRingSVG(
      ble ? ble.caseBattery : null,
      Boolean(ble && ble.caseCharging)
    );
  }

  const btn = $('btnPopConnect');
  if (!latestAppleBt) {
    btn.textContent = tr('popupBtnPair');
    btn.className = 'btn btn-primary';
  } else if (latestAppleBt.connected) {
    btn.textContent = tr('popupBtnDisconnect');
    btn.className = 'btn btn-secondary';
  } else {
    btn.textContent = tr('popupBtnConnect');
    btn.className = 'btn btn-primary';
  }
}

$('btnClosePop').addEventListener('click', () => window.airpodsAPI.closePopup());
$('btnPopOpenMain').addEventListener('click', () => {
  window.airpodsAPI.openDashboard();
  window.airpodsAPI.closePopup();
});

$('btnPopConnect').addEventListener('click', async () => {
  const btn = $('btnPopConnect');
  if (!latestAppleBt) {
    window.airpodsAPI.openWizard();
    window.airpodsAPI.closePopup();
    return;
  }

  btn.disabled = true;
  btn.textContent = latestAppleBt.connected ? tr('popupBtnDisconnecting') : tr('popupBtnConnecting');
  try {
    if (latestAppleBt.connected) {
      await window.airpodsAPI.disconnectBt(latestAppleBt.address);
    } else {
      await window.airpodsAPI.connectBt(latestAppleBt.address);
    }
    setTimeout(() => window.airpodsAPI.closePopup(), 700);
  } catch {
    btn.textContent = tr('popupBtnRetry');
  } finally {
    btn.disabled = false;
  }
});

window.airpodsAPI.onPopupData((payload) => {
  renderPopup(payload);
});

window.airpodsAPI.getSettings().then((s) => {
  document.documentElement.setAttribute('data-theme', s && s.theme === 'light' ? 'light' : 'dark');
  applyLanguage(s && s.language, s && s.resolvedLanguage);
}).catch(() => {});

window.airpodsAPI.onSettingsChanged((s) => {
  if (s && s.theme) {
    document.documentElement.setAttribute('data-theme', s.theme === 'light' ? 'light' : 'dark');
  }
  if (s && (s.language || s.resolvedLanguage)) {
    applyLanguage(s.language, s.resolvedLanguage);
  }
});
