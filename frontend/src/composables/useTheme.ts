import { ref, computed, watch } from 'vue';
import { L } from '../i18n';
import {
  apiUpdateUserPreferences,
  apiUploadCustomWallpaper,
  apiDeleteCustomWallpaper,
  type CustomThemeConfig,
  type UserSuitePreferences
} from '../services/authApi';

export type ThemeId =
  | 'spring-blossom'
  | 'summer-evening'
  | 'autumn-forest'
  | 'winter-snowfall'
  | 'christmas-cozy'
  | 'halloween-night'
  | 'nordic-blue-hour'
  | 'vesterhavet'
  | 'nordic-forest'
  | 'arctic-night'
  | 'purple-city'
  | 'vice-sunset'
  | 'classic-dark'
  | 'custom';

export const DEFAULT_CUSTOM_THEME: CustomThemeConfig = {
  accentColor: '#7c3aed',
  surfaceColor: '#0f172a',
  borderColor: '#a855f7'
};

export type ThemePreference = 'auto' | ThemeId;

export function resolveSeasonalThemeId(date: Date = new Date()): ThemeId {
  const month = date.getMonth() + 1; // 1-12
  const day = date.getDate(); // 1-31

  // Jul: 1. december -> 26. december
  if (month === 12 && day >= 1 && day <= 26) {
    return 'christmas-cozy';
  }

  // Halloween: 14 dage før 31. oktober (fra 17. oktober) og 3 dage efter (til 3. november)
  if ((month === 10 && day >= 17) || (month === 11 && day <= 3)) {
    return 'halloween-night';
  }

  // Forår: 1. marts -> 31. maj
  if (month >= 3 && month <= 5) {
    return 'spring-blossom';
  }

  // Sommer: 1. juni -> 31. august
  if (month >= 6 && month <= 8) {
    return 'summer-evening';
  }

  // Efterår: 1. september -> 30. november (uden for Halloween-vinduet)
  if (month >= 9 && month <= 11) {
    return 'autumn-forest';
  }

  // Vinter: 27. december -> februar
  return 'winter-snowfall';
}

export type ThemeEffect =
  | 'none'
  | 'petals'
  | 'fireflies'
  | 'leaves'
  | 'snow'
  | 'christmas'
  | 'halloween';

export type ThemeCategory = 'seasonal' | 'classic';

export interface AppTheme {
  id: ThemeId;
  name: string;
  nameEn: string;
  subtitle: string;
  subtitleEn: string;
  wallpaper: string | null;
  category?: ThemeCategory;
  effect?: ThemeEffect;
  swatch: string;
  accent: string;
  accentHover: string;
  accentText: string;
  accentSoft: string;
  surface: string;
  gridBg: string;
  loginCard: string;
  border: string;
  loginOverlay: string;
  appOverlay: string;
}

