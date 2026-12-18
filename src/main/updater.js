const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { shell, net } = require('electron');

// Use Electron's Chromium network stack (automatically honors Windows system proxy & PAC)
function getFetch() {
  if (net && typeof net.fetch === 'function') {
    return net.fetch.bind(net);
  }
  return fetch;
}

const MIRROR_CANDIDATES = [
  { prefix: '', labelEn: 'Direct', labelZh: '直连' },
  { prefix: 'https://gh-proxy.com/', labelEn: 'Mirror #1', labelZh: '镜像加速 #1' },
  { prefix: 'https://ghfast.top/', labelEn: 'Mirror #2', labelZh: '镜像加速 #2' },
];

function parseSemver(v) {
  const cleaned = String(v || '0.0.0').replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((n) => parseInt(n, 10) || 0);
  while (parts.length < 3) parts.push(0);
  return parts;
}

function isNewerVersion(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

function formatSpeed(bytesPerSec) {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 KB/s';
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
  }
  return `${Math.round(bytesPerSec / 1024)} KB/s`;
}

async function checkForUpdates({ repo, currentVersion, lang = 'en' }) {
  const isZh = lang === 'zh';
  const fetchFn = getFetch();
  const cleanRepo = String(repo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
  if (!cleanRepo || !cleanRepo.includes('/')) {
    return {
      ok: false,
      error: isZh ? 'GitHub 仓库格式不正确' : 'Invalid GitHub repository format',
    };
  }

  const apiUrl = `https://api.github.com/repos/${cleanRepo}/releases/latest`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const resp = await fetchFn(apiUrl, {
      headers: {
        'User-Agent': `airpods-win-client/${currentVersion}`,
        Accept: 'application/vnd.github+json',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (resp.status === 404) {
      return {
        ok: true,
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
        repo: cleanRepo,
        noReleaseYet: true,
        message: isZh ? '暂未发布 GitHub Release，当前已是最新版本' : 'No GitHub Release published yet — you are up to date',
      };
    }

    if (!resp.ok) {
      return { ok: false, error: isZh ? `GitHub API 返回状态码 ${resp.status}` : `GitHub API returned HTTP ${resp.status}` };
    }

    const rel = await resp.json();
    const latestTag = rel.tag_name || rel.name || currentVersion;
    const latestVersion = String(latestTag).replace(/^v/i, '');
    const hasUpdate = isNewerVersion(latestVersion, currentVersion);

    // Prefer Windows Setup installer (.exe), then any other .exe, then .zip
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const setupAsset = assets.find((a) => /setup.*\.exe$/i.test(a.name || ''));
    const exeAsset = assets.find((a) => /\.exe$/i.test(a.name || ''));
    const zipAsset = assets.find((a) => /\.zip$/i.test(a.name || ''));
    const bestAsset = setupAsset || exeAsset || zipAsset || null;

    return {
      ok: true,
      hasUpdate,
      currentVersion,
      latestVersion,
      tagName: latestTag,
      repo: cleanRepo,
      releaseName: rel.name || latestTag,
      notes: (rel.body || '').trim().slice(0, 600),
      htmlUrl: rel.html_url || `https://github.com/${cleanRepo}/releases`,
      publishedAt: rel.published_at || null,
      asset: bestAsset
        ? {
            name: bestAsset.name,
            size: bestAsset.size,
            downloadUrl: bestAsset.browser_download_url,
          }
        : null,
    };
  } catch (err) {
    return {
      ok: false,
      error: err.name === 'AbortError'
        ? (isZh ? '连接 GitHub 超时，请检查网络或代理设置' : 'Timed out connecting to GitHub. Check your network.')
        : (isZh ? `检查更新失败：${err.message}` : `Update check failed: ${err.message}`),
    };
  }
}

async function downloadWithCandidate(url, destPath, expectedSize, sourceLabel, isLastCandidate, onProgress) {
  const fetchFn = getFetch();
  const controller = new AbortController();
  const connectTimer = setTimeout(() => controller.abort(), 14000);

  let resp;
  try {
    resp = await fetchFn(url, {
      headers: { 'User-Agent': 'airpods-win-client-updater' },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(connectTimer);
  }

  if (!resp.ok || !resp.body) {
    throw new Error(`HTTP ${resp.status}`);
  }

  const total = Number(resp.headers.get('content-length')) || expectedSize || 0;
  const reader = resp.body.getReader();
  const out = fs.createWriteStream(destPath);

  let received = 0;
  let lastEmitTs = Date.now();
  let lastSpeedBytes = 0;
  let lastSpeedTs = Date.now();
  let slowWindowStart = null;
  const startTs = Date.now();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      out.write(Buffer.from(value));
      received += value.length;

      const now = Date.now();
      const dt = (now - lastSpeedTs) / 1000;
      if (dt >= 0.45) {
        const instantSpeed = (received - lastSpeedBytes) / dt;
        lastSpeedBytes = received;
        lastSpeedTs = now;

        // If direct download stays below 80 KB/s for 7 consecutive seconds, fall back to mirror
        if (!isLastCandidate && now - startTs > 4000) {
          if (instantSpeed < 80 * 1024) {
            if (!slowWindowStart) slowWindowStart = now;
            if (now - slowWindowStart >= 7000) {
              controller.abort();
              throw new Error('SLOW_DIRECT_FALLBACK');
            }
          } else {
            slowWindowStart = null;
          }
        }

        if (onProgress && now - lastEmitTs >= 250) {
          lastEmitTs = now;
          onProgress({
            percent: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0,
            received,
            total,
            receivedMB: (received / (1024 * 1024)).toFixed(1),
            totalMB: total > 0 ? (total / (1024 * 1024)).toFixed(1) : '?',
            speedText: formatSpeed(instantSpeed),
            sourceLabel,
          });
        }
      }
    }
  } catch (err) {
    try { out.destroy(); } catch {}
    try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch {}
    throw err;
  }

  await new Promise((resolve, reject) => {
    out.end();
    out.on('finish', resolve);
    out.on('error', reject);
  });

  if (onProgress) {
    onProgress({
      percent: 100,
      received,
      total: total || received,
      receivedMB: (received / (1024 * 1024)).toFixed(1),
      totalMB: ((total || received) / (1024 * 1024)).toFixed(1),
      speedText: formatSpeed(received / Math.max(0.2, (Date.now() - startTs) / 1000)),
      sourceLabel,
    });
  }
}

async function downloadAndInstallUpdate(updateInfo, projectRoot, onProgress, lang = 'en') {
  const isZh = lang === 'zh';

  // 1. If a Windows .exe or .zip asset exists on the GitHub Release, download with direct -> mirror fallback
  if (updateInfo && updateInfo.asset && updateInfo.asset.downloadUrl) {
    const { name, downloadUrl, size } = updateInfo.asset;
    const destPath = path.join(os.tmpdir(), name);
    let lastErr = null;

    for (let i = 0; i < MIRROR_CANDIDATES.length; i++) {
      const cand = MIRROR_CANDIDATES[i];
      const url = cand.prefix ? `${cand.prefix}${downloadUrl}` : downloadUrl;
      const sourceLabel = isZh ? cand.labelZh : cand.labelEn;
      const isLast = i === MIRROR_CANDIDATES.length - 1;

      if (onProgress) {
        onProgress({
          percent: 0,
          received: 0,
          total: size || 0,
          receivedMB: '0.0',
          totalMB: size ? (size / (1024 * 1024)).toFixed(1) : '?',
          speedText: isZh ? '连接中…' : 'Connecting…',
          sourceLabel,
        });
      }

      try {
        await downloadWithCandidate(url, destPath, size, sourceLabel, isLast, onProgress);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        continue;
      }
    }

    if (lastErr) {
      throw new Error(
        isZh
          ? `所有下载节点均失败（${lastErr.message}），可点击“浏览器下载”手动获取`
          : `All download sources failed (${lastErr.message}). Try "Browser" download.`
      );
    }

    if (/\.exe$/i.test(destPath)) {
      const openErr = await shell.openPath(destPath);
      if (openErr) {
        throw new Error(isZh ? `启动安装包失败：${openErr}` : `Failed to launch installer: ${openErr}`);
      }
      return {
        ok: true,
        mode: 'installer',
        shouldQuit: true,
        path: destPath,
        message: isZh ? '安装程序已启动，即将退出旧版本进行覆盖安装…' : 'Installer launched — closing app to complete upgrade…',
      };
    }
    shell.showItemInFolder(destPath);
    return {
      ok: true,
      mode: 'archive',
      path: destPath,
      message: isZh ? '更新压缩包已下载，已在文件夹中打开' : 'Update archive downloaded and revealed in folder',
    };
  }

  // 2. Source-code git repo fallback: pull latest commits if .git exists
  if (projectRoot && fs.existsSync(path.join(projectRoot, '.git'))) {
    const gitOut = await new Promise((resolve, reject) => {
      execFile('git', ['pull', '--ff-only'], { cwd: projectRoot }, (err, stdout, stderr) => {
        if (err) reject(new Error(stderr || err.message));
        else resolve(stdout.trim());
      });
    });
    return {
      ok: true,
      mode: 'git_pull',
      message: isZh ? `已通过 git pull 更新源码：${gitOut || '完成'}，请重启应用` : `Updated via git pull: ${gitOut || 'done'}. Please restart.`,
    };
  }

  // 3. Fallback: open GitHub Releases page in browser
  if (updateInfo && updateInfo.htmlUrl) {
    await shell.openExternal(updateInfo.htmlUrl);
    return {
      ok: true,
      mode: 'browser',
      message: isZh ? '已在浏览器打开 GitHub Release 下载页' : 'Opened GitHub Release page in browser',
    };
  }

  return { ok: false, error: isZh ? '未找到可用的更新包地址' : 'No download URL available' };
}

module.exports = {
  checkForUpdates,
  downloadAndInstallUpdate,
  isNewerVersion,
};
