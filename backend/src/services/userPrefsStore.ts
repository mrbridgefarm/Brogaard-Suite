import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getWritableDataDir, getCandidateDataDirs } from './cryptoStore.js';

export interface CustomThemeConfig {
  accentColor: string;
  surfaceColor: string;
  borderColor: string;
  wallpaperVersion?: number;
}

export const DEFAULT_CUSTOM_THEME: CustomThemeConfig = {
  accentColor: '#7c3aed',
  surfaceColor: '#0f172a',
  borderColor: '#a855f7'
};

export interface UserSuitePrefs {
  themeId: string;
  animationsEnabled?: boolean;
  glassTransparency?: number;
  sendDelaySeconds?: 0 | 6 | 10;
  customTheme?: CustomThemeConfig;
}

export const VALID_THEME_PREFS = new Set<string>([
  'auto',
  'spring-blossom',
  'summer-evening',
  'autumn-forest',
  'winter-snowfall',
  'christmas-cozy',
  'halloween-night',
  'nordic-blue-hour',
  'vesterhavet',
  'nordic-forest',
  'arctic-night',
  'purple-city',
  'vice-sunset',
  'classic-dark',
  'custom'
]);

type AllUserSuitePrefs = Record<string, UserSuitePrefs>;

let memoryPrefs: AllUserSuitePrefs | null = null;

function canonicalUserKey(username: string): string {
  return username.trim().toLowerCase();
}

function normalizeGlassTransparency(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.min(100, Math.max(0, Math.round(raw)));
}

function normalizeSendDelaySeconds(raw: unknown): 0 | 6 | 10 | undefined {
  if (raw === 0 || raw === 6 || raw === 10) return raw;
  return undefined;
}

function migrateThemeId(raw: string): string {
  return raw === 'neon-80s' ? 'purple-city' : raw;
}

function normalizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(trimmed) ? trimmed : fallback;
}

function normalizeCustomTheme(raw: unknown): CustomThemeConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const accentColor = normalizeHexColor(obj.accentColor, DEFAULT_CUSTOM_THEME.accentColor);
  const surfaceColor = normalizeHexColor(obj.surfaceColor, DEFAULT_CUSTOM_THEME.surfaceColor);
  const borderColor = normalizeHexColor(obj.borderColor, DEFAULT_CUSTOM_THEME.borderColor);
  const wallpaperVersion =
    typeof obj.wallpaperVersion === 'number' &&
    Number.isFinite(obj.wallpaperVersion) &&
    obj.wallpaperVersion > 0
      ? Math.round(obj.wallpaperVersion)
      : undefined;
  return {
    accentColor,
    surfaceColor,
    borderColor,
    ...(wallpaperVersion !== undefined ? { wallpaperVersion } : {})
  };
}

function normalizePrefsEntry(raw: any): UserSuitePrefs {
  const rawTheme = migrateThemeId(typeof raw?.themeId === 'string' ? raw.themeId.trim() : '');
  const themeId = VALID_THEME_PREFS.has(rawTheme) ? rawTheme : 'auto';
  const animationsEnabled =
    typeof raw?.animationsEnabled === 'boolean' ? raw.animationsEnabled : undefined;
  const glassTransparency = normalizeGlassTransparency(raw?.glassTransparency);
  const sendDelaySeconds = normalizeSendDelaySeconds(raw?.sendDelaySeconds);
  const customTheme = normalizeCustomTheme(raw?.customTheme);
  return {
    themeId,
    ...(animationsEnabled !== undefined ? { animationsEnabled } : {}),
    ...(glassTransparency !== undefined ? { glassTransparency } : {}),
    ...(sendDelaySeconds !== undefined ? { sendDelaySeconds } : {}),
    ...(customTheme !== undefined ? { customTheme } : {})
  };
}

