<script setup lang="ts">
import { ExternalLink, LogOut, Download } from 'lucide-vue-next';
import { useSuiteStore } from '../../stores/suiteStore';
import { useViewport } from '../../composables/useViewport';
import { useI18n } from '../../i18n';

const suiteStore = useSuiteStore();
const { isMobile, isStandalonePwa, canPromptPwaInstall, triggerPwaInstall } = useViewport();
const { locale, L, toggleLocale } = useI18n();
</script>

<template>
  <div class="flex items-center gap-1.5 shrink-0">
    <button
      v-if="canPromptPwaInstall && !isStandalonePwa && !isMobile"
      type="button"
      class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-500/40 bg-blue-500/15 hover:bg-blue-500/25 text-blue-200 text-xs font-semibold transition"
      :title="L('Installér Brogaard Suite som offline-klar PC-app (PWA)', 'Install Brogaard Suite as an offline-ready desktop app (PWA)')"
      @click="triggerPwaInstall()"
    >
      <Download class="w-3.5 h-3.5" />
      <span class="hidden xl:inline">{{ L('Installér app', 'Install app') }}</span>
    </button>

    <button
      type="button"
      class="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800/85 hover:bg-slate-700 text-slate-200 text-[11px] font-bold tracking-wider uppercase transition"
      :title="L('Skift sprog (Dansk / Engelsk)', 'Switch language (Danish / English)')"
      :aria-label="L('Skift sprog', 'Switch language')"
      @click="toggleLocale()"
    >
      {{ locale === 'en' ? 'EN' : 'DA' }}
    </button>

    <a
      v-if="suiteStore.sogoUrl && !isMobile"
      :href="suiteStore.sogoUrl"
      target="_blank"
      rel="noopener noreferrer"
      class="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800/85 hover:bg-slate-700 text-slate-200 text-xs font-medium transition"
      :title="L('Åbn klassisk SOGo webmail/kalender i ny fane', 'Open classic SOGo webmail/calendar in a new tab')"
    >
      <ExternalLink class="w-3.5 h-3.5 text-sky-400" />
      <span class="hidden lg:inline">SOGo</span>
    </a>

    <button
      type="button"
      class="p-2 rounded-lg border border-slate-700 bg-slate-800/85 hover:bg-rose-500/20 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 transition"
      :title="L(`Log ud (${suiteStore.username})`, `Sign out (${suiteStore.username})`)"
      :aria-label="L('Log ud af Brogaard Suite', 'Sign out of Brogaard Suite')"
      @click="suiteStore.logout()"
    >
      <LogOut class="w-3.5 h-3.5" />
    </button>
  </div>
</template>
