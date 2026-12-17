<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import {
  Filter,
  Plus,
  Trash2,
  Check,
  X,
  ArrowUp,
  ArrowDown,
  Code,
  Sliders,
  RefreshCw,
  FolderInput,
  AlertCircle,
  Power,
  Palmtree
} from 'lucide-vue-next';
import { useMailStore } from '../../stores/mailStore';
import { useI18n } from '../../i18n';
import type { SieveRule, SieveCondition, SieveAction, SieveVacation } from '../../types/mail';

const store = useMailStore();
const { L } = useI18n();

const activeTab = ref<'VISUAL' | 'VACATION' | 'RAW'>('VISUAL');
const selectedScriptName = ref('sogo');
const rules = ref<SieveRule[]>([]);
const rawScriptText = ref('');

// Ferie-/autosvar (Sieve Vacation)
const vacEnabled = ref(false);
const vacSubject = ref('');
const vacBody = ref('');
const vacDays = ref(7);
const vacStartDate = ref('');
const vacEndDate = ref('');

// Formular til ny/redigeret regel
const isEditingRule = ref(false);
const editingRuleId = ref<string | null>(null);
const ruleName = ref('');
const ruleEnabled = ref(true);
const ruleMatchType = ref<'anyof' | 'allof'>('anyof');
const ruleConditions = ref<SieveCondition[]>([
  { field: 'from', comparator: 'contains', value: '' }
]);
const ruleActions = ref<SieveAction[]>([
  { type: 'fileinto', target: 'INBOX' }
]);
const ruleStopProcessing = ref(true);

const availableScripts = computed(() => store.sieveOverview?.scripts || []);

watch(
  () => [store.isSieveModalOpen, store.sieveOverview, store.sievePrefillRule] as const,
  ([isOpen, ov, prefill]) => {
    if (!isOpen) return;

    if (ov) {
      selectedScriptName.value = ov.activeScriptName || 'sogo';
      rules.value = JSON.parse(JSON.stringify(ov.rules || []));
      rawScriptText.value = ov.rawScript || '';
      vacEnabled.value = Boolean(ov.vacation?.enabled);
      vacSubject.value = ov.vacation?.subject || L('Autosvar: Fraværende', 'Out of Office: Auto-reply');
      vacBody.value = ov.vacation?.body || '';
      vacDays.value = ov.vacation?.days || 7;
      vacStartDate.value = ov.vacation?.startDate || '';
      vacEndDate.value = ov.vacation?.endDate || '';
      if (ov.hasUnparsedCustomBlocks && ov.rules.length === 0 && !ov.vacation) {
        activeTab.value = 'RAW';
      }
    }

    if (prefill) {
      activeTab.value = 'VISUAL';
      startEditRule(prefill, true);
      store.sievePrefillRule = null;
    }
  },
  { immediate: true }
);

function startNewRule() {
  editingRuleId.value = null;
  ruleName.value = L(`Filterregel #${rules.value.length + 1}`, `Filter Rule #${rules.value.length + 1}`);
  ruleEnabled.value = true;
  ruleMatchType.value = 'anyof';
  ruleConditions.value = [{ field: 'from', comparator: 'contains', value: '' }];
  ruleActions.value = [
    {
      type: 'fileinto',
      target: store.folders[0]?.path || 'INBOX'
    }
  ];
  ruleStopProcessing.value = true;
  isEditingRule.value = true;
}

function startEditRule(rule: SieveRule, isNewPrefill = false) {
  editingRuleId.value = isNewPrefill ? null : rule.id;
  ruleName.value = rule.name;
  ruleEnabled.value = rule.enabled;
  ruleMatchType.value = rule.matchType;
  ruleConditions.value = JSON.parse(JSON.stringify(rule.conditions));
  ruleActions.value = JSON.parse(JSON.stringify(rule.actions));
  ruleStopProcessing.value = rule.stopProcessing;
  isEditingRule.value = true;
}

function addConditionRow() {
  ruleConditions.value.push({
    field: 'subject',
    comparator: 'contains',
    value: ''
  });
}

function removeConditionRow(idx: number) {
  if (ruleConditions.value.length > 1) {
    ruleConditions.value.splice(idx, 1);
  }
}

function addActionRow() {
  ruleActions.value.push({
    type: 'addflag_seen'
  });
}

