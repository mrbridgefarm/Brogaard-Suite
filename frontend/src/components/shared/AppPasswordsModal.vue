<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import {
  AppWindow,
  Plus,
  Trash2,
  Copy,
  Check,
  X,
  Loader2,
  AlertCircle,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck
} from 'lucide-vue-next';
import { useSuiteStore } from '../../stores/suiteStore';
import {
  apiFetchAppPasswords,
  apiCreateAppPassword,
  apiToggleAppPassword,
  apiDeleteAppPassword
} from '../../services/authApi';
import type { MailcowAppPassword } from '../../types/suite';
import { useI18n } from '../../i18n';

const suiteStore = useSuiteStore();
const { L, dateLocale } = useI18n();

const appPasswords = ref<MailcowAppPassword[]>([]);
const isLoading = ref(false);
const isCreating = ref(false);
const busyId = ref<number | null>(null);
const errorMsg = ref('');

const appName = ref('');
const selectedProtocols = ref<string[]>([
  'imap_access',
  'smtp_access',
  'dav_access'
]);
const createdSecretBanner = ref<{ name: string; password: string } | null>(null);
const copiedCreated = ref(false);

const protocolOptions = [
  { key: 'imap_access', label: 'IMAP' },
  { key: 'smtp_access', label: 'SMTP' },
  { key: 'dav_access', label: 'CalDAV / CardDAV' },
  { key: 'eas_access', label: 'ActiveSync (EAS)' },
  { key: 'sieve_access', label: 'Sieve' },
  { key: 'pop3_access', label: 'POP3' }
];

const allowedProtocols = ref<string[]>(protocolOptions.map((p) => p.key));
const availableProtocolOptions = computed(() =>
  protocolOptions.filter((p) => allowedProtocols.value.includes(p.key))
);

function syncSelectedProtocolsToAllowed() {
  const allowedSet = new Set(allowedProtocols.value);
  const filtered = selectedProtocols.value.filter((p) => allowedSet.has(p));
  if (filtered.length > 0) {
    selectedProtocols.value = filtered;
    return;
  }
  const defaults = ['imap_access', 'smtp_access', 'dav_access'].filter((p) => allowedSet.has(p));
  if (defaults.length > 0) {
    selectedProtocols.value = defaults;
  } else if (allowedProtocols.value.length > 0) {
    selectedProtocols.value = [allowedProtocols.value[0]];
  } else {
    selectedProtocols.value = [];
  }
}

async function loadAppPasswords() {
  if (!suiteStore.canManageAppPasswords) return;
  isLoading.value = true;
  errorMsg.value = '';
  try {
    const res = await apiFetchAppPasswords();
    appPasswords.value = res.appPasswords;
    allowedProtocols.value = res.allowedProtocols;
    syncSelectedProtocolsToAllowed();
  } catch (err: any) {
    errorMsg.value =
      err?.message || L('Kunne ikke hente app-kodeord.', 'Could not load app passwords.');
  } finally {
    isLoading.value = false;
  }
}

watch(
  () => suiteStore.isAppPasswordsModalOpen,
  (open) => {
    if (open) {
      errorMsg.value = '';
      createdSecretBanner.value = null;
      appName.value = '';
      void loadAppPasswords();
    }
  }
);

function closeModal() {
  if (isCreating.value) return;
  suiteStore.isAppPasswordsModalOpen = false;
}

function toggleProtocolSelection(key: string) {
  if (selectedProtocols.value.includes(key)) {
    if (selectedProtocols.value.length <= 1) return;
    selectedProtocols.value = selectedProtocols.value.filter((p) => p !== key);
  } else {
    selectedProtocols.value = [...selectedProtocols.value, key];
  }
}

async function handleCreate() {
  const cleanName = appName.value.trim();
  if (!cleanName || isCreating.value) return;
  isCreating.value = true;
  errorMsg.value = '';
  createdSecretBanner.value = null;
  try {
    const res = await apiCreateAppPassword({
      name: cleanName,
      protocols: selectedProtocols.value
    });
    appPasswords.value = res.appPasswords;
    if (res.allowedProtocols) {
      allowedProtocols.value = res.allowedProtocols;
      syncSelectedProtocolsToAllowed();
    }
    createdSecretBanner.value = {
      name: res.createdName,
      password: res.createdPassword
    };
    appName.value = '';
    suiteStore.notify(
      L('App-kodeord oprettet', 'App password created'),
      res.createdName,
      'success'
    );
  } catch (err: any) {
    errorMsg.value =
      err?.message || L('Kunne ikke oprette app-kodeord.', 'Could not create app password.');
  } finally {
    isCreating.value = false;
  }
}

async function handleToggleActive(item: MailcowAppPassword) {
  if (busyId.value !== null) return;
  busyId.value = item.id;
  errorMsg.value = '';
  try {
    appPasswords.value = await apiToggleAppPassword(item.id, !item.active);
  } catch (err: any) {
    errorMsg.value =
      err?.message || L('Kunne ikke opdatere app-kodeord.', 'Could not update app password.');
  } finally {
    busyId.value = null;
  }
}

