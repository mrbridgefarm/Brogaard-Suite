const https = require('node:https');
const { app, dialog, shell } = require('electron');
const { autoUpdater } = require('electron-updater');

const GITHUB_OWNER = 'mrbridgefarm';
const GITHUB_REPO = 'Brogaard-Suite';
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const STARTUP_DELAY_MS = 15 * 1000;
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 timer

let getWindowFn = () => null;
let getConfigFn = () => ({ autoCheckUpdates: true });
let onStateChangeFn = () => {};
let startupTimer = null;
let intervalTimer = null;
let initialized = false;
let checkInFlight = false;
let promptedVersion = null;
let installedDialogVersion = null;

function canUseNativeAutoUpdater() {
  if (!app.isPackaged) return false;
  if (process.platform === 'win32') {
    return !process.env.PORTABLE_EXECUTABLE_DIR;
  }
  if (process.platform === 'linux') {
    return Boolean(process.env.APPIMAGE);
  }
  return false;
}

const state = {
  status: 'idle',
  currentVersion: app.getVersion(),
  latestVersion: null,
  releaseNotes: null,
  releaseUrl: RELEASES_PAGE_URL,
  progress: 0,
  error: null,
  lastCheckedAt: null,
  canAutoInstall: canUseNativeAutoUpdater()
};

function getUpdateState() {
  return { ...state };
}

function updateState(patch) {
  Object.assign(state, patch);
  const win = getWindowFn();
  if (win && !win.isDestroyed()) {
    win.webContents.send('desktop:update-status', getUpdateState());
  }
  try {
    onStateChangeFn(getUpdateState());
  } catch {
    // Ignore listener errors
  }
}

function parseSemver(version) {
  const clean = String(version || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0];
  const parts = clean.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length === 0 || parts.some((n) => Number.isNaN(n))) return null;
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

function fetchLatestGithubRelease() {
  return new Promise((resolve, reject) => {
    const req = https.get(
      LATEST_RELEASE_API_URL,
      {
        headers: {
          'User-Agent': `Brogaard-Suite-Desktop/${app.getVersion()}`,
          Accept: 'application/vnd.github+json'
        },
        timeout: 12000
      },
      (res) => {
        if (res.statusCode === 404) {
          resolve(null);
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`GitHub API HTTP ${res.statusCode}`));
          return;
        }
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            const data = JSON.parse(raw);
            if (!data || !data.tag_name) {
              resolve(null);
              return;
            }
            resolve({
              version: String(data.tag_name).replace(/^v/i, ''),
              url: typeof data.html_url === 'string' ? data.html_url : RELEASES_PAGE_URL,
              notes: typeof data.body === 'string' ? data.body : null
            });
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('GitHub update check timed out'));
    });
    req.on('error', reject);
  });
}

function focusWindowForDialog() {
  const win = getWindowFn();
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.show();
    win.focus();
    return win;
  }
  return undefined;
}

async function promptUpdateAvailable({ version, releaseUrl, canInstall }) {
  const parentWin = focusWindowForDialog();
  const detail = canInstall
    ? `Brogaard Suite v${version} er klar (du kører v${state.currentVersion}). Vil du hente opdateringen nu?`
    : `Brogaard Suite v${version} er udgivet på GitHub (du kører v${state.currentVersion}). Åbn download-siden for at hente den nyeste installer.`;

  const buttons = canInstall ? ['Hent opdatering', 'Åbn GitHub', 'Senere'] : ['Åbn download-side', 'Senere'];
  const result = await dialog.showMessageBox(parentWin, {
    type: 'info',
    title: 'Ny opdatering tilgængelig',
    message: `Brogaard Suite v${version} er tilgængelig`,
    detail,
    buttons,
    defaultId: 0,
    cancelId: buttons.length - 1
  });

  if (canInstall) {
    if (result.response === 0) {
      await downloadUpdate();
    } else if (result.response === 1) {
      await shell.openExternal(releaseUrl || RELEASES_PAGE_URL);
    }
  } else if (result.response === 0) {
    await shell.openExternal(releaseUrl || RELEASES_PAGE_URL);
  }
}