export const THEMES: AppTheme[] = [
  {
    id: 'spring-blossom',
    name: 'Forår',
    nameEn: 'Spring',
    subtitle: 'Kirsebærblomster i skumring',
    subtitleEn: 'Cherry blossoms at twilight',
    wallpaper: '/themes/spring-blossom.jpg',
    category: 'seasonal',
    effect: 'petals',
    swatch: '#f472b6',
    accent: '#db2777',
    accentHover: '#ec4899',
    accentText: '#ffffff',
    accentSoft: 'rgba(236, 72, 153, 0.22)',
    surface: 'rgba(18, 12, 24, 0.72)',
    gridBg: 'rgba(14, 9, 20, 0.76)',
    loginCard: 'rgba(20, 13, 28, 0.30)',
    border: 'rgba(249, 168, 212, 0.20)',
    loginOverlay: 'linear-gradient(180deg, rgba(14, 8, 22, 0.18) 0%, rgba(14, 8, 22, 0.42) 100%)',
    appOverlay: 'rgba(12, 8, 20, 0.40)'
  },
  {
    id: 'summer-evening',
    name: 'Sommer',
    nameEn: 'Summer',
    subtitle: 'Lun sommeraften & ildfluer',
    subtitleEn: 'Warm summer night & fireflies',
    wallpaper: '/themes/summer-evening.jpg',
    category: 'seasonal',
    effect: 'fireflies',
    swatch: '#fbbf24',
    accent: '#d97706',
    accentHover: '#f59e0b',
    accentText: '#ffffff',
    accentSoft: 'rgba(245, 158, 11, 0.22)',
    surface: 'rgba(16, 15, 22, 0.72)',
    gridBg: 'rgba(12, 12, 18, 0.76)',
    loginCard: 'rgba(18, 16, 24, 0.30)',
    border: 'rgba(253, 224, 71, 0.18)',
    loginOverlay: 'linear-gradient(180deg, rgba(10, 10, 20, 0.18) 0%, rgba(10, 10, 20, 0.42) 100%)',
    appOverlay: 'rgba(10, 10, 18, 0.42)'
  },
  {
    id: 'autumn-forest',
    name: 'Efterår',
    nameEn: 'Autumn',
    subtitle: 'Gylden efterårsskov & blade',
    subtitleEn: 'Golden autumn woods & leaves',
    wallpaper: '/themes/autumn-forest.jpg',
    category: 'seasonal',
    effect: 'leaves',
    swatch: '#f97316',
    accent: '#ea580c',
    accentHover: '#f97316',
    accentText: '#ffffff',
    accentSoft: 'rgba(234, 88, 12, 0.24)',
    surface: 'rgba(20, 13, 11, 0.74)',
    gridBg: 'rgba(15, 10, 9, 0.78)',
    loginCard: 'rgba(22, 14, 12, 0.32)',
    border: 'rgba(251, 146, 60, 0.22)',
    loginOverlay: 'linear-gradient(180deg, rgba(14, 9, 7, 0.20) 0%, rgba(14, 9, 7, 0.44) 100%)',
    appOverlay: 'rgba(14, 9, 7, 0.44)'
  },
  {
    id: 'winter-snowfall',
    name: 'Vinter',
    nameEn: 'Winter',
    subtitle: 'Nordisk vinternat & snevejr',
    subtitleEn: 'Nordic winter night & snowfall',
    wallpaper: '/themes/winter-snowfall.jpg',
    category: 'seasonal',
    effect: 'snow',
    swatch: '#38bdf8',
    accent: '#0284c7',
    accentHover: '#0ea5e9',
    accentText: '#ffffff',
    accentSoft: 'rgba(56, 189, 248, 0.22)',
    surface: 'rgba(9, 16, 28, 0.72)',
    gridBg: 'rgba(7, 13, 24, 0.76)',
    loginCard: 'rgba(10, 18, 32, 0.30)',
    border: 'rgba(186, 230, 253, 0.20)',
    loginOverlay: 'linear-gradient(180deg, rgba(6, 12, 24, 0.16) 0%, rgba(6, 12, 24, 0.38) 100%)',
    appOverlay: 'rgba(6, 12, 24, 0.38)'
  },
  {
    id: 'christmas-cozy',
    name: 'Jul',
    nameEn: 'Christmas',
    subtitle: 'Hyggelig julenat, sne & lys',
    subtitleEn: 'Cozy Christmas night, snow & lights',
    wallpaper: '/themes/christmas-cozy.jpg',
    category: 'seasonal',
    effect: 'christmas',
    swatch: '#ef4444',
    accent: '#dc2626',
    accentHover: '#ef4444',
    accentText: '#ffffff',
    accentSoft: 'rgba(220, 38, 38, 0.24)',
    surface: 'rgba(16, 13, 18, 0.74)',
    gridBg: 'rgba(12, 10, 14, 0.78)',
    loginCard: 'rgba(18, 14, 20, 0.32)',
    border: 'rgba(251, 191, 36, 0.24)',
    loginOverlay: 'linear-gradient(180deg, rgba(10, 8, 14, 0.18) 0%, rgba(10, 8, 14, 0.42) 100%)',
    appOverlay: 'rgba(10, 8, 14, 0.42)'
  },
  {
    id: 'halloween-night',
    name: 'Halloween',
    nameEn: 'Halloween',
    subtitle: 'Fuldmåne, flagermus & tåge',
    subtitleEn: 'Full moon, bats & mist',
    wallpaper: '/themes/halloween-night.jpg',
    category: 'seasonal',
    effect: 'halloween',
    swatch: '#fb923c',
    accent: '#ea580c',
    accentHover: '#f97316',
    accentText: '#ffffff',
    accentSoft: 'rgba(249, 115, 22, 0.24)',
    surface: 'rgba(14, 10, 22, 0.76)',
    gridBg: 'rgba(10, 7, 18, 0.80)',
    loginCard: 'rgba(16, 11, 26, 0.34)',
    border: 'rgba(251, 146, 60, 0.26)',
    loginOverlay: 'linear-gradient(180deg, rgba(10, 6, 20, 0.18) 0%, rgba(10, 6, 20, 0.44) 100%)',
    appOverlay: 'rgba(10, 6, 18, 0.44)'
  },
  {
    id: 'nordic-blue-hour',
    name: 'Nordisk Blå Time',
    nameEn: 'Nordic Blue Hour',
    subtitle: 'Fjord i blå time',
    subtitleEn: 'Fjord at blue hour',
    wallpaper: '/themes/nordic-blue-hour.jpg',
    swatch: '#4776ad',
    accent: '#4776ad',
    accentHover: '#5787bf',
    accentText: '#ffffff',
    accentSoft: 'rgba(71, 118, 173, 0.24)',
    surface: 'rgba(10, 17, 30, 0.72)',
    gridBg: 'rgba(8, 14, 26, 0.76)',
    loginCard: 'rgba(12, 19, 32, 0.30)',
    border: 'rgba(255, 255, 255, 0.12)',
    loginOverlay: 'linear-gradient(180deg, rgba(6, 12, 24, 0.18) 0%, rgba(6, 12, 24, 0.40) 100%)',
    appOverlay: 'rgba(6, 11, 22, 0.42)'
  },
  {
    id: 'vesterhavet',
    name: 'Vesterhavet i Skumring',
    nameEn: 'North Sea Dusk',
    subtitle: 'Klitter & varm horisont',
    subtitleEn: 'Dunes & warm horizon',
    wallpaper: '/themes/vesterhavet.jpg',
    swatch: '#d19a66',
    accent: '#d19a66',
    accentHover: '#dca978',
    accentText: '#121318',
    accentSoft: 'rgba(209, 154, 102, 0.22)',
    surface: 'rgba(18, 17, 22, 0.76)',
    gridBg: 'rgba(14, 14, 18, 0.80)',
    loginCard: 'rgba(20, 19, 24, 0.32)',
    border: 'rgba(255, 240, 220, 0.13)',
    loginOverlay: 'linear-gradient(180deg, rgba(12, 11, 16, 0.20) 0%, rgba(12, 11, 16, 0.44) 100%)',
    appOverlay: 'rgba(12, 11, 16, 0.48)'
  },
  {
    id: 'nordic-forest',
    name: 'Nordisk Skov',
    nameEn: 'Nordic Forest',
    subtitle: 'Granskov i morgentåge',
    subtitleEn: 'Pine woods in morning mist',
    wallpaper: '/themes/nordic-forest.jpg',
    swatch: '#2f705e',
    accent: '#2f705e',
    accentHover: '#3b8571',
    accentText: '#ffffff',
    accentSoft: 'rgba(47, 112, 94, 0.25)',
    surface: 'rgba(11, 19, 17, 0.74)',
    gridBg: 'rgba(8, 15, 14, 0.78)',
    loginCard: 'rgba(13, 21, 19, 0.31)',
    border: 'rgba(220, 255, 242, 0.12)',
    loginOverlay: 'linear-gradient(180deg, rgba(7, 14, 12, 0.18) 0%, rgba(7, 14, 12, 0.42) 100%)',
    appOverlay: 'rgba(7, 14, 12, 0.46)'
  },
  {
    id: 'arctic-night',
    name: 'Arktisk Nat',
    nameEn: 'Arctic Night',
    subtitle: 'Fjeldsø & diskret nordlys',
    subtitleEn: 'Mountain lake & subtle aurora',
    wallpaper: '/themes/arctic-night.jpg',
    swatch: '#2d7482',
    accent: '#2d7482',
    accentHover: '#388999',
    accentText: '#ffffff',
    accentSoft: 'rgba(45, 116, 130, 0.25)',
    surface: 'rgba(9, 15, 24, 0.74)',
    gridBg: 'rgba(7, 12, 20, 0.78)',
    loginCard: 'rgba(10, 16, 26, 0.30)',
    border: 'rgba(210, 245, 255, 0.12)',
    loginOverlay: 'linear-gradient(180deg, rgba(5, 9, 18, 0.16) 0%, rgba(5, 9, 18, 0.38) 100%)',
    appOverlay: 'rgba(5, 9, 18, 0.42)'
  },
  {
    id: 'purple-city',
    name: 'Purple City',
    nameEn: 'Purple City',
    subtitle: 'Lilla skumringsby & flodlys',
    subtitleEn: 'Purple twilight skyline & river lights',
    wallpaper: '/themes/purple-city.jpg',
    swatch: '#a855f7',
    accent: '#9333ea',
    accentHover: '#a855f7',
    accentText: '#ffffff',
    accentSoft: 'rgba(168, 85, 247, 0.22)',
    surface: 'rgba(14, 10, 28, 0.76)',
    gridBg: 'rgba(10, 7, 22, 0.78)',
    loginCard: 'rgba(16, 11, 32, 0.34)',
    border: 'rgba(192, 132, 252, 0.24)',
    loginOverlay: 'linear-gradient(180deg, rgba(10, 6, 22, 0.14) 0%, rgba(10, 6, 22, 0.36) 100%)',
    appOverlay: 'rgba(9, 6, 20, 0.38)'
  },
  {
    id: 'vice-sunset',
    name: 'Vice City Skumring',
    nameEn: 'Vice City Dusk',
    subtitle: '3D palmer & neon-solnedgang',
    subtitleEn: '3D palms & neon sunset',
    wallpaper: '/themes/vice-sunset.jpg',
    swatch: '#fb7185',
    accent: '#e11d48',
    accentHover: '#f43f5e',
    accentText: '#ffffff',
    accentSoft: 'rgba(244, 63, 94, 0.22)',
    surface: 'rgba(20, 11, 24, 0.76)',
    gridBg: 'rgba(15, 8, 20, 0.80)',
    loginCard: 'rgba(22, 12, 26, 0.34)',
    border: 'rgba(251, 113, 133, 0.28)',
    loginOverlay: 'linear-gradient(180deg, rgba(16, 8, 22, 0.22) 0%, rgba(16, 8, 22, 0.44) 100%)',
    appOverlay: 'rgba(14, 7, 20, 0.48)'
  },
  {
    id: 'classic-dark',
    name: 'Klassisk Mørk',
    nameEn: 'Classic Dark',
    subtitle: 'Ren mørk uden baggrund',
    subtitleEn: 'Clean dark surface without wallpaper',
    wallpaper: null,
    swatch: '#2563eb',
    accent: '#2563eb',
    accentHover: '#3b82f6',
    accentText: '#ffffff',
    accentSoft: 'rgba(37, 99, 235, 0.22)',
    surface: 'rgba(15, 23, 42, 0.96)',
    gridBg: 'rgba(2, 6, 23, 0.96)',
    loginCard: 'rgba(15, 23, 42, 0.90)',
    border: '#1e293b',
    loginOverlay: 'radial-gradient(circle at 50% 40%, rgba(30, 58, 138, 0.18), rgba(2, 6, 23, 0.98))',
    appOverlay: 'rgba(2, 6, 23, 1)'
  }
];