async function handleDelete(item: MailcowAppPassword) {
  if (busyId.value !== null) return;
  busyId.value = item.id;
  errorMsg.value = '';
  try {
    appPasswords.value = await apiDeleteAppPassword(item.id);
    suiteStore.notify(
      L('App-kodeord slettet', 'App password deleted'),
      item.name,
      'info'
    );
  } catch (err: any) {
    errorMsg.value =
      err?.message || L('Kunne ikke slette app-kodeord.', 'Could not delete app password.');
  } finally {
    busyId.value = null;
  }
}

async function copyCreatedPassword() {
  if (!createdSecretBanner.value?.password) return;
  try {
    await navigator.clipboard.writeText(createdSecretBanner.value.password);
    copiedCreated.value = true;
    window.setTimeout(() => {
      copiedCreated.value = false;
    }, 2000);
    suiteStore.notify(
      L('App-kodeord kopieret', 'App password copied'),
      L('Indsæt det i din mail- eller kalender-app.', 'Paste it into your mail or calendar app.'),
      'success',
      3000
    );
  } catch {
    // Ignorér clipboard fejl
  }
}

function activeProtocolBadges(item: MailcowAppPassword): string[] {
  const badges: string[] = [];
  if (item.imapAccess) badges.push('IMAP');
  if (item.smtpAccess) badges.push('SMTP');
  if (item.davAccess) badges.push('DAV');
  if (item.easAccess) badges.push('EAS');
  if (item.sieveAccess) badges.push('Sieve');
  if (item.pop3Access) badges.push('POP3');
  return badges;
}

