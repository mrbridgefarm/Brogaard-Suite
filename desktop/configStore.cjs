const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const DEFAULT_CONFIG = {
  mode: 'standalone',
  remoteUrl: '',
  localPort: 34817,
  minimizeToTray: true,
  autoCheckUpdates: true,
  windowBounds: {
    width: 1360,
    height: 860,
    isMaximized: false
  }
};

function getConfigFilePath() {
  return path.join(app.getPath('userData'), 'desktop-config.json');
}

function normalizeRemoteUrl(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function sanitizeConfig(raw) {
  const mode = raw && raw.mode === 'remote' ? 'remote' : 'standalone';
  const remoteUrl = normalizeRemoteUrl(raw && raw.remoteUrl);
  const localPort =
    raw && Number.isInteger(raw.localPort) && raw.localPort >= 1024 && raw.localPort <= 65535
      ? raw.localPort
      : DEFAULT_CONFIG.localPort;
  const minimizeToTray =
    raw && typeof raw.minimizeToTray === 'boolean' ? raw.minimizeToTray : DEFAULT_CONFIG.minimizeToTray;
  const autoCheckUpdates =
    raw && typeof raw.autoCheckUpdates === 'boolean'
      ? raw.autoCheckUpdates
      : DEFAULT_CONFIG.autoCheckUpdates;

  const rawBounds = raw && typeof raw.windowBounds === 'object' && raw.windowBounds ? raw.windowBounds : {};
  const width =
    typeof rawBounds.width === 'number' && rawBounds.width >= 600 && rawBounds.width <= 4096
      ? Math.round(rawBounds.width)
      : DEFAULT_CONFIG.windowBounds.width;
  const height =
    typeof rawBounds.height === 'number' && rawBounds.height >= 480 && rawBounds.height <= 4096
      ? Math.round(rawBounds.height)
      : DEFAULT_CONFIG.windowBounds.height;
  const x = typeof rawBounds.x === 'number' && Number.isFinite(rawBounds.x) ? Math.round(rawBounds.x) : undefined;
  const y = typeof rawBounds.y === 'number' && Number.isFinite(rawBounds.y) ? Math.round(rawBounds.y) : undefined;
  const isMaximized = Boolean(rawBounds.isMaximized);

  return {
    mode: mode === 'remote' && !remoteUrl ? 'standalone' : mode,
    remoteUrl,
    localPort,
    minimizeToTray,
    autoCheckUpdates,
    windowBounds: {
      width,
      height,
      ...(x !== undefined && y !== undefined ? { x, y } : {}),
      isMaximized
    }
  };
}

function loadConfig() {
  try {
    const filePath = getConfigFilePath();
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return sanitizeConfig(parsed);
    }
  } catch (err) {
    console.warn('[desktop] Could not read desktop-config.json, using defaults:', err);
  }
  return sanitizeConfig(DEFAULT_CONFIG);
}

function saveConfig(patch) {
  const current = loadConfig();
  const merged = sanitizeConfig({
    ...current,
    ...(patch || {}),
    windowBounds: {
      ...current.windowBounds,
      ...(patch && patch.windowBounds ? patch.windowBounds : {})
    }
  });
  try {
    const filePath = getConfigFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(merged, null, 2), 'utf8');
  } catch (err) {
    console.warn('[desktop] Could not save desktop-config.json:', err);
  }
  return merged;
}

module.exports = {
  loadConfig,
  saveConfig,
  normalizeRemoteUrl
};
