const $ = (id) => document.getElementById(id);

let toastTimer = null;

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
  $('scanStatusText').textContent = '正在扫描附近未配对的蓝牙设备（约 10 秒，请保持白灯持续闪烁）…';
  list.innerHTML = '';
  btnRescan.disabled = true;
  btnRescan.textContent = '扫描中…';

  try {
    const devices = await window.airpodsAPI.scanUnpaired(10);
    $('radarBox').style.display = 'none';

    if (!devices || !devices.length) {
      $('scanStatusText').textContent = '暂未发现未配对的蓝牙设备，请确认耳机白灯闪烁且电脑蓝牙已开启。';
      list.innerHTML = `<div class="empty-hint">未找到可配对设备，点击下方“重新扫描”再试一次</div>`;
    } else {
      $('scanStatusText').textContent = `已发现 ${devices.length} 个附近蓝牙设备，点击右侧按钮一键配对：`;
      devices.forEach((dev) => {
        const row = document.createElement('div');
        row.className = `list-item ${dev.isAppleAudio ? 'active' : ''}`;
        row.innerHTML = `
          <div class="item-left">
            <div class="item-icon">${dev.isAppleAudio ? '🎧' : '📶'}</div>
            <div class="item-meta">
              <div class="item-name">${escapeHtml(dev.name)}</div>
              <div class="item-sub">${dev.isAppleAudio ? '检测到 Apple 蓝牙耳机' : '附近蓝牙设备'}</div>
            </div>
          </div>
          <button class="btn btn-xs btn-primary">立即配对</button>
        `;
        const pairBtn = row.querySelector('button');
        pairBtn.addEventListener('click', () => handlePair(dev, pairBtn));
        list.appendChild(row);
      });
    }
  } catch (err) {
    $('radarBox').style.display = 'none';
    $('scanStatusText').textContent = '扫描失败，请确认本机具备蓝牙模块并已开启蓝牙。';
    showToast(err.message || '蓝牙扫描失败');
  } finally {
    btnRescan.disabled = false;
    btnRescan.textContent = '重新扫描';
  }
}

async function handlePair(dev, btn) {
  btn.disabled = true;
  btn.textContent = '配对中…';
  try {
    const res = await window.airpodsAPI.pairBt(dev.id);
    if (res && res.ok) {
      $('pairedNameDesc').textContent = `“${dev.name}”已配对成功！你现在可以在控制中心或系统托盘中一键连接，开盖也会自动弹出电量卡片。`;
      goStep(3);
    } else {
      showToast((res && res.error) || '配对未完成，请重试');
      btn.disabled = false;
      btn.textContent = '重试配对';
    }
  } catch (err) {
    const cleanMsg = String(err.message || err).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '');
    showToast(cleanMsg || '配对失败，请重试');
    btn.disabled = false;
    btn.textContent = '重试配对';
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
}).catch(() => {});

window.airpodsAPI.onSettingsChanged((s) => {
  if (s && s.theme) {
    document.documentElement.setAttribute('data-theme', s.theme === 'light' ? 'light' : 'dark');
  }
});
