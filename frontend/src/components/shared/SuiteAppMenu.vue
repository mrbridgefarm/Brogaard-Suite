<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import {
  X,
  Keyboard,
  Palette,
  Globe,
  Check,
  ChevronDown,
  ShieldCheck,
  Clock,
  Download,
  Sparkles,
  ExternalLink,
  Trash2,
  Bell,
  Droplets,
  KeyRound,
  Timer,
  AppWindow
} from 'lucide-vue-next';
import { useSuiteStore, type SuiteAutoRefreshMinutes } from '../../stores/suiteStore';
import { useMailStore } from '../../stores/mailStore';
import { useCalendarStore } from '../../stores/calendarStore';
import { useContactsStore } from '../../stores/contactsStore';
import { useTheme, type ThemePreference } from '../../composables/useTheme';
import { useI18n } from '../../i18n';
import {
  mailNotificationsEnabled,
  browserNotificationPermission,
  refreshNotificationPermissionState,
  toggleMailNotifications,
  sendTestMailNotification
} from '../../services/notifications';

withDefaults(
  defineProps<{
    align?: 'left' | 'right';
  }>(),
  {
    align: 'left'
  }
);

const suiteStore = useSuiteStore();
const mailStore = useMailStore();
const calendarStore = useCalendarStore();
const contactsStore = useContactsStore();
const {
  themes,
  activeThemeId,
  themePreference,
  seasonalTheme,
  currentTheme,
  animationsEnabled,
  glassTransparency,
  setTheme,
  toggleAnimations,
  setGlassTransparency,
  getThemeName,
  getThemeSubtitle
} = useTheme();
const glassPresets = computed<Array<{ value: number; label: string }>>(() => [
  { value: 0, label: L('Tæt', 'Solid') },
  { value: 50, label: L('Standard', 'Default') },
  { value: 75, label: L('Let glas', 'Light') },
  { value: 100, label: L('Klart glas', 'Clear') }
]);
function onGlassSliderInput(e: Event) {
  const raw = Number((e.target as HTMLInputElement).value);
  setGlassTransparency(raw);
}
const seasonalThemes = computed(() => themes.filter((t) => t.category === 'seasonal'));
const classicThemes = computed(() => themes.filter((t) => t.category !== 'seasonal'));
const themeGroups = computed(() => [
  {
    key: 'seasonal',
    title: L('Årstider & Højtider', 'Seasons & Holidays'),
    items: seasonalThemes.value
  },
  {
    key: 'classic',
    title: L('Klassiske & 3D Temaer', 'Classic & 3D Themes'),
    items: classicThemes.value
  }
]);
const { locale, dateLocale, setLocale, L } = useI18n();

const isOpen = ref(false);
const isThemesOpen = ref(false);
const isTestingNotification = ref(false);

function toggleMenu() {
  isOpen.value = !isOpen.value;
  if (isOpen.value) {
    refreshNotificationPermissionState();
    isThemesOpen.value = typeof window !== 'undefined' && window.innerWidth >= 1024;
  }
}

async function handleToggleMailNotifications() {
  const res = await toggleMailNotifications();
  if (res.reason === 'denied') {
    suiteStore.notify(
      L('Notifikationer blokeret i browser', 'Notifications blocked in browser'),
      L(
        'Tillad notifikationer for denne side i browserens adressefelt (hængelås-ikonet), og prøv igen.',
        'Allow notifications for this site in your browser address bar, then try again.'
      ),
      'warning'
    );
  } else if (res.reason === 'unsupported') {
    suiteStore.notify(
      L('Ikke understøttet', 'Not supported'),
      L(
        'Denne browser understøtter ikke systemnotifikationer.',
        'This browser does not support desktop popup notifications.'
      ),
      'warning'
    );
  }
}

async function handleSendTestNotification() {
  if (isTestingNotification.value) return;
  isTestingNotification.value = true;
  try {
    const shown = await sendTestMailNotification();
    if (!shown) {
      suiteStore.notify(
        L('Kunne ikke vise notifikation', 'Could not show notification'),
        L(
          'Tillad notifikationer i browseren for at se popups.',
          'Allow browser notifications to display popups.'
        ),
        'warning'
      );
    }
  } finally {
    isTestingNotification.value = false;
  }
}