function cloneAllPrefs(data: AllUserSuitePrefs): AllUserSuitePrefs {
  const copy: AllUserSuitePrefs = {};
  for (const [k, v] of Object.entries(data)) {
    copy[k] = {
      themeId: v.themeId,
      ...(v.animationsEnabled !== undefined ? { animationsEnabled: v.animationsEnabled } : {}),
      ...(v.glassTransparency !== undefined ? { glassTransparency: v.glassTransparency } : {}),
      ...(v.sendDelaySeconds !== undefined ? { sendDelaySeconds: v.sendDelaySeconds } : {}),
      ...(v.customTheme !== undefined ? { customTheme: { ...v.customTheme } } : {})
    };
  }
  return copy;
}

function readAllPrefs(): AllUserSuitePrefs {
  if (memoryPrefs !== null) {
    return cloneAllPrefs(memoryPrefs);
  }
  for (const dir of getCandidateDataDirs()) {
    const filePath = path.join(dir, 'user_prefs.json');
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const normalized: AllUserSuitePrefs = {};
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof k === 'string' && k.trim()) {
              normalized[canonicalUserKey(k)] = normalizePrefsEntry(v);
            }
          }
          memoryPrefs = normalized;
          return cloneAllPrefs(normalized);
        }
      }
    } catch {
      // Ignorér læsefejl
    }
  }
  memoryPrefs = {};
  return {};
}

function writeAllPrefs(data: AllUserSuitePrefs): void {
  memoryPrefs = cloneAllPrefs(data);
  try {
    const filePath = path.join(getWritableDataDir(), 'user_prefs.json');
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.warn('Kunne ikke skrive user_prefs.json til disk (bevares i hukommelse):', err);
  }
}

export function getUserSuitePrefs(username: string): UserSuitePrefs {
  const userKey = canonicalUserKey(username);
  if (!userKey) return { themeId: 'auto' };
  const all = readAllPrefs();
  return all[userKey] || { themeId: 'auto' };
}

export function updateUserSuitePrefs(
  username: string,
  patch: {
    themeId?: string;
    animationsEnabled?: boolean;
    glassTransparency?: number;
    sendDelaySeconds?: number;
    customTheme?: Partial<Pick<CustomThemeConfig, 'accentColor' | 'surfaceColor' | 'borderColor'>>;
  }
): UserSuitePrefs {
  const userKey = canonicalUserKey(username);
  if (!userKey) return { themeId: 'auto' };

  const all = readAllPrefs();
  const current = all[userKey] || { themeId: 'auto' };
  const next: UserSuitePrefs = { ...current };

  if (patch.themeId !== undefined) {
    const clean = migrateThemeId(patch.themeId.trim());
    if (VALID_THEME_PREFS.has(clean)) {
      next.themeId = clean;
    }
  }
  if (typeof patch.animationsEnabled === 'boolean') {
    next.animationsEnabled = patch.animationsEnabled;
  }
  const normalizedGlass = normalizeGlassTransparency(patch.glassTransparency);
  if (normalizedGlass !== undefined) {
    next.glassTransparency = normalizedGlass;
  }
  const normalizedDelay = normalizeSendDelaySeconds(patch.sendDelaySeconds);
  if (normalizedDelay !== undefined) {
    next.sendDelaySeconds = normalizedDelay;
  }
  if (patch.customTheme && typeof patch.customTheme === 'object') {
    const base = current.customTheme || DEFAULT_CUSTOM_THEME;
    next.customTheme = {
      accentColor: normalizeHexColor(patch.customTheme.accentColor, base.accentColor),
      surfaceColor: normalizeHexColor(patch.customTheme.surfaceColor, base.surfaceColor),
      borderColor: normalizeHexColor(patch.customTheme.borderColor, base.borderColor),
      ...(base.wallpaperVersion !== undefined ? { wallpaperVersion: base.wallpaperVersion } : {})
    };
  }

  all[userKey] = normalizePrefsEntry(next);
  writeAllPrefs(all);
  return all[userKey];
}

const MAX_CUSTOM_WALLPAPER_BYTES = 5 * 1024 * 1024;
const WALLPAPER_EXTENSIONS: Array<{ ext: 'jpg' | 'png' | 'webp'; mime: string }> = [
  { ext: 'jpg', mime: 'image/jpeg' },
  { ext: 'png', mime: 'image/png' },
  { ext: 'webp', mime: 'image/webp' }
];

