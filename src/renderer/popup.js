const $ = (id) => document.getElementById(id);

let latestAppleBt = null;

function renderPopup(payload) {
  const ble = payload.bleState;
  const btDevices = payload.btDevices || [];
  latestAppleBt = btDevices.find((d) => d.isAppleAudio) || null;

  $('popTitle').textContent = latestAppleBt ? latestAppleBt.name : (ble ? ble.modelName : 'AirPods');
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
    btn.textContent = '前往配对';
    btn.className = 'btn btn-primary';
  } else if (latestAppleBt.connected) {
    btn.textContent = '已连接 · 断开';
    btn.className = 'btn btn-secondary';
  } else {
    btn.textContent = '一键连接';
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
  btn.textContent = latestAppleBt.connected ? '正在断开…' : '正在连接…';
  try {
    if (latestAppleBt.connected) {
      await window.airpodsAPI.disconnectBt(latestAppleBt.address);
    } else {
      await window.airpodsAPI.connectBt(latestAppleBt.address);
    }
    setTimeout(() => window.airpodsAPI.closePopup(), 700);
  } catch {
    btn.textContent = '重试';
  } finally {
    btn.disabled = false;
  }
});

window.airpodsAPI.onPopupData((payload) => {
  renderPopup(payload);
});

window.airpodsAPI.getSettings().then((s) => {
  document.documentElement.setAttribute('data-theme', s && s.theme === 'light' ? 'light' : 'dark');
}).catch(() => {});

window.airpodsAPI.onSettingsChanged((s) => {
  if (s && s.theme) {
    document.documentElement.setAttribute('data-theme', s.theme === 'light' ? 'light' : 'dark');
  }
});
