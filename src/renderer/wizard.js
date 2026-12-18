const $ = (id) => document.getElementById(id);
const i18n = window.AirPodsI18n;

let currentLang = i18n.resolveLanguage('auto');
let toastTimer = null;

function tr(key, vars) {
  return i18n.t(currentLang, key, vars);
}

function applyLanguage(pref, resolvedLang) {
  currentLang = resolvedLang || i18n.resolveLanguage(pref || 'auto');
  document.documentElement.lang = currentLang === 'zh' ? 'zh-CN' : 'en';
  document.title = tr('appTitleWizard');

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = tr(el.getAttribute('data-i18n'));
  });
  $('btnCloseWiz').title = tr('close');
  $('tipAirPods').innerHTML = tr('wizTipAirPods');
  $('tipAirPods4').innerHTML = tr('wizTipAirPods4');
  $('tipAirPodsMax').innerHTML = tr('wizTipAirPodsMax');
}

function showToast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function goStep(n) {
  [1, 2, 3].forEach((i) => {
    $(`step${i}`).classList.toggle('active', i === n);
    const dot = $(`dot${i}`);
    dot.classList.remove('active', 'done');
    if (i < n) dot.classList.add('done');
    if (i === n) dot.classList.add('active');
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function runScan() {
  const list = $('foundList');
  const btnRescan = $('btnRescan');
  $('radarBox').style.display = 'grid';
  $('scanStatusText').textContent = tr('wizScanningDesc');
  list.innerHTML = '';
  btnRescan.disabled = true;
  btnRescan.textContent = tr('wizBtnScanning');

  try {
    const devices = await window.airpodsAPI.scanUnpaired(10);
    $('radarBox').style.display = 'none';

    if (!devices || !devices.length) {
      $('scanStatusText').textContent = tr('wizNoDevicesDesc');
      list.innerHTML = `<div class="empty-hint">${escapeHtml(tr('wizNoDevicesHint'))}</div>`;
    } else {
      $('scanStatusText').textContent = tr('wizFoundDesc', { n: devices.length });
      devices.forEach((dev) => {
        const row = document.createElement('div');
        row.className = `list-item ${dev.isAppleAudio ? 'active' : ''}`;
        row.innerHTML = `
          <div class="item-left">
            <div class="item-icon">${dev.isAppleAudio ? '🎧' : '📶'}</div>
            <div class="item-meta">
              <div class="item-name">${escapeHtml(dev.name)}</div>
              <div class="item-sub">${dev.isAppleAudio ? tr('wizAppleTag') : tr('wizBtTag')}</div>
            </div>
          </div>
          <button class="btn btn-xs btn-primary">${tr('wizBtnPairNow')}</button>
        `;
        const pairBtn = row.querySelector('button');
        pairBtn.addEventListener('click', () => handlePair(dev, pairBtn));
        list.appendChild(row);
      });
    }
  } catch (err) {
    $('radarBox').style.display = 'none';
    $('scanStatusText').textContent = tr('wizScanFailDesc');
    showToast(err.message || tr('wizScanFailDesc'));
  } finally {
    btnRescan.disabled = false;
    btnRescan.textContent = tr('wizBtnRescan');
  }
}

async function handlePair(dev, btn) {
  btn.disabled = true;
  btn.textContent = tr('wizBtnPairing');
  try {
    const res = await window.airpodsAPI.pairBt(dev.id);
    if (res && res.ok) {
      $('pairedNameDesc').textContent = tr('wizStep3Desc', { name: dev.name });
      goStep(3);
    } else {
      showToast((res && res.error) || tr('wizBtnRetryPair'));
      btn.disabled = false;
      btn.textContent = tr('wizBtnRetryPair');
    }
  } catch (err) {
    const cleanMsg = String(err.message || err).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '');
    showToast(cleanMsg || tr('wizBtnRetryPair'));
    btn.disabled = false;
    btn.textContent = tr('wizBtnRetryPair');
  }
}

$('wizIllustration').innerHTML = window.AirPodsIcons.airpodsSVG('airpods_pro', true);

$('btnCloseWiz').addEventListener('click', () => window.close());
$('btnStartScan').addEventListener('click', () => {
  goStep(2);
  runScan();
});
$('btnBackStep1').addEventListener('click', () => goStep(1));
$('btnRescan').addEventListener('click', () => runScan());
$('btnFinishWiz').addEventListener('click', () => {
  window.airpodsAPI.openDashboard();
  window.close();
});

window.airpodsAPI.getSettings().then((s) => {
  document.documentElement.setAttribute('data-theme', s && s.theme === 'light' ? 'light' : 'dark');
  applyLanguage(s && s.language, s && s.resolvedLanguage);
}).catch(() => {
  applyLanguage('auto');
});

window.airpodsAPI.onSettingsChanged((s) => {
  if (s && s.theme) {
    document.documentElement.setAttribute('data-theme', s.theme === 'light' ? 'light' : 'dark');
  }
  if (s && (s.language || s.resolvedLanguage)) {
    applyLanguage(s.language, s.resolvedLanguage);
  }
});
