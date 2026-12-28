<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import {
  X,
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
  AppWindow,
  HardDrive,
  RefreshCw,
  Keyboard,
  Send,
  Upload,
  SlidersHorizontal,
  RotateCcw,
  Image as ImageIcon
} from 'lucide-vue-next';
import { useSuiteStore, type SuiteAutoRefreshMinutes } from '../../stores/suiteStore';
import { useMailStore, type SendDelaySeconds } from '../../stores/mailStore';
import { useCalendarStore } from '../../stores/calendarStore';
import { useContactsStore } from '../../stores/contactsStore';
import { useTheme, type ThemePreference } from '../../composables/useTheme';
import { useI18n } from '../../i18n';
import {
  mailNotificationsEnabled,
  browserNotificationPermission,
  refreshNotificationPermissionState,
  toggleMailNotifications,
  sendTestMailNotification,
  webPushSupported,
  webPushEnabled,
  webPushSubscriptionCount,
  refreshWebPushStatus,
  enableWebPush,
  disableWebPush,
  sendWebPushTest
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
  customTheme,
  customThemeConfig,
  animationsEnabled,
  glassTransparency,
  setTheme,
  toggleAnimations,
  setGlassTransparency,
  setCustomThemeColors,
  resetCustomThemeColors,
  uploadCustomWallpaper,
  removeCustomWallpaper,
  getThemeName,
  getThemeSubtitle
} = useTheme();
const isCustomEditorOpen = ref(false);
const isUploadingWallpaper = ref(false);
const customWallpaperInput = ref<HTMLInputElement | null>(null);
const customColorPresets = [
  { id: 'violet', label: 'Lilla', accentColor: '#7c3aed', surfaceColor: '#0f172a', borderColor: '#a855f7' },
  { id: 'ocean', label: 'Havblå', accentColor: '#0284c7', surfaceColor: '#091526', borderColor: '#38bdf8' },
  { id: 'emerald', label: 'Smaragd', accentColor: '#059669', surfaceColor: '#071a16', borderColor: '#34d399' },
  { id: 'rose', label: 'Rosa', accentColor: '#e11d48', surfaceColor: '#1a0c18', borderColor: '#fb7185' },
  { id: 'amber', label: 'Rav', accentColor: '#d97706', surfaceColor: '#17110a', borderColor: '#fbbf24' }
];
function selectCustomThemeCard() {
  chooseTheme('custom');
  if (!customThemeConfig.value.wallpaperVersion) {
    isCustomEditorOpen.value = true;
  }
}
function triggerWallpaperPicker() {
  customWallpaperInput.value?.click();
}
async function handleCustomWallpaperChange(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || isUploadingWallpaper.value) return;
  isUploadingWallpaper.value = true;
  try {
    await uploadCustomWallpaper(file);
    isCustomEditorOpen.value = true;
    suiteStore.notify(
      L('Baggrundsbillede gemt', 'Wallpaper saved'),
      L('Dit brugerdefinerede tema er opdateret og synkroniseret.', 'Your custom theme has been updated and synced.'),
      'success'
    );
  } catch (err: any) {
    suiteStore.notify(
      L('Kunne ikke uploade billede', 'Could not upload image'),
      err?.message || L('Prøv et mindre JPG-, PNG- eller WebP-billede.', 'Try a smaller JPG, PNG, or WebP image.'),
      'error'
    );
  } finally {
    isUploadingWallpaper.value = false;
  }
}
async function handleRemoveCustomWallpaper() {
  if (isUploadingWallpaper.value) return;
  isUploadingWallpaper.value = true;
  try {
    await removeCustomWallpaper();
    suiteStore.notify(
      L('Billede fjernet', 'Wallpaper removed'),
      L('Dine brugerdefinerede farver er bevaret.', 'Your custom colors were kept.'),
      'info'
    );
  } catch (err: any) {
    suiteStore.notify(
      L('Kunne ikke fjerne billede', 'Could not remove wallpaper'),
      err?.message || L('Prøv igen.', 'Please try again.'),
      'error'
    );
  } finally {
    isUploadingWallpaper.value = false;
  }
}
function onCustomColorInput(field: 'accentColor' | 'surfaceColor' | 'borderColor', e: Event) {
  const val = (e.target as HTMLInputElement).value;
  setCustomThemeColors({ [field]: val }, true);
}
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
    title: L('Klassiske Temaer', 'Classic Themes'),
    items: classicThemes.value
  }
]);
const { locale, dateLocale, setLocale, L } = useI18n();
const sendDelayOptions = computed<Array<{ value: SendDelaySeconds; label: string }>>(() => [
  { value: 0, label: L('Fra (straks)', 'Off (instant)') },
  { value: 6, label: L('6 sek.', '6 sec') },
  { value: 10, label: L('10 sek.', '10 sec') }
]);

