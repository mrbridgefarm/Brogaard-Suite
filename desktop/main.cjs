const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, Menu, Tray, nativeImage, ipcMain, shell, dialog, Notification } = require('electron');
const { loadConfig, saveConfig, normalizeRemoteUrl } = require('./configStore.cjs');
const {
  initUpdater,
  schedulePeriodicChecks,
  checkForUpdates,
  downloadUpdate,
  installUpdate,
  openReleasesPage,
  getUpdateState,
  disposeUpdater
} = require('./updater.cjs');

let mainWindow = null;
let tray = null;
let embeddedServer = null;
let activeOrigin = '';
let desktopConfig = null;
let isQuitting = false;
let boundsSaveTimer = null;
let hasShownTrayBalloon = false;
const activeNotifications = new Set();

function resolveAppIconPath(preferIco = false) {
  const filename = preferIco && process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const candidates = [];
  if (app.isPackaged) {
    candidates.push(path.join(process.resourcesPath, 'assets', filename));
  }
  candidates.push(path.join(__dirname, 'assets', filename));
  candidates.push(path.join(__dirname, 'build', filename));
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[0];
}

function resolveBackendPaths() {
  const backendRoot = app.isPackaged
    ? path.join(process.resourcesPath, 'backend')
    : path.resolve(__dirname, '../backend');

  const bundledPublic = path.join(backendRoot, 'public');
  const devPublic = path.resolve(__dirname, '../frontend/dist');
  const publicDir = app.isPackaged
    ? bundledPublic
    : fs.existsSync(bundledPublic)
      ? bundledPublic
      : devPublic;

  return {
    backendRoot,
    serverEntry: path.join(backendRoot, 'dist', 'server.js'),
    publicDir
  };
}