function removeActionRow(idx: number) {
  if (ruleActions.value.length > 1) {
    ruleActions.value.splice(idx, 1);
  }
}

function applyRuleToLocalList() {
  const validConds = ruleConditions.value.filter((c) => c.value.trim().length > 0);
  if (validConds.length === 0) {
    store.notify(
      L('Mangler betingelse', 'Missing condition'),
      L('Indtast mindst én søgeværdi i betingelserne.', 'Enter at least one search value in conditions.'),
      'warning'
    );
    return;
  }

  const ruleObj: SieveRule = {
    id: editingRuleId.value || `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: ruleName.value.trim() || L('Filterregel', 'Filter rule'),
    enabled: ruleEnabled.value,
    matchType: ruleMatchType.value,
    conditions: validConds,
    actions: ruleActions.value,
    stopProcessing: ruleStopProcessing.value
  };

  if (editingRuleId.value) {
    const idx = rules.value.findIndex((r) => r.id === editingRuleId.value);
    if (idx >= 0) {
      rules.value[idx] = ruleObj;
    } else {
      rules.value.push(ruleObj);
    }
  } else {
    rules.value.push(ruleObj);
  }

  isEditingRule.value = false;
}

function deleteRuleFromList(id: string) {
  rules.value = rules.value.filter((r) => r.id !== id);
}

function moveRule(idx: number, delta: -1 | 1) {
  const targetIdx = idx + delta;
  if (targetIdx < 0 || targetIdx >= rules.value.length) return;
  const copy = [...rules.value];
  const [item] = copy.splice(idx, 1);
  copy.splice(targetIdx, 0, item);
  rules.value = copy;
}

async function handleScriptSwitch() {
  if (!selectedScriptName.value) return;
  await store.selectSieveScript(selectedScriptName.value);
}

function buildVacationPayload(): SieveVacation {
  const daysClamped = Math.min(30, Math.max(1, Math.round(Number(vacDays.value || 7))));
  return {
    enabled: Boolean(vacEnabled.value),
    subject: vacSubject.value.trim(),
    body: vacBody.value.trim(),
    days: daysClamped,
    ...(vacStartDate.value.trim() ? { startDate: vacStartDate.value.trim() } : {}),
    ...(vacEndDate.value.trim() ? { endDate: vacEndDate.value.trim() } : {}),
    addresses: Array.from(
      new Set(
        [store.username, ...store.aliases.map((a) => a.email)]
          .map((e) => e.trim())
          .filter((e) => e.includes('@'))
      )
    )
  };
}

async function handleSaveToServer() {
  if (activeTab.value === 'RAW') {
    await store.saveSieveConfig({
      scriptName: selectedScriptName.value || 'sogo',
      rawScript: rawScriptText.value
    });
  } else {
    if (vacEnabled.value && !vacBody.value.trim()) {
      store.notify(
        L('Mangler autosvar-tekst', 'Missing auto-reply text'),
        L('Skriv en besked til dit ferie-/autosvar før du aktiverer det.', 'Write a message for your vacation reply before enabling it.'),
        'warning'
      );
      activeTab.value = 'VACATION';
      return;
    }
    if (isEditingRule.value) {
      applyRuleToLocalList();
    }
    await store.saveSieveConfig({
      scriptName: selectedScriptName.value || 'sogo',
      rules: rules.value,
      vacation: buildVacationPayload()
    });
  }
}

function describeCondition(c: SieveCondition): string {
  const fieldMap: Record<SieveCondition['field'], string> = {
    from: L('Afsender (From)', 'Sender (From)'),
    to: L('Modtager (To/Cc)', 'Recipient (To/Cc)'),
    subject: L('Emne (Subject)', 'Subject'),
    header: c.customHeader || 'Header',
    size: L('Størrelse', 'Size')
  };
  const compMap: Record<SieveCondition['comparator'], string> = {
    contains: L('indeholder', 'contains'),
    is: L('er præcis', 'is exactly'),
    matches: L('matcher mønster', 'matches pattern'),
    over: L('er over', 'is over'),
    under: L('er under', 'is under')
  };
  return `${fieldMap[c.field]} ${compMap[c.comparator]} "${c.value}"`;
}

function describeAction(a: SieveAction): string {
  switch (a.type) {
    case 'fileinto': {
      const folderName = a.target ? store.getFolderDisplayName(a.target) : a.target;
      return L(`Flyt til mappen "${folderName}"`, `Move to folder "${folderName}"`);
    }
    case 'redirect':
      return L(`Videresend til ${a.target}`, `Forward to ${a.target}`);
    case 'addflag_seen':
      return L('Markér som læst', 'Mark as read');
    case 'addflag_flagged':
      return L('Tilføj stjernemarkering', 'Add star');
    case 'discard':
      return L('Slet besked stille (Discard)', 'Discard message silently');
    case 'reject':
      return L(`Afvis med besked: "${a.target}"`, `Reject with message: "${a.target}"`);
    default:
      return L('Behold i Indbakke', 'Keep in Inbox');
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="store.isSieveModalOpen"
      class="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
    >
      <div class="w-full max-w-4xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        <!-- Header -->
        <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
              <Filter class="w-5 h-5" />
            </div>
            <div>
              <div class="flex items-center gap-2">
                <h3 class="text-sm sm:text-base font-bold text-slate-100">
                  {{ L('Sieve Mail-Filtre & Regler', 'Sieve Mail Filters & Rules') }}
                </h3>
                <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                  ManageSieve :4190
                </span>
              </div>
              <p class="text-[11px] text-slate-400">
                {{ L('Reglerne afvikles direkte på mailserveren 24/7', 'Rules run directly on the mail server 24/7') }}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button
              type="button"
              class="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition"
              :title="L('Genindlæs regler fra mailserveren', 'Reload rules from the mail server')"
              @click="store.loadSieveOverview()"
            >
              <RefreshCw class="w-4 h-4" :class="{ 'animate-spin text-blue-400': store.isLoadingSieve }" />
            </button>
            <button
              type="button"
              class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200"
              @click="store.isSieveModalOpen = false"
            >
              <X class="w-4 h-4" />
            </button>
          </div>
        </div>

        <!-- Top-bjælke: Vælg aktivt script på serveren (f.eks. "sogo") + Skift mellem Visuel Regelsbygger og Rå Sieve-kode -->
        <div class="px-5 py-2.5 bg-slate-950/80 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div class="flex items-center gap-2">
            <span class="text-slate-400 font-medium">{{ L('Aktivt script på serveren:', 'Active server script:') }}</span>
            <select
              v-model="selectedScriptName"
              class="px-2.5 py-1 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 font-semibold focus:outline-none focus:border-blue-500"
              @change="handleScriptSwitch"
            >
              <option
                v-for="s in availableScripts"
                :key="s.name"
                :value="s.name"
              >
                {{ s.name }} {{ s.active ? L('(Aktiv på serveren)', '(Active on server)') : '' }}
              </option>
              <option v-if="availableScripts.length === 0" value="sogo">
                sogo ({{ L('Standard', 'Default') }})
              </option>
            </select>
          </div>

          <!-- Fane-skifter -->
          <div class="flex items-center bg-slate-900 p-0.5 rounded-lg border border-slate-800">
            <button
              type="button"
              class="flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition"
              :class="activeTab === 'VISUAL' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'"
              @click="activeTab = 'VISUAL'"
            >
              <Sliders class="w-3.5 h-3.5" />
              <span>{{ L(`Visuelle Regler (${rules.length})`, `Visual Rules (${rules.length})`) }}</span>
            </button>
            <button
              type="button"
              class="flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition"
              :class="activeTab === 'VACATION' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'"
              @click="activeTab = 'VACATION'"
            >
              <Palmtree class="w-3.5 h-3.5" />
              <span>{{ L('Ferie-/Autosvar', 'Out of Office') }}</span>
              <span
                v-if="vacEnabled"
                class="w-2 h-2 rounded-full bg-emerald-400"
                :title="L('Aktiv', 'Active')"
              ></span>
            </button>
            <button
              type="button"
              class="flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition"
              :class="activeTab === 'RAW' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'"
              @click="activeTab = 'RAW'"
            >
              <Code class="w-3.5 h-3.5" />
              <span>{{ L('Rå Sieve-Script (.sieve)', 'Raw Sieve Script (.sieve)') }}</span>
            </button>
          </div>
        </div>

        <!-- Indhold -->
        <div class="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          <!-- VISUEL REGELSBYGGER -->
          <template v-if="activeTab === 'VISUAL'">
            <div class="flex items-center justify-between">
              <div class="text-slate-300 font-medium">
                {{ L('Reglerne evalueres oppefra og ned, når en ny e-mail lander på serveren.', 'Rules are evaluated from top to bottom when a new email arrives on the server.') }}
              </div>
              <button
                v-if="!isEditingRule"
                type="button"
                class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow transition"
                @click="startNewRule"
              >
                <Plus class="w-3.5 h-3.5" />
                <span>{{ L('Tilføj ny filterregel', 'Add new filter rule') }}</span>
              </button>
            </div>

            <!-- Formular til oprettelse / redigering af en filterregel -->
            <div
              v-if="isEditingRule"
              class="p-4 rounded-2xl bg-slate-950 border border-blue-500/50 shadow-xl space-y-4"
            >
              <div class="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <h4 class="text-sm font-bold text-slate-100">
                  {{ editingRuleId ? L('Redigér filterregel', 'Edit filter rule') : L('Opret ny filterregel', 'Create new filter rule') }}
                </h4>
                <button
                  type="button"
                  class="text-slate-400 hover:text-slate-200"
                  @click="isEditingRule = false"
                >
                  {{ L('Annullér', 'Cancel') }}
                </button>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div class="sm:col-span-7">
                  <label class="block text-slate-400 mb-1">{{ L('Regelnavn', 'Rule name') }}</label>
                  <input
                    v-model="ruleName"
                    type="text"
                    :placeholder="L('f.eks. Fakturaer til Økonomi-mappe', 'e.g. Invoices to Finance folder')"
                    class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div class="sm:col-span-5">
                  <label class="block text-slate-400 mb-1">{{ L('Når følgende betingelser er opfyldt:', 'When these conditions are met:') }}</label>
                  <select
                    v-model="ruleMatchType"
                    class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                  >
                    <option value="anyof">{{ L('Mindst én betingelse matcher (ELLER / anyof)', 'Match any condition (OR / anyof)') }}</option>
                    <option value="allof">{{ L('Alle betingelser skal matche (OG / allof)', 'Match all conditions (AND / allof)') }}</option>
                  </select>
                </div>
              </div>

              <!-- Betingelser (HVIS...) -->
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <label class="font-semibold text-blue-300">{{ L('1. Betingelser (HVIS):', '1. Conditions (IF):') }}</label>
                  <button
                    type="button"
                    class="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1"
                    @click="addConditionRow"
                  >
                    <Plus class="w-3 h-3" /> {{ L('Tilføj betingelse', 'Add condition') }}
                  </button>
                </div>

                <div
                  v-for="(cond, idx) in ruleConditions"
                  :key="idx"
                  class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-slate-900/90 p-2 rounded-xl border border-slate-800"
                >
                  <div class="sm:col-span-3">
                    <select
                      v-model="cond.field"
                      class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                    >
                      <option value="from">{{ L('Afsender (From)', 'Sender (From)') }}</option>
                      <option value="to">{{ L('Modtager / Alias (To)', 'Recipient / Alias (To)') }}</option>
                      <option value="subject">{{ L('Emne (Subject)', 'Subject') }}</option>
                      <option value="header">{{ L('Brugerdefineret Header', 'Custom Header') }}</option>
                      <option value="size">{{ L('Beskedstørrelse', 'Message size') }}</option>
                    </select>
                  </div>

                  <div class="sm:col-span-3">
                    <select
                      v-model="cond.comparator"
                      class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                    >
                      <template v-if="cond.field === 'size'">
                        <option value="over">{{ L('er over (f.eks. 5M)', 'is over (e.g. 5M)') }}</option>
                        <option value="under">{{ L('er under (f.eks. 100K)', 'is under (e.g. 100K)') }}</option>
                      </template>
                      <template v-else>
                        <option value="contains">{{ L('indeholder', 'contains') }}</option>
                        <option value="is">{{ L('er præcis', 'is exactly') }}</option>
                        <option value="matches">{{ L('matcher wildcard (*)', 'matches wildcard (*)') }}</option>
                      </template>
                    </select>
                  </div>

                  <div class="sm:col-span-5">
                    <input
                      v-model="cond.value"
                      type="text"
                      :placeholder="cond.field === 'size' ? L('100K eller 5M', '100K or 5M') : L('Søgetekst eller e-mail...', 'Search text or email...')"
                      class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                    />
                  </div>

                  <div class="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      :disabled="ruleConditions.length <= 1"
                      class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 disabled:opacity-30"
                      @click="removeConditionRow(idx)"
                    >
                      <Trash2 class="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <!-- Handlinger (SÅ UDFØR...) -->
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <label class="font-semibold text-emerald-300">{{ L('2. Handlinger (SÅ UDFØR):', '2. Actions (THEN DO):') }}</label>
                  <button
                    type="button"
                    class="text-[11px] text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                    @click="addActionRow"
                  >
                    <Plus class="w-3 h-3" /> {{ L('Tilføj handling', 'Add action') }}
                  </button>
                </div>

                <div
                  v-for="(act, idx) in ruleActions"
                  :key="idx"
                  class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-slate-900/90 p-2 rounded-xl border border-slate-800"
                >
                  <div class="sm:col-span-5">
                    <select
                      v-model="act.type"
                      class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                    >
                      <option value="fileinto">{{ L('Flyt besked til mappe', 'Move message to folder') }}</option>
                      <option value="addflag_seen">{{ L('Markér som læst (\\Seen)', 'Mark as read (\\Seen)') }}</option>
                      <option value="addflag_flagged">{{ L('Sæt stjernemarkering (\\Flagged)', 'Add star (\\Flagged)') }}</option>
                      <option value="redirect">{{ L('Videresend til e-mailadresse', 'Forward to email address') }}</option>
                      <option value="discard">{{ L('Slet besked stille (Discard)', 'Discard message silently') }}</option>
                      <option value="keep">{{ L('Behold i Indbakke', 'Keep in Inbox') }}</option>
                    </select>
                  </div>

                  <div class="sm:col-span-6">
                    <select
                      v-if="act.type === 'fileinto'"
                      v-model="act.target"
                      class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                    >
                      <option
                        v-for="f in store.folders"
                        :key="f.path"
                        :value="f.path"
                      >
                        {{ store.getFolderDisplayName(f.path) }} ({{ f.path }})
                      </option>
                    </select>

                    <input
                      v-else-if="act.type === 'redirect' || act.type === 'reject'"
                      v-model="act.target"
                      type="text"
                      placeholder="recipient@example.com"
                      class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                    />
                    <span v-else class="text-slate-500 text-[11px] px-2">
                      {{ L('Ingen ekstra værdi nødvendig', 'No extra value needed') }}
                    </span>
                  </div>

                  <div class="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      :disabled="ruleActions.length <= 1"
                      class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 disabled:opacity-30"
                      @click="removeActionRow(idx)"
                    >
                      <Trash2 class="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                <label class="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    v-model="ruleStopProcessing"
                    type="checkbox"
                    class="rounded border-slate-600 bg-slate-900 text-blue-600 focus:ring-0"
                  />
                  <span>{{ L('Stop behandling af flere regler når denne regel matcher (`stop;`)', 'Stop processing further rules when this matches (`stop;`)') }}</span>
                </label>

                <button
                  type="button"
                  class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 transition"
                  @click="applyRuleToLocalList"
                >
                  <Check class="w-3.5 h-3.5" />
                  <span>{{ L('Føj regel til listen', 'Add rule to list') }}</span>
                </button>
              </div>
            </div>

            <!-- Liste over eksisterende regler -->
            <div v-if="rules.length === 0 && !isEditingRule" class="p-8 rounded-2xl bg-slate-950/60 border border-slate-800 text-center space-y-2">
              <Filter class="w-8 h-8 text-slate-600 mx-auto" />
              <div class="font-semibold text-slate-300">{{ L('Ingen visuelle filterregler fundet endnu', 'No visual filter rules found yet') }}</div>
              <p class="text-[11px] text-slate-500 max-w-md mx-auto">
                {{ L('Klik på "Tilføj ny filterregel" ovenfor for at sortere indkommende e-mails automatisk i mapper på mailserveren.', 'Click "Add new filter rule" above to automatically sort incoming mail into folders on the mail server.') }}
              </p>
            </div>

            <div class="space-y-2.5">
              <div
                v-for="(rule, idx) in rules"
                :key="rule.id"
                class="p-3.5 rounded-xl border transition flex items-start justify-between gap-3"
                :class="rule.enabled ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-900/40 border-slate-800 opacity-60'"
              >
                <div class="space-y-1.5 min-w-0 flex-1">
                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      class="p-1 rounded-md border transition"
                      :class="rule.enabled ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300' : 'bg-slate-800 border-slate-700 text-slate-500'"
                      :title="rule.enabled ? L('Regel er aktiv (klik for at slå fra)', 'Rule is active (click to disable)') : L('Regel er slået fra (klik for at aktivere)', 'Rule is disabled (click to enable)')"
                      @click="rule.enabled = !rule.enabled"
                    >
                      <Power class="w-3 h-3" />
                    </button>
                    <span class="font-bold text-slate-100 text-xs">{{ rule.name }}</span>
                    <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800">
                      {{ rule.matchType === 'allof' ? L('Match ALLE', 'Match ALL') : L('Match MINDST ÉN', 'Match ANY') }}
                    </span>
                  </div>

                  <div class="text-[11px] text-slate-300 space-y-0.5 pl-7">
                    <div
                      v-for="(c, cIdx) in rule.conditions"
                      :key="cIdx"
                      class="flex items-center gap-1.5"
                    >
                      <span class="text-blue-400 font-semibold">{{ L('HVIS:', 'IF:') }}</span>
                      <span>{{ describeCondition(c) }}</span>
                    </div>
                    <div
                      v-for="(a, aIdx) in rule.actions"
                      :key="aIdx"
                      class="flex items-center gap-1.5 text-emerald-300"
                    >
                      <FolderInput class="w-3 h-3 shrink-0" />
                      <span class="font-semibold">{{ L('SÅ:', 'THEN:') }}</span>
                      <span>{{ describeAction(a) }}</span>
                    </div>
                  </div>
                </div>

                <div class="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    :disabled="idx === 0"
                    class="p-1.5 rounded-lg hover:bg-slate-700 text-slate-400 disabled:opacity-30"
                    :title="L('Flyt regel op', 'Move rule up')"
                    @click="moveRule(idx, -1)"
                  >
                    <ArrowUp class="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    :disabled="idx === rules.length - 1"
                    class="p-1.5 rounded-lg hover:bg-slate-700 text-slate-400 disabled:opacity-30"
                    :title="L('Flyt regel ned', 'Move rule down')"
                    @click="moveRule(idx, 1)"
                  >
                    <ArrowDown class="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-700 border border-slate-700 text-slate-200"
                    @click="startEditRule(rule)"
                  >
                    {{ L('Redigér', 'Edit') }}
                  </button>
                  <button
                    type="button"
                    class="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-400"
                    :title="L('Slet regel', 'Delete rule')"
                    @click="deleteRuleFromList(rule.id)"
                  >
                    <Trash2 class="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </template>

          <!-- FERIE- / AUTOSVAR (VACATION) -->
          <template v-else-if="activeTab === 'VACATION'">
            <div class="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
                <div class="flex items-center gap-2.5">
                  <div class="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
                    <Palmtree class="w-4 h-4" />
                  </div>
                  <div>
                    <h4 class="text-sm font-bold text-slate-100">
                      {{ L('Automatisk ferie- / fraværssvar', 'Automatic vacation / out-of-office reply') }}
                    </h4>
                    <p class="text-[11px] text-slate-400">
                      {{ L('Sendes automatisk af mailserveren (Sieve) til alle dine aliaser.', 'Sent automatically by the mail server (Sieve) for all your aliases.') }}
                    </p>
                  </div>
                </div>

                <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border cursor-pointer transition"
                  :class="vacEnabled ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 font-semibold' : 'bg-slate-900 border-slate-700 text-slate-300'"
                >
                  <input
                    v-model="vacEnabled"
                    type="checkbox"
                    class="rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-0"
                  />
                  <span>{{ vacEnabled ? L('Autosvar AKTIV', 'Auto-reply ACTIVE') : L('Slået fra', 'Disabled') }}</span>
                </label>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label class="block text-slate-400 font-medium mb-1">{{ L('Startdato (valgfri)', 'Start date (optional)') }}</label>
                  <input
                    v-model="vacStartDate"
                    type="date"
                    class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label class="block text-slate-400 font-medium mb-1">{{ L('Slutdato (valgfri)', 'End date (optional)') }}</label>
                  <input
                    v-model="vacEndDate"
                    type="date"
                    :min="vacStartDate || undefined"
                    class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label class="block text-slate-400 font-medium mb-1">{{ L('Gentag pr. afsender (dage)', 'Repeat interval (days)') }}</label>
                  <input
                    v-model.number="vacDays"
                    type="number"
                    min="1"
                    max="30"
                    class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label class="block text-slate-400 font-medium mb-1">{{ L('Emne på autosvar', 'Auto-reply subject') }}</label>
                <input
                  v-model="vacSubject"
                  type="text"
                  :placeholder="L('Autosvar: Jeg er på ferie', 'Out of office: On vacation')"
                  class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label class="block text-slate-400 font-medium mb-1">{{ L('Beskedtekst', 'Reply message') }}</label>
                <textarea
                  v-model="vacBody"
                  rows="6"
                  :placeholder="L('Hej,\n\nJeg er desværre fraværende frem til ... og vender tilbage hurtigst muligt.\n\nVenlig hilsen...', 'Hello,\n\nI am currently out of office until ... and will reply as soon as possible.')"
                  class="w-full p-3 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 leading-relaxed focus:outline-none focus:border-blue-500"
                ></textarea>
              </div>

              <div class="p-3 rounded-xl bg-blue-500/10 border border-blue-500/25 text-[11px] text-blue-200 flex items-start gap-2">
                <AlertCircle class="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <span>
                  {{ L('Mailserveren springer automatisk nyhedsbreve, mailsystemer (no-reply) og spam over. Husk at trykke "Gem & Aktivér på Serveren" herunder.', 'The mail server automatically skips mailing lists, automated senders, and spam. Remember to click "Save & Activate on Server" below.') }}
                </span>
              </div>
            </div>
          </template>

          <!-- RÅ SIEVE-SCRIPT EDITOR -->
          <template v-else>
            <div class="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-start gap-2.5 text-blue-200">
              <AlertCircle class="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <div class="text-[11px] leading-relaxed">
                {{ L('Her ser du det rå', 'Here is the raw') }} <strong>{{ L('Sieve-script', 'Sieve script') }}</strong> {{ L('direkte fra mailserveren', 'straight from your mail server') }} (<code class="text-white">{{ selectedScriptName }}</code>). {{ L('Du kan redigere koden direkte og klikke', 'You can edit the code directly and click') }} <strong>{{ L('Gem & Aktivér på Serveren', 'Save & Activate on Server') }}</strong>. {{ L('Serveren validerer syntaksen automatisk før aktivering.', 'The server validates syntax automatically before activation.') }}
              </div>
            </div>

            <textarea
              v-model="rawScriptText"
              rows="16"
              spellcheck="false"
              placeholder="require [&quot;fileinto&quot;];&#10;&#10;if header :contains &quot;Subject&quot; &quot;Faktura&quot; {&#10;  fileinto &quot;INBOX/Fakturaer&quot;;&#10;  stop;&#10;}"
              class="w-full p-3.5 bg-slate-950 border border-slate-700 rounded-xl font-mono text-xs text-emerald-300 leading-relaxed focus:outline-none focus:border-blue-500"
            ></textarea>
          </template>
        </div>

        <!-- Footer -->
        <div class="px-5 py-3.5 border-t border-slate-800 flex items-center justify-between gap-3 bg-slate-900/90">
          <span class="text-[11px] text-slate-400">
            {{ L('Ændringer træder i kraft øjeblikkeligt på mailserveren ved gem.', 'Changes take effect immediately on the mail server upon save.') }}
          </span>

          <div class="flex items-center gap-2">
            <button
              type="button"
              class="px-3.5 py-2 rounded-xl text-slate-400 hover:text-slate-200 hover:bg-slate-800 text-xs transition"
              @click="store.isSieveModalOpen = false"
            >
              {{ L('Luk', 'Close') }}
            </button>
            <button
              type="button"
              :disabled="store.isLoadingSieve"
              class="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow transition"
              @click="handleSaveToServer"
            >
              <Check class="w-4 h-4" />
              <span>{{ store.isLoadingSieve ? L('Gemmer på server...', 'Saving on server...') : L('Gem & Aktivér på Serveren', 'Save & Activate on Server') }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