const USER_THEME_CACHE_KEY = 'brogaard_suite_user_prefs_cache_v1';
const LAST_BROWSER_THEME_KEY = 'brogaard_suite_last_browser_theme_v1';
const LAST_BROWSER_THEME_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dage
export const DEFAULT_GLASS_TRANSPARENCY = 50;

export function normalizeGlassTransparency(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_GLASS_TRANSPARENCY;
  }
  return Math.min(100, Math.max(0, Math.round(raw)));
}

function scaleRgbaAlpha(
  rgba: string,
  transparency: number,
  solidAlpha: number,
  clearAlpha: number
): string {
  const match = rgba.match(
    /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9]*\.?[0-9]+)\s*\)$/i
  );
  if (!match) return rgba;
  const baseAlpha = Number(match[4]);
  const t = normalizeGlassTransparency(transparency) / 100;
  const alpha =
    t <= 0.5
      ? solidAlpha + (baseAlpha - solidAlpha) * (t / 0.5)
      : baseAlpha + (clearAlpha - baseAlpha) * ((t - 0.5) / 0.5);
  const clampedAlpha = Math.min(1, Math.max(0, alpha));
  return `rgba(${match[1]}, ${match[2]}, ${match[3]}, ${clampedAlpha.toFixed(2)})`;
}