async function promptUpdateDownloaded(version) {
  if (installedDialogVersion === version) return;
  installedDialogVersion = version;

  const parentWin = focusWindowForDialog();
  const result = await dialog.showMessageBox(parentWin, {
    type: 'info',
    title: 'Opdatering klar til installation',
    message: `Brogaard Suite v${version} er hentet`,
    detail: 'Programmet genstarter og installerer opdateringen med det samme.',
    buttons: ['Genstart & installér nu', 'Installér ved næste lukning'],
    defaultId: 0,
    cancelId: 1
  });

  if (result.response === 0) {
    installUpdate();
  }
}

function wireElectronUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => {
    updateState({
      status: 'checking',
      error: null
    });
  });

  autoUpdater.on('update-available', (info) => {
    const version = String(info.version || '').replace(/^v/i, '');
    const releaseUrl = `${RELEASES_PAGE_URL}/tag/v${version}`;
    updateState({
      status: 'available',
      latestVersion: version || null,
      releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : null,
      releaseUrl,
      progress: 0,
      error: null,
      lastCheckedAt: new Date().toISOString()
    });
  });

  autoUpdater.on('update-not-available', () => {
    updateState({
      status: 'not-available',
      latestVersion: state.currentVersion,
      progress: 0,
      error: null,
      lastCheckedAt: new Date().toISOString()
    });
  });

  autoUpdater.on('download-progress', (progressObj) => {
    const percent = Math.max(0, Math.min(100, Math.round(progressObj.percent || 0)));
    const win = getWindowFn();
    if (win && !win.isDestroyed()) {
      win.setProgressBar(percent / 100);
    }
    updateState({
      status: 'downloading',
      progress: percent,
      error: null
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    const win = getWindowFn();
    if (win && !win.isDestroyed()) {
      win.setProgressBar(-1);
    }
    const version = String(info.version || state.latestVersion || '').replace(/^v/i, '');
    updateState({
      status: 'downloaded',
      latestVersion: version || state.latestVersion,
      progress: 100,
      error: null
    });
    void promptUpdateDownloaded(version || state.currentVersion);
  });

  autoUpdater.on('error', (err) => {
    const win = getWindowFn();
    if (win && !win.isDestroyed()) {
      win.setProgressBar(-1);
    }
    updateState({
      status: 'error',
      progress: 0,
      error: err ? String(err.message || err) : 'Ukendt opdateringsfejl'
    });
  });
}

async function checkGithubFallback({ interactive }) {
  const latest = await fetchLatestGithubRelease();
  const checkedAt = new Date().toISOString();
  if (!latest) {
    updateState({
      status: 'not-available',
      latestVersion: state.currentVersion,
      error: null,
      lastCheckedAt: checkedAt
    });
    if (interactive) {
      await dialog.showMessageBox(focusWindowForDialog(), {
        type: 'info',
        title: 'Opdateringer',
        message: 'Ingen udgivelser fundet endnu',
        detail: `Du kører Brogaard Suite v${state.currentVersion}. Der er endnu ikke publiceret udgivelser på GitHub.`
      });
    }
    return getUpdateState();
  }

  if (compareSemver(latest.version, state.currentVersion) > 0) {
    updateState({
      status: 'available',
      latestVersion: latest.version,
      releaseNotes: latest.notes,
      releaseUrl: latest.url || RELEASES_PAGE_URL,
      error: null,
      lastCheckedAt: checkedAt
    });
    if (interactive || promptedVersion !== latest.version) {
      promptedVersion = latest.version;
      await promptUpdateAvailable({
        version: latest.version,
        releaseUrl: latest.url || RELEASES_PAGE_URL,
        canInstall: state.canAutoInstall
      });
    }
  } else {
    updateState({
      status: 'not-available',
      latestVersion: state.currentVersion,
      error: null,
      lastCheckedAt: checkedAt
    });
    if (interactive) {
      await dialog.showMessageBox(focusWindowForDialog(), {
        type: 'info',
        title: 'Du er opdateret',
        message: 'Brogaard Suite er fuldt opdateret',
        detail: `Du kører allerede den nyeste version (v${state.currentVersion}).`
      });
    }
  }
  return getUpdateState();
}

async function checkForUpdates({ interactive = false } = {}) {
  if (checkInFlight) return getUpdateState();
  checkInFlight = true;

  updateState({
    status: 'checking',
    error: null,
    canAutoInstall: canUseNativeAutoUpdater()
  });

  try {
    if (canUseNativeAutoUpdater()) {
      try {
        const result = await autoUpdater.checkForUpdates();
        const remoteVersion =
          result && result.updateInfo && result.updateInfo.version
            ? String(result.updateInfo.version).replace(/^v/i, '')
            : null;
        if (remoteVersion && compareSemver(remoteVersion, state.currentVersion) > 0) {
          if (interactive || promptedVersion !== remoteVersion) {
            promptedVersion = remoteVersion;
            await promptUpdateAvailable({
              version: remoteVersion,
              releaseUrl: `${RELEASES_PAGE_URL}/tag/v${remoteVersion}`,
              canInstall: true
            });
          }
        } else if (interactive && state.status !== 'available') {
          await dialog.showMessageBox(focusWindowForDialog(), {
            type: 'info',
            title: 'Du er opdateret',
            message: 'Brogaard Suite er fuldt opdateret',
            detail: `Du kører allerede den nyeste version (v${state.currentVersion}).`
          });
        }
        return getUpdateState();
      } catch (nativeErr) {
        console.warn('[updater] Native updater check failed, falling back to GitHub API:', nativeErr);
      }
    }

    return await checkGithubFallback({ interactive });
  } catch (err) {
    const message = err ? String(err.message || err) : 'Kunne ikke kontakte opdateringsserveren.';
    updateState({
      status: 'error',
      error: message,
      lastCheckedAt: new Date().toISOString()
    });
    if (interactive) {
      await dialog.showMessageBox(focusWindowForDialog(), {
        type: 'warning',
        title: 'Kunne ikke tjekke for opdateringer',
        message: 'Opdateringstjekket mislykkedes',
        detail: message
      });
    }
    return getUpdateState();
  } finally {
    checkInFlight = false;
  }
}

async function downloadUpdate() {
  if (!canUseNativeAutoUpdater()) {
    await openReleasesPage();
    return getUpdateState();
  }
  try {
    updateState({ status: 'downloading', progress: 0, error: null });
    await autoUpdater.downloadUpdate();
  } catch (err) {
    updateState({
      status: 'error',
      progress: 0,
      error: err ? String(err.message || err) : 'Download fejlede'
    });
    await shell.openExternal(state.releaseUrl || RELEASES_PAGE_URL);
  }
  return getUpdateState();
}

function installUpdate() {
  if (!canUseNativeAutoUpdater() || state.status !== 'downloaded') {
    return false;
  }
  setImmediate(() => {
    autoUpdater.quitAndInstall(false, true);
  });
  return true;
}

async function openReleasesPage() {
  await shell.openExternal(state.releaseUrl || RELEASES_PAGE_URL);
  return true;
}

function schedulePeriodicChecks() {
  disposeUpdater();
  const cfg = getConfigFn();
  if (!cfg || cfg.autoCheckUpdates === false) {
    return;
  }

  startupTimer = setTimeout(() => {
    const currentCfg = getConfigFn();
    if (currentCfg && currentCfg.autoCheckUpdates !== false) {
      void checkForUpdates({ interactive: false });
    }
  }, STARTUP_DELAY_MS);

  intervalTimer = setInterval(() => {
    const currentCfg = getConfigFn();
    if (currentCfg && currentCfg.autoCheckUpdates !== false) {
      void checkForUpdates({ interactive: false });
    }
  }, CHECK_INTERVAL_MS);
}

function initUpdater({ getWindow, getConfig, onStateChange }) {
  getWindowFn = getWindow || getWindowFn;
  getConfigFn = getConfig || getConfigFn;
  onStateChangeFn = onStateChange || onStateChangeFn;

  if (!initialized) {
    initialized = true;
    if (canUseNativeAutoUpdater()) {
      wireElectronUpdater();
    }
  }

  schedulePeriodicChecks();
}

function disposeUpdater() {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (intervalTimer) {
    clearInterval(intervalTimer);
    intervalTimer = null;
  }
}

module.exports = {
  initUpdater,
  schedulePeriodicChecks,
  checkForUpdates,
  downloadUpdate,
  installUpdate,
  openReleasesPage,
  getUpdateState,
  disposeUpdater
};
