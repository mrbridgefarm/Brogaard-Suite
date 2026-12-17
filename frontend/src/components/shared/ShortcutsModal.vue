<script setup lang="ts">
import { Keyboard, X } from 'lucide-vue-next';
import { useSuiteStore } from '../../stores/suiteStore';
import { useI18n } from '../../i18n';

const suiteStore = useSuiteStore();
const { L } = useI18n();

const shortcutSections = [
  {
    titleDa: 'Globalt (hele Brogaard Suite)',
    titleEn: 'Global (entire Brogaard Suite)',
    items: [
      { keys: 'Alt + K', da: 'Åbn global hurtigsøgning (Mail, Kalender & Kontakter)', en: 'Open global quick search (Mail, Calendar & Contacts)' },
      { keys: 'Alt + 1 / 2 / 3', da: 'Skift mellem Mail, Kalender og Kontakter', en: 'Switch between Mail, Calendar, and Contacts' },
      { keys: '?', da: 'Vis / skjul denne tastaturgenvejs-oversigt', en: 'Show / hide this keyboard shortcuts overview' },
      { keys: 'Esc', da: 'Luk åbent vindue eller ryd markering', en: 'Close open dialog or clear selection' }
    ]
  },
  {
    titleDa: 'Mail',
    titleEn: 'Mail',
    items: [
      { keys: 'Alt + N', da: 'Skriv ny e-mail', en: 'Compose new email' },
      { keys: 'Ctrl + Enter', da: 'Send e-mail (i Skriv mail-vinduet)', en: 'Send email (in Compose modal)' },
      { keys: 'Alt + E', da: 'Arkivér valgte e-mails', en: 'Archive selected emails' },
      { keys: '↑ / ↓ (+ Shift)', da: 'Bladr i listen (eller vælg område)', en: 'Browse list (or select range)' },
      { keys: 'Ctrl + A / C / X / V', da: 'Markér alle, kopiér, klip eller indsæt i mappe', en: 'Select all, copy, cut, or paste to folder' },
      { keys: 'Ctrl + Z', da: 'Fortryd seneste mailhandling', en: 'Undo last mail action' },
      { keys: 'Del / Shift + Del', da: 'Flyt til Papirkurv / Slet permanent', en: 'Move to Trash / Delete permanently' }
    ]
  },
  {
    titleDa: 'Kalender',
    titleEn: 'Calendar',
    items: [
      { keys: 'Alt + N', da: 'Opret ny begivenhed', en: 'Create new event' },
      { keys: 'Ctrl + C / X / V', da: 'Kopiér, klip eller indsæt valgt begivenhed på dato', en: 'Copy, cut, or paste selected event to date' },
      { keys: 'Ctrl + Z', da: 'Fortryd seneste kalenderhandling', en: 'Undo last calendar action' },
      { keys: 'Del / Backspace', da: 'Slet valgt begivenhed (spørger ved gentagne)', en: 'Delete selected event (prompts for recurring)' }
    ]
  },
  {
    titleDa: 'Kontakter',
    titleEn: 'Contacts',
    items: [
      { keys: 'Alt + N', da: 'Opret ny kontakt', en: 'Create new contact' },
      { keys: '↑ / ↓ (+ Shift)', da: 'Navigér kontakter / markér flere', en: 'Navigate contacts / multi-select' },
      { keys: 'Ctrl + A', da: 'Markér alle viste kontakter', en: 'Select all visible contacts' }
    ]
  }
];
</script>

<template>
  <Teleport to="body">
    <div
      v-if="suiteStore.isShortcutsModalOpen"
      class="fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      @click.self="suiteStore.closeShortcutsModal()"
    >
      <div class="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[86vh]">
        <div class="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
              <Keyboard class="w-4 h-4" />
            </div>
            <div>
              <h3 class="text-sm font-bold text-slate-100">
                {{ L('Tastaturgenveje', 'Keyboard Shortcuts') }}
              </h3>
              <p class="text-[11px] text-slate-400">
                {{ L('Tryk ? når som helst for at åbne denne oversigt', 'Press ? anytime to open this reference') }}
              </p>
            </div>
          </div>
          <button
            type="button"
            class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200"
            @click="suiteStore.closeShortcutsModal()"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <div class="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
          <div
            v-for="sec in shortcutSections"
            :key="sec.titleEn"
            class="p-3.5 rounded-xl bg-slate-950/85 border border-slate-800 space-y-2.5"
          >
            <h4 class="text-[11px] font-bold uppercase tracking-wider text-blue-300">
              {{ L(sec.titleDa, sec.titleEn) }}
            </h4>
            <div class="space-y-2">
              <div
                v-for="item in sec.items"
                :key="item.keys"
                class="flex items-start justify-between gap-2.5"
              >
                <span class="text-slate-300 leading-snug">{{ L(item.da, item.en) }}</span>
                <kbd class="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[10.5px] font-mono text-slate-100 whitespace-nowrap shrink-0">
                  {{ item.keys }}
                </kbd>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