function customWallpaperBaseName(username: string): string {
  return crypto.createHash('sha256').update(canonicalUserKey(username)).digest('hex').slice(0, 32);
}

function detectRasterImageFormat(
  buf: Buffer
): { mime: string; ext: 'jpg' | 'png' | 'webp' } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

function removeWallpaperFilesInDir(dir: string, baseName: string): void {
  for (const item of WALLPAPER_EXTENSIONS) {
    const target = path.join(dir, `${baseName}.${item.ext}`);
    try {
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    } catch {
      // Ignorér slettefejl
    }
  }
}

export function saveUserCustomWallpaper(
  username: string,
  dataUrl: string,
  activate = true
): UserSuitePrefs {
  const userKey = canonicalUserKey(username);
  if (!userKey) {
    throw new Error('Ugyldig brugerkonto.');
  }
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (!match) {
    throw new Error('Kun JPEG, PNG og WebP billeder er tilladt.');
  }
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buf.length === 0) {
    throw new Error('Billedfilen er tom.');
  }
  if (buf.length > MAX_CUSTOM_WALLPAPER_BYTES) {
    throw new Error('Billedet må højst fylde 5 MB.');
  }
  const detected = detectRasterImageFormat(buf);
  if (!detected) {
    throw new Error('Ugyldigt billedformat. Brug venligst JPG, PNG eller WebP.');
  }

  const wallpaperDir = path.join(getWritableDataDir(), 'custom_wallpapers');
  fs.mkdirSync(wallpaperDir, { recursive: true });
  const baseName = customWallpaperBaseName(userKey);
  removeWallpaperFilesInDir(wallpaperDir, baseName);
  fs.writeFileSync(path.join(wallpaperDir, `${baseName}.${detected.ext}`), buf);

  const all = readAllPrefs();
  const current = all[userKey] || { themeId: 'auto' };
  const baseColors = current.customTheme || DEFAULT_CUSTOM_THEME;
  const next: UserSuitePrefs = {
    ...current,
    ...(activate ? { themeId: 'custom' } : {}),
    customTheme: {
      accentColor: normalizeHexColor(baseColors.accentColor, DEFAULT_CUSTOM_THEME.accentColor),
      surfaceColor: normalizeHexColor(baseColors.surfaceColor, DEFAULT_CUSTOM_THEME.surfaceColor),
      borderColor: normalizeHexColor(baseColors.borderColor, DEFAULT_CUSTOM_THEME.borderColor),
      wallpaperVersion: Date.now()
    }
  };
  all[userKey] = normalizePrefsEntry(next);
  writeAllPrefs(all);
  return all[userKey];
}

export function readUserCustomWallpaper(
  username: string
): { buffer: Buffer; mime: string } | null {
  const userKey = canonicalUserKey(username);
  if (!userKey) return null;
  const baseName = customWallpaperBaseName(userKey);
  for (const dir of getCandidateDataDirs()) {
    const wallpaperDir = path.join(dir, 'custom_wallpapers');
    for (const item of WALLPAPER_EXTENSIONS) {
      const target = path.join(wallpaperDir, `${baseName}.${item.ext}`);
      try {
        if (fs.existsSync(target)) {
          return {
            buffer: fs.readFileSync(target),
            mime: item.mime
          };
        }
      } catch {
        // Ignorér læsefejl
      }
    }
  }
  return null;
}

export function deleteUserCustomWallpaper(username: string): UserSuitePrefs {
  const userKey = canonicalUserKey(username);
  if (!userKey) return { themeId: 'auto' };
  const baseName = customWallpaperBaseName(userKey);
  for (const dir of getCandidateDataDirs()) {
    removeWallpaperFilesInDir(path.join(dir, 'custom_wallpapers'), baseName);
  }

  const all = readAllPrefs();
  const current = all[userKey] || { themeId: 'auto' };
  if (current.customTheme) {
    const { wallpaperVersion: _removed, ...colors } = current.customTheme;
    current.customTheme = {
      accentColor: colors.accentColor,
      surfaceColor: colors.surfaceColor,
      borderColor: colors.borderColor
    };
  }
  all[userKey] = normalizePrefsEntry(current);
  writeAllPrefs(all);
  return all[userKey];
}
