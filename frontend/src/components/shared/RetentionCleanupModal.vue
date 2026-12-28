<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import {
  X,
  Trash2,
  Mail,
  Calendar as CalendarIcon,
  ShieldCheck,
  Search,
  Plus,
  Play,
  Save,
  CheckSquare,
  Square,
  Clock,
  AlertTriangle
} from 'lucide-vue-next';
import { useSuiteStore } from '../../stores/suiteStore';
import { useMailStore } from '../../stores/mailStore';
import { useCalendarStore, toDateOnlyString } from '../../stores/calendarStore';
import { useI18n } from '../../i18n';
import {
  apiGetRetentionConfig,
  apiSaveRetentionConfig,
  apiRunRetentionNow,
  apiScanOldMails,
  apiExecuteOldMailCleanup,
  type MailFolderRetentionRule,
  type CalendarRetentionConfig,
  type RetentionLastRunSummary,
  type OldMailScanResultDTO
} from '../../services/retentionApi';
import type { CalendarEvent } from '../../types/calendar';

const suiteStore = useSuiteStore();
const mailStore = useMailStore();
const calendarStore = useCalendarStore();
const { dateLocale, L } = useI18n();

const activeTab = ref<'mail' | 'calendar'>('mail');
const isLoadingConfig = ref(false);
const isSavingConfig = ref(false);
const isRunningAutoNow = ref(false);

// --- Server-synkede auto-regler ---
const mailRules = ref<MailFolderRetentionRule[]>([]);
const calendarConfig = ref<CalendarRetentionConfig>({
  enabled: false,
  olderThanDays: 365,
  calendarIds: []
});
const lastRun = ref<RetentionLastRunSummary | null>(null);
const nextScheduledRunAt = ref<string | null>(null);

// Ny mail-regel bar
const newRuleFolderPath = ref<string>('');
const newRuleDays = ref<number>(180);

// --- Manuel Mail-oprydning ---
const scanFolderPath = ref<string>('');
const scanCutoffDate = ref<string>(getOffsetDateStr(-180));
const isScanningMail = ref(false);
const isExecutingMail = ref(false);
const scanResult = ref<OldMailScanResultDTO | null>(null);
const excludedMailUids = ref<Set<number>>(new Set());

// --- Manuel Kalender-oprydning ---
const calManualTargetId = ref<string>('ALL');
const calManualCutoffDate = ref<string>(getOffsetDateStr(-180));
const calManualTitleFilter = ref<string>('');
const calManualMoveToTrash = ref<boolean>(true);
const excludedEventIds = ref<Set<string>>(new Set());
const isDeletingCalEvents = ref(false);

const mailAgeOptions = computed(() => [
  { days: 30, label: L('30 dage', '30 days') },
  { days: 90, label: L('3 mdr.', '3 mos') },
  { days: 180, label: L('6 mdr.', '6 mos') },
  { days: 365, label: L('1 år', '1 year') },
  { days: 730, label: L('2 år', '2 years') }
]);

const calAgeOptions = computed(() => [
  { days: 90, label: L('3 mdr.', '3 mos') },
  { days: 180, label: L('6 mdr.', '6 mos') },
  { days: 365, label: L('1 år', '1 year') },
  { days: 730, label: L('2 år', '2 years') }
]);

function getOffsetDateStr(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return toDateOnlyString(d);
}

function setMailScanPreset(days: number) {
  scanCutoffDate.value = getOffsetDateStr(-days);
}

function setCalPreset(type: '1M' | '3M' | '6M' | '1Y' | '2Y' | 'YEAR_START') {
  const now = new Date();
  if (type === '1M') {
    calManualCutoffDate.value = toDateOnlyString(new Date(now.getFullYear(), now.getMonth() - 1, now.getDate()));
  } else if (type === '3M') {
    calManualCutoffDate.value = toDateOnlyString(new Date(now.getFullYear(), now.getMonth() - 3, now.getDate()));
  } else if (type === '6M') {
    calManualCutoffDate.value = toDateOnlyString(new Date(now.getFullYear(), now.getMonth() - 6, now.getDate()));
  } else if (type === '1Y') {
    calManualCutoffDate.value = toDateOnlyString(new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()));
  } else if (type === '2Y') {
    calManualCutoffDate.value = toDateOnlyString(new Date(now.getFullYear() - 2, now.getMonth(), now.getDate()));
  } else {
    calManualCutoffDate.value = `${now.getFullYear()}-01-01`;
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  const decimals = idx >= 2 ? 1 : 0;
  return `${val.toLocaleString(dateLocale.value, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })} ${units[idx]}`;
}