const isOpen = ref(false);
const isThemesOpen = ref(false);
const isTestingNotification = ref(false);
const isTogglingWebPush = ref(false);

function toggleMenu() {
  isOpen.value = !isOpen.value;
  if (isOpen.value) {
    refreshNotificationPermissionState();
    void refreshWebPushStatus();
    isThemesOpen.value = typeof window !== 'undefined' && window.innerWidth >= 1024;
    if (themePreference.value === 'custom') {
      isCustomEditorOpen.value = true;
    }
    if (suiteStore.isAnyModuleEnabled('mail') && suiteStore.isOnline) {
      void mailStore.refreshQuota(true);
    }
  }
}

async function handleToggleWebPush() {
  if (isTogglingWebPush.value) return;
  isTogglingWebPush.value = true;
  try {
    if (webPushEnabled.value) {
      await disableWebPush();
      suiteStore.notify(
        L('Baggrunds-push slået fra', 'Background push disabled'),
        L('Denne enhed modtager ikke længere push når appen er lukket.', 'This device no longer receives background push notifications.'),
        'info'
      );
    } else {
      const res = await enableWebPush();
      if (!res.enabled) {
        suiteStore.notify(
          L('Kunne ikke aktivere Web Push', 'Could not enable Web Push'),
          res.error || L('Tjek browserens notifikationstilladelser.', 'Check browser notification permissions.'),
          'warning'
        );
      } else {
        suiteStore.notify(
          L('Baggrunds-push aktiveret', 'Background push enabled'),
          L('Du får nu besked om nye mails og aftaler — også når appen er lukket.', 'You will now be notified about new emails and events even when the app is closed.'),
          'success'
        );
      }
    }
  } finally {
    isTogglingWebPush.value = false;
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
    if (webPushEnabled.value) {
      const res = await sendWebPushTest();
      if (res.deliveredCount > 0) {
        suiteStore.notify(
          L('Web Push test sendt', 'Web Push test sent'),
          L(`Leveret til ${res.deliveredCount} enhed(er).`, `Delivered to ${res.deliveredCount} device(s).`),
          'success'
        );
        return;
      }
    }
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
  } catch (err: any) {
    suiteStore.notify(
      L('Notifikationsfejl', 'Notification error'),
      err?.message || L('Kunne ikke sende testnotifikation.', 'Could not send test notification.'),
      'error'
    );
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

function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  const decimals = idx >= 3 ? 2 : idx >= 2 ? 1 : 0;
  return `${val.toLocaleString(dateLocale.value, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })} ${units[idx]}`;
}

const quotaPercent = computed<number | null>(() => {
  const q = mailStore.quota;
  if (!q || !q.supported || !q.limitBytes || q.limitBytes <= 0) return null;
  if (typeof q.percent === 'number' && Number.isFinite(q.percent)) {
    return Math.max(0, Math.min(100, q.percent));
  }
  return Math.max(0, Math.min(100, Math.round((q.usedBytes / q.limitBytes) * 1000) / 10));
});

const quotaBarClass = computed(() => {
  const pct = quotaPercent.value ?? 0;
  if (pct >= 90) return 'bg-rose-500';
  if (pct >= 75) return 'bg-amber-400';
  return 'bg-emerald-400';
});

const totalMailCount = computed<number | null>(() => {
  if (typeof mailStore.quota?.messagesUsed === 'number') {
    return mailStore.quota.messagesUsed;
  }
  if (mailStore.folders.length > 0) {
    return mailStore.folders.reduce((sum, f) => sum + Number(f.totalMessages || 0), 0);
  }
  return null;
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
      :title="`Brogaard Suite — ${L('Menu (Konto, Sprog, Sync & Tema)', 'Menu (Account, Language, Sync & Theme)')} · ${suiteStore.username} (${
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

        <button
          v-if="suiteStore.isAnyModuleEnabled('mail') || suiteStore.isAnyModuleEnabled('calendar')"
          type="button"
          class="w-full px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between gap-2 text-[11px] text-slate-200 font-medium transition"
          @click="isOpen = false; suiteStore.openRetentionModal(suiteStore.activeModule === 'calendar' ? 'calendar' : 'mail')"
        >
          <span class="flex items-center gap-2">
            <Trash2 class="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <span>{{ L('Oprydning (Mail & Kalender)', 'Cleanup (Mail & Calendar)') }}</span>
          </span>
          <span class="text-[10px] text-slate-400">{{ L('Auto / Manuel', 'Auto / Manual') }}</span>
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

        <!-- Baggrunds-push via Service Worker (Web Push / VAPID) -->
        <button
          v-if="webPushSupported"
          type="button"
          :disabled="isTogglingWebPush"
          class="w-full px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between gap-2 text-[11px] transition disabled:opacity-50"
          @click="handleToggleWebPush()"
        >
          <span class="text-slate-200 font-medium truncate">
            {{ L('Baggrunds-push (lukket app)', 'Background push (closed app)') }}
          </span>
          <span
            class="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 border transition"
            :class="
              webPushEnabled
                ? 'bg-sky-500/20 text-sky-300 border-sky-400/35'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            "
          >
            {{
              isTogglingWebPush
                ? '...'
                : webPushEnabled
                  ? L(`Aktiv (${webPushSubscriptionCount})`, `Active (${webPushSubscriptionCount})`)
                  : L('Fra', 'Off')
            }}
          </span>
        </button>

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
          v-if="mailNotificationsEnabled || webPushEnabled"
          type="button"
          :disabled="isTestingNotification"
          class="w-full py-1.5 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium flex items-center justify-center gap-1.5 disabled:opacity-45 transition"
          @click="handleSendTestNotification()"
        >
          <Bell class="w-3.5 h-3.5 text-amber-300" />
          <span>{{ L('Send test-notifikation', 'Send test notification') }}</span>
        </button>

        <button
          type="button"
          class="w-full py-1.5 px-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white text-[11px] font-medium flex items-center justify-between transition"
          @click="isOpen = false; suiteStore.openShortcutsModal()"
        >
          <span class="flex items-center gap-1.5">
            <Keyboard class="w-3.5 h-3.5 text-blue-400" />
            <span>{{ L('Tastaturgenveje', 'Keyboard shortcuts') }}</span>
          </span>
          <kbd class="px-1.5 py-0.2 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-300 font-mono">?</kbd>
        </button>
      </div>

      <!-- Afsendelsesforsinkelse (Fortryd afsendelse) -->
      <div
        v-if="suiteStore.isAnyModuleEnabled('mail')"
        class="p-2.5 rounded-xl bg-black/25 border border-white/10 space-y-2"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="flex items-center gap-2 font-semibold text-slate-200 min-w-0">
            <Send class="w-4 h-4 text-blue-400 shrink-0" />
            <span class="truncate">{{ L('Afsendelsesforsinkelse', 'Undo send delay') }}</span>
          </span>
          <span class="text-[10px] text-slate-400 shrink-0">
            {{ mailStore.sendDelaySeconds > 0 ? `${mailStore.sendDelaySeconds}s` : L('Straks', 'Instant') }}
          </span>
        </div>

        <div class="grid grid-cols-3 gap-1">
          <button
            v-for="opt in sendDelayOptions"
            :key="opt.value"
            type="button"
            class="py-1.5 px-1 rounded-lg text-[11px] text-center transition"
            :class="
              mailStore.sendDelaySeconds === opt.value
                ? 'dav-theme-btn font-semibold shadow-sm'
                : 'bg-slate-950/70 hover:bg-white/10 text-slate-300 border border-white/10'
            "
            @click="mailStore.setSendDelaySeconds(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>

        <p class="text-[10.5px] text-slate-400 leading-relaxed px-0.5">
          {{
            L(
              'Giver et kort vindue til at fortryde afsendelse af en mail, før den sendes. Gemmes på din konto på tværs af enheder.',
              'Gives you a short window to undo sending an email before it is sent. Saved to your account across devices.'
            )
          }}
        </p>
      </div>

      <!-- Lagerplads på mailserveren -->
      <div
        v-if="suiteStore.isAnyModuleEnabled('mail')"
        class="p-2.5 rounded-xl bg-black/25 border border-white/10 space-y-2"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="flex items-center gap-2 font-semibold text-slate-200 min-w-0">
            <HardDrive class="w-4 h-4 text-sky-400 shrink-0" />
            <span class="truncate">{{ L('Lagerplads på serveren', 'Server storage') }}</span>
          </span>
          <div class="flex items-center gap-1.5 shrink-0">
            <span
              v-if="quotaPercent !== null"
              class="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-semibold text-slate-200"
            >
              {{ quotaPercent }}%
            </span>
            <button
              type="button"
              :disabled="mailStore.isLoadingQuota || !suiteStore.isOnline"
              class="p-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-slate-300 hover:text-white disabled:opacity-45 transition"
              :title="L('Opdatér lagerplads', 'Refresh storage usage')"
              @click="mailStore.refreshQuota(false)"
            >
              <RefreshCw class="w-3 h-3" :class="{ 'animate-spin': mailStore.isLoadingQuota }" />
            </button>
          </div>
        </div>

        <template v-if="mailStore.quota?.supported">
          <div
            v-if="quotaPercent !== null"
            class="h-2 rounded-full bg-slate-950/80 border border-white/10 overflow-hidden"
          >
            <div
              class="h-full rounded-full transition-all duration-500"
              :class="quotaBarClass"
              :style="{ width: `${Math.max(quotaPercent > 0 ? 2 : 0, quotaPercent)}%` }"
            ></div>
          </div>

          <div class="flex items-center justify-between gap-2 text-[11px]">
            <span class="text-slate-300">
              {{ L('Brugt:', 'Used:') }}
              <strong class="text-white">{{ formatStorageBytes(mailStore.quota.usedBytes) }}</strong>
            </span>
            <span class="text-slate-400">
              {{
                mailStore.quota.limitBytes
                  ? `${L('Plads:', 'Limit:')} ${formatStorageBytes(mailStore.quota.limitBytes)}`
                  : L('Ubegrænset', 'Unlimited')
              }}
            </span>
          </div>

          <div class="flex items-center justify-between gap-2 text-[10.5px] text-slate-400 pt-0.5 border-t border-white/5">
            <span v-if="mailStore.quota.limitBytes">
              {{ L('Ledig:', 'Free:') }}
              {{ formatStorageBytes(Math.max(0, mailStore.quota.limitBytes - mailStore.quota.usedBytes)) }}
            </span>
            <span v-else>{{ L('Ingen fast pladsgrænse', 'No fixed quota limit') }}</span>
            <span v-if="totalMailCount !== null">
              {{ totalMailCount.toLocaleString(dateLocale) }} {{ L('e-mails', 'emails') }}
            </span>
          </div>
        </template>

        <div v-else-if="mailStore.isLoadingQuota" class="text-[11px] text-slate-400">
          {{ L('Henter lagerplads fra mailserveren...', 'Loading storage usage from mail server...') }}
        </div>

        <div v-else class="text-[11px] text-slate-400">
          {{ L('Lagerplads oplyses ikke af mailserveren.', 'Storage quota is not reported by the mail server.') }}
        </div>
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
            <span class="px-1.5 py-0.5 rounded bg-white/5 border border-white/10">{{ themes.length + 1 }}</span>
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

          <div class="space-y-2.5">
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

            <!-- Brugerdefineret Tema (Eget billede & egne farver på brugerniveau) -->
            <div class="space-y-1.5 pt-1 border-t border-white/10">
              <div class="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {{ L('Eget Tema', 'Custom Theme') }}
              </div>

              <div
                class="w-full px-2 py-2 rounded-xl flex items-center justify-between gap-2 transition border"
                :class="
                  themePreference === 'custom'
                    ? 'bg-white/10 border-white/20 text-white'
                    : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/10 text-slate-300'
                "
              >
                <button
                  type="button"
                  class="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  @click="selectCustomThemeCard()"
                >
                  <div
                    class="w-10 h-7 rounded-md shrink-0 border border-white/15 bg-cover bg-center relative overflow-hidden flex items-center justify-center"
                    :style="
                      customTheme.wallpaper
                        ? { backgroundImage: `url(${customTheme.wallpaper})` }
                        : {
                            background: `linear-gradient(135deg, ${customThemeConfig.surfaceColor} 0%, ${customThemeConfig.accentColor}66 100%)`
                          }
                    "
                  >
                    <span
                      class="w-2.5 h-2.5 rounded-full border border-white/40 shadow"
                      :style="{ backgroundColor: customThemeConfig.accentColor }"
                    ></span>
                  </div>
                  <div class="min-w-0">
                    <div class="text-xs font-semibold truncate">{{ L('Brugerdefineret tema', 'Custom Theme') }}</div>
                    <div class="text-[10px] text-slate-400 truncate">
                      {{
                        customThemeConfig.wallpaperVersion
                          ? L('Eget billede & farver', 'Custom image & colors')
                          : L('Vælg eget billede & farver', 'Upload image & pick colors')
                      }}
                    </div>
                  </div>
                </button>

                <div class="flex items-center gap-1.5 shrink-0">
                  <Check v-if="themePreference === 'custom'" class="w-4 h-4 text-white" />
                  <button
                    type="button"
                    class="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-[10px] font-semibold text-slate-100 flex items-center gap-1 transition"
                    @click="isCustomEditorOpen = !isCustomEditorOpen"
                  >
                    <SlidersHorizontal class="w-3 h-3" />
                    <span>{{ isCustomEditorOpen ? L('Skjul', 'Hide') : L('Tilpas', 'Customize') }}</span>
                  </button>
                </div>
              </div>

              <div
                v-if="isCustomEditorOpen"
                class="p-2.5 rounded-xl bg-slate-950/75 border border-white/10 space-y-3"
              >
                <input
                  ref="customWallpaperInput"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  class="hidden"
                  @change="handleCustomWallpaperChange"
                />

                <!-- Baggrundsbillede upload -->
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-200">
                    <span class="flex items-center gap-1.5">
                      <ImageIcon class="w-3.5 h-3.5 text-sky-400" />
                      <span>{{ L('Baggrundsbillede', 'Wallpaper image') }}</span>
                    </span>
                    <span class="text-[10px] font-normal text-slate-400">JPG / PNG / WebP</span>
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <div
                      class="w-16 h-10 rounded-lg border border-white/15 bg-cover bg-center shrink-0 flex items-center justify-center overflow-hidden"
                      :style="
                        customTheme.wallpaper
                          ? { backgroundImage: `url(${customTheme.wallpaper})` }
                          : { backgroundColor: customThemeConfig.surfaceColor }
                      "
                    >
                      <ImageIcon v-if="!customTheme.wallpaper" class="w-4 h-4 text-slate-500" />
                    </div>

                    <button
                      type="button"
                      :disabled="isUploadingWallpaper"
                      class="px-2.5 py-1.5 rounded-lg dav-theme-btn text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-50 transition"
                      @click="triggerWallpaperPicker"
                    >
                      <Upload class="w-3.5 h-3.5" />
                      <span>
                        {{
                          isUploadingWallpaper
                            ? L('Uploader...', 'Uploading...')
                            : customThemeConfig.wallpaperVersion
                              ? L('Skift billede', 'Change image')
                              : L('Upload billede', 'Upload image')
                        }}
                      </span>
                    </button>

                    <button
                      v-if="customThemeConfig.wallpaperVersion"
                      type="button"
                      :disabled="isUploadingWallpaper"
                      class="px-2 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-[11px] font-medium flex items-center gap-1 disabled:opacity-50 transition"
                      @click="handleRemoveCustomWallpaper"
                    >
                      <Trash2 class="w-3 h-3" />
                      <span>{{ L('Fjern', 'Remove') }}</span>
                    </button>
                  </div>
                </div>

                <!-- Farvevælgere -->
                <div class="space-y-2 pt-2 border-t border-white/10">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[11px] font-semibold text-slate-200">
                      {{ L('Farver', 'Colors') }}
                    </span>
                    <button
                      type="button"
                      class="text-[10px] text-slate-400 hover:text-white flex items-center gap-1 transition"
                      @click="resetCustomThemeColors"
                    >
                      <RotateCcw class="w-3 h-3" />
                      <span>{{ L('Nulstil', 'Reset') }}</span>
                    </button>
                  </div>

                  <div class="grid grid-cols-3 gap-2">
                    <label class="p-1.5 rounded-lg bg-white/5 border border-white/10 flex flex-col gap-1 cursor-pointer hover:bg-white/10 transition">
                      <span class="text-[10px] text-slate-300">{{ L('Accentfarve', 'Accent') }}</span>
                      <div class="flex items-center gap-1.5">
                        <input
                          type="color"
                          :value="customThemeConfig.accentColor"
                          class="w-6 h-5 rounded border border-white/20 bg-transparent cursor-pointer shrink-0 p-0"
                          @input="onCustomColorInput('accentColor', $event)"
                        />
                        <span class="text-[10px] font-mono text-slate-300 truncate">{{ customThemeConfig.accentColor }}</span>
                      </div>
                    </label>

                    <label class="p-1.5 rounded-lg bg-white/5 border border-white/10 flex flex-col gap-1 cursor-pointer hover:bg-white/10 transition">
                      <span class="text-[10px] text-slate-300">{{ L('Glasflade', 'Surface') }}</span>
                      <div class="flex items-center gap-1.5">
                        <input
                          type="color"
                          :value="customThemeConfig.surfaceColor"
                          class="w-6 h-5 rounded border border-white/20 bg-transparent cursor-pointer shrink-0 p-0"
                          @input="onCustomColorInput('surfaceColor', $event)"
                        />
                        <span class="text-[10px] font-mono text-slate-300 truncate">{{ customThemeConfig.surfaceColor }}</span>
                      </div>
                    </label>

                    <label class="p-1.5 rounded-lg bg-white/5 border border-white/10 flex flex-col gap-1 cursor-pointer hover:bg-white/10 transition">
                      <span class="text-[10px] text-slate-300">{{ L('Kantfarve', 'Border') }}</span>
                      <div class="flex items-center gap-1.5">
                        <input
                          type="color"
                          :value="customThemeConfig.borderColor"
                          class="w-6 h-5 rounded border border-white/20 bg-transparent cursor-pointer shrink-0 p-0"
                          @input="onCustomColorInput('borderColor', $event)"
                        />
                        <span class="text-[10px] font-mono text-slate-300 truncate">{{ customThemeConfig.borderColor }}</span>
                      </div>
                    </label>
                  </div>

                  <!-- Hurtige farvesæt -->
                  <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span class="text-[10px] text-slate-400 mr-0.5">{{ L('Hurtigvalg:', 'Presets:') }}</span>
                    <button
                      v-for="p in customColorPresets"
                      :key="p.id"
                      type="button"
                      class="px-2 py-0.5 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-[10px] text-slate-200 flex items-center gap-1 transition"
                      @click="setCustomThemeColors({ accentColor: p.accentColor, surfaceColor: p.surfaceColor, borderColor: p.borderColor }, true)"
                    >
                      <span class="w-2 h-2 rounded-full" :style="{ backgroundColor: p.accentColor }"></span>
                      <span>{{ p.label }}</span>
                    </button>
                  </div>
                </div>

                <div class="text-[10px] text-slate-400">
                  {{ L('Billede og farver gemmes på din konto og synkroniseres på tværs af enheder.', 'Wallpaper and colors are saved to your account and synced across devices.') }}
                </div>
              </div>
            </div>
          </div>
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
