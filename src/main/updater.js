const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { shell } = require('electron');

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

async function checkForUpdates({ repo, currentVersion }) {
  const cleanRepo = String(repo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
  if (!cleanRepo || !cleanRepo.includes('/')) {
    return { ok: false, error: 'GitHub 仓库格式不正确（示例：Huangsh/airpods-win-client）' };
  }

  const apiUrl = `https://api.github.com/repos/${cleanRepo}/releases/latest`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const resp = await fetch(apiUrl, {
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
        message: '仓库暂未发布 GitHub Release，当前已是最新版本',
      };
    }

    if (!resp.ok) {
      return { ok: false, error: `GitHub API 返回状态码 ${resp.status}` };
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
      error: err.name === 'AbortError' ? '连接 GitHub 超时，请检查网络或代理设置' : `检查更新失败：${err.message}`,
    };
  }
}

async function downloadAndInstallUpdate(updateInfo, projectRoot, onProgress) {
  // 1. If a Windows .exe or .zip asset exists on the GitHub Release, download it with progress
  if (updateInfo && updateInfo.asset && updateInfo.asset.downloadUrl) {
    const { name, downloadUrl } = updateInfo.asset;
    const destPath = path.join(os.tmpdir(), name);
    const resp = await fetch(downloadUrl, {
      headers: { 'User-Agent': 'airpods-win-client-updater' },
    });
    if (!resp.ok) {
      throw new Error(`下载更新包失败（HTTP ${resp.status}）`);
    }

    const total = Number(resp.headers.get('content-length')) || updateInfo.asset.size || 0;
    const reader = resp.body.getReader();
    const out = fs.createWriteStream(destPath);
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      out.write(Buffer.from(value));
      received += value.length;
      if (onProgress && total > 0) {
        onProgress({ percent: Math.min(100, Math.round((received / total) * 100)), received, total });
      }
    }
    await new Promise((resolve, reject) => {
      out.end();
      out.on('finish', resolve);
      out.on('error', reject);
    });

    if (/\.exe$/i.test(destPath)) {
      const openErr = await shell.openPath(destPath);
      if (openErr) {
        throw new Error(`启动安装包失败：${openErr}`);
      }
      return { ok: true, mode: 'installer', shouldQuit: true, path: destPath, message: '安装程序已启动，即将退出旧版本进行覆盖安装…' };
    }
    shell.showItemInFolder(destPath);
    return { ok: true, mode: 'archive', path: destPath, message: '更新压缩包已下载，已在文件夹中打开' };
  }

  // 2. Source-code git repo fallback: pull latest commits if .git exists
  if (projectRoot && fs.existsSync(path.join(projectRoot, '.git'))) {
    const gitOut = await new Promise((resolve, reject) => {
      execFile('git', ['pull', '--ff-only'], { cwd: projectRoot }, (err, stdout, stderr) => {
        if (err) reject(new Error(stderr || err.message));
        else resolve(stdout.trim());
      });
    });
    return { ok: true, mode: 'git_pull', message: `已通过 git pull 更新源码：${gitOut || '完成'}，请重启应用` };
  }

  // 3. Fallback: open GitHub Releases page in browser
  if (updateInfo && updateInfo.htmlUrl) {
    await shell.openExternal(updateInfo.htmlUrl);
    return { ok: true, mode: 'browser', message: '已在浏览器打开 GitHub Release 下载页' };
  }

  return { ok: false, error: '未找到可用的更新包地址' };
}

module.exports = {
  checkForUpdates,
  downloadAndInstallUpdate,
  isNewerVersion,
};