function applyGlassTransparency(theme: AppTheme, transparency: number): AppTheme {
  const level = normalizeGlassTransparency(transparency);
  if (!theme.wallpaper || level === DEFAULT_GLASS_TRANSPARENCY) {
    return theme;
  }
  return {
    ...theme,
    surface: scaleRgbaAlpha(theme.surface, level, 0.96, 0.28),
    gridBg: scaleRgbaAlpha(theme.gridBg, level, 0.97, 0.30),
    appOverlay: scaleRgbaAlpha(theme.appOverlay, level, 0.78, 0.12),
    loginCard: scaleRgbaAlpha(theme.loginCard, level, 0.88, 0.16)
  };
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(trimmed) ? trimmed : fallback;
}

function sanitizeCustomThemeConfig(raw?: Partial<CustomThemeConfig> | null): CustomThemeConfig {
  const accentColor = sanitizeHexColor(raw?.accentColor, DEFAULT_CUSTOM_THEME.accentColor);
  const surfaceColor = sanitizeHexColor(raw?.surfaceColor, DEFAULT_CUSTOM_THEME.surfaceColor);
  const borderColor = sanitizeHexColor(raw?.borderColor, DEFAULT_CUSTOM_THEME.borderColor);
  const wallpaperVersion =
    typeof raw?.wallpaperVersion === 'number' &&
    Number.isFinite(raw.wallpaperVersion) &&
    raw.wallpaperVersion > 0
      ? Math.round(raw.wallpaperVersion)
      : undefined;
  return {
    accentColor,
    surfaceColor,
    borderColor,
    ...(wallpaperVersion !== undefined ? { wallpaperVersion } : {})
  };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = sanitizeHexColor(hex, '#000000').slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16)
  };
}

