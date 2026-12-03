<script setup lang="ts">
import { ref, watch } from 'vue';
import {
  AtSign,
  Plus,
  Trash2,
  Check,
  X,
  Star,
  Pencil,
  RefreshCw,
  Timer,
  Copy,
  Clock,
  Loader2,
  AlertCircle
} from 'lucide-vue-next';
import { useMailStore } from '../../stores/mailStore';
import { useSuiteStore } from '../../stores/suiteStore';
import { useI18n } from '../../i18n';
import {
  fetchTempAliasesApi,
  createTempAliasApi,
  extendTempAliasApi,
  deleteTempAliasApi
} from '../../services/mailApi';
import type { SenderAlias, TempAlias } from '../../types/mail';

const store = useMailStore();
const suiteStore = useSuiteStore();
const { dateLocale, L } = useI18n();

// --- Faste afsender-aliaser ---
const editingId = ref<string | undefined>(undefined);
const email = ref('');
const displayName = ref('');
const signature = ref('');
const isDefault = ref(false);
const isSaving = ref(false);

function resetForm() {
  editingId.value = undefined;
  email.value = '';
  displayName.value = '';
  signature.value = '';
  isDefault.value = false;
}

function startEdit(alias: SenderAlias) {
  editingId.value = alias.id;
  email.value = alias.email;
  displayName.value = alias.displayName;
  signature.value = alias.signature;
  isDefault.value = alias.isDefault;
}

async function handleSave() {
  if (!email.value.trim()) return;
  isSaving.value = true;
  try {
    const ok = await store.saveAlias({
      id: editingId.value,
      email: email.value.trim(),
      displayName: displayName.value.trim(),
      signature: signature.value,
      isDefault: isDefault.value
    });
    if (ok) {
      resetForm();
    }
  } finally {
    isSaving.value = false;
  }
}

async function setAsDefault(alias: SenderAlias) {
  await store.saveAlias({
    id: alias.id,
    email: alias.email,
    displayName: alias.displayName,
    signature: alias.signature,
    isDefault: true
  });
}

// --- Midlertidige e-mail kaldenavne (Mailcow Time-Limited Aliases) ---
const tempAliases = ref<TempAlias[]>([]);
const tempDomains = ref<string[]>([]);
const selectedTempDomain = ref('');
const tempValidityKey = ref<'1' | '6' | '24' | '168' | '720' | '8760' | 'permanent'>('8760');
const tempDescription = ref('');
const isLoadingTemp = ref(false);
const isCreatingTemp = ref(false);
const busyTempAddress = ref('');
const tempError = ref('');
const lastCreatedAddress = ref<string | null>(null);
const copiedAddress = ref<string | null>(null);

async function loadTempAliases() {
  if (!suiteStore.canManageTempAliases) return;
  isLoadingTemp.value = true;
  tempError.value = '';
  try {
    const res = await fetchTempAliasesApi();
    tempAliases.value = res.aliases;
    tempDomains.value = res.domains;
    if (!selectedTempDomain.value || !res.domains.includes(selectedTempDomain.value)) {
      selectedTempDomain.value = res.domains[0] || '';
    }
  } catch (err: any) {
    tempError.value =
      err?.message || L('Kunne ikke hente midlertidige kaldenavne.', 'Could not load temporary aliases.');
  } finally {
    isLoadingTemp.value = false;
  }
}