function formatDateTimeShort(iso?: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString(dateLocale.value, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function isTrashOrJunkFolder(folderPath: string): boolean {
  const f = mailStore.folders.find((item) => item.path === folderPath);
  return f?.specialUse === 'trash' || f?.specialUse === 'junk';
}

function folderLabel(folderPath: string): string {
  return mailStore.getFolderDisplayName(folderPath);
}

const availableMailFoldersForRule = computed(() => {
  const used = new Set(mailRules.value.map((r) => r.folderPath));
  return mailStore.folders.filter((f) => !used.has(f.path));
});

const selectedScanIsTrashOrJunk = computed(() => isTrashOrJunkFolder(scanFolderPath.value));

const selectedMailUidsToClean = computed<number[]>(() => {
  if (!scanResult.value) return [];
  return scanResult.value.uids.filter((u) => !excludedMailUids.value.has(u));
});

const ownWritableCalendars = computed(() =>
  calendarStore.writableCalendars.filter(
    (c) => !c.readOnly && !c.isShared && !c.isSubscribed && !c.isContactBirthdays
  )
);

const ownWritableCalIdSet = computed(() => new Set(ownWritableCalendars.value.map((c) => c.id)));

function isCalendarEventSafelyExpiredBefore(ev: CalendarEvent, cutoffMs: number): boolean {
  if (ev.rrule && ev.rrule.trim()) {
    const match = ev.rrule.match(
      /UNTIL=(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/i
    );
    if (!match) return false;
    const [, y, m, d, hh, mm, ss, z] = match;
    const untilMs = hh
      ? new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}${z || ''}`).getTime()
      : new Date(`${y}-${m}-${d}T23:59:59`).getTime();
    return !Number.isNaN(untilMs) && untilMs < cutoffMs;
  }
  const ref = ev.end || ev.start;
  const evMs = new Date(ref).getTime();
  return !Number.isNaN(evMs) && evMs < cutoffMs;
}

const matchingCalEvents = computed<CalendarEvent[]>(() => {
  if (!calManualCutoffDate.value) return [];
  const cutoffMs = new Date(`${calManualCutoffDate.value}T00:00:00`).getTime();
  if (Number.isNaN(cutoffMs)) return [];
  const q = calManualTitleFilter.value.trim().toLowerCase();

  return calendarStore.events
    .filter((ev) => {
      if (!ownWritableCalIdSet.value.has(ev.calendarId)) return false;
      if (calManualTargetId.value !== 'ALL' && ev.calendarId !== calManualTargetId.value) {
        return false;
      }
      if (!isCalendarEventSafelyExpiredBefore(ev, cutoffMs)) return false;
      if (q) {
        const hay = `${ev.title} ${ev.location || ''} ${ev.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.start).getTime() - new Date(a.start).getTime());
});

const selectedCalEventIds = computed<string[]>(() =>
  matchingCalEvents.value.filter((ev) => !excludedEventIds.value.has(ev.id)).map((ev) => ev.id)
);

function applyLoadedConfig(cfg: {
  mailRules: MailFolderRetentionRule[];
  calendar: CalendarRetentionConfig;
  lastRun?: RetentionLastRunSummary;
  nextScheduledRunAt?: string;
}) {
  mailRules.value = cfg.mailRules.map((r) => ({ ...r }));
  calendarConfig.value = {
    enabled: cfg.calendar.enabled,
    olderThanDays: cfg.calendar.olderThanDays,
    calendarIds: [...cfg.calendar.calendarIds]
  };
  lastRun.value = cfg.lastRun ? { ...cfg.lastRun } : null;
  nextScheduledRunAt.value = cfg.nextScheduledRunAt || null;
}

async function loadModalData() {
  isLoadingConfig.value = true;
  scanResult.value = null;
  excludedMailUids.value = new Set();
  excludedEventIds.value = new Set();

  try {
    if (suiteStore.isAnyModuleEnabled('mail') && mailStore.folders.length === 0 && suiteStore.isOnline) {
      await mailStore.syncWithServer(true).catch(() => {});
    }
    const cfg = await apiGetRetentionConfig();
    applyLoadedConfig(cfg);
  } catch (err: any) {
    suiteStore.notify(
      L('Oprydning', 'Cleanup'),
      err?.message || L('Kunne ikke hente oprydningsregler.', 'Could not load cleanup rules.'),
      'error'
    );
  } finally {
    isLoadingConfig.value = false;
  }

  if (!scanFolderPath.value && mailStore.folders.length > 0) {
    const trash = mailStore.folders.find((f) => f.specialUse === 'trash');
    scanFolderPath.value = trash?.path || mailStore.folders[0].path;
  }
  if (!newRuleFolderPath.value && availableMailFoldersForRule.value.length > 0) {
    newRuleFolderPath.value = availableMailFoldersForRule.value[0].path;
  }
}

watch(
  () => suiteStore.isRetentionModalOpen,
  (open) => {
    if (open) {
      if (suiteStore.retentionModalTab === 'calendar' && suiteStore.isAnyModuleEnabled('calendar')) {
        activeTab.value = 'calendar';
      } else if (suiteStore.isAnyModuleEnabled('mail')) {
        activeTab.value = 'mail';
      } else {
        activeTab.value = 'calendar';
      }
      void loadModalData();
    }
  }
);

watch([scanFolderPath, scanCutoffDate], () => {
  scanResult.value = null;
  excludedMailUids.value = new Set();
});

watch([calManualTargetId, calManualCutoffDate, calManualTitleFilter], () => {
  excludedEventIds.value = new Set();
});

function addMailRule() {
  const path = newRuleFolderPath.value.trim();
  if (!path) return;
  if (mailRules.value.some((r) => r.folderPath === path)) return;
  const isTrashOrJunk = isTrashOrJunkFolder(path);
  mailRules.value.push({
    folderPath: path,
    olderThanDays: isTrashOrJunk ? Math.min(newRuleDays.value, 90) : newRuleDays.value,
    enabled: true
  });
  const nextAvail = availableMailFoldersForRule.value[0];
  newRuleFolderPath.value = nextAvail?.path || '';
}

function removeMailRule(folderPath: string) {
  mailRules.value = mailRules.value.filter((r) => r.folderPath !== folderPath);
  if (!newRuleFolderPath.value) {
    newRuleFolderPath.value = availableMailFoldersForRule.value[0]?.path || '';
  }
}

function toggleCalendarInAutoScope(calId: string) {
  const current = new Set(calendarConfig.value.calendarIds);
  if (current.has(calId)) {
    current.delete(calId);
  } else {
    current.add(calId);
  }
  calendarConfig.value.calendarIds = Array.from(current);
}

function toggleExcludeMail(uid: number) {
  const next = new Set(excludedMailUids.value);
  if (next.has(uid)) next.delete(uid);
  else next.add(uid);
  excludedMailUids.value = next;
}

function toggleExcludeCalEvent(id: string) {
  const next = new Set(excludedEventIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  excludedEventIds.value = next;
}

async function handleScanMails() {
  if (!scanFolderPath.value || !scanCutoffDate.value || isScanningMail.value) return;
  isScanningMail.value = true;
  excludedMailUids.value = new Set();
  try {
    const beforeDateIso = new Date(`${scanCutoffDate.value}T00:00:00`).toISOString();
    scanResult.value = await apiScanOldMails({
      folderPath: scanFolderPath.value,
      beforeDateIso
    });
  } catch (err: any) {
    suiteStore.notify(
      L('Søgefejl', 'Search error'),
      err?.message || L('Kunne ikke søge efter gamle e-mails.', 'Could not scan old emails.'),
      'error'
    );
  } finally {
    isScanningMail.value = false;
  }
}

async function handleExecuteMailCleanup() {
  if (!scanResult.value || selectedMailUidsToClean.value.length === 0 || isExecutingMail.value) return;
  const count = selectedMailUidsToClean.value.length;
  const isPerm = scanResult.value.action === 'permanent_delete';
  const msg = isPerm
    ? L(
        `Vil du slette ${count} gamle e-mails i "${folderLabel(scanResult.value.folderPath)}" PERMANENT?\n\nStjernemarkerede mails springes altid over.`,
        `Permanently delete ${count} old emails in "${folderLabel(scanResult.value.folderPath)}"?\n\nStarred emails are always skipped.`
      )
    : L(
        `Vil du flytte ${count} gamle e-mails fra "${folderLabel(scanResult.value.folderPath)}" til Papirkurv?\n\nStjernemarkerede og ulæste mails springes altid over.`,
        `Move ${count} old emails from "${folderLabel(scanResult.value.folderPath)}" to Trash?\n\nStarred and unread emails are always skipped.`
      );
  if (!window.confirm(msg)) return;

  isExecutingMail.value = true;
  try {
    const res = await apiExecuteOldMailCleanup({
      folderPath: scanResult.value.folderPath,
      uids: selectedMailUidsToClean.value
    });
    suiteStore.notify(
      L('Mail-oprydning fuldført', 'Mail cleanup completed'),
      res.movedToTrash
        ? L(`${res.affectedCount} e-mails flyttet til Papirkurv.`, `${res.affectedCount} emails moved to Trash.`)
        : L(`${res.affectedCount} e-mails slettet permanent.`, `${res.affectedCount} emails permanently deleted.`),
      'success'
    );
    scanResult.value = null;
    excludedMailUids.value = new Set();
    await mailStore.syncWithServer(true).catch(() => {});
    void mailStore.refreshQuota(true);
  } catch (err: any) {
    suiteStore.notify(
      L('Fejl ved mail-oprydning', 'Mail cleanup failed'),
      err?.message || L('Kunne ikke fuldføre oprydning.', 'Could not complete cleanup.'),
      'error'
    );
  } finally {
    isExecutingMail.value = false;
  }
}

async function handleExecuteCalendarCleanup() {
  const ids = selectedCalEventIds.value;
  if (ids.length === 0 || isDeletingCalEvents.value) return;
  const msg = calManualMoveToTrash.value
    ? L(
        `Flyt ${ids.length} gamle begivenheder til 30-dages papirkurven?\n\nAktive tilbagevendende serier og delte kalendere røres ikke.`,
        `Move ${ids.length} old events to the 30-day trash?\n\nActive recurring series and shared calendars are untouched.`
      )
    : L(
        `Slet ${ids.length} gamle begivenheder PERMANENT?\n\nAktive tilbagevendende serier og delte kalendere røres ikke. Dette kan ikke fortrydes.`,
        `Permanently delete ${ids.length} old events?\n\nActive recurring series and shared calendars are untouched. This cannot be undone.`
      );
  if (!window.confirm(msg)) return;

  isDeletingCalEvents.value = true;
  try {
    await calendarStore.bulkDeleteEvents(ids, calManualMoveToTrash.value);
    excludedEventIds.value = new Set();
  } finally {
    isDeletingCalEvents.value = false;
  }
}

async function handleSaveRules() {
  if (isSavingConfig.value) return;
  isSavingConfig.value = true;
  try {
    const saved = await apiSaveRetentionConfig({
      mailRules: mailRules.value,
      calendar: calendarConfig.value
    });
    applyLoadedConfig(saved);
    suiteStore.notify(
      L('Oprydningsregler gemt', 'Cleanup rules saved'),
      L(
        'Automatiske regler kører 1 gang i døgnet på serveren — også når appen er lukket.',
        'Automatic rules run once per day on the server — even when the app is closed.'
      ),
      'success'
    );
  } catch (err: any) {
    suiteStore.notify(
      L('Kunne ikke gemme regler', 'Could not save rules'),
      err?.message || L('Prøv igen.', 'Please try again.'),
      'error'
    );
  } finally {
    isSavingConfig.value = false;
  }
}

async function handleRunAutoNow() {
  if (isRunningAutoNow.value) return;
  isRunningAutoNow.value = true;
  try {
    // Gem evt. ugemte ændringer først så "Kør nu" altid bruger det viste setup
    await apiSaveRetentionConfig({
      mailRules: mailRules.value,
      calendar: calendarConfig.value
    });
    const res = await apiRunRetentionNow();
    applyLoadedConfig(res.config);
    const s = res.summary;
    const summaryText = L(
      `Mail til papirkurv: ${s.mailMovedToTrash} · Permanent (Papirkurv/Spam): ${s.mailPermanentlyDeleted} · Kalender slettet: ${s.calendarDeleted}`,
      `Mail to trash: ${s.mailMovedToTrash} · Permanent (Trash/Spam): ${s.mailPermanentlyDeleted} · Calendar deleted: ${s.calendarDeleted}`
    );
    suiteStore.notify(
      s.errors.length > 0
        ? L('Auto-oprydning kørt med advarsler', 'Auto-cleanup completed with warnings')
        : L('Auto-oprydning fuldført', 'Auto-cleanup completed'),
      s.errors.length > 0 ? `${summaryText} (${s.errors[0]})` : summaryText,
      s.errors.length > 0 ? 'warning' : 'success'
    );
    if (s.mailMovedToTrash > 0 || s.mailPermanentlyDeleted > 0) {
      await mailStore.syncWithServer(true).catch(() => {});
      void mailStore.refreshQuota(true);
    }
    if (s.calendarDeleted > 0) {
      await calendarStore.syncWithServer(true).catch(() => {});
    }
  } catch (err: any) {
    suiteStore.notify(
      L('Fejl ved kørsel', 'Run failed'),
      err?.message || L('Kunne ikke køre oprydning.', 'Could not run cleanup.'),
      'error'
    );
  } finally {
    isRunningAutoNow.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="suiteStore.isRetentionModalOpen"
      role="dialog"
      aria-modal="true"
      class="fixed inset-0 z-[110] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-5"
      @click.self="suiteStore.isRetentionModalOpen = false"
    >
      <div class="w-full max-w-3xl max-h-[92vh] bg-slate-900 border border-white/15 rounded-2xl shadow-2xl overflow-hidden flex flex-col text-xs text-slate-100">
        <!-- Header -->
        <div class="px-4 sm:px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 shrink-0 bg-slate-900/95">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-300 shrink-0">
              <Trash2 class="w-4 h-4" />
            </div>
            <div class="min-w-0">
              <h2 class="text-sm font-bold text-white leading-tight truncate">
                {{ L('Oprydning (Mail & Kalender)', 'Cleanup (Mail & Calendar)') }}
              </h2>
              <p class="text-[11px] text-slate-400 truncate">
                {{ L('Manuel og automatisk daglig oprydning pr. bruger', 'Manual and daily automatic cleanup per user') }}
              </p>
            </div>
          </div>
          <button
            type="button"
            class="p-1.5 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-slate-300 hover:text-white transition shrink-0"
            :title="L('Luk (Esc)', 'Close (Esc)')"
            @click="suiteStore.isRetentionModalOpen = false"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <!-- Tabs -->
        <div class="px-4 sm:px-5 pt-3 flex items-center gap-2 shrink-0">
          <button
            v-if="suiteStore.isAnyModuleEnabled('mail')"
            type="button"
            class="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition"
            :class="
              activeTab === 'mail'
                ? 'dav-theme-btn border-transparent shadow-sm'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
            "
            @click="activeTab = 'mail'"
          >
            <Mail class="w-3.5 h-3.5" />
            <span>{{ L('Mail (pr. mappe)', 'Mail (per folder)') }}</span>
          </button>
          <button
            v-if="suiteStore.isAnyModuleEnabled('calendar')"
            type="button"
            class="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition"
            :class="
              activeTab === 'calendar'
                ? 'dav-theme-btn border-transparent shadow-sm'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
            "
            @click="activeTab = 'calendar'"
          >
            <CalendarIcon class="w-3.5 h-3.5" />
            <span>{{ L('Kalender', 'Calendar') }}</span>
          </button>
        </div>

        <!-- Indhold -->
        <div class="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
          <div v-if="isLoadingConfig" class="py-10 text-center text-slate-400">
            {{ L('Henter oprydningsindstillinger...', 'Loading cleanup settings...') }}
          </div>

          <!-- MAIL TAB -->
          <template v-else-if="activeTab === 'mail'">
            <!-- Manuel Mail-oprydning -->
            <section class="p-3.5 rounded-xl bg-black/25 border border-white/10 space-y-3">
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-xs font-bold text-white">
                  {{ L('1. Manuel oprydning nu', '1. Manual cleanup now') }}
                </h3>
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10px] font-semibold">
                  <ShieldCheck class="w-3 h-3" />
                  <span>{{ selectedScanIsTrashOrJunk ? L('Bevarer stjerner', 'Keeps starred') : L('Bevarer stjerner & ulæste', 'Keeps starred & unread') }}</span>
                </span>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label class="space-y-1">
                  <span class="text-[10.5px] font-medium text-slate-400">{{ L('Vælg mappe', 'Select folder') }}</span>
                  <select
                    v-model="scanFolderPath"
                    class="w-full px-2.5 py-2 rounded-lg bg-slate-950/90 border border-white/15 text-slate-100 text-xs"
                  >
                    <option v-for="f in mailStore.folders" :key="f.path" :value="f.path">
                      {{ folderLabel(f.path) }} ({{ f.totalMessages }})
                    </option>
                  </select>
                </label>

                <label class="space-y-1">
                  <span class="text-[10.5px] font-medium text-slate-400">{{ L('Ældre end dato', 'Older than date') }}</span>
                  <input
                    v-model="scanCutoffDate"
                    type="date"
                    class="w-full px-2.5 py-2 rounded-lg bg-slate-950/90 border border-white/15 text-slate-100 text-xs"
                  />
                </label>
              </div>

              <div class="flex flex-wrap items-center gap-1.5">
                <button
                  v-for="opt in mailAgeOptions"
                  :key="opt.days"
                  type="button"
                  class="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[10.5px] text-slate-200 transition"
                  @click="setMailScanPreset(opt.days)"
                >
                  {{ opt.label }}
                </button>
                <button
                  type="button"
                  :disabled="isScanningMail || !scanFolderPath"
                  class="ml-auto px-3 py-1.5 rounded-lg dav-theme-btn text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 transition"
                  @click="handleScanMails"
                >
                  <Search class="w-3.5 h-3.5" />
                  <span>{{ isScanningMail ? L('Søger...', 'Scanning...') : L('Find gamle mails', 'Find old emails') }}</span>
                </button>
              </div>

              <div class="px-2.5 py-2 rounded-lg bg-slate-950/60 border border-white/10 text-[11px] text-slate-300 flex items-start gap-2">
                <AlertTriangle class="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                <span>
                  {{
                    selectedScanIsTrashOrJunk
                      ? L(
                          'Denne mappe (Papirkurv/Spam) slettes permanent. Stjernemarkerede mails springes altid over.',
                          'This folder (Trash/Spam) will be permanently deleted. Starred emails are always skipped.'
                        )
                      : L(
                          'Almindelige mapper flyttes altid kun til Papirkurv (aldrig permanent). Stjernemarkerede og ulæste mails springes altid over.',
                          'Regular folders are only moved to Trash (never permanently deleted). Starred and unread emails are always skipped.'
                        )
                  }}
                </span>
              </div>

              <!-- Scan resultat -->
              <div v-if="scanResult" class="rounded-xl border border-white/10 bg-slate-950/70 overflow-hidden">
                <div class="px-3 py-2 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <div class="text-[11px] text-slate-200">
                    <strong>{{ scanResult.totalCount }}</strong>
                    {{ L('e-mails fundet', 'emails found') }}
                    <span v-if="scanResult.totalBytes > 0" class="text-slate-400"> · {{ formatBytes(scanResult.totalBytes) }}</span>
                    <span v-if="scanResult.truncated" class="text-amber-300 ml-1">
                      {{ L('(viser første 2000)', '(first 2000 shown)') }}
                    </span>
                  </div>
                  <button
                    v-if="selectedMailUidsToClean.length > 0"
                    type="button"
                    :disabled="isExecutingMail"
                    class="px-3 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
                    :class="
                      scanResult.action === 'permanent_delete'
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-amber-600 hover:bg-amber-500 text-white'
                    "
                    @click="handleExecuteMailCleanup"
                  >
                    <Trash2 class="w-3 h-3" />
                    <span>
                      {{
                        isExecutingMail
                          ? L('Arbejder...', 'Working...')
                          : scanResult.action === 'permanent_delete'
                            ? L(`Slet ${selectedMailUidsToClean.length} permanent`, `Delete ${selectedMailUidsToClean.length} permanently`)
                            : L(`Flyt ${selectedMailUidsToClean.length} til Papirkurv`, `Move ${selectedMailUidsToClean.length} to Trash`)
                      }}
                    </span>
                  </button>
                </div>

                <div v-if="scanResult.preview.length > 0" class="max-h-48 overflow-y-auto divide-y divide-white/5">
                  <button
                    v-for="item in scanResult.preview"
                    :key="item.uid"
                    type="button"
                    class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/5 transition"
                    @click="toggleExcludeMail(item.uid)"
                  >
                    <div class="flex items-center gap-2 min-w-0">
                      <Square v-if="excludedMailUids.has(item.uid)" class="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <CheckSquare v-else class="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      <div class="min-w-0">
                        <div class="text-[11px] font-medium text-slate-100 truncate">{{ item.subject }}</div>
                        <div class="text-[10px] text-slate-400 truncate">{{ item.from }}</div>
                      </div>
                    </div>
                    <div class="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                      {{ item.date.slice(0, 10) }} · {{ formatBytes(item.size) }}
                    </div>
                  </button>
                </div>
                <div v-else class="p-4 text-center text-[11px] text-slate-400">
                  {{ L('Ingen gamle mails matcher kriterierne.', 'No old emails match the criteria.') }}
                </div>
              </div>
            </section>

            <!-- Automatisk Mail-oprydning pr. mappe -->
            <section class="p-3.5 rounded-xl bg-black/25 border border-white/10 space-y-3">
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-xs font-bold text-white flex items-center gap-1.5">
                  <Clock class="w-3.5 h-3.5 text-sky-400" />
                  <span>{{ L('2. Automatisk oprydning pr. mappe (1 gang i døgnet)', '2. Automatic per-folder cleanup (daily)') }}</span>
                </h3>
              </div>

              <div v-if="mailRules.length === 0" class="text-[11px] text-slate-400 py-2">
                {{ L('Ingen automatiske mapperegler endnu. Tilføj en mappe herunder.', 'No automatic folder rules yet. Add a folder below.') }}
              </div>

              <div v-else class="space-y-1.5">
                <div
                  v-for="rule in mailRules"
                  :key="rule.folderPath"
                  class="px-2.5 py-2 rounded-lg bg-slate-950/70 border border-white/10 flex flex-wrap items-center justify-between gap-2"
                >
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="font-semibold text-slate-100 truncate">{{ folderLabel(rule.folderPath) }}</span>
                    <span
                      class="px-1.5 py-0.5 rounded text-[9.5px] font-semibold border shrink-0"
                      :class="
                        isTrashOrJunkFolder(rule.folderPath)
                          ? 'bg-rose-500/15 border-rose-500/35 text-rose-200'
                          : 'bg-sky-500/15 border-sky-400/30 text-sky-200'
                      "
                    >
                      {{ isTrashOrJunkFolder(rule.folderPath) ? L('Permanent', 'Permanent') : L('→ Papirkurv', '→ Trash') }}
                    </span>
                  </div>

                  <div class="flex items-center gap-2 shrink-0">
                    <select
                      v-model.number="rule.olderThanDays"
                      class="px-2 py-1 rounded bg-slate-900 border border-white/15 text-[11px] text-slate-100"
                    >
                      <option v-for="opt in mailAgeOptions" :key="opt.days" :value="opt.days">
                        {{ opt.label }}
                      </option>
                    </select>
                    <button
                      type="button"
                      class="px-2 py-0.5 rounded-full text-[10px] font-bold border transition"
                      :class="
                        rule.enabled
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      "
                      @click="rule.enabled = !rule.enabled"
                    >
                      {{ rule.enabled ? L('Til', 'On') : L('Fra', 'Off') }}
                    </button>
                    <button
                      type="button"
                      class="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 transition"
                      :title="L('Fjern regel', 'Remove rule')"
                      @click="removeMailRule(rule.folderPath)"
                    >
                      <Trash2 class="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <!-- Tilføj ny regel -->
              <div
                v-if="availableMailFoldersForRule.length > 0"
                class="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10"
              >
                <select
                  v-model="newRuleFolderPath"
                  class="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg bg-slate-950/90 border border-white/15 text-xs text-slate-100"
                >
                  <option v-for="f in availableMailFoldersForRule" :key="f.path" :value="f.path">
                    {{ folderLabel(f.path) }}
                  </option>
                </select>
                <select
                  v-model.number="newRuleDays"
                  class="px-2.5 py-1.5 rounded-lg bg-slate-950/90 border border-white/15 text-xs text-slate-100"
                >
                  <option v-for="opt in mailAgeOptions" :key="opt.days" :value="opt.days">
                    {{ opt.label }}
                  </option>
                </select>
                <button
                  type="button"
                  class="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1 transition"
                  @click="addMailRule"
                >
                  <Plus class="w-3.5 h-3.5" />
                  <span>{{ L('Tilføj', 'Add') }}</span>
                </button>
              </div>
            </section>
          </template>

          <!-- KALENDER TAB -->
          <template v-else>
            <!-- Manuel Kalender-oprydning -->
            <section class="p-3.5 rounded-xl bg-black/25 border border-white/10 space-y-3">
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-xs font-bold text-white">
                  {{ L('1. Manuel kalender-oprydning nu', '1. Manual calendar cleanup now') }}
                </h3>
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10px] font-semibold">
                  <ShieldCheck class="w-3 h-3" />
                  <span>{{ L('Skåner aktive gentagelser', 'Protects active series') }}</span>
                </span>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label class="space-y-1">
                  <span class="text-[10.5px] font-medium text-slate-400">{{ L('Kalender', 'Calendar') }}</span>
                  <select
                    v-model="calManualTargetId"
                    class="w-full px-2.5 py-2 rounded-lg bg-slate-950/90 border border-white/15 text-slate-100 text-xs"
                  >
                    <option value="ALL">{{ L('Alle mine egne', 'All my own') }}</option>
                    <option v-for="c in ownWritableCalendars" :key="c.id" :value="c.id">
                      {{ c.name }}
                    </option>
                  </select>
                </label>

                <label class="space-y-1">
                  <span class="text-[10.5px] font-medium text-slate-400">{{ L('Ældre end dato', 'Older than date') }}</span>
                  <input
                    v-model="calManualCutoffDate"
                    type="date"
                    class="w-full px-2.5 py-2 rounded-lg bg-slate-950/90 border border-white/15 text-slate-100 text-xs"
                  />
                </label>

                <label class="space-y-1">
                  <span class="text-[10.5px] font-medium text-slate-400">{{ L('Filter (valgfrit)', 'Filter (optional)') }}</span>
                  <input
                    v-model="calManualTitleFilter"
                    type="text"
                    :placeholder="L('Titel...', 'Title...')"
                    class="w-full px-2.5 py-2 rounded-lg bg-slate-950/90 border border-white/15 text-slate-100 text-xs"
                  />
                </label>
              </div>

              <div class="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  class="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[10.5px] text-slate-200"
                  @click="setCalPreset('3M')"
                >3 mdr.</button>
                <button
                  type="button"
                  class="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[10.5px] text-slate-200"
                  @click="setCalPreset('6M')"
                >6 mdr.</button>
                <button
                  type="button"
                  class="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[10.5px] text-slate-200"
                  @click="setCalPreset('1Y')"
                >{{ L('1 år', '1 year') }}</button>
                <button
                  type="button"
                  class="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[10.5px] text-slate-200"
                  @click="setCalPreset('2Y')"
                >{{ L('2 år', '2 years') }}</button>
                <button
                  type="button"
                  class="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[10.5px] text-slate-200"
                  @click="setCalPreset('YEAR_START')"
                >{{ L('Årets start', 'Start of year') }}</button>

                <label class="ml-auto inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                  <input v-model="calManualMoveToTrash" type="checkbox" class="rounded accent-sky-500" />
                  <span>{{ L('Flyt til 30-dages papirkurv', 'Move to 30-day trash') }}</span>
                </label>
              </div>

              <div class="rounded-xl border border-white/10 bg-slate-950/70 overflow-hidden">
                <div class="px-3 py-2 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <span class="text-[11px] text-slate-200">
                    <strong>{{ selectedCalEventIds.length }}</strong>
                    {{ L('begivenheder valgt til oprydning', 'events selected for cleanup') }}
                  </span>
                  <button
                    v-if="selectedCalEventIds.length > 0"
                    type="button"
                    :disabled="isDeletingCalEvents"
                    class="px-3 py-1 rounded-lg text-[11px] font-semibold text-white transition disabled:opacity-50"
                    :class="calManualMoveToTrash ? 'bg-amber-600 hover:bg-amber-500' : 'bg-rose-600 hover:bg-rose-500'"
                    @click="handleExecuteCalendarCleanup"
                  >
                    {{
                      isDeletingCalEvents
                        ? L('Sletter...', 'Deleting...')
                        : L(`Slet ${selectedCalEventIds.length} begivenheder`, `Delete ${selectedCalEventIds.length} events`)
                    }}
                  </button>
                </div>

                <div v-if="matchingCalEvents.length > 0" class="max-h-44 overflow-y-auto divide-y divide-white/5">
                  <button
                    v-for="ev in matchingCalEvents.slice(0, 100)"
                    :key="ev.id"
                    type="button"
                    class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/5 transition"
                    @click="toggleExcludeCalEvent(ev.id)"
                  >
                    <div class="flex items-center gap-2 min-w-0">
                      <Square v-if="excludedEventIds.has(ev.id)" class="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <CheckSquare v-else class="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      <span class="text-[11px] font-medium text-slate-100 truncate">{{ ev.title }}</span>
                    </div>
                    <span class="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                      {{ ev.start.slice(0, 10) }}
                    </span>
                  </button>
                </div>
                <div v-else class="p-4 text-center text-[11px] text-slate-400">
                  {{ L('Ingen gamle afsluttede aftaler fundet.', 'No old expired events found.') }}
                </div>
              </div>
            </section>

            <!-- Automatisk Kalender-oprydning -->
            <section class="p-3.5 rounded-xl bg-black/25 border border-white/10 space-y-3">
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-xs font-bold text-white flex items-center gap-1.5">
                  <Clock class="w-3.5 h-3.5 text-sky-400" />
                  <span>{{ L('2. Automatisk kalender-oprydning (1 gang i døgnet)', '2. Automatic calendar cleanup (daily)') }}</span>
                </h3>
                <button
                  type="button"
                  class="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border transition"
                  :class="
                    calendarConfig.enabled
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  "
                  @click="calendarConfig.enabled = !calendarConfig.enabled"
                >
                  {{ calendarConfig.enabled ? L('Til', 'On') : L('Fra', 'Off') }}
                </button>
              </div>

              <div class="flex flex-wrap items-center gap-3">
                <label class="flex items-center gap-2 text-[11px] text-slate-200">
                  <span>{{ L('Slet aftaler ældre end:', 'Delete events older than:') }}</span>
                  <select
                    v-model.number="calendarConfig.olderThanDays"
                    class="px-2.5 py-1 rounded-lg bg-slate-950/90 border border-white/15 text-xs text-slate-100"
                  >
                    <option v-for="opt in calAgeOptions" :key="opt.days" :value="opt.days">
                      {{ opt.label }}
                    </option>
                  </select>
                </label>
              </div>

              <div v-if="ownWritableCalendars.length > 0" class="space-y-1.5">
                <div class="text-[10.5px] text-slate-400">
                  {{
                    calendarConfig.calendarIds.length === 0
                      ? L('Gælder alle dine egne redigérbare kalendere (markér herunder for at begrænse):', 'Applies to all your own writable calendars (select below to restrict):')
                      : L('Gælder kun valgte kalendere:', 'Applies only to selected calendars:')
                  }}
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="c in ownWritableCalendars"
                    :key="c.id"
                    type="button"
                    class="px-2.5 py-1 rounded-full text-[11px] border flex items-center gap-1.5 transition"
                    :class="
                      calendarConfig.calendarIds.includes(c.id)
                        ? 'bg-sky-500/20 border-sky-400/45 text-sky-200'
                        : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
                    "
                    @click="toggleCalendarInAutoScope(c.id)"
                  >
                    <span class="w-2 h-2 rounded-full" :style="{ backgroundColor: c.color }"></span>
                    <span>{{ c.name }}</span>
                  </button>
                </div>
              </div>

              <div class="text-[10.5px] text-slate-400">
                {{ L('Berører aldrig delte kalendere, abonnementer, fødselsdage eller aktive tilbagevendende serier.', 'Never touches shared calendars, subscriptions, birthdays, or active recurring series.') }}
              </div>
            </section>
          </template>
        </div>

        <!-- Footer -->
        <div class="px-4 sm:px-5 py-3 border-t border-white/10 bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div class="text-[10.5px] text-slate-400 space-y-0.5 min-w-0">
            <div v-if="lastRun">
              {{ L('Seneste kørsel:', 'Last run:') }} {{ formatDateTimeShort(lastRun.ranAt) }}
              ({{ lastRun.mailMovedToTrash }} {{ L('til papirkurv', 'to trash') }},
              {{ lastRun.mailPermanentlyDeleted }} {{ L('perm.', 'perm.') }},
              {{ lastRun.calendarDeleted }} {{ L('kal.', 'cal.') }})
            </div>
            <div v-if="nextScheduledRunAt">
              {{ L('Næste auto-kørsel:', 'Next auto-run:') }} {{ formatDateTimeShort(nextScheduledRunAt) }}
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              :disabled="isRunningAutoNow || isSavingConfig"
              class="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 transition"
              @click="handleRunAutoNow"
            >
              <Play class="w-3.5 h-3.5 text-emerald-400" />
              <span>{{ isRunningAutoNow ? L('Kører...', 'Running...') : L('Kør auto-oprydning nu', 'Run auto-cleanup now') }}</span>
            </button>
            <button
              type="button"
              :disabled="isSavingConfig"
              class="px-3.5 py-1.5 rounded-xl dav-theme-btn text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 transition"
              @click="handleSaveRules"
            >
              <Save class="w-3.5 h-3.5" />
              <span>{{ isSavingConfig ? L('Gemmer...', 'Saving...') : L('Gem regler', 'Save rules') }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