function mixHex(hex: string, target: { r: number; g: number; b: number }, ratio: number): string {
  const src = hexToRgb(hex);
  const clamped = Math.min(1, Math.max(0, ratio));
  const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
  const r = src.r + (target.r - src.r) * clamped;
  const g = src.g + (target.g - src.g) * clamped;
  const b = src.b + (target.b - src.b) * clamped;
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function getContrastTextColor(hex: string): '#ffffff' | '#090d16' {
  const { r, g, b } = hexToRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.56 ? '#090d16' : '#ffffff';
}

function rgbaFromHex(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
}

function buildCustomAppTheme(cfg: CustomThemeConfig): AppTheme {
  const accent = sanitizeHexColor(cfg.accentColor, DEFAULT_CUSTOM_THEME.accentColor);
  const surfaceHex = sanitizeHexColor(cfg.surfaceColor, DEFAULT_CUSTOM_THEME.surfaceColor);
  const borderHex = sanitizeHexColor(cfg.borderColor, DEFAULT_CUSTOM_THEME.borderColor);
  const gridHex = mixHex(surfaceHex, { r: 2, g: 6, b: 23 }, 0.35);
  const hasWallpaper = Boolean(cfg.wallpaperVersion);

  return {
    id: 'custom',
    name: 'Brugerdefineret',
    nameEn: 'Custom',
    subtitle: hasWallpaper ? 'Eget billede & egne farver' : 'Egne farver',
    subtitleEn: hasWallpaper ? 'Custom wallpaper & colors' : 'Custom colors',
    wallpaper: cfg.wallpaperVersion
      ? `/api/auth/preferences/custom-wallpaper?v=${cfg.wallpaperVersion}`
      : null,
    swatch: accent,
    accent,
    accentHover: mixHex(accent, { r: 255, g: 255, b: 255 }, 0.16),
    accentText: getContrastTextColor(accent),
    accentSoft: rgbaFromHex(accent, 0.22),
    surface: rgbaFromHex(surfaceHex, hasWallpaper ? 0.76 : 0.94),
    gridBg: rgbaFromHex(gridHex, hasWallpaper ? 0.80 : 0.96),
    loginCard: rgbaFromHex(surfaceHex, hasWallpaper ? 0.34 : 0.90),
    border: rgbaFromHex(borderHex, 0.28),
    loginOverlay: `linear-gradient(180deg, ${rgbaFromHex(gridHex, 0.16)} 0%, ${rgbaFromHex(gridHex, 0.40)} 100%)`,
    appOverlay: rgbaFromHex(gridHex, hasWallpaper ? 0.42 : 0.98)
  };
}

interface CachedUserThemePrefs {
  themeId: ThemePreference;
  animationsEnabled?: boolean;
  glassTransparency?: number;
  customTheme?: CustomThemeConfig;
}

interface LastBrowserThemeRecord {
  themeId: ThemePreference;
  animationsEnabled: boolean;
  glassTransparency: number;
  savedAt: number;
}

function normalizeThemePref(raw: unknown): ThemePreference {
  if (raw === 'auto') return 'auto';
  if (raw === 'custom') return 'custom';
  const migrated = raw === 'neon-80s' ? 'purple-city' : raw;
  if (typeof migrated === 'string' && THEMES.some((t) => t.id === migrated)) {
    return migrated as ThemeId;
  }
  return 'auto';
}

function readLastBrowserTheme(): {
  themeId: ThemePreference;
  animationsEnabled: boolean;
  glassTransparency: number;
} | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LAST_BROWSER_THEME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastBrowserThemeRecord> | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.savedAt !== 'number') {
      localStorage.removeItem(LAST_BROWSER_THEME_KEY);
      return null;
    }
    if (Date.now() - parsed.savedAt > LAST_BROWSER_THEME_TTL_MS) {
      localStorage.removeItem(LAST_BROWSER_THEME_KEY);
      return null;
    }
    const normalized = normalizeThemePref(parsed.themeId);
    return {
      themeId: normalized === 'custom' ? 'auto' : normalized,
      animationsEnabled:
        typeof parsed.animationsEnabled === 'boolean' ? parsed.animationsEnabled : true,
      glassTransparency: normalizeGlassTransparency(parsed.glassTransparency)
    };
  } catch {
    return null;
  }
}

function writeLastBrowserTheme(prefs: {
  themeId: ThemePreference;
  animationsEnabled: boolean;
  glassTransparency: number;
}): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const normalized = normalizeThemePref(prefs.themeId);
    const record: LastBrowserThemeRecord = {
      themeId: normalized === 'custom' ? 'auto' : normalized,
      animationsEnabled: Boolean(prefs.animationsEnabled),
      glassTransparency: normalizeGlassTransparency(prefs.glassTransparency),
      savedAt: Date.now()
    };
    localStorage.setItem(LAST_BROWSER_THEME_KEY, JSON.stringify(record));
  } catch {
    // Ignorér storage-fejl
  }
}