const syncIntervalOptions = computed<Array<{ value: SuiteAutoRefreshMinutes; label: string }>>(() => [
  { value: 1, label: '1m' },
  { value: 2, label: '2m' },
  { value: 5, label: '5m' },
  { value: 10, label: '10m' },
  { value: 0, label: L('Manuel', 'Manual') }
]);

function formatIsoTime(iso: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString(dateLocale.value, { hour: '2-digit', minute: '2-digit' });
}

const activeLastSyncedLabel = computed(() => {
  if (suiteStore.activeModule === 'mail') return mailStore.lastSyncedAt || '';
  if (suiteStore.activeModule === 'calendar') return formatIsoTime(calendarStore.lastSyncedAt);
  return formatIsoTime(contactsStore.lastSyncedAt);
});

function chooseTheme(id: ThemePreference) {
  setTheme(id);
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && isOpen.value) {
    e.preventDefault();
    e.stopImmediatePropagation();
    isOpen.value = false;
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown);
});
</script>

<template>
  <div class="relative shrink-0">
    <!-- Klikbart Brogaard Suite-ikon med online/offline prik -->
    <button
      type="button"
      class="relative z-50 w-8 h-8 rounded-xl border flex items-center justify-center shadow-sm shrink-0 transition cursor-pointer"
      :class="
        isOpen
          ? 'bg-white/15 border-white/40 ring-2 ring-blue-400/50'
          : 'border-white/15 bg-black/25 hover:bg-white/10 hover:border-white/30'
      "
      :title="`Brogaard Suite — ${L('Menu (Sprog, Sync, Tema & Hjælp)', 'Menu (Language, Sync, Theme & Help)')} · ${suiteStore.username} (${
        suiteStore.connectionStatus === 'online'
          ? 'Online'
          : suiteStore.connectionStatus === 'mailcow_offline'
            ? L('Mailserveren svarer ikke', 'Mail server unreachable')
            : 'Offline'
      })`"
      :aria-expanded="isOpen"
      :aria-label="L('Åbn Brogaard Suite menu', 'Open Brogaard Suite menu')"
      @click="toggleMenu()"
    >
      <img src="/suite-icon.svg" alt="Brogaard Suite" class="w-5 h-5" />
      <span
        class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-slate-900"
        :class="
          suiteStore.connectionStatus === 'online'
            ? 'bg-emerald-400'
            : suiteStore.connectionStatus === 'mailcow_offline'
              ? 'bg-amber-400'
              : 'bg-rose-500'
        "
      ></span>
    </button>

    <Teleport to="body">
      <div
        v-if="isOpen"
        role="dialog"
        aria-modal="true"
        :aria-label="L('Brogaard Suite indstillinger og menu', 'Brogaard Suite settings and menu')"
        class="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2.5 sm:p-5 bg-slate-950/45 backdrop-blur-[2px]"
      >
        <div class="w-full max-w-[96vw] sm:max-w-2xl lg:max-w-4xl xl:max-w-5xl max-h-[92vh] sm:max-h-[86vh] flex flex-col overflow-hidden rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-white/15 shadow-2xl text-xs">
          <!-- Fast header (altid synlig øverst så X ikke scroller væk) -->
          <div class="shrink-0 px-4 py-3 border-b border-white/10 bg-slate-900/95 flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="relative w-8 h-8 rounded-xl border border-white/15 bg-black/35 flex items-center justify-center shrink-0">
                <img src="/suite-icon.svg" alt="Brogaard Suite" class="w-5 h-5" />
                <span
                  class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-slate-900"
                  :class="
                    suiteStore.connectionStatus === 'online'
                      ? 'bg-emerald-400'
                      : suiteStore.connectionStatus === 'mailcow_offline'
                        ? 'bg-amber-400'
                        : 'bg-rose-500'
                  "
                ></span>
              </div>
              <div class="min-w-0">
                <div class="font-bold text-slate-100 leading-tight">Brogaard Suite</div>
                <div class="text-[10.5px] text-slate-400 truncate flex items-center gap-1.5">
                  <span class="truncate">{{ suiteStore.username }}</span>
                  <span>·</span>
                  <span
                    :class="
                      suiteStore.connectionStatus === 'online'
                        ? 'text-emerald-400'
                        : suiteStore.connectionStatus === 'mailcow_offline'
                          ? 'text-amber-400'
                          : 'text-rose-400'
                    "
                  >
                    {{
                      suiteStore.connectionStatus === 'online'
                        ? 'Online'
                        : suiteStore.connectionStatus === 'mailcow_offline'
                          ? L('Mailserveren svarer ikke', 'Mail server unreachable')
                          : 'Offline'
                    }}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              class="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-slate-200 hover:text-white transition shrink-0 flex items-center gap-1.5 text-[11px] font-medium"
              :title="L('Luk (Esc)', 'Close (Esc)')"
              :aria-label="L('Luk menu', 'Close menu')"
              @click="isOpen = false"
            >
              <span class="hidden sm:inline">{{ L('Luk', 'Close') }}</span>
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- Scrollbart indhold: dynamisk 2 kolonner på bred skærm, 1 kolonne på mobil -->
          <div class="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-4">
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
              <!-- Venstre kolonne: Konto, Sprog, Auto-sync & Notifikationer -->
              <div class="lg:col-span-5 space-y-3">

      <!-- Konto & Sikkerhed (2FA, Skift kodeord, App-kodeord & Midlertidige kaldenavne) -->
      <div class="p-2.5 rounded-xl bg-black/25 border border-white/10 space-y-1.5">
        <div class="flex items-center gap-2 font-semibold text-slate-200 px-0.5">
          <KeyRound class="w-4 h-4 text-amber-300 shrink-0" />
          <span>{{ L('Konto & sikkerhed', 'Account & security') }}</span>
        </div>

        <button
          type="button"
          class="w-full px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between gap-2 text-[11px] text-slate-200 font-medium transition"
          @click="isOpen = false; suiteStore.open2faModal()"
        >
          <span class="flex items-center gap-2">
            <ShieldCheck class="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>{{ L('To-trins-godkendelse (2FA)', 'Two-factor auth (2FA)') }}</span>
          </span>
          <span
            class="px-2 py-0.5 rounded-full text-[10px] font-bold border"
            :class="
              suiteStore.twoFactorEnabled
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            "
          >
            {{ suiteStore.twoFactorEnabled ? L('Aktiv', 'On') : L('Fra', 'Off') }}
          </span>
        </button>

        <button
          v-if="suiteStore.canChangePassword"
          type="button"
          class="w-full px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between gap-2 text-[11px] text-slate-200 font-medium transition"
          @click="isOpen = false; suiteStore.openPasswordModal()"
        >
          <span class="flex items-center gap-2">
            <KeyRound class="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>{{ L('Skift adgangskode', 'Change password') }}</span>
          </span>
          <span class="text-[10px] text-slate-400">{{ L('Konto', 'Account') }}</span>
        </button>

        <a
          v-else-if="suiteStore.mailcowPortalUrl"
          :href="suiteStore.mailcowPortalUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="w-full px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between gap-2 text-[11px] text-slate-200 font-medium transition"
          @click="isOpen = false"
        >
          <span class="flex items-center gap-2">
            <KeyRound class="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>{{ L('Skift adgangskode', 'Change password') }}</span>
          </span>
          <ExternalLink class="w-3 h-3 text-slate-400 shrink-0" />
        </a>

        <button
          v-if="suiteStore.canManageAppPasswords"
          type="button"
          class="w-full px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between gap-2 text-[11px] text-slate-200 font-medium transition"
          @click="isOpen = false; suiteStore.openAppPasswordsModal()"
        >
          <span class="flex items-center gap-2">
            <AppWindow class="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>{{ L('App-kodeord', 'App passwords') }}</span>
          </span>
          <span class="text-[10px] text-sky-300">IMAP / DAV</span>
        </button>

        <button
          v-if="suiteStore.canManageTempAliases && suiteStore.isAnyModuleEnabled('mail')"
          type="button"
          class="w-full px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between gap-2 text-[11px] text-slate-200 font-medium transition"
          @click="isOpen = false; suiteStore.setActiveModule('mail'); mailStore.openAliasModal('temp')"
        >
          <span class="flex items-center gap-2">
            <Timer class="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>{{ L('Midlertidige e-mail kaldenavne', 'Temporary email aliases') }}</span>
          </span>
          <span class="text-[10px] text-emerald-300">+</span>
        </button>
      </div>

      <!-- Sprog / Language -->
      <div class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-black/25 border border-white/10">
        <span class="flex items-center gap-2 font-semibold text-slate-200">
          <Globe class="w-4 h-4 text-sky-400 shrink-0" />
          <span>{{ L('Sprog', 'Language') }}</span>
        </span>
        <div class="flex items-center p-0.5 rounded-lg bg-slate-950/80 border border-white/10">
          <button
            type="button"
            class="px-2.5 py-1 rounded-md text-[11px] font-semibold transition"
            :class="locale === 'da' ? 'dav-theme-btn shadow-sm' : 'text-slate-300 hover:text-white'"
            @click="setLocale('da')"
          >
            Dansk
          </button>
          <button
            type="button"
            class="px-2.5 py-1 rounded-md text-[11px] font-semibold transition"
            :class="locale === 'en' ? 'dav-theme-btn shadow-sm' : 'text-slate-300 hover:text-white'"
            @click="setLocale('en')"
          >
            English
          </button>
        </div>
      </div>

      <!-- Auto-synkronisering (fælles for Mail, Kalender & Kontakter) & Offline-cache -->
      <div class="p-2.5 rounded-xl bg-black/25 border border-white/10 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="flex items-center gap-2 font-semibold text-slate-200 min-w-0">
            <Clock class="w-4 h-4 text-emerald-400 shrink-0" />
            <span class="truncate">{{ L('Auto-sync (alle moduler)', 'Auto-sync (all modules)') }}</span>
          </span>
          <span v-if="activeLastSyncedLabel" class="text-[10px] text-slate-400 shrink-0">
            {{ L('Sidst:', 'Last:') }} {{ activeLastSyncedLabel }}
          </span>
        </div>

        <div class="grid grid-cols-5 gap-1">
          <button
            v-for="opt in syncIntervalOptions"
            :key="opt.value"
            type="button"
            class="py-1.5 px-1 rounded-lg text-[11px] text-center transition"
            :class="
              suiteStore.autoRefreshMinutes === opt.value
                ? 'dav-theme-btn font-semibold shadow-sm'
                : 'bg-slate-950/70 hover:bg-white/10 text-slate-300 border border-white/10'
            "
            @click="suiteStore.setAutoRefreshMinutes(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>

        <!-- Manuel offline-caching af de seneste 50 mails i aktiv mappe -->
        <div
          v-if="suiteStore.activeModule === 'mail'"
          class="pt-2 border-t border-white/10 space-y-1.5"
        >
          <div class="flex items-center justify-between text-[10.5px] text-slate-400 px-0.5">
            <span>{{ L('Offline-cache på enheden', 'Device offline cache') }}</span>
            <strong class="text-slate-200">{{ L(`${mailStore.offlineCachedCount} gemt`, `${mailStore.offlineCachedCount} saved`) }}</strong>
          </div>
          <button
            type="button"
            :disabled="mailStore.isCachingOffline || mailStore.isClearingOfflineCache || !suiteStore.isOnline || mailStore.messages.length === 0"
            class="w-full py-1.5 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium flex items-center justify-center gap-1.5 disabled:opacity-45 transition"
            @click="mailStore.prefetchFolderForOffline(50)"
          >
            <Download class="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {{
                mailStore.isCachingOffline
                  ? L(`Gemmer ${mailStore.offlineCacheProgress.done}/${mailStore.offlineCacheProgress.total}...`, `Saving ${mailStore.offlineCacheProgress.done}/${mailStore.offlineCacheProgress.total}...`)
                  : L('Gem seneste 50 i mappen til offline', 'Save latest 50 in folder for offline')
              }}
            </span>
          </button>
          <button
            v-if="mailStore.offlineCachedCount > 0"
            type="button"
            :disabled="mailStore.isClearingOfflineCache"
            class="w-full py-1.5 px-2.5 rounded-xl bg-rose-950/50 hover:bg-rose-900/60 border border-rose-500/30 text-rose-200 font-medium flex items-center justify-center gap-1.5 disabled:opacity-45 transition"
            @click="mailStore.clearOfflineMailCache({ keepLatestCount: 50 })"
          >
            <Trash2 class="w-3.5 h-3.5 text-rose-400" />
            <span>
              {{
                mailStore.isClearingOfflineCache
                  ? L('Rydder offline-mailcache...', 'Clearing offline mail cache...')
                  : L('Ryd offline-mailcache', 'Clear offline mail cache')
              }}
            </span>
          </button>
        </div>
      </div>

      <!-- Notifikationer ved nye mails (Browser-popup) -->
      <div
        v-if="suiteStore.isAnyModuleEnabled('mail')"
        class="p-2.5 rounded-xl bg-black/25 border border-white/10 space-y-2"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="flex items-center gap-2 font-semibold text-slate-200 min-w-0">
            <Bell class="w-4 h-4 text-amber-400 shrink-0" />
            <span class="truncate">{{ L('Notifikationer', 'Notifications') }}</span>
          </span>
          <span class="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-slate-400 shrink-0">
            Browser
          </span>
        </div>

        <button
          type="button"
          class="w-full px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between gap-2 text-[11px] transition"
          @click="handleToggleMailNotifications()"
        >
          <span class="text-slate-200 font-medium truncate">
            {{ L('Besked ved nye mails', 'Notify on new emails') }}
          </span>
          <span
            class="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 border transition"
            :class="
              mailNotificationsEnabled
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            "
          >
            {{ mailNotificationsEnabled ? L('Til', 'On') : L('Fra', 'Off') }}
          </span>
        </button>

        <p class="text-[10.5px] text-slate-400 leading-relaxed px-0.5">
          {{
            L(
              'Viser en browser-popup ved nye mails (aktiverer samtidig browsertilladelse til kalenderpåmindelser).',
              'Shows a browser popup when new emails arrive (also enables permission for calendar reminders).'
            )
          }}
        </p>

        <div
          v-if="browserNotificationPermission === 'denied'"
          class="px-2 py-1.5 rounded-lg bg-amber-950/60 border border-amber-500/30 text-[10.5px] text-amber-200 leading-relaxed"
        >
          {{
            L(
              'Notifikationer er blokeret i browseren — åbn sidetilladelser ved URL-feltet for at tillade dem.',
              'Notifications are blocked in your browser — allow them in site permissions from the address bar.'
            )
          }}
        </div>

        <div
          v-if="mailNotificationsEnabled && suiteStore.autoRefreshMinutes === 0"
          class="px-2 py-1.5 rounded-lg bg-amber-950/60 border border-amber-500/30 text-[10.5px] text-amber-200 leading-relaxed"
        >
          {{
            L(
              'Bemærk: Auto-sync står på "Manuel". Vælg f.eks. 1m eller 2m ovenfor for automatiske mailnotifikationer.',
              'Note: Auto-sync is set to "Manual". Select e.g. 1m or 2m above for automatic email notifications.'
            )
          }}
        </div>

        <button
          v-if="mailNotificationsEnabled"
          type="button"
          :disabled="isTestingNotification"
          class="w-full py-1.5 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium flex items-center justify-center gap-1.5 disabled:opacity-45 transition"
          @click="handleSendTestNotification()"
        >
          <Bell class="w-3.5 h-3.5 text-amber-300" />
          <span>{{ L('Send test-notifikation', 'Send test notification') }}</span>
        </button>
      </div>
              </div>

              <!-- Højre kolonne: Tema & Hurtige Genveje -->
              <div class="lg:col-span-7 space-y-3">
      <!-- Tema / Theme -->
      <div class="rounded-xl bg-black/25 border border-white/10 overflow-hidden">
        <button
          type="button"
          class="w-full px-2.5 py-2 flex items-center justify-between gap-2 hover:bg-white/5 transition text-left"
          @click="isThemesOpen = !isThemesOpen"
        >
          <span class="flex items-center gap-2 min-w-0">
            <Palette class="w-4 h-4 text-purple-400 shrink-0" />
            <span class="font-semibold text-slate-200">{{ L('Tema', 'Theme') }}</span>
            <span class="inline-flex items-center gap-1.5 text-[11px] text-slate-400 truncate">
              <span
                class="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0"
                :style="{ backgroundColor: currentTheme.swatch }"
              ></span>
              <span class="truncate">
                {{
                  themePreference === 'auto'
                    ? `Auto · ${getThemeName(currentTheme)}`
                    : getThemeName(currentTheme)
                }}
              </span>
            </span>
          </span>
          <span class="flex items-center gap-1.5 shrink-0 text-[10.5px] text-slate-400">
            <span class="px-1.5 py-0.5 rounded bg-white/5 border border-white/10">{{ themes.length }}</span>
            <ChevronDown
              class="w-3.5 h-3.5 transition-transform duration-200"
              :class="{ 'rotate-180': isThemesOpen }"
            />
          </span>
        </button>

        <div v-if="isThemesOpen" class="p-2 pt-1.5 border-t border-white/10 space-y-2">
          <!-- Automatisk (følger årstid & højtid) -->
          <button
            type="button"
            class="w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition border"
            :class="
              themePreference === 'auto'
                ? 'bg-white/10 border-white/20 text-white'
                : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/10 text-slate-300'
            "
            @click="chooseTheme('auto')"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <div
                class="w-10 h-7 rounded-md shrink-0 border border-white/15 bg-cover bg-center relative overflow-hidden flex items-center justify-center"
                :style="
                  seasonalTheme.wallpaper
                    ? { backgroundImage: `url(${seasonalTheme.wallpaper})` }
                    : { backgroundColor: '#0f172a' }
                "
              >
                <span
                  class="w-2.5 h-2.5 rounded-full border border-white/40 shadow"
                  :style="{ backgroundColor: seasonalTheme.swatch }"
                ></span>
                <Sparkles
                  v-if="seasonalTheme.effect && seasonalTheme.effect !== 'none'"
                  class="w-2.5 h-2.5 text-amber-200 absolute top-0.5 right-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                />
              </div>
              <div class="min-w-0">
                <div class="text-xs font-semibold truncate">
                  {{ L('Automatisk (årstid & højtid)', 'Automatic (season & holiday)') }}
                </div>
                <div class="text-[10px] text-slate-400 truncate">
                  {{ L(`Aktiv nu: ${getThemeName(seasonalTheme)}`, `Active now: ${getThemeName(seasonalTheme)}`) }}
                </div>
              </div>
            </div>

            <Check
              v-if="themePreference === 'auto'"
              class="w-4 h-4 shrink-0 text-white"
            />
          </button>

          <!-- Slå animerede baggrundseffekter til/fra -->
          <button
            type="button"
            class="w-full px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between gap-2 text-[11px] transition"
            @click="toggleAnimations()"
          >
            <span class="flex items-center gap-1.5 text-slate-200 font-medium">
              <Sparkles class="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>{{ L('Baggrundsanimationer (sne, blade m.m.)', 'Background animations (snow, leaves, etc.)') }}</span>
            </span>
            <span
              class="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 border transition"
              :class="
                animationsEnabled
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              "
            >
              {{ animationsEnabled ? L('Til', 'On') : L('Fra', 'Off') }}
            </span>
          </button>

          <!-- Justerbar glas-gennemsigtighed -->
          <div class="p-2.5 rounded-lg bg-white/5 border border-white/10 space-y-2">
            <div class="flex items-center justify-between gap-2 text-[11px]">
              <span class="flex items-center gap-1.5 text-slate-200 font-medium">
                <Droplets class="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span>{{ L('Glas-gennemsigtighed', 'Glass transparency') }}</span>
              </span>
              <span class="px-1.5 py-0.5 rounded bg-slate-900/80 border border-white/10 text-[10px] font-mono text-sky-200">
                {{ glassTransparency }}%
              </span>
            </div>

            <input
              type="range"
              min="0"
              max="100"
              step="5"
              :value="glassTransparency"
              :disabled="!currentTheme.wallpaper"
              :aria-label="L('Glas-gennemsigtighed', 'Glass transparency')"
              class="w-full accent-sky-400 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              @input="onGlassSliderInput"
            />

            <div class="grid grid-cols-4 gap-1">
              <button
                v-for="preset in glassPresets"
                :key="preset.value"
                type="button"
                :disabled="!currentTheme.wallpaper"
                class="py-1 px-1 rounded-md text-[10px] text-center transition disabled:opacity-40 disabled:cursor-not-allowed"
                :class="
                  glassTransparency === preset.value
                    ? 'dav-theme-btn font-semibold shadow-sm'
                    : 'bg-slate-950/70 hover:bg-white/10 text-slate-300 border border-white/10'
                "
                @click="setGlassTransparency(preset.value)"
              >
                {{ preset.label }}
              </button>
            </div>

            <div v-if="!currentTheme.wallpaper" class="text-[10px] text-slate-400">
              {{ L('Gælder for temaer med baggrundsbillede (ikke Klassisk Mørk).', 'Applies to themes with wallpaper (not Classic Dark).') }}
            </div>
          </div>

          <div class="max-h-64 lg:max-h-72 overflow-y-auto pr-0.5 space-y-2.5">
            <div v-for="group in themeGroups" :key="group.key" class="space-y-1.5">
              <div class="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {{ group.title }}
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <button
                  v-for="t in group.items"
                  :key="t.id"
                  type="button"
                  class="w-full px-2 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition"
                  :class="
                    themePreference === t.id
                      ? 'bg-white/10 border border-white/20 text-white'
                      : themePreference === 'auto' && activeThemeId === t.id
                        ? 'bg-white/[0.06] border border-white/10 text-slate-100'
                        : 'hover:bg-white/5 border border-transparent text-slate-300'
                  "
                  @click="chooseTheme(t.id)"
                >
                  <div class="flex items-center gap-2.5 min-w-0">
                    <div
                      class="w-10 h-7 rounded-md shrink-0 border border-white/15 bg-cover bg-center relative overflow-hidden flex items-center justify-center"
                      :style="
                        t.wallpaper
                          ? { backgroundImage: `url(${t.wallpaper})` }
                          : { backgroundColor: '#0f172a' }
                      "
                    >
                      <span
                        class="w-2.5 h-2.5 rounded-full border border-white/40 shadow"
                        :style="{ backgroundColor: t.swatch }"
                      ></span>
                      <Sparkles
                        v-if="t.effect && t.effect !== 'none'"
                        class="w-2.5 h-2.5 text-amber-200 absolute top-0.5 right-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                      />
                    </div>
                    <div class="min-w-0">
                      <div class="text-xs font-semibold truncate">{{ getThemeName(t) }}</div>
                      <div class="text-[10px] text-slate-400 truncate">{{ getThemeSubtitle(t) }}</div>
                    </div>
                  </div>

                  <Check
                    v-if="themePreference === t.id"
                    class="w-4 h-4 shrink-0 text-white"
                  />
                  <span
                    v-else-if="themePreference === 'auto' && activeThemeId === t.id"
                    class="px-1.5 py-0.5 rounded bg-white/10 text-[9px] font-semibold text-slate-200 shrink-0"
                  >
                    Auto
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Hurtige Genveje & Hjælp (modul-specifik) -->
      <div class="p-2.5 rounded-xl bg-black/25 border border-white/10 space-y-2.5">
        <div class="flex items-center gap-1.5 font-bold text-slate-200 border-b border-white/10 pb-1.5">
          <Keyboard class="w-4 h-4 text-blue-400" />
          <span>{{ L('Hurtige Genveje & Hjælp', 'Keyboard Shortcuts & Help') }}</span>
        </div>

        <div
          v-if="suiteStore.activeModule === 'mail'"
          class="grid grid-cols-2 gap-y-1.5 text-[11px] text-slate-300"
        >
          <span>{{ L('Skift Mail / Kalender / Kontakter:', 'Switch Mail / Calendar / Contacts:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Alt + 1 / 2 / 3</kbd>
          <span>{{ L('Ny e-mail:', 'New email:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Alt + N</kbd>
          <span>{{ L('Send e-mail (i editor):', 'Send email (in editor):') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Ctrl + Enter</kbd>
          <span>{{ L('Næste / Forrige mail:', 'Next / Previous email:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">↓ / ↑</kbd>
          <span>{{ L('Kopiér / Klip mail:', 'Copy / Cut email:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Ctrl+C / Ctrl+X</kbd>
          <span>{{ L('Indsæt i aktiv mappe:', 'Paste into active folder:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Ctrl + V</kbd>
          <span>{{ L('Fortryd handling:', 'Undo action:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Ctrl + Z</kbd>
          <span>{{ L('Markér alle i mappe:', 'Select all in folder:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Ctrl + A</kbd>
          <span>{{ L('Slet til papirkurv:', 'Move to Trash:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Delete</kbd>
        </div>

        <template v-else-if="suiteStore.activeModule === 'calendar'">
          <div class="grid grid-cols-2 gap-y-1.5 text-[11px] text-slate-300">
            <span>{{ L('Skift Mail / Kalender / Kontakter:', 'Switch Mail / Calendar / Contacts:') }}</span>
            <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Alt + 1 / 2 / 3</kbd>
            <span>{{ L('Ny begivenhed:', 'New event:') }}</span>
            <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Alt + N</kbd>
            <span>{{ L('Kopiér begivenhed:', 'Copy event:') }}</span>
            <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Ctrl + C</kbd>
            <span>{{ L('Klip begivenhed:', 'Cut event:') }}</span>
            <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Ctrl + X</kbd>
            <span>{{ L('Indsæt på valgt dag:', 'Paste on selected date:') }}</span>
            <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Ctrl + V</kbd>
            <span>{{ L('Fortryd handling:', 'Undo action:') }}</span>
            <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Ctrl + Z</kbd>
            <span>{{ L('Slet til papirkurv:', 'Move to Trash:') }}</span>
            <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Delete</kbd>
            <span>{{ L('Markér flere aftaler:', 'Select multiple events:') }}</span>
            <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">{{ L('Ctrl + Klik', 'Ctrl + Click') }}</kbd>
            <span>{{ L('Opret / Redigér:', 'Create / Edit:') }}</span>
            <span class="justify-self-end text-[10px] text-slate-400">{{ L('Dobbeltklik', 'Double-click') }}</span>
            <span>{{ L('Kontekstmenu:', 'Context menu:') }}</span>
            <span class="justify-self-end text-[10px] text-slate-400">{{ L('Højreklik', 'Right-click') }}</span>
          </div>

          <div class="pt-2 border-t border-white/10 flex items-start gap-2 text-[11px] text-slate-400">
            <ShieldCheck class="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              <strong class="text-slate-200">{{ L('Mødesikkerhed aktiv:', 'Meeting safeguard active:') }}</strong>
              {{ L('Møder med andre inviterede deltagere spærres automatisk for', 'Meetings with invited attendees automatically lock') }}
              <code class="text-slate-300">Ctrl+C</code>.
            </span>
          </div>
        </template>

        <div
          v-else
          class="grid grid-cols-2 gap-y-1.5 text-[11px] text-slate-300"
        >
          <span>{{ L('Skift Mail / Kalender / Kontakter:', 'Switch Mail / Calendar / Contacts:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Alt + 1 / 2 / 3</kbd>
          <span>{{ L('Ny kontakt:', 'New contact:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Alt + N</kbd>
          <span>{{ L('Markér alle viste:', 'Select all visible:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Ctrl + A</kbd>
          <span>{{ L('Vælg område (fra-til):', 'Select range:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">{{ L('Shift + Klik', 'Shift + Click') }}</kbd>
          <span>{{ L('Vælg flere enkeltvis:', 'Toggle multiple:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">{{ L('Ctrl + Klik', 'Ctrl + Click') }}</kbd>
          <span>{{ L('Næste / Forrige kontakt:', 'Next / Previous contact:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">↓ / ↑</kbd>
          <span>{{ L('Ryd markering:', 'Clear selection:') }}</span>
          <kbd class="justify-self-end px-2 py-0.5 bg-slate-800 border border-slate-700 text-slate-100 rounded text-[10px] font-semibold">Esc</kbd>
        </div>
      </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
