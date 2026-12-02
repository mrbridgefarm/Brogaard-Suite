import { ref, computed } from 'vue';
import { L } from '../i18n';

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
  | 'neon-80s'
  | 'cyberpunk-city'
  | 'vice-sunset'
  | 'dark-3d-glass'
  | 'retro-supercar'
  | 'deep-space-3d'
  | 'classic-dark';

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
    id: 'neon-80s',
    name: "80'er Neon",
    nameEn: '80s Neon',
    subtitle: 'Synthwave & retro-gitter',
    subtitleEn: 'Synthwave & retro grid',
    wallpaper: '/themes/neon-80s.svg',
    swatch: '#ec1c9c',
    accent: '#e11d91',
    accentHover: '#f43fb0',
    accentText: '#ffffff',
    accentSoft: 'rgba(236, 28, 156, 0.22)',
    surface: 'rgba(13, 8, 28, 0.76)',
    gridBg: 'rgba(9, 5, 22, 0.78)',
    loginCard: 'rgba(14, 8, 30, 0.34)',
    border: 'rgba(34, 211, 238, 0.28)',
    loginOverlay: 'linear-gradient(180deg, rgba(8, 3, 22, 0.14) 0%, rgba(8, 3, 22, 0.34) 100%)',
    appOverlay: 'rgba(7, 3, 20, 0.36)'
  },
  {
    id: 'cyberpunk-city',
    name: '3D Cyberpunk-by',
    nameEn: '3D Cyberpunk City',
    subtitle: 'Neonlys & fremtidsby',
    subtitleEn: 'Neon lights & futuristic skyline',
    wallpaper: '/themes/cyberpunk-city.jpg',
    swatch: '#06b6d4',
    accent: '#0891b2',
    accentHover: '#06b6d4',
    accentText: '#ffffff',
    accentSoft: 'rgba(6, 182, 212, 0.22)',
    surface: 'rgba(8, 15, 26, 0.74)',
    gridBg: 'rgba(6, 12, 22, 0.78)',
    loginCard: 'rgba(8, 16, 28, 0.32)',
    border: 'rgba(34, 211, 238, 0.28)',
    loginOverlay: 'linear-gradient(180deg, rgba(4, 10, 20, 0.16) 0%, rgba(4, 10, 20, 0.40) 100%)',
    appOverlay: 'rgba(4, 10, 20, 0.40)'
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
    id: 'dark-3d-glass',
    name: 'Mørkt 3D-glas',
    nameEn: 'Dark 3D Glass',
    subtitle: 'Abstrakt 3D-glas & lys',
    subtitleEn: 'Abstract 3D glass & light',
    wallpaper: '/themes/dark-3d-glass.jpg',
    swatch: '#818cf8',
    accent: '#4f46e5',
    accentHover: '#6366f1',
    accentText: '#ffffff',
    accentSoft: 'rgba(99, 102, 241, 0.24)',
    surface: 'rgba(12, 14, 26, 0.74)',
    gridBg: 'rgba(9, 11, 22, 0.78)',
    loginCard: 'rgba(14, 16, 30, 0.30)',
    border: 'rgba(165, 180, 252, 0.20)',
    loginOverlay: 'linear-gradient(180deg, rgba(8, 10, 22, 0.16) 0%, rgba(8, 10, 22, 0.38) 100%)',
    appOverlay: 'rgba(8, 10, 22, 0.38)'
  },
  {
    id: 'retro-supercar',
    name: 'Retro 3D-sportsvogn',
    nameEn: 'Retro 3D Supercar',
    subtitle: "80'er superbil i neonnat",
    subtitleEn: '80s supercar in neon night',
    wallpaper: '/themes/retro-supercar.jpg',
    swatch: '#ef4444',
    accent: '#dc2626',
    accentHover: '#ef4444',
    accentText: '#ffffff',
    accentSoft: 'rgba(239, 68, 68, 0.22)',
    surface: 'rgba(10, 14, 18, 0.75)',
    gridBg: 'rgba(7, 10, 14, 0.79)',
    loginCard: 'rgba(12, 15, 20, 0.32)',
    border: 'rgba(248, 113, 113, 0.25)',
    loginOverlay: 'linear-gradient(180deg, rgba(5, 8, 12, 0.16) 0%, rgba(5, 8, 12, 0.40) 100%)',
    appOverlay: 'rgba(5, 8, 12, 0.40)'
  },
  {
    id: 'deep-space-3d',
    name: '3D Rummet',
    nameEn: '3D Deep Space',
    subtitle: 'Planeter & kosmisk tåge',
    subtitleEn: 'Planets & cosmic nebula',
    wallpaper: '/themes/deep-space-3d.jpg',
    swatch: '#f97316',
    accent: '#ea580c',
    accentHover: '#f97316',
    accentText: '#ffffff',
    accentSoft: 'rgba(249, 115, 22, 0.22)',
    surface: 'rgba(6, 11, 20, 0.74)',
    gridBg: 'rgba(5, 9, 17, 0.78)',
    loginCard: 'rgba(8, 13, 24, 0.28)',
    border: 'rgba(125, 211, 252, 0.18)',
    loginOverlay: 'linear-gradient(180deg, rgba(3, 6, 14, 0.16) 0%, rgba(3, 6, 14, 0.36) 100%)',
    appOverlay: 'rgba(3, 6, 14, 0.36)'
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

const THEME_STORAGE_KEY = 'brogaard_suite_theme_v1';
const THEME_ANIMATIONS_KEY = 'brogaard_suite_theme_animations_v1';

function loadInitialThemeId(): ThemeId {
  if (typeof localStorage === 'undefined') return 'nordic-blue-hour';
  const saved = localStorage.getItem(THEME_STORAGE_KEY) as ThemeId | null;
  if (saved && THEMES.some((t) => t.id === saved)) {
    return saved;
  }
  return 'nordic-blue-hour';
}

function loadInitialAnimationsEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true;
  return localStorage.getItem(THEME_ANIMATIONS_KEY) !== 'false';
}

const activeThemeId = ref<ThemeId>(loadInitialThemeId());
const animationsEnabled = ref<boolean>(loadInitialAnimationsEnabled());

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

const initialTheme = THEMES.find((t) => t.id === activeThemeId.value) || THEMES[0];
applyThemeToDocument(initialTheme);

export function useTheme() {
  const currentTheme = computed<AppTheme>(
    () => THEMES.find((t) => t.id === activeThemeId.value) || THEMES[0]
  );

  function setTheme(id: ThemeId) {
    const target = THEMES.find((t) => t.id === id);
    if (!target) return;
    activeThemeId.value = id;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, id);
    }
    applyThemeToDocument(target);
  }

  function setAnimationsEnabled(enabled: boolean) {
    animationsEnabled.value = enabled;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_ANIMATIONS_KEY, enabled ? 'true' : 'false');
    }
  }

  function toggleAnimations() {
    setAnimationsEnabled(!animationsEnabled.value);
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
    currentTheme,
    animationsEnabled,
    setTheme,
    setAnimationsEnabled,
    toggleAnimations,
    getThemeName,
    getThemeSubtitle
  };
}