function readCachedUserPrefs(username: string): CachedUserThemePrefs | null {
  if (typeof localStorage === 'undefined') return null;
  const userKey = username.trim().toLowerCase();
  if (!userKey) return null;
  try {
    const raw = localStorage.getItem(USER_THEME_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, any>;
    const entry = parsed?.[userKey];
    if (!entry || typeof entry !== 'object') return null;
    return {
      themeId: normalizeThemePref(entry.themeId),
      ...(typeof entry.animationsEnabled === 'boolean'
        ? { animationsEnabled: entry.animationsEnabled }
        : {}),
      ...(typeof entry.glassTransparency === 'number' && Number.isFinite(entry.glassTransparency)
        ? { glassTransparency: normalizeGlassTransparency(entry.glassTransparency) }
        : {}),
      ...(entry.customTheme && typeof entry.customTheme === 'object'
        ? { customTheme: sanitizeCustomThemeConfig(entry.customTheme) }
        : {})
    };
  } catch {
    return null;
  }
}

function writeCachedUserPrefs(username: string, prefs: CachedUserThemePrefs) {
  if (typeof localStorage === 'undefined') return;
  const userKey = username.trim().toLowerCase();
  if (!userKey) return;
  try {
    const raw = localStorage.getItem(USER_THEME_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, CachedUserThemePrefs>) : {};
    const next = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    next[userKey] = {
      themeId: normalizeThemePref(prefs.themeId),
      ...(typeof prefs.animationsEnabled === 'boolean'
        ? { animationsEnabled: prefs.animationsEnabled }
        : {}),
      ...(typeof prefs.glassTransparency === 'number' && Number.isFinite(prefs.glassTransparency)
        ? { glassTransparency: normalizeGlassTransparency(prefs.glassTransparency) }
        : {}),
      ...(prefs.customTheme
        ? { customTheme: sanitizeCustomThemeConfig(prefs.customTheme) }
        : {})
    };
    localStorage.setItem(USER_THEME_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Ignorér storage-fejl
  }
}

const initialBrowserTheme = readLastBrowserTheme();
const seasonalThemeId = ref<ThemeId>(resolveSeasonalThemeId());
const authenticatedUsername = ref<string | null>(null);
const userThemePreference = ref<ThemePreference>(
  initialBrowserTheme ? initialBrowserTheme.themeId : 'auto'
);
const animationsEnabled = ref<boolean>(
  initialBrowserTheme ? initialBrowserTheme.animationsEnabled : true
);
const glassTransparency = ref<number>(
  initialBrowserTheme ? initialBrowserTheme.glassTransparency : DEFAULT_GLASS_TRANSPARENCY
);
const customThemeConfig = ref<CustomThemeConfig>({ ...DEFAULT_CUSTOM_THEME });
let glassSyncTimer: ReturnType<typeof setTimeout> | null = null;
let customThemeSyncTimer: ReturnType<typeof setTimeout> | null = null;

const activeThemeId = computed<ThemeId>(() => {
  if (userThemePreference.value === 'auto') {
    return seasonalThemeId.value;
  }
  return userThemePreference.value;
});

const customTheme = computed<AppTheme>(() => buildCustomAppTheme(customThemeConfig.value));

const currentTheme = computed<AppTheme>(() => {
  if (activeThemeId.value === 'custom' && authenticatedUsername.value) {
    return applyGlassTransparency(customTheme.value, glassTransparency.value);
  }
  const base = THEMES.find((t) => t.id === activeThemeId.value) || THEMES[0];
  return applyGlassTransparency(base, glassTransparency.value);
});

const seasonalTheme = computed<AppTheme>(
  () => THEMES.find((t) => t.id === seasonalThemeId.value) || THEMES[0]
);

function refreshSeasonalTheme() {
  const next = resolveSeasonalThemeId();
  if (seasonalThemeId.value !== next) {
    seasonalThemeId.value = next;
  }
  if (!authenticatedUsername.value) {
    const remembered = readLastBrowserTheme();
    if (!remembered) {
      userThemePreference.value = 'auto';
      animationsEnabled.value = true;
      glassTransparency.value = DEFAULT_GLASS_TRANSPARENCY;
    }
  }
}

if (typeof window !== 'undefined') {
  window.setInterval(refreshSeasonalTheme, 15 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      refreshSeasonalTheme();
    }
  });
}

function applyThemeToDocument(theme: AppTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.dataset.hasWallpaper = theme.wallpaper ? 'true' : 'false';
  root.style.setProperty('--theme-accent', theme.accent);
  root.style.setProperty('--theme-accent-hover', theme.accentHover);
  root.style.setProperty('--theme-accent-text', theme.accentText);
  root.style.setProperty('--theme-accent-soft', theme.accentSoft);
  root.style.setProperty('--theme-surface', theme.surface);
  root.style.setProperty('--theme-grid-bg', theme.gridBg);
  root.style.setProperty('--theme-login-card', theme.loginCard);
  root.style.setProperty('--theme-border', theme.border);
  root.style.setProperty('--theme-login-overlay', theme.loginOverlay);
  root.style.setProperty('--theme-app-overlay', theme.appOverlay);
}