async function startEmbeddedBackend() {
  if (embeddedServer) return embeddedServer;

  const { serverEntry, publicDir } = resolveBackendPaths();
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Indbygget backend blev ikke fundet: ${serverEntry}`);
  }

  const dataDir = path.join(app.getPath('userData'), 'suite-data');
  fs.mkdirSync(dataDir, { recursive: true });

  process.env.NODE_ENV = 'production';
  process.env.SUITE_DESKTOP_MODE = 'true';
  process.env.DATA_DIR = dataDir;

  const { startSuiteServer } = await import(pathToFileURL(serverEntry).href);

  const preferredPort = desktopConfig ? desktopConfig.localPort : 34817;
  const candidatePorts = [];
  for (let i = 0; i < 10; i += 1) {
    candidatePorts.push(preferredPort + i);
  }
  candidatePorts.push(0);

  let lastErr = null;
  for (const port of candidatePorts) {
    try {
      embeddedServer = await startSuiteServer({
        host: '127.0.0.1',
        port,
        publicDir,
        dataDir,
        desktopMode: true
      });
      return embeddedServer;
    } catch (err) {
      lastErr = err;
      if (err && err.code !== 'EADDRINUSE') {
        throw err;
      }
    }
  }
  throw lastErr || new Error('Kunne ikke binde lokal port til Brogaard Suite backend');
}

async function stopEmbeddedBackend() {
  if (!embeddedServer) return;
  const handle = embeddedServer;
  embeddedServer = null;
  try {
    await handle.close();
  } catch (err) {
    console.warn('[desktop] Error closing embedded backend:', err);
  }
}

async function resolveTargetUrl() {
  if (desktopConfig.mode === 'remote' && desktopConfig.remoteUrl) {
    await stopEmbeddedBackend();
    return desktopConfig.remoteUrl;
  }
  const srv = await startEmbeddedBackend();
  return srv.url;
}

function isAllowedExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function isSameAppOrigin(rawUrl) {
  if (!activeOrigin) return false;
  try {
    return new URL(rawUrl).origin === activeOrigin;
  } catch {
    return false;
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function showDesktopNotification(payload) {
  const title = String(payload && payload.title ? payload.title : 'Brogaard Suite').slice(0, 160);
  const body = String(payload && payload.body ? payload.body : '').slice(0, 300);
  const rawData = payload && typeof payload.data === 'object' && payload.data !== null ? payload.data : null;
  let safeData = null;
  if (rawData && (rawData.module === 'mail' || rawData.module === 'calendar')) {
    safeData = {
      module: rawData.module,
      ...(typeof rawData.folder === 'string' && rawData.folder ? { folder: rawData.folder.slice(0, 200) } : {}),
      ...(typeof rawData.uid === 'number' && Number.isFinite(rawData.uid) ? { uid: rawData.uid } : {}),
      ...(typeof rawData.messageId === 'string' && rawData.messageId ? { messageId: rawData.messageId.slice(0, 260) } : {})
    };
  }

  if (Notification && typeof Notification.isSupported === 'function' && Notification.isSupported()) {
    try {
      const notif = new Notification({
        title,
        body,
        icon: resolveAppIconPath(false),
        silent: Boolean(payload && payload.silent)
      });
      activeNotifications.add(notif);
      const cleanup = () => {
        activeNotifications.delete(notif);
      };
      notif.on('click', () => {
        cleanup();
        showMainWindow();
        if (safeData && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('desktop:notification-click', safeData);
        }
      });
      notif.on('close', cleanup);
      notif.on('failed', cleanup);
      notif.show();
      return { shown: true, method: 'native' };
    } catch {
      // Fald tilbage til tray balloon på Windows hvis native toast fejler
    }
  }

  if (process.platform === 'win32' && tray && !tray.isDestroyed()) {
    try {
      tray.displayBalloon({
        iconType: 'info',
        title,
        content: body || title
      });
      return { shown: true, method: 'balloon' };
    } catch {
      // Ignorér hvis systemnotifikationer er blokeret
    }
  }

  return { shown: false, method: 'unsupported' };
}

function buildAppMenu() {
  const upd = getUpdateState();
  const updateLabel =
    upd.status === 'downloaded'
      ? `Genstart & installér v${upd.latestVersion || ''}`
      : upd.status === 'available'
        ? `Opdatering klar (v${upd.latestVersion || ''})...`
        : 'Tjek for opdateringer...';

  const template = [
    {
      label: 'Fil',
      submenu: [
        {
          label: 'Skjul til bakke',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
          }
        },
        { type: 'separator' },
        {
          label: 'Afslut Brogaard Suite',
          accelerator: 'CmdOrCtrl+Q',
          click: () => {
            isQuitting = true;
            app.quit();
          }
        }
      ]
    },
    {
      label: 'Rediger',
      submenu: [
        { role: 'undo', label: 'Fortryd' },
        { role: 'redo', label: 'Gendan' },
        { type: 'separator' },
        { role: 'cut', label: 'Klip' },
        { role: 'copy', label: 'Kopiér' },
        { role: 'paste', label: 'Indsæt' },
        { role: 'selectAll', label: 'Markér alt' }
      ]
    },
    {
      label: 'Vis',
      submenu: [
        { role: 'reload', label: 'Genindlæs' },
        { role: 'forceReload', label: 'Tving genindlæsning' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Nulstil zoom' },
        { role: 'zoomIn', label: 'Zoom ind' },
        { role: 'zoomOut', label: 'Zoom ud' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Fuld skærm' }
      ]
    },
    {
      label: 'Opdateringer',
      submenu: [
        {
          label: updateLabel,
          click: () => {
            if (upd.status === 'downloaded') {
              installUpdate();
            } else {
              void checkForUpdates({ interactive: true });
            }
          }
        },
        {
          label: 'Automatisk opdateringstjek (hver 4. time)',
          type: 'checkbox',
          checked: Boolean(desktopConfig && desktopConfig.autoCheckUpdates),
          click: (item) => {
            desktopConfig = saveConfig({ autoCheckUpdates: item.checked });
            schedulePeriodicChecks();
            refreshMenus();
          }
        },
        { type: 'separator' },
        {
          label: 'Åbn GitHub Releases...',
          click: () => {
            void openReleasesPage();
          }
        }
      ]
    },
    {
      label: 'Hjælp',
      submenu: [
        {
          label: `Om Brogaard Suite (v${app.getVersion()})`,
          click: () => {
            void dialog.showMessageBox(mainWindow || undefined, {
              type: 'info',
              title: 'Om Brogaard Suite',
              message: `Brogaard Suite v${app.getVersion()}`,
              detail: [
                `Tilstand: ${desktopConfig.mode === 'remote' ? `Remote (${desktopConfig.remoteUrl})` : 'Standalone (lokal motor)'}`,
                `Platform: ${process.platform} (${process.arch})`,
                'Kildekode & opdateringer: https://github.com/mrbridgefarm/Brogaard-Suite'
              ].join('\n')
            });
          }
        }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function updateTrayMenu() {
  if (!tray) return;
  const upd = getUpdateState();
  let updateItemLabel = 'Tjek for opdateringer...';
  if (upd.status === 'checking') {
    updateItemLabel = 'Tjekker for opdateringer...';
  } else if (upd.status === 'downloading') {
    updateItemLabel = `Henter opdatering (${upd.progress}%)...`;
  } else if (upd.status === 'downloaded') {
    updateItemLabel = `Genstart & installér v${upd.latestVersion || ''}`;
  } else if (upd.status === 'available') {
    updateItemLabel = `Ny version v${upd.latestVersion || ''} klar!`;
  }

  const menu = Menu.buildFromTemplate([
    { label: `Brogaard Suite v${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    {
      label: mainWindow && mainWindow.isVisible() ? 'Skjul vindue' : 'Åbn Brogaard Suite',
      click: () => {
        if (mainWindow && mainWindow.isVisible()) {
          mainWindow.hide();
        } else {
          showMainWindow();
        }
      }
    },
    {
      label: updateItemLabel,
      click: () => {
        if (upd.status === 'downloaded') {
          installUpdate();
        } else {
          void checkForUpdates({ interactive: true });
        }
      }
    },
    {
      label: 'Minimer til proceslinje/tray ved lukning',
      type: 'checkbox',
      checked: Boolean(desktopConfig && desktopConfig.minimizeToTray),
      click: (item) => {
        desktopConfig = saveConfig({ minimizeToTray: item.checked });
        refreshMenus();
      }
    },
    { type: 'separator' },
    {
      label: 'Afslut',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(menu);
}

function refreshMenus() {
  buildAppMenu();
  updateTrayMenu();
}

function createTray() {
  if (tray) return;
  let trayIcon;
  if (process.platform === 'win32') {
    const icoPath = resolveAppIconPath(true);
    trayIcon = nativeImage.createFromPath(icoPath);
    if (trayIcon.isEmpty()) {
      const pngPath = resolveAppIconPath(false);
      trayIcon = nativeImage.createFromPath(pngPath);
      if (!trayIcon.isEmpty()) {
        trayIcon = trayIcon.resize({ width: 16, height: 16 });
      }
    }
  } else {
    const pngPath = resolveAppIconPath(false);
    trayIcon = nativeImage.createFromPath(pngPath);
    if (!trayIcon.isEmpty()) {
      trayIcon = trayIcon.resize({ width: 24, height: 24 });
    }
  }
  tray = new Tray(trayIcon);
  tray.setToolTip(`Brogaard Suite v${app.getVersion()}`);
  tray.on('click', () => {
    if (mainWindow && mainWindow.isVisible() && !mainWindow.isMinimized()) {
      mainWindow.focus();
    } else {
      showMainWindow();
    }
  });
  tray.on('double-click', showMainWindow);
  updateTrayMenu();
}

function scheduleSaveBounds() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
  boundsSaveTimer = setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMaximized = mainWindow.isMaximized();
    const bounds = isMaximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    desktopConfig = saveConfig({
      windowBounds: {
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        isMaximized
      }
    });
  }, 400);
}