function formatCreated(raw: string): string {
  if (!raw) return '-';
  const parsed = new Date(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  const dt = Number.isNaN(parsed.getTime()) ? new Date(raw) : parsed;
  if (Number.isNaN(dt.getTime())) return raw;
  return dt.toLocaleString(dateLocale.value, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="suiteStore.isAppPasswordsModalOpen"
      class="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
      @click.self="closeModal"
    >
      <div class="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden text-xs">
        <!-- Header -->
        <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300">
              <AppWindow class="w-4 h-4" />
            </div>
            <div>
              <h3 class="text-sm font-bold text-slate-100">
                {{ L('App-kodeord', 'App Passwords') }}
              </h3>
              <p class="text-[11px] text-slate-400">
                {{
                  L(
                    'Opret særskilte kodeord til iPhone, Outlook, Thunderbird osv. uden at dele dit hovedkodeord',
                    'Create separate passwords for iPhone, Outlook, Thunderbird, etc. without sharing your main password'
                  )
                }}
              </p>
            </div>
          </div>

          <button
            type="button"
            :disabled="isCreating"
            class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 disabled:opacity-40"
            @click="closeModal"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <div class="flex-1 overflow-y-auto p-5 space-y-4">
          <div
            v-if="errorMsg"
            class="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 flex items-start gap-2 text-[11px]"
          >
            <AlertCircle class="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{{ errorMsg }}</span>
          </div>

          <!-- Opret nyt App-kodeord -->
          <form
            class="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-3"
            @submit.prevent="handleCreate"
          >
            <div class="font-bold text-slate-200 flex items-center gap-1.5">
              <ShieldCheck class="w-3.5 h-3.5 text-sky-400" />
              <span>{{ L('Opret nyt app-kodeord', 'Create new app password') }}</span>
            </div>

            <div>
              <label class="block text-slate-400 mb-1">
                {{ L('Enhed eller app-navn *', 'Device or app name *') }}
              </label>
              <input
                v-model="appName"
                type="text"
                maxlength="80"
                required
                :placeholder="L('f.eks. iPhone Mail, Thunderbird eller Outlook', 'e.g. iPhone Mail, Thunderbird or Outlook')"
                class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label class="block text-slate-400 mb-1.5">
                {{ L('Tilladte protokoller:', 'Allowed protocols:') }}
              </label>
              <div v-if="availableProtocolOptions.length > 0" class="flex flex-wrap gap-1.5">
                <button
                  v-for="proto in availableProtocolOptions"
                  :key="proto.key"
                  type="button"
                  class="px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition"
                  :class="
                    selectedProtocols.includes(proto.key)
                      ? 'bg-sky-600/25 border-sky-400/50 text-sky-200'
                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                  "
                  @click="toggleProtocolSelection(proto.key)"
                >
                  {{ proto.label }}
                </button>
              </div>
              <div v-else class="text-[11px] text-amber-300">
                {{
                  L(
                    'Ingen protokoller er aktiveret til app-kodeord på denne konto.',
                    'No protocols are enabled for app passwords on this account.'
                  )
                }}
              </div>
            </div>

            <div class="flex items-center justify-between gap-2 pt-1">
              <span class="text-[11px] text-slate-400">
                {{
                  L(
                    'Der genereres automatisk et stærkt kodeord efter serverens adgangskodekrav.',
                    'A strong password matching the server\'s password policy is generated automatically.'
                  )
                }}
              </span>
              <button
                type="submit"
                :disabled="isCreating || !appName.trim() || selectedProtocols.length === 0 || availableProtocolOptions.length === 0"
                class="px-3.5 py-2 rounded-xl dav-theme-btn font-semibold flex items-center gap-1.5 disabled:opacity-50 shrink-0 transition"
              >
                <Loader2 v-if="isCreating" class="w-3.5 h-3.5 animate-spin" />
                <Plus v-else class="w-3.5 h-3.5" />
                <span>{{ isCreating ? L('Opretter...', 'Creating...') : L('Generér app-kodeord', 'Generate app password') }}</span>
              </button>
            </div>
          </form>

          <!-- Netop oprettet kodeord (vises én gang) -->
          <div
            v-if="createdSecretBanner"
            class="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/45 space-y-2"
          >
            <div class="text-[11px] font-semibold text-emerald-200">
              {{
                L(
                  `Nyt app-kodeord til "${createdSecretBanner.name}" (vises kun én gang):`,
                  `New app password for "${createdSecretBanner.name}" (shown only once):`
                )
              }}
            </div>
            <div class="flex items-center gap-2">
              <code class="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-emerald-500/35 font-mono text-sm font-bold text-emerald-200 break-all">
                {{ createdSecretBanner.password }}
              </code>
              <button
                type="button"
                class="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 shrink-0 transition"
                @click="copyCreatedPassword"
              >
                <Check v-if="copiedCreated" class="w-3.5 h-3.5" />
                <Copy v-else class="w-3.5 h-3.5" />
                <span>{{ copiedCreated ? L('Kopieret', 'Copied') : L('Kopiér', 'Copy') }}</span>
              </button>
            </div>
          </div>

          <!-- Liste over eksisterende app-kodeord -->
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400">
                {{ L(`Aktive app-kodeord (${appPasswords.length})`, `App passwords (${appPasswords.length})`) }}
              </h4>
              <button
                type="button"
                :disabled="isLoading"
                class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium transition disabled:opacity-50"
                @click="loadAppPasswords"
              >
                <RefreshCw class="w-3 h-3" :class="{ 'animate-spin': isLoading }" />
                <span>{{ L('Opdatér', 'Refresh') }}</span>
              </button>
            </div>

            <div v-if="isLoading && appPasswords.length === 0" class="p-6 text-center text-slate-400">
              {{ L('Henter app-kodeord...', 'Loading app passwords...') }}
            </div>

            <div
              v-else-if="appPasswords.length === 0"
              class="p-5 rounded-xl bg-slate-800/40 border border-slate-800 text-center text-slate-400"
            >
              {{ L('Du har ingen app-kodeord endnu.', 'You have no app passwords yet.') }}
            </div>

            <div
              v-for="item in appPasswords"
              :key="item.id"
              class="p-3 rounded-xl bg-slate-800/60 border border-slate-700/80 flex items-center justify-between gap-3"
            >
              <div class="min-w-0 space-y-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-bold text-slate-100 truncate">{{ item.name }}</span>
                  <span
                    class="px-1.5 py-0.5 rounded-full text-[10px] font-semibold border"
                    :class="
                      item.active
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                        : 'bg-slate-700 text-slate-300 border-slate-600'
                    "
                  >
                    {{ item.active ? L('Aktiv', 'Active') : L('På pause', 'Paused') }}
                  </span>
                </div>

                <div class="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                  <span
                    v-for="b in activeProtocolBadges(item)"
                    :key="b"
                    class="px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-slate-300 font-medium"
                  >
                    {{ b }}
                  </span>
                  <span v-if="item.created" class="text-slate-400 ml-1">
                    {{ L('Oprettet:', 'Created:') }} {{ formatCreated(item.created) }}
                  </span>
                </div>
              </div>

              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  :disabled="busyId === item.id"
                  class="px-2 py-1 rounded-lg bg-slate-700/80 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[11px] font-medium flex items-center gap-1 disabled:opacity-45 transition"
                  :title="item.active ? L('Sæt på pause', 'Pause') : L('Aktivér', 'Activate')"
                  @click="handleToggleActive(item)"
                >
                  <Pause v-if="item.active" class="w-3 h-3" />
                  <Play v-else class="w-3 h-3" />
                  <span>{{ item.active ? L('Pause', 'Pause') : L('Aktivér', 'Enable') }}</span>
                </button>
                <button
                  type="button"
                  :disabled="busyId === item.id"
                  class="px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/35 text-rose-200 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-45 transition"
                  :title="L('Slet app-kodeord', 'Delete app password')"
                  @click="handleDelete(item)"
                >
                  <Trash2 class="w-3 h-3" />
                  <span>{{ L('Slet', 'Delete') }}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