watch(
  currentTheme,
  (theme) => {
    applyThemeToDocument(theme);
  },
  { immediate: true }
);

export function syncUserThemeOnLogin(
  username: string,
  serverPrefs?: UserSuitePreferences
): void {
  const userKey = username.trim().toLowerCase();
  if (!userKey) return;
  authenticatedUsername.value = userKey;
  const resolvedPref = normalizeThemePref(serverPrefs?.themeId);
  const resolvedAnim =
    typeof serverPrefs?.animationsEnabled === 'boolean' ? serverPrefs.animationsEnabled : true;
  const resolvedGlass = normalizeGlassTransparency(serverPrefs?.glassTransparency);
  const resolvedCustom = sanitizeCustomThemeConfig(serverPrefs?.customTheme);
  userThemePreference.value = resolvedPref;
  animationsEnabled.value = resolvedAnim;
  glassTransparency.value = resolvedGlass;
  customThemeConfig.value = resolvedCustom;
  writeCachedUserPrefs(userKey, {
    themeId: resolvedPref,
    animationsEnabled: resolvedAnim,
    glassTransparency: resolvedGlass,
    customTheme: resolvedCustom
  });
  writeLastBrowserTheme({
    themeId: resolvedPref,
    animationsEnabled: resolvedAnim,
    glassTransparency: resolvedGlass
  });
}

export function syncUserThemeOffline(username: string): void {
  const userKey = username.trim().toLowerCase();
  if (!userKey) return;
  authenticatedUsername.value = userKey;
  const cached = readCachedUserPrefs(userKey);
  const resolvedPref = cached ? normalizeThemePref(cached.themeId) : 'auto';
  const resolvedAnim =
    cached && typeof cached.animationsEnabled === 'boolean' ? cached.animationsEnabled : true;
  const resolvedGlass = cached ? normalizeGlassTransparency(cached.glassTransparency) : DEFAULT_GLASS_TRANSPARENCY;
  const resolvedCustom = sanitizeCustomThemeConfig(cached?.customTheme);
  userThemePreference.value = resolvedPref;
  animationsEnabled.value = resolvedAnim;
  glassTransparency.value = resolvedGlass;
  customThemeConfig.value = resolvedCustom;
  writeLastBrowserTheme({
    themeId: resolvedPref,
    animationsEnabled: resolvedAnim,
    glassTransparency: resolvedGlass
  });
}

export function clearActiveUserTheme(): void {
  if (glassSyncTimer) {
    clearTimeout(glassSyncTimer);
    glassSyncTimer = null;
  }
  if (customThemeSyncTimer) {
    clearTimeout(customThemeSyncTimer);
    customThemeSyncTimer = null;
  }
  authenticatedUsername.value = null;
  customThemeConfig.value = { ...DEFAULT_CUSTOM_THEME };
  const remembered = readLastBrowserTheme();
  userThemePreference.value = remembered ? remembered.themeId : 'auto';
  animationsEnabled.value = remembered ? remembered.animationsEnabled : true;
  glassTransparency.value = remembered
    ? normalizeGlassTransparency(remembered.glassTransparency)
    : DEFAULT_GLASS_TRANSPARENCY;
}

async function optimizeCustomWallpaperFile(file: File): Promise<string> {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) {
    throw new Error(L('Brug venligst JPG, PNG eller WebP.', 'Please upload a JPG, PNG, or WebP image.'));
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error(L('Filen er for stor (maks 15 MB før komprimering).', 'File is too large (max 15 MB).'));
  }

  const readAsDataUrl = () =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Kunne ikke læse billedfil.'));
      };
      reader.onerror = () => reject(new Error('Kunne ikke læse billedfil.'));
      reader.readAsDataURL(file);
    });

  const rawDataUrl = await readAsDataUrl();
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return rawDataUrl;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Kunne ikke indlæse billede.'));
      el.src = rawDataUrl;
    });
    const maxW = 1920;
    const maxH = 1080;
    const scale = Math.min(1, maxW / img.width, maxH / img.height);
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;
    ctx.fillStyle = '#0b1120';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const jpegUrl = canvas.toDataURL('image/jpeg', 0.86);
    if (jpegUrl && jpegUrl.startsWith('data:image/jpeg;base64,')) {
      return jpegUrl;
    }
    return rawDataUrl;
  } catch {
    if (file.size <= 4.5 * 1024 * 1024) {
      return rawDataUrl;
    }
    throw new Error(L('Billedet kunne ikke behandles.', 'Could not process image.'));
  }
}