async function handleCreateTempAlias() {
  if (isCreatingTemp.value) return;
  isCreatingTemp.value = true;
  tempError.value = '';
  lastCreatedAddress.value = null;
  try {
    const isPerm = tempValidityKey.value === 'permanent';
    const hours = isPerm ? 8760 : Number(tempValidityKey.value) || 8760;
    const res = await createTempAliasApi({
      domain: selectedTempDomain.value || undefined,
      validityHours: hours,
      description: tempDescription.value.trim(),
      permanent: isPerm
    });
    tempAliases.value = res.aliases;
    tempDomains.value = res.domains;
    tempDescription.value = '';
    lastCreatedAddress.value = res.createdAddress;
    if (res.createdAddress) {
      suiteStore.notify(
        L('Midlertidigt alias oprettet', 'Temporary alias created'),
        res.createdAddress,
        'success'
      );
    }
  } catch (err: any) {
    tempError.value =
      err?.message || L('Kunne ikke oprette midlertidigt kaldenavn.', 'Could not create temporary alias.');
  } finally {
    isCreatingTemp.value = false;
  }
}

async function handleExtendTempAlias(alias: TempAlias) {
  if (busyTempAddress.value) return;
  busyTempAddress.value = alias.address;
  tempError.value = '';
  try {
    const res = await extendTempAliasApi({
      address: alias.address,
      validityHours: 8760,
      permanent: false
    });
    tempAliases.value = res.aliases;
    tempDomains.value = res.domains;
    suiteStore.notify(
      L('Alias forlænget (+1 år)', 'Alias extended (+1 year)'),
      alias.address,
      'success'
    );
  } catch (err: any) {
    tempError.value =
      err?.message || L('Kunne ikke forlænge kaldenavn.', 'Could not extend temporary alias.');
  } finally {
    busyTempAddress.value = '';
  }
}

async function handleDeleteTempAlias(alias: TempAlias) {
  if (busyTempAddress.value) return;
  busyTempAddress.value = alias.address;
  tempError.value = '';
  try {
    const res = await deleteTempAliasApi(alias.address);
    tempAliases.value = res.aliases;
    tempDomains.value = res.domains;
    if (lastCreatedAddress.value === alias.address) {
      lastCreatedAddress.value = null;
    }
    suiteStore.notify(
      L('Midlertidigt alias lukket', 'Temporary alias closed'),
      alias.address,
      'info'
    );
  } catch (err: any) {
    tempError.value =
      err?.message || L('Kunne ikke slette kaldenavn.', 'Could not delete temporary alias.');
  } finally {
    busyTempAddress.value = '';
  }
}

async function copyTempAddress(addr: string) {
  try {
    await navigator.clipboard.writeText(addr);
    copiedAddress.value = addr;
    window.setTimeout(() => {
      if (copiedAddress.value === addr) {
        copiedAddress.value = null;
      }
    }, 2000);
    suiteStore.notify(L('Kopieret til udklipsholder', 'Copied to clipboard'), addr, 'success', 2500);
  } catch {
    suiteStore.notify(L('Kunne ikke kopiere automatisk', 'Could not copy automatically'), addr, 'info');
  }
}