async function createMainWindow() {
  const targetUrl = await resolveTargetUrl();
  activeOrigin = new URL(targetUrl).origin;

  const bounds = desktopConfig.windowBounds || { width: 1360, height: 860, isMaximized: false };
  const iconPath = resolveAppIconPath(true);

  mainWindow = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    ...(typeof bounds.x === 'number' && typeof bounds.y === 'number' ? { x: bounds.x, y: bounds.y } : {}),
    minWidth: 780,
    minHeight: 560,
    title: 'Brogaard Suite',
    backgroundColor: '#020617',
    icon: iconPath,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  });

  if (bounds.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.on('resize', scheduleSaveBounds);
  mainWindow.on('move', scheduleSaveBounds);
  mainWindow.on('maximize', scheduleSaveBounds);
  mainWindow.on('unmaximize', scheduleSaveBounds);

  mainWindow.on('show', updateTrayMenu);
  mainWindow.on('hide', updateTrayMenu);

  mainWindow.on('close', (event) => {
    if (!isQuitting && desktopConfig && desktopConfig.minimizeToTray && tray) {
      event.preventDefault();
      mainWindow.hide();
      updateTrayMenu();
      if (process.platform === 'win32' && !hasShownTrayBalloon) {
        hasShownTrayBalloon = true;
        try {
          tray.displayBalloon({
            iconType: 'info',
            title: 'Brogaard Suite',
            content:
              'Kører videre i systembakken. Klik på ikonet for at åbne vinduet igen, eller højreklik for at afslutte.'
          });
        } catch {
          // Ignorér hvis systemnotifikationer er blokeret
        }
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isSameAppOrigin(url) && isAllowedExternalUrl(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  await mainWindow.loadURL(targetUrl);
}

function registerIpcHandlers() {
  ipcMain.handle('desktop:get-info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    mode: desktopConfig.mode,
    remoteUrl: desktopConfig.remoteUrl,
    minimizeToTray: desktopConfig.minimizeToTray,
    autoCheckUpdates: desktopConfig.autoCheckUpdates,
    update: getUpdateState()
  }));

  ipcMain.handle('desktop:check-updates', () => checkForUpdates({ interactive: true }));
  ipcMain.handle('desktop:download-update', () => downloadUpdate());
  ipcMain.handle('desktop:install-update', () => installUpdate());
  ipcMain.handle('desktop:open-releases', () => openReleasesPage());
  ipcMain.handle('desktop:show-notification', (_event, payload) => showDesktopNotification(payload));

  ipcMain.handle('desktop:set-preferences', (_event, patch) => {
    const safePatch = {};
    if (patch && typeof patch.minimizeToTray === 'boolean') {
      safePatch.minimizeToTray = patch.minimizeToTray;
    }
    if (patch && typeof patch.autoCheckUpdates === 'boolean') {
      safePatch.autoCheckUpdates = patch.autoCheckUpdates;
    }
    desktopConfig = saveConfig(safePatch);
    if (typeof safePatch.autoCheckUpdates === 'boolean') {
      schedulePeriodicChecks();
    }
    refreshMenus();
    return {
      minimizeToTray: desktopConfig.minimizeToTray,
      autoCheckUpdates: desktopConfig.autoCheckUpdates
    };
  });

  ipcMain.handle('desktop:set-server-mode', async (_event, payload) => {
    const requestedMode = payload && payload.mode === 'remote' ? 'remote' : 'standalone';
    const normalizedRemote = normalizeRemoteUrl(payload && payload.remoteUrl);
    if (requestedMode === 'remote' && !normalizedRemote) {
      throw new Error('Angiv venligst en gyldig HTTPS/HTTP URL (f.eks. https://suite.ditdomæne.dk).');
    }

    desktopConfig = saveConfig({
      mode: requestedMode,
      ...(normalizedRemote ? { remoteUrl: normalizedRemote } : {})
    });

    const targetUrl = await resolveTargetUrl();
    activeOrigin = new URL(targetUrl).origin;
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(targetUrl);
    }
    refreshMenus();
    return {
      mode: desktopConfig.mode,
      remoteUrl: desktopConfig.remoteUrl
    };
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  if (process.platform === 'win32') {
    app.setAppUserModelId('dk.brogaard.suite');
  }

  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    desktopConfig = loadConfig();
    registerIpcHandlers();
    createTray();
    refreshMenus();

    initUpdater({
      getWindow: () => mainWindow,
      getConfig: () => desktopConfig,
      onStateChange: () => refreshMenus()
    });

    try {
      await createMainWindow();
    } catch (err) {
      console.error('[desktop] Startup failed:', err);
      await dialog.showMessageBox({
        type: 'error',
        title: 'Brogaard Suite kunne ikke starte',
        message: 'Fejl ved opstart af lokal server',
        detail: err ? String(err.stack || err.message || err) : 'Ukendt fejl'
      });
      isQuitting = true;
      app.quit();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    disposeUpdater();
    for (const notif of activeNotifications) {
      try {
        notif.close();
      } catch {
        // Ignorér fejl ved lukning af notifikation
      }
    }
    activeNotifications.clear();
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer);
      boundsSaveTimer = null;
    }
    if (tray) {
      tray.destroy();
      tray = null;
    }
    void stopEmbeddedBackend();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && (!desktopConfig || !desktopConfig.minimizeToTray || isQuitting)) {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      void createMainWindow();
    } else {
      showMainWindow();
    }
  });
}