export function useTheme() {
  function syncCacheNow(userKey: string) {
    writeCachedUserPrefs(userKey, {
      themeId: userThemePreference.value,
      animationsEnabled: animationsEnabled.value,
      glassTransparency: glassTransparency.value,
      customTheme: customThemeConfig.value
    });
  }

  function setTheme(pref: ThemePreference) {
    const isCustom = pref === 'custom';
    if (isCustom && !authenticatedUsername.value) return;
    if (pref !== 'auto' && !isCustom && !THEMES.some((t) => t.id === pref)) return;
    userThemePreference.value = pref;
    if (authenticatedUsername.value) {
      syncCacheNow(authenticatedUsername.value);
      writeLastBrowserTheme({
        themeId: pref,
        animationsEnabled: animationsEnabled.value,
        glassTransparency: glassTransparency.value
      });
      void apiUpdateUserPreferences({ themeId: pref });
    }
  }

  function setAnimationsEnabled(enabled: boolean) {
    animationsEnabled.value = enabled;
    if (authenticatedUsername.value) {
      syncCacheNow(authenticatedUsername.value);
      writeLastBrowserTheme({
        themeId: userThemePreference.value,
        animationsEnabled: enabled,
        glassTransparency: glassTransparency.value
      });
      void apiUpdateUserPreferences({ animationsEnabled: enabled });
    }
  }

  function toggleAnimations() {
    setAnimationsEnabled(!animationsEnabled.value);
  }

  function setGlassTransparency(level: number) {
    const normalized = normalizeGlassTransparency(level);
    glassTransparency.value = normalized;
    if (authenticatedUsername.value) {
      const userKey = authenticatedUsername.value;
      syncCacheNow(userKey);
      writeLastBrowserTheme({
        themeId: userThemePreference.value,
        animationsEnabled: animationsEnabled.value,
        glassTransparency: normalized
      });
      if (glassSyncTimer) {
        clearTimeout(glassSyncTimer);
      }
      glassSyncTimer = setTimeout(() => {
        glassSyncTimer = null;
        if (authenticatedUsername.value === userKey) {
          void apiUpdateUserPreferences({ glassTransparency: normalized });
        }
      }, 250);
    }
  }

  function setCustomThemeColors(
    patch: Partial<Pick<CustomThemeConfig, 'accentColor' | 'surfaceColor' | 'borderColor'>>,
    activate = true
  ) {
    const merged = sanitizeCustomThemeConfig({
      ...customThemeConfig.value,
      ...patch
    });
    customThemeConfig.value = merged;
    if (activate && authenticatedUsername.value) {
      userThemePreference.value = 'custom';
    }
    if (authenticatedUsername.value) {
      const userKey = authenticatedUsername.value;
      syncCacheNow(userKey);
      if (customThemeSyncTimer) {
        clearTimeout(customThemeSyncTimer);
      }
      const colorsPayload = {
        accentColor: merged.accentColor,
        surfaceColor: merged.surfaceColor,
        borderColor: merged.borderColor
      };
      customThemeSyncTimer = setTimeout(() => {
        customThemeSyncTimer = null;
        if (authenticatedUsername.value === userKey) {
          void apiUpdateUserPreferences({
            ...(activate ? { themeId: 'custom' } : {}),
            customTheme: colorsPayload
          });
        }
      }, 250);
    }
  }

  function resetCustomThemeColors() {
    setCustomThemeColors({ ...DEFAULT_CUSTOM_THEME }, false);
  }

  async function uploadCustomWallpaper(file: File): Promise<void> {
    if (!authenticatedUsername.value) return;
    const userKey = authenticatedUsername.value;
    const dataUrl = await optimizeCustomWallpaperFile(file);
    const updatedPrefs = await apiUploadCustomWallpaper(dataUrl, true);
    if (authenticatedUsername.value !== userKey) return;
    customThemeConfig.value = sanitizeCustomThemeConfig(updatedPrefs.customTheme);
    userThemePreference.value = normalizeThemePref(updatedPrefs.themeId);
    syncCacheNow(userKey);
  }

  async function removeCustomWallpaper(): Promise<void> {
    if (!authenticatedUsername.value) return;
    const userKey = authenticatedUsername.value;
    const updatedPrefs = await apiDeleteCustomWallpaper();
    if (authenticatedUsername.value !== userKey) return;
    customThemeConfig.value = sanitizeCustomThemeConfig(updatedPrefs.customTheme);
    syncCacheNow(userKey);
  }

  function getThemeName(theme: AppTheme): string {
    return L(theme.name, theme.nameEn);
  }

  function getThemeSubtitle(theme: AppTheme): string {
    return L(theme.subtitle, theme.subtitleEn);
  }

  return {
    themes: THEMES,
    activeThemeId,
    themePreference: userThemePreference,
    seasonalThemeId,
    seasonalTheme,
    currentTheme,
    customTheme,
    customThemeConfig,
    animationsEnabled,
    glassTransparency,
    setTheme,
    setAnimationsEnabled,
    toggleAnimations,
    setGlassTransparency,
    setCustomThemeColors,
    resetCustomThemeColors,
    uploadCustomWallpaper,
    removeCustomWallpaper,
    getThemeName,
    getThemeSubtitle
  };
}
