<script setup lang="ts">
import {
  Search,
  Undo2,
  RefreshCw,
  WifiOff,
  Plus,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Star,
  Paperclip,
  Columns,
  Rows
} from 'lucide-vue-next';
import { useMailStore } from '../../stores/mailStore';
import { useSuiteStore } from '../../stores/suiteStore';
import { useTheme } from '../../composables/useTheme';
import { useViewport } from '../../composables/useViewport';
import { useI18n } from '../../i18n';
import SuiteModuleSwitcher from '../shared/SuiteModuleSwitcher.vue';
import SuiteTopActions from '../shared/SuiteTopActions.vue';

const props = defineProps<{
  sidebarCollapsed: boolean;
}>();

const emit = defineEmits<{
  (e: 'toggle-sidebar'): void;
}>();

const store = useMailStore();
const suiteStore = useSuiteStore();
const { currentTheme } = useTheme();
const { isMobile } = useViewport();
const { L } = useI18n();

function toggleLayout() {
  store.setLayoutMode(
    store.layoutMode === 'THREE_COL' ? 'ROUNDCUBE_SPLIT' : 'THREE_COL'
  );
}
</script>

<template>
  <header
    class="px-3 sm:px-4 flex items-center justify-between gap-3 select-none relative z-30 transition-all duration-300"
    :class="
      currentTheme.wallpaper
        ? 'mx-2.5 mt-2.5 h-14 rounded-2xl border backdrop-blur-xl shadow-lg'
        : 'h-16 bg-slate-900/95 border-b border-slate-800'
    "
    :style="
      currentTheme.wallpaper
        ? { backgroundColor: currentTheme.surface, borderColor: currentTheme.border }
        : undefined
    "
  >
    <!-- Venstre: Sidebar Toggle, Suite Modulskifter & Hurtige Filtre -->
    <div class="flex items-center gap-2.5 shrink-0">
      <button
        type="button"
        class="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
        :title="props.sidebarCollapsed ? L('Vis sidepanel', 'Show sidebar') : L('Skjul sidepanel (mere plads til e-mails)', 'Hide sidebar (more space for emails)')"
        @click="emit('toggle-sidebar')"
      >
        <PanelLeftOpen v-if="props.sidebarCollapsed" class="w-4 h-4 text-blue-400" />
        <PanelLeftClose v-else class="w-4 h-4" />
      </button>

      <SuiteModuleSwitcher />

      <div class="h-6 w-px bg-slate-800 hidden xl:block"></div>

      <!-- Hurtige filtre: Alle / Ulæste / Stjerner / Vedhæftninger -->
      <div
        class="hidden xl:flex items-center p-0.5 rounded-lg border text-xs transition"
        :class="currentTheme.wallpaper ? 'bg-black/30 border-white/15' : 'bg-slate-950 border-slate-800'"
      >
        <button
          type="button"
          class="px-2.5 py-1 rounded-md font-medium transition"
          :class="store.filterMode === 'ALL' ? 'dav-theme-btn font-semibold' : 'text-slate-300/80 hover:text-white'"
          @click="store.filterMode = 'ALL'"
        >
          {{ L('Alle', 'All') }}
        </button>
        <button
          type="button"
          class="px-2.5 py-1 rounded-md font-medium transition"
          :class="store.filterMode === 'UNREAD' ? 'dav-theme-btn font-semibold' : 'text-slate-300/80 hover:text-white'"
          @click="store.filterMode = 'UNREAD'"
        >
          {{ L('Ulæste', 'Unread') }}
        </button>
        <button
          type="button"
          class="px-2 py-1 rounded-md font-medium transition flex items-center gap-1"
          :class="store.filterMode === 'FLAGGED' ? 'dav-theme-btn font-semibold' : 'text-slate-300/80 hover:text-white'"
          :title="L('Stjernemarkerede', 'Starred')"
          @click="store.filterMode = 'FLAGGED'"
        >
          <Star class="w-3 h-3" />
          <span class="hidden 2xl:inline">{{ L('Stjerner', 'Starred') }}</span>
        </button>
        <button
          type="button"
          class="px-2 py-1 rounded-md font-medium transition flex items-center gap-1"
          :class="store.filterMode === 'ATTACHMENTS' ? 'dav-theme-btn font-semibold' : 'text-slate-300/80 hover:text-white'"
          :title="L('Kun e-mails med vedhæftede filer', 'Only emails with attachments')"
          @click="store.filterMode = 'ATTACHMENTS'"
        >
          <Paperclip class="w-3 h-3" />
        </button>
      </div>
    </div>

    <!-- Midt: Samlet Global Søgning (Alt+K) + Vedhæftninger -->
    <div class="relative flex-1 max-w-sm xl:max-w-md min-w-0">
      <div
        class="flex items-center gap-1 rounded-xl px-2 py-1 text-sm transition"
        :class="
          currentTheme.wallpaper
            ? 'bg-black/30 border border-white/15 hover:border-white/30'
            : 'bg-slate-950/90 border border-slate-800 hover:border-slate-700'
        "
      >
        <button
          type="button"
          class="flex-1 min-w-0 flex items-center gap-2 text-left py-0.5 px-1 text-slate-400 hover:text-slate-200 transition"
          :title="L('Søg i Mail, Vedhæftninger, Kalender & Kontakter (Alt+K)', 'Search Mail, Attachments, Calendar & Contacts (Alt+K)')"
          @click="suiteStore.openGlobalSearch('ALL')"
        >
          <Search class="w-4 h-4 text-blue-400 shrink-0" />
          <span class="truncate text-xs sm:text-sm" :class="store.hasActiveSearch ? 'text-blue-300 font-medium' : ''">
            {{
              store.hasActiveSearch
                ? store.searchQuery.trim() || L('Kun med vedhæftninger', 'Only with attachments')
                : L('Søg i Suite (Mail, Kalender, Kontakter)...', 'Search Suite (Mail, Calendar, Contacts)...')
            }}
          </span>
        </button>
        <button
          v-if="store.hasActiveSearch"
          type="button"
          class="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-white/10 transition shrink-0"
          :title="L('Ryd aktiv søgevisning i maillisten', 'Clear active mail list search')"
          @click="store.clearSearch()"
        >
          <X class="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          class="p-1 rounded-lg transition border shrink-0"
          :class="
            store.searchOnlyAttachments
              ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
              : 'text-slate-400 hover:text-amber-300 hover:bg-white/10 border-transparent'
          "
          :title="L('Søg kun i e-mails med vedhæftede filer og se størrelser', 'Search only emails with attachments and view sizes')"
          @click="suiteStore.openGlobalSearch('attachments')"
        >
          <Paperclip class="w-3.5 h-3.5" />
        </button>
        <kbd class="hidden xl:inline-block px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-400 shrink-0">
          Alt+K
        </kbd>
      </div>
    </div>

    <!-- Højre: Layout-skifter, Undo, Sync, Ny e-mail & Konto -->
    <div class="flex items-center gap-1.5 shrink-0">
      <button
        v-if="!isMobile"
        type="button"
        class="inline-flex p-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
        :title="store.layoutMode === 'THREE_COL' ? L('Visning: 3-kolonne Widescreen (Klik for Split-visning)', 'Layout: 3-column Widescreen (Click for Split view)') : L('Visning: Klassisk Split (Klik for 3-kolonne)', 'Layout: Classic Split (Click for 3-column)')"
        @click="toggleLayout"
      >
        <Rows v-if="store.layoutMode === 'THREE_COL'" class="w-3.5 h-3.5 text-blue-400" />
        <Columns v-else class="w-3.5 h-3.5 text-emerald-400" />
      </button>

      <button
        v-if="!isMobile"
        type="button"
        :disabled="store.undoStack.length === 0"
        class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition disabled:opacity-40 disabled:cursor-not-allowed bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700"
        :title="L('Fortryd seneste handling (Ctrl+Z)', 'Undo last action (Ctrl+Z)')"
        @click="store.triggerUndo()"
      >
        <Undo2 class="w-3.5 h-3.5" />
        <span class="hidden 2xl:inline">{{ L('Fortryd', 'Undo') }}</span>
        <span
          v-if="store.undoStack.length > 0"
          class="px-1.5 py-0.2 rounded-full bg-blue-500/30 text-blue-300 text-[10px]"
        >
          {{ store.undoStack.length }}
        </span>
      </button>

      <!-- 1-kliks Sync / Opdatér -->
      <button
        type="button"
        :disabled="store.isSyncing"
        class="p-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 transition flex items-center gap-1.5 text-xs"
        :title="`${
          suiteStore.connectionStatus === 'online'
            ? L('Forbundet til mailserveren — Klik for at opdatere nu', 'Connected to mail server — Click to refresh now')
            : suiteStore.connectionStatus === 'mailcow_offline'
              ? L('Mailserveren svarer ikke — Viser offline-cachede e-mails', 'Mail server unreachable — Showing offline-cached emails')
              : L('Offline — Viser cachede e-mails fra IndexedDB', 'Offline — Showing cached emails from IndexedDB')
        } (${store.autoRefreshMinutes > 0 ? `Auto: ${store.autoRefreshMinutes}m` : L('Manuel sync', 'Manual sync')})`"
        @click="store.syncWithServer(false)"
      >
        <RefreshCw class="w-3.5 h-3.5" :class="{ 'animate-spin text-blue-400': store.isSyncing }" />
        <WifiOff
          v-if="suiteStore.connectionStatus !== 'online'"
          class="w-3.5 h-3.5"
          :class="suiteStore.connectionStatus === 'offline' ? 'text-rose-400' : 'text-amber-400'"
        />
      </button>

      <!-- Ny e-mail -->
      <button
        type="button"
        class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg dav-theme-btn text-xs font-semibold shadow-sm transition"
        @click="store.openComposeModal('NEW')"
      >
        <Plus class="w-4 h-4" />
        <span class="hidden sm:inline">{{ L('Ny e-mail', 'New email') }}</span>
      </button>

      <SuiteTopActions />
    </div>
  </header>
</template>
