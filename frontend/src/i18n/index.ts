import { ref, computed } from 'vue';

export type AppLocale = 'da' | 'en';
export type DefaultLanguageConfig = 'da' | 'en' | 'auto';

const USER_LOCALE_KEY = 'brogaard_suite_locale_v1';
const SERVER_DEFAULT_LOCALE_KEY = 'brogaard_suite_default_locale_v1';

export function detectBrowserLocale(): AppLocale {
  if (typeof navigator === 'undefined') return 'da';
  const langs = Array.isArray(navigator.languages) && navigator.languages.length > 0
    ? navigator.languages
    : [navigator.language || ''];
  for (const lang of langs) {
    const normalized = (lang || '').trim().toLowerCase();
    if (!normalized) continue;
    if (normalized === 'da' || normalized.startsWith('da-')) return 'da';
    if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  }
  return 'en';
}

export function resolveConfigLocale(cfg?: string | null): AppLocale {
  const clean = (cfg || '').trim().toLowerCase();
  if (clean === 'en' || clean === 'english') return 'en';
  if (clean === 'auto') return detectBrowserLocale();
  return 'da';
}

function getSavedUserLocale(): AppLocale | null {
  if (typeof localStorage === 'undefined') return null;
  const saved = localStorage.getItem(USER_LOCALE_KEY);
  return saved === 'da' || saved === 'en' ? saved : null;
}

function getInitialLocale(): AppLocale {
  const userLocale = getSavedUserLocale();
  if (userLocale) return userLocale;
  if (typeof localStorage !== 'undefined') {
    const serverDefault = localStorage.getItem(SERVER_DEFAULT_LOCALE_KEY);
    if (serverDefault === 'da' || serverDefault === 'en' || serverDefault === 'auto') {
      return resolveConfigLocale(serverDefault);
    }
  }
  return 'da';
}

export const locale = ref<AppLocale>(getInitialLocale());

function syncDocumentLang(val: AppLocale) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = val;
  }
}

syncDocumentLang(locale.value);

export const isEn = computed(() => locale.value === 'en');
export const dateLocale = computed<'da-DK' | 'en-GB'>(() =>
  locale.value === 'en' ? 'en-GB' : 'da-DK'
);
export const fullCalendarLocale = computed<'da' | 'en-gb'>(() =>
  locale.value === 'en' ? 'en-gb' : 'da'
);

export function L(da: string, en: string): string {
  return locale.value === 'en' ? en : da;
}

export function setLocale(next: AppLocale) {
  locale.value = next;
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(USER_LOCALE_KEY, next);
  }
  syncDocumentLang(next);
}

export function toggleLocale() {
  setLocale(locale.value === 'en' ? 'da' : 'en');
}

export function applyServerDefaultLanguage(cfg?: DefaultLanguageConfig | string | null) {
  const clean = (cfg || '').trim().toLowerCase();
  const normalized: DefaultLanguageConfig =
    clean === 'en' || clean === 'english' ? 'en' : clean === 'auto' ? 'auto' : 'da';

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(SERVER_DEFAULT_LOCALE_KEY, normalized);
  }

  if (!getSavedUserLocale()) {
    const resolved = resolveConfigLocale(normalized);
    locale.value = resolved;
    syncDocumentLang(resolved);
  }
}

export function useI18n() {
  return {
    locale,
    isEn,
    dateLocale,
    fullCalendarLocale,
    L,
    setLocale,
    toggleLocale,
    applyServerDefaultLanguage
  };
}
