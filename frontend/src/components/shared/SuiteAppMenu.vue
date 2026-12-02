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
  Sparkles
} from 'lucide-vue-next';
import { useSuiteStore, type SuiteAutoRefreshMinutes } from '../../stores/suiteStore';
import { useMailStore } from '../../stores/mailStore';
import { useCalendarStore } from '../../stores/calendarStore';
import { useContactsStore } from '../../stores/contactsStore';
import { useTheme, type ThemePreference } from '../../composables/useTheme';
import { useI18n } from '../../i18n';

const props = withDefaults(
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
  setTheme,
  toggleAnimations,
  getThemeName,
  getThemeSubtitle
} = useTheme();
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
      class="relative w-8 h-8 rounded-xl border flex items-center justify-center shadow-sm shrink-0 transition cursor-pointer"
      :class="
        isOpen
          ? 'bg-white/15 border-white/40 ring-2 ring-blue-400/50'
          : 'border-white/15 bg-black/25 hover:bg-white/10 hover:border-white/30'
      "
      :title="`Brogaard Suite — ${L('Menu (Sprog, Sync, Tema & Hjælp)', 'Menu (Language, Sync, Theme & Help)')} · ${suiteStore.username} (${
        suiteStore.connectionStatus === 'online'
          ? 'Online'
          : suiteStore.connectionStatus === 'mailcow_offline'
            ? L('Mailcow svarer ikke', 'Mailcow unreachable')
            : 'Offline'
      })`"
      :aria-expanded="isOpen"
      :aria-label="L('Åbn Brogaard Suite menu', 'Open Brogaard Suite menu')"
      @click="isOpen = !isOpen"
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

    <div
      v-if="isOpen"
      class="fixed inset-0 z-40"
      @click="isOpen = false"
    ></div>

    <div
      v-if="isOpen"
      class="absolute mt-2 w-[340px] sm:w-[420px] max-w-[calc(100vw-20px)] max-h-[80vh] overflow-y-auto rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-white/15 shadow-2xl p-3.5 z-50 text-xs space-y-3"
      :class="props.align === 'right' ? 'right-0' : 'left-0'"
    >
      <!-- Header -->
      <div class="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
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
                      ? L('Mailcow svarer ikke', 'Mailcow unreachable')
                      : 'Offline'
                }}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          class="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/10 transition shrink-0"
          :title="L('Luk menu', 'Close menu')"
          @click="isOpen = false"
        >
          <X class="w-4 h-4" />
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
            :disabled="mailStore.isCachingOffline || !mailStore.isOnline || mailStore.messages.length === 0"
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
        </div>
      </div>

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

          <div class="max-h-80 overflow-y-auto pr-0.5 space-y-2.5">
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
</template>
