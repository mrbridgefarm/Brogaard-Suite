import fs from 'node:fs';
import path from 'node:path';
import { getWritableDataDir, getCandidateDataDirs } from './cryptoStore.js';

export interface UserSuitePrefs {
  themeId: string;
  animationsEnabled?: boolean;
  glassTransparency?: number;
  sendDelaySeconds?: 0 | 6 | 10;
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
  'cyberpunk-city',
  'vice-sunset',
  'dark-3d-glass',
  'retro-supercar',
  'deep-space-3d',
  'classic-dark'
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

function normalizePrefsEntry(raw: any): UserSuitePrefs {
  const rawTheme = migrateThemeId(typeof raw?.themeId === 'string' ? raw.themeId.trim() : '');
  const themeId = VALID_THEME_PREFS.has(rawTheme) ? rawTheme : 'auto';
  const animationsEnabled =
    typeof raw?.animationsEnabled === 'boolean' ? raw.animationsEnabled : undefined;
  const glassTransparency = normalizeGlassTransparency(raw?.glassTransparency);
  const sendDelaySeconds = normalizeSendDelaySeconds(raw?.sendDelaySeconds);
  return {
    themeId,
    ...(animationsEnabled !== undefined ? { animationsEnabled } : {}),
    ...(glassTransparency !== undefined ? { glassTransparency } : {}),
    ...(sendDelaySeconds !== undefined ? { sendDelaySeconds } : {})
  };
}

function cloneAllPrefs(data: AllUserSuitePrefs): AllUserSuitePrefs {
  const copy: AllUserSuitePrefs = {};
  for (const [k, v] of Object.entries(data)) {
    copy[k] = {
      themeId: v.themeId,
      ...(v.animationsEnabled !== undefined ? { animationsEnabled: v.animationsEnabled } : {}),
      ...(v.glassTransparency !== undefined ? { glassTransparency: v.glassTransparency } : {}),
      ...(v.sendDelaySeconds !== undefined ? { sendDelaySeconds: v.sendDelaySeconds } : {})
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

  all[userKey] = normalizePrefsEntry(next);
  writeAllPrefs(all);
  return all[userKey];
}