function formatUnixTime(unixSeconds: number): string {
  if (!unixSeconds || unixSeconds <= 0) return '-';
  const dt = new Date(unixSeconds * 1000);
  if (Number.isNaN(dt.getTime())) return '-';
  return dt.toLocaleString(dateLocale.value, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatCreatedStr(raw: string): string {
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

watch(
  [() => store.isAliasModalOpen, () => store.aliasModalTab],
  ([open, tab]) => {
    if (!open) {
      tempError.value = '';
      lastCreatedAddress.value = null;
      return;
    }
    if (!suiteStore.canManageTempAliases && tab !== 'sender') {
      store.aliasModalTab = 'sender';
      return;
    }
    if (tab === 'temp' && suiteStore.canManageTempAliases) {
      void loadTempAliases();
    }
  }
);
</script>

<template>
  <Teleport to="body">
    <div
      v-if="store.isAliasModalOpen"
      class="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
      @click.self="store.isAliasModalOpen = false"
    >
      <div class="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        <!-- Header -->
        <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
              <Timer v-if="store.aliasModalTab === 'temp'" class="w-4 h-4 text-emerald-400" />
              <AtSign v-else class="w-4 h-4" />
            </div>
            <div>
              <h3 class="text-sm font-bold text-slate-100">
                {{
                  store.aliasModalTab === 'temp'
                    ? L('Midlertidige e-mail kaldenavne', 'Temporary Email Aliases')
                    : L('Administrér Afsender-Aliaser', 'Manage Sender Aliases')
                }}
              </h3>
              <p class="text-[11px] text-slate-400">
                {{
                  store.aliasModalTab === 'temp'
                    ? L(
                        'Generér engangs- eller tidsbegrænsede adresser i Mailcow for at beskytte din rigtige mail',
                        'Generate time-limited disposable addresses in Mailcow to protect your primary email'
                      )
                    : L(
                        'Tilføj og gem dine mail-aliaser, visningsnavne og signaturer',
                        'Add and save your email aliases, display names, and signatures'
                      )
                }}
              </p>
            </div>
          </div>

          <button
            type="button"
            class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200"
            @click="store.isAliasModalOpen = false"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <!-- Faner når midlertidige kaldenavne er aktiveret for brugeren -->
        <div
          v-if="suiteStore.canManageTempAliases"
          class="px-5 pt-3 pb-2 border-b border-slate-800 bg-slate-950/50 flex items-center gap-1.5 text-xs"
        >
          <button
            type="button"
            class="px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition"
            :class="
              store.aliasModalTab === 'sender'
                ? 'dav-theme-btn shadow-sm'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
            "
            @click="store.aliasModalTab = 'sender'"
          >
            <AtSign class="w-3.5 h-3.5" />
            <span>{{ L('Afsender-aliaser', 'Sender aliases') }}</span>
          </button>
          <button
            type="button"
            class="px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition"
            :class="
              store.aliasModalTab === 'temp'
                ? 'dav-theme-btn shadow-sm'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
            "
            @click="store.aliasModalTab = 'temp'"
          >
            <Timer class="w-3.5 h-3.5" />
            <span>{{ L('Midlertidige kaldenavne', 'Temporary aliases') }}</span>
          </button>
        </div>

        <div class="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          <!-- FANE 1: Faste afsender-aliaser -->
          <template v-if="store.aliasModalTab === 'sender' || !suiteStore.canManageTempAliases">
            <form
              class="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-3"
              @submit.prevent="handleSave"
            >
              <div class="font-bold text-slate-200 flex items-center justify-between">
                <span>{{ editingId ? L('Redigér afsender-alias', 'Edit sender alias') : L('Tilføj nyt afsender-alias', 'Add new sender alias') }}</span>
                <button
                  v-if="editingId"
                  type="button"
                  class="text-[11px] text-slate-400 hover:text-slate-200"
                  @click="resetForm"
                >
                  {{ L('Annullér redigering', 'Cancel editing') }}
                </button>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label class="block text-slate-400 mb-1">{{ L('Alias e-mailadresse *', 'Alias email address *') }}</label>
                  <input
                    v-model="email"
                    type="email"
                    required
                    :placeholder="L('alias@ditdomæne.dk', 'alias@example.com')"
                    class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label class="block text-slate-400 mb-1">{{ L('Visningsnavn (valgfrit)', 'Display name (optional)') }}</label>
                  <input
                    v-model="displayName"
                    type="text"
                    :placeholder="L('f.eks. Standard identitet - Support', 'e.g. Support Team')"
                    class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label class="block text-slate-400 mb-1">{{ L('Fast signatur for dette alias (valgfri)', 'Default signature for this alias (optional)') }}</label>
                <textarea
                  v-model="signature"
                  rows="3"
                  :placeholder="L('Med venlig hilsen...', 'Best regards...')"
                  class="w-full p-2.5 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                ></textarea>
              </div>

              <div class="flex items-center justify-between pt-1">
                <label class="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    v-model="isDefault"
                    type="checkbox"
                    class="rounded border-slate-600 bg-slate-900 text-blue-600 focus:ring-0"
                  />
                  <span>{{ L('Brug som standard-afsender ved nye e-mails', 'Use as default sender for new emails') }}</span>
                </label>

                <button
                  type="submit"
                  :disabled="isSaving"
                  class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 transition"
                >
                  <Check v-if="editingId" class="w-3.5 h-3.5" />
                  <Plus v-else class="w-3.5 h-3.5" />
                  <span>{{ editingId ? L('Gem ændringer', 'Save changes') : L('Gem alias', 'Save alias') }}</span>
                </button>
              </div>
            </form>

            <!-- Liste over gemte aliaser -->
            <div class="space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400">
                  {{ L(`Gemte Afsender-Aliaser (${store.aliases.length})`, `Saved Sender Aliases (${store.aliases.length})`) }}
                </h4>
                <button
                  type="button"
                  :disabled="store.isSyncingAliases"
                  class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-sky-300 text-[11px] font-semibold transition disabled:opacity-50"
                  :title="L('Hent automatisk alle aliaser og afsender-rettigheder fra Mailcow / SOGo', 'Automatically fetch all aliases and send-as permissions from Mailcow / SOGo')"
                  @click="store.syncAliasesFromMailcow()"
                >
                  <RefreshCw class="w-3 h-3" :class="{ 'animate-spin': store.isSyncingAliases }" />
                  <span>{{ store.isSyncingAliases ? L('Synkroniserer...', 'Syncing...') : L('Synkronisér fra Mailcow', 'Sync from Mailcow') }}</span>
                </button>
              </div>

              <p class="text-[11px] text-slate-400 leading-relaxed">
                {{ L('Mailcow-aliaser markeret som synlige i SOGo hentes automatisk. Tilføj evt. en', 'Mailcow aliases marked visible in SOGo are fetched automatically. Optionally add a') }}
                <code class="text-slate-300">MAILCOW_API_KEY</code>
                {{ L('i', 'in') }}
                <code class="text-slate-300">.env</code>
                {{ L('for også at medtage skjulte aliaser og domæne-aliaser.', 'to also include hidden aliases and domain aliases.') }}
              </p>

              <div
                v-for="alias in store.aliases"
                :key="alias.id"
                class="p-3 rounded-xl bg-slate-800/60 border border-slate-700/80 flex items-center justify-between gap-3"
              >
                <div class="min-w-0">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="font-bold text-slate-100 truncate">
                      {{ alias.displayName ? `${alias.displayName} <${alias.email}>` : alias.email }}
                    </span>
                    <span
                      v-if="alias.isDefault"
                      class="px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold"
                    >
                      {{ L('Standard', 'Default') }}
                    </span>
                    <span
                      v-if="alias.source === 'mailcow'"
                      class="px-1.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[10px] font-semibold"
                      :title="L('Hentet automatisk fra Mailcow', 'Fetched automatically from Mailcow')"
                    >
                      Mailcow
                    </span>
                  </div>
                  <div v-if="alias.signature" class="text-[11px] text-slate-400 truncate mt-0.5">
                    {{ L('Signatur', 'Signature') }}: {{ alias.signature }}
                  </div>
                </div>

                <div class="flex items-center gap-1 shrink-0">
                  <button
                    v-if="!alias.isDefault"
                    type="button"
                    class="p-1.5 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-amber-300 transition"
                    :title="L('Sæt som standard-afsender', 'Set as default sender')"
                    @click="setAsDefault(alias)"
                  >
                    <Star class="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    class="p-1.5 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-slate-100 transition"
                    :title="L('Redigér alias', 'Edit alias')"
                    @click="startEdit(alias)"
                  >
                    <Pencil class="w-3.5 h-3.5" />
                  </button>
                  <button
                    v-if="store.aliases.length > 1"
                    type="button"
                    class="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition"
                    :title="L('Slet alias', 'Delete alias')"
                    @click="store.removeAlias(alias.id)"
                  >
                    <Trash2 class="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </template>

          <!-- FANE 2: Midlertidige e-mail kaldenavne -->
          <template v-else>
            <div
              v-if="tempError"
              class="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 flex items-start gap-2 text-[11px]"
            >
              <AlertCircle class="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{{ tempError }}</span>
            </div>

            <form
              class="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-3"
              @submit.prevent="handleCreateTempAlias"
            >
              <div class="font-bold text-slate-200">
                {{ L('Generér nyt tilfældigt alias', 'Generate new random alias') }}
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label class="block text-slate-400 mb-1">{{ L('Domæne', 'Domain') }}</label>
                  <select
                    v-model="selectedTempDomain"
                    :disabled="tempDomains.length === 0 || isCreatingTemp"
                    class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-emerald-500"
                  >
                    <option v-for="dom in tempDomains" :key="dom" :value="dom">
                      @{{ dom }}
                    </option>
                  </select>
                </div>

                <div>
                  <label class="block text-slate-400 mb-1">{{ L('Gyldig i', 'Valid for') }}</label>
                  <select
                    v-model="tempValidityKey"
                    :disabled="isCreatingTemp"
                    class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="1">{{ L('1 time', '1 hour') }}</option>
                    <option value="6">{{ L('6 timer', '6 hours') }}</option>
                    <option value="24">{{ L('1 dag', '1 day') }}</option>
                    <option value="168">{{ L('1 uge', '1 week') }}</option>
                    <option value="720">{{ L('1 måned (30 dage)', '1 month (30 days)') }}</option>
                    <option value="8760">{{ L('1 år (standard)', '1 year (default)') }}</option>
                    <option value="permanent">{{ L('Permanent', 'Permanent') }}</option>
                  </select>
                </div>
              </div>

              <div>
                <label class="block text-slate-400 mb-1">
                  {{ L('Beskrivelse / note (f.eks. hvilken webshop)', 'Description / note (e.g. website name)') }}
                </label>
                <input
                  v-model="tempDescription"
                  type="text"
                  maxlength="120"
                  :placeholder="L('f.eks. Tilmelding, test eller webshop...', 'e.g. Newsletter, test or store...')"
                  class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div class="flex items-center justify-between gap-2 pt-1">
                <span class="text-[11px] text-slate-400">
                  {{
                    L(
                      'Mails sendt til kaldenavnet lander direkte i din indbakke.',
                      'Emails sent to this alias arrive straight in your inbox.'
                    )
                  }}
                </span>
                <button
                  type="submit"
                  :disabled="isCreatingTemp || tempDomains.length === 0"
                  class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 shrink-0 transition"
                >
                  <Loader2 v-if="isCreatingTemp" class="w-3.5 h-3.5 animate-spin" />
                  <Plus v-else class="w-3.5 h-3.5" />
                  <span>{{ isCreatingTemp ? L('Opretter...', 'Creating...') : L('Generér tilfældigt alias', 'Generate random alias') }}</span>
                </button>
              </div>
            </form>

            <!-- Fremhævet boks med netop oprettet alias + 1-kliks kopi -->
            <div
              v-if="lastCreatedAddress"
              class="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/40 flex items-center justify-between gap-3"
            >
              <div class="min-w-0">
                <div class="text-[10.5px] font-semibold uppercase tracking-wider text-emerald-300">
                  {{ L('Nyt midlertidigt alias klar:', 'New temporary alias ready:') }}
                </div>
                <div class="font-mono font-bold text-slate-100 text-sm truncate mt-0.5">
                  {{ lastCreatedAddress }}
                </div>
              </div>
              <button
                type="button"
                class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 shrink-0 transition"
                @click="copyTempAddress(lastCreatedAddress)"
              >
                <Check v-if="copiedAddress === lastCreatedAddress" class="w-3.5 h-3.5" />
                <Copy v-else class="w-3.5 h-3.5" />
                <span>{{ copiedAddress === lastCreatedAddress ? L('Kopieret', 'Copied') : L('Kopiér', 'Copy') }}</span>
              </button>
            </div>

            <!-- Liste over aktive midlertidige kaldenavne -->
            <div class="space-y-2">
              <div class="flex items-center justify-between gap-2">
                <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400">
                  {{ L(`Aktive midlertidige kaldenavne (${tempAliases.length})`, `Active temporary aliases (${tempAliases.length})`) }}
                </h4>
                <button
                  type="button"
                  :disabled="isLoadingTemp"
                  class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium transition disabled:opacity-50"
                  @click="loadTempAliases"
                >
                  <RefreshCw class="w-3 h-3" :class="{ 'animate-spin': isLoadingTemp }" />
                  <span>{{ L('Opdatér', 'Refresh') }}</span>
                </button>
              </div>

              <div
                v-if="isLoadingTemp && tempAliases.length === 0"
                class="p-6 text-center text-slate-400"
              >
                {{ L('Henter midlertidige kaldenavne fra Mailcow...', 'Loading temporary aliases from Mailcow...') }}
              </div>

              <div
                v-else-if="tempAliases.length === 0"
                class="p-5 rounded-xl bg-slate-800/40 border border-slate-800 text-center text-slate-400"
              >
                {{
                  L(
                    'Du har ingen aktive midlertidige kaldenavne endnu.',
                    'You have no active temporary aliases yet.'
                  )
                }}
              </div>

              <div
                v-for="item in tempAliases"
                :key="item.address"
                class="p-3 rounded-xl bg-slate-800/60 border border-slate-700/80 flex items-center justify-between gap-3"
              >
                <div class="min-w-0 space-y-1">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="font-mono font-bold text-slate-100 truncate">
                      {{ item.address }}
                    </span>
                    <button
                      type="button"
                      class="p-1 rounded-md hover:bg-slate-700 text-slate-400 hover:text-slate-100 transition"
                      :title="L('Kopiér adresse', 'Copy address')"
                      @click="copyTempAddress(item.address)"
                    >
                      <Check v-if="copiedAddress === item.address" class="w-3 h-3 text-emerald-400" />
                      <Copy v-else class="w-3 h-3" />
                    </button>
                    <span
                      v-if="item.permanent"
                      class="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-semibold"
                    >
                      Permanent
                    </span>
                  </div>

                  <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
                    <span v-if="item.description" class="text-slate-200 font-medium">
                      {{ item.description }}
                    </span>
                    <span class="inline-flex items-center gap-1">
                      <Clock class="w-3 h-3 text-slate-500" />
                      {{
                        item.permanent
                          ? L('Udløber ikke', 'Does not expire')
                          : `${L('Gyldig indtil:', 'Valid until:')} ${formatUnixTime(item.validity)}`
                      }}
                    </span>
                    <span v-if="item.created">
                      {{ L('Oprettet:', 'Created:') }} {{ formatCreatedStr(item.created) }}
                    </span>
                  </div>
                </div>

                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    v-if="!item.permanent"
                    type="button"
                    :disabled="busyTempAddress === item.address"
                    class="px-2 py-1 rounded-lg bg-slate-700/80 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[11px] font-medium disabled:opacity-45 transition"
                    :title="L('Forlæng udløbstid til 1 år fra nu', 'Extend expiration to 1 year from now')"
                    @click="handleExtendTempAlias(item)"
                  >
                    +1 {{ L('år', 'yr') }}
                  </button>
                  <button
                    type="button"
                    :disabled="busyTempAddress === item.address"
                    class="px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/35 text-rose-200 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-45 transition"
                    :title="L('Luk og slet dette midlertidige alias med det samme', 'Close and delete this temporary alias immediately')"
                    @click="handleDeleteTempAlias(item)"
                  >
                    <Trash2 class="w-3 h-3" />
                    <span>{{ L('Luk', 'Close') }}</span>
                  </button>
                </div>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>
