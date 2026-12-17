<script setup lang="ts">
import {
  Search,
  RefreshCw,
  WifiOff,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  Upload,
  Download
} from 'lucide-vue-next';
import { useContactsStore } from '../../stores/contactsStore';
import { useSuiteStore } from '../../stores/suiteStore';
import { useTheme } from '../../composables/useTheme';
import { L } from '../../i18n';
import { parseCsvToVcf } from '../../utils/contactCsv';
import SuiteModuleSwitcher from '../shared/SuiteModuleSwitcher.vue';
import SuiteTopActions from '../shared/SuiteTopActions.vue';

const props = defineProps<{
  sidebarCollapsed: boolean;
}>();

const emit = defineEmits<{
  (e: 'toggle-sidebar'): void;
}>();

const store = useContactsStore();
const suiteStore = useSuiteStore();
const { currentTheme } = useTheme();

async function handleVcfUpload(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  const targetBook = store.defaultWritableAddressBook;
  if (!targetBook || targetBook.readOnly) {
    suiteStore.notify(
      L('Ingen skrivbar adressebog', 'No writable address book'),
      L(
        'Kan ikke importere, da der ikke findes en skrivbar adressebog.',
        'Cannot import because no writable address book is available.'
      ),
      'warning'
    );
    return;
  }

  try {
    const text = await file.text();
    const isCsv =
      file.name.toLowerCase().endsWith('.csv') ||
      (file.type || '').toLowerCase().includes('csv') ||
      !/BEGIN:VCARD/i.test(text);
    const vcfPayload = isCsv ? parseCsvToVcf(text) : text;
    if (!vcfPayload || !/BEGIN:VCARD/i.test(vcfPayload)) {
      throw new Error(
        L(
          'Filen indeholdt ingen gyldige kontakter (.vcf eller .csv).',
          'The file contained no valid contacts (.vcf or .csv).'
        )
      );
    }
    await store.importVcfFile(targetBook.id, vcfPayload);
  } catch (err: any) {
    suiteStore.notify(
      L('Import fejlede', 'Import failed'),
      err?.message || L('Kunne ikke læse filen (.vcf/.csv).', 'Could not read the file (.vcf/.csv).'),
      'error'
    );
  }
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
    <!-- Venstre: Sidebar Toggle, Suite Modulskifter & Kontakt-antal -->
    <div class="flex items-center gap-2.5 shrink-0">
      <button
        type="button"
        class="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
        :title="props.sidebarCollapsed ? L('Vis sidepanel', 'Show sidebar') : L('Skjul sidepanel', 'Hide sidebar')"
        @click="emit('toggle-sidebar')"
      >
        <PanelLeftOpen v-if="props.sidebarCollapsed" class="w-4 h-4 text-blue-400" />
        <PanelLeftClose v-else class="w-4 h-4" />
      </button>

      <SuiteModuleSwitcher />

      <span class="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/25 border border-white/10 text-[11px] text-slate-300 shrink-0">
        {{ store.contacts.length }} {{ L('kontakter', 'contacts') }}
      </span>
    </div>

    <!-- Midt: Samlet Global Søgning (Alt+K) -->
    <div class="relative flex-1 max-w-md min-w-0">
      <button
        type="button"
        class="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl text-sm text-slate-400 hover:text-slate-200 transition text-left"
        :class="
          currentTheme.wallpaper
            ? 'bg-black/30 border border-white/15 hover:border-white/30'
            : 'bg-slate-950/90 border border-slate-800 hover:border-slate-700'
        "
        :title="L('Søg i Mail, Vedhæftninger, Kalender & Kontakter (Alt+K)', 'Search Mail, Attachments, Calendar & Contacts (Alt+K)')"
        @click="suiteStore.openGlobalSearch('ALL')"
      >
        <span class="flex items-center gap-2 min-w-0">
          <Search class="w-4 h-4 text-blue-400 shrink-0" />
          <span class="truncate text-xs sm:text-sm">
            {{ L('Søg i Suite (Mail, Kalender, Kontakter)...', 'Search Suite (Mail, Calendar, Contacts)...') }}
          </span>
        </span>
        <kbd class="hidden xl:inline-block px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-400 shrink-0">
          Alt+K
        </kbd>
      </button>
    </div>

    <!-- Højre: vCard Import/Eksport, Tema, Sync & Ny kontakt -->
    <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
      <label
        class="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer transition"
        :title="L('Importér kontakter fra .vcf (vCard) eller .csv fil', 'Import contacts from a .vcf (vCard) or .csv file')"
      >
        <Upload class="w-3.5 h-3.5 text-emerald-400" />
        <span class="hidden md:inline">{{ L('Importér', 'Import') }}</span>
        <input
          type="file"
          accept=".vcf,.vcard,.csv,text/vcard,text/csv"
          class="hidden"
          @change="handleVcfUpload"
        />
      </label>

      <button
        type="button"
        class="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition"
        :title="
          store.selectedContactIds.length > 0
            ? L(`Eksportér ${store.selectedContactIds.length} valgte kontakt(er) som .vcf`, `Export ${store.selectedContactIds.length} selected contact(s) as .vcf`)
            : L('Eksportér viste kontakter som .vcf (vCard)', 'Export visible contacts as .vcf (vCard)')
        "
        @click="
          store.selectedContactIds.length > 0
            ? store.exportContactsVcf(store.selectedContacts)
            : store.exportContactsVcf()
        "
      >
        <Download class="w-3.5 h-3.5 text-blue-400" />
        <span class="hidden md:inline">
          {{ store.selectedContactIds.length > 0 ? `.vcf (${store.selectedContactIds.length})` : '.vcf' }}
        </span>
      </button>

      <button
        type="button"
        class="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition"
        :title="
          store.selectedContactIds.length > 0
            ? L(`Eksportér ${store.selectedContactIds.length} valgte som Excel/CSV`, `Export ${store.selectedContactIds.length} selected as Excel/CSV`)
            : L('Eksportér viste kontakter som Excel/CSV', 'Export visible contacts as Excel/CSV')
        "
        @click="
          store.selectedContactIds.length > 0
            ? store.exportContactsCsv(store.selectedContacts)
            : store.exportContactsCsv()
        "
      >
        <Download class="w-3.5 h-3.5 text-emerald-400" />
        <span>.csv</span>
      </button>

      <button
        type="button"
        :disabled="store.isSyncing"
        class="p-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 transition flex items-center gap-1.5 text-xs"
        :title="suiteStore.isOnline ? L('Synkronisér adressebøger fra CardDAV-serveren', 'Sync address books from the CardDAV server') : L('Offline — Viser cachede kontakter', 'Offline — Showing cached contacts')"
        @click="store.syncWithServer(false)"
      >
        <RefreshCw class="w-3.5 h-3.5" :class="{ 'animate-spin text-blue-400': store.isSyncing }" />
        <WifiOff v-if="!suiteStore.isOnline" class="w-3.5 h-3.5 text-amber-400" />
      </button>

      <button
        type="button"
        class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg dav-theme-btn text-xs font-semibold shadow-sm transition"
        @click="store.openCreateContactModal()"
      >
        <Plus class="w-4 h-4" />
        <span class="hidden sm:inline">{{ L('Ny kontakt', 'New contact') }}</span>
      </button>

      <SuiteTopActions />
    </div>
  </header>
</template>
