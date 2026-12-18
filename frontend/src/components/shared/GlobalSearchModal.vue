<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue';
import {
  Search,
  X,
  Mail,
  Calendar,
  Users,
  Paperclip,
  Loader2,
  CornerDownLeft,
  Cake,
  MapPin,
  Clock,
  HardDrive,
  ExternalLink
} from 'lucide-vue-next';
import { useSuiteStore, type GlobalSearchScope } from '../../stores/suiteStore';
import { useMailStore } from '../../stores/mailStore';
import { useCalendarStore } from '../../stores/calendarStore';
import { useContactsStore } from '../../stores/contactsStore';
import { useI18n } from '../../i18n';
import { db } from '../../db/database';
import { fetchFolderMessagesApi } from '../../services/mailApi';
import type { MailHeader } from '../../types/mail';
import type { CalendarEvent } from '../../types/calendar';
import type { Contact } from '../../types/contacts';

type SearchScope = GlobalSearchScope;

type FlatGlobalResult =
  | { kind: 'mail'; id: string; item: MailHeader }
  | { kind: 'calendar'; id: string; item: CalendarEvent }
  | { kind: 'contact'; id: string; item: Contact };

const suiteStore = useSuiteStore();
const mailStore = useMailStore();
const calendarStore = useCalendarStore();
const contactsStore = useContactsStore();
const { L, dateLocale } = useI18n();

const inputRef = ref<HTMLInputElement | null>(null);
const resultsContainerRef = ref<HTMLElement | null>(null);
const query = ref('');
const scope = ref<SearchScope>('ALL');
const sortOrder = ref<'newest' | 'largest'>('newest');
const minSizeBytes = ref<number>(0);
const activeIndex = ref(0);

const sizeFilterOptions = computed(() => [
  { value: 0, label: L('Alle størrelser', 'Any size') },
  { value: 500 * 1024, label: '> 500 KB' },
  { value: 1024 * 1024, label: '> 1 MB' },
  { value: 5 * 1024 * 1024, label: '> 5 MB' },
  { value: 10 * 1024 * 1024, label: '> 10 MB' }
]);

const localCachedMails = ref<MailHeader[]>([]);
const serverMailHits = ref<MailHeader[]>([]);
const isSearchingServerMail = ref(false);

let serverDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let serverSearchSeq = 0;

watch(
  () => suiteStore.isGlobalSearchOpen,
  async (isOpen) => {
    if (!isOpen) {
      if (serverDebounceTimer) {
        clearTimeout(serverDebounceTimer);
        serverDebounceTimer = null;
      }
      serverSearchSeq += 1;
      isSearchingServerMail.value = false;
      return;
    }

    query.value = '';
    scope.value = suiteStore.globalSearchInitialScope || 'ALL';
    sortOrder.value = 'newest';
    minSizeBytes.value = 0;
    activeIndex.value = 0;
    serverMailHits.value = [];
    isSearchingServerMail.value = false;

    if (suiteStore.isAnyModuleEnabled('mail')) {
      try {
        localCachedMails.value = await db.mailHeaders.toArray();
      } catch {
        localCachedMails.value = [];
      }
    }

    await nextTick();
    inputRef.value?.focus();

    if (scope.value === 'attachments' && suiteStore.isAnyModuleEnabled('mail') && suiteStore.isOnline) {
      triggerServerMailSearch('', 'attachments', 0);
    }
  }
);

function parseSizeTokenToBytesLocal(raw: string): number | null {
  const m = String(raw || '')
    .trim()
    .match(/^(\d+(?:[.,]\d+)?)\s*(b|kb|k|mb|m|gb|g)?$/i);
  if (!m) return null;
  const num = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return null;
  const unit = (m[2] || 'b').toLowerCase();
  const mult =
    unit === 'gb' || unit === 'g'
      ? 1024 * 1024 * 1024
      : unit === 'mb' || unit === 'm'
        ? 1024 * 1024
        : unit === 'kb' || unit === 'k'
          ? 1024
          : 1;
  return Math.round(num * mult);
}

function parseClientSizeOperators(rawQuery: string): {
  textQuery: string;
  minBytes: number;
  maxBytes: number;
} {
  let minBytes = 0;
  let maxBytes = 0;
  let remaining = String(rawQuery || '').trim();

  remaining = remaining.replace(
    /(?:^|\s)(?:size|størrelse|stoerrelse):([<>]=?)?(\d+(?:[.,]\d+)?(?:gb|g|mb|m|kb|k|b)?)(?=\s|$)/gi,
    (_m, op, token) => {
      const bytes = parseSizeTokenToBytesLocal(token);
      if (bytes !== null) {
        if (op && String(op).startsWith('<')) {
          maxBytes = maxBytes > 0 ? Math.min(maxBytes, bytes) : bytes;
        } else {
          minBytes = Math.max(minBytes, bytes);
        }
      }
      return ' ';
    }
  );
  remaining = remaining.replace(
    /(?:^|\s)(?:larger|over|min):(\d+(?:[.,]\d+)?(?:gb|g|mb|m|kb|k|b)?)(?=\s|$)/gi,
    (_m, token) => {
      const bytes = parseSizeTokenToBytesLocal(token);
      if (bytes !== null) minBytes = Math.max(minBytes, bytes);
      return ' ';
    }
  );
  remaining = remaining.replace(
    /(?:^|\s)(?:smaller|under|max):(\d+(?:[.,]\d+)?(?:gb|g|mb|m|kb|k|b)?)(?=\s|$)/gi,
    (_m, token) => {
      const bytes = parseSizeTokenToBytesLocal(token);
      if (bytes !== null) maxBytes = maxBytes > 0 ? Math.min(maxBytes, bytes) : bytes;
      return ' ';
    }
  );
  remaining = remaining.replace(
    /(?:^|\s)>(\d+(?:[.,]\d+)?(?:gb|g|mb|m|kb|k|b))(?=\s|$)/gi,
    (_m, token) => {
      const bytes = parseSizeTokenToBytesLocal(token);
      if (bytes !== null) minBytes = Math.max(minBytes, bytes);
      return ' ';
    }
  );
  remaining = remaining.replace(
    /(?:^|\s)<(\d+(?:[.,]\d+)?(?:gb|g|mb|m|kb|k|b))(?=\s|$)/gi,
    (_m, token) => {
      const bytes = parseSizeTokenToBytesLocal(token);
      if (bytes !== null) maxBytes = maxBytes > 0 ? Math.min(maxBytes, bytes) : bytes;
      return ' ';
    }
  );

  return { textQuery: remaining.replace(/\s+/g, ' ').trim(), minBytes, maxBytes };
}

function triggerServerMailSearch(rawQ: string, curScope: SearchScope, curMinSize: number) {
  if (serverDebounceTimer) {
    clearTimeout(serverDebounceTimer);
    serverDebounceTimer = null;
  }

  const q = rawQ.trim();
  const parsed = parseClientSizeOperators(q);
  const effectiveMinSize = Math.max(curMinSize, parsed.minBytes);
  const hasSizeFilter = effectiveMinSize > 0 || parsed.maxBytes > 0;
  const isAttachmentMode = curScope === 'attachments';
  const includeMail =
    suiteStore.isAnyModuleEnabled('mail') &&
    (curScope === 'ALL' || curScope === 'mail' || isAttachmentMode);

  if (!includeMail || !suiteStore.isOnline || (!isAttachmentMode && !hasSizeFilter && q.length < 2)) {
    serverMailHits.value = [];
    isSearchingServerMail.value = false;
    return;
  }

  const seq = ++serverSearchSeq;
  isSearchingServerMail.value = true;
  const delayMs = (isAttachmentMode || hasSizeFilter) && !parsed.textQuery ? 80 : 350;
  serverDebounceTimer = setTimeout(async () => {
    try {
      const res = await fetchFolderMessagesApi({
        folder: mailStore.activeFolderPath || 'INBOX',
        searchQuery: q,
        searchAllFolders: true,
        onlyWithAttachments: isAttachmentMode,
        minSizeBytes: curMinSize > 0 ? curMinSize : undefined,
        limit: 150
      });
      if (seq === serverSearchSeq && suiteStore.isGlobalSearchOpen) {
        serverMailHits.value = res.messages || [];
      }
    } catch {
      if (seq === serverSearchSeq) {
        serverMailHits.value = [];
      }
    } finally {
      if (seq === serverSearchSeq) {
        isSearchingServerMail.value = false;
      }
    }
  }, delayMs);
}

watch(minSizeBytes, (val) => {
  if (val > 0) {
    sortOrder.value = 'largest';
  }
});

watch([query, scope, minSizeBytes], ([rawQ, curScope, curMinSize]) => {
  activeIndex.value = 0;
  triggerServerMailSearch(rawQ, curScope, curMinSize);
});

const trimmedQuery = computed(() => query.value.trim());
const lowerQuery = computed(() => trimmedQuery.value.toLowerCase());
const parsedMailQuery = computed(() => parseClientSizeOperators(trimmedQuery.value));
const effectiveMinMailBytes = computed(() =>
  Math.max(minSizeBytes.value, parsedMailQuery.value.minBytes)
);
const hasActiveQuery = computed(
  () =>
    trimmedQuery.value.length > 0 ||
    scope.value === 'attachments' ||
    minSizeBytes.value > 0
);

const mailResults = computed<MailHeader[]>(() => {
  if (!suiteStore.isAnyModuleEnabled('mail')) return [];
  const isAttachmentMode = scope.value === 'attachments';
  if (scope.value !== 'ALL' && scope.value !== 'mail' && !isAttachmentMode) return [];

  const textQ = parsedMailQuery.value.textQuery.toLowerCase();
  const minB = effectiveMinMailBytes.value;
  const maxB = parsedMailQuery.value.maxBytes;
  if (!textQ && !isAttachmentMode && minB <= 0 && maxB <= 0) return [];

  const byId = new Map<string, MailHeader>();
  for (const m of mailStore.messages) byId.set(m.id, m);
  for (const m of localCachedMails.value) {
    if (!byId.has(m.id)) byId.set(m.id, m);
  }

  const getComparableSize = (m: MailHeader) =>
    isAttachmentMode ? m.attachmentsSize || m.size || 0 : m.size || 0;

  const matchedLocal = Array.from(byId.values()).filter((m) => {
    if (isAttachmentMode && !m.hasAttachments) return false;
    const cmpSize = getComparableSize(m);
    if (minB > 0 && cmpSize < minB) return false;
    if (maxB > 0 && cmpSize > maxB) return false;
    if (!textQ) return true;
    if (m.subject?.toLowerCase().includes(textQ)) return true;
    if (m.from?.some((a) => a.name?.toLowerCase().includes(textQ) || a.address?.toLowerCase().includes(textQ))) {
      return true;
    }
    if (m.to?.some((a) => a.name?.toLowerCase().includes(textQ) || a.address?.toLowerCase().includes(textQ))) {
      return true;
    }
    if (m.attachmentNames?.some((n) => n.toLowerCase().includes(textQ))) {
      return true;
    }
    if (m.attachmentsMeta?.some((a) => a.name.toLowerCase().includes(textQ))) {
      return true;
    }
    return false;
  });

  const combined = new Map<string, MailHeader>();
  for (const m of matchedLocal) combined.set(m.id, m);
  for (const m of serverMailHits.value) {
    if (isAttachmentMode && !m.hasAttachments) continue;
    const cmpSize = getComparableSize(m);
    if (minB > 0 && cmpSize < minB) continue;
    if (maxB > 0 && cmpSize > maxB) continue;
    combined.set(m.id, m);
  }

  const list = Array.from(combined.values());
  if ((isAttachmentMode || scope.value === 'mail' || minB > 0) && sortOrder.value === 'largest') {
    list.sort((a, b) => (b.attachmentsSize || b.size || 0) - (a.attachmentsSize || a.size || 0));
  } else {
    list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }

  const maxItems = isAttachmentMode || scope.value === 'mail' || minB > 0 ? 50 : 10;
  return list.slice(0, maxItems);
});

const mailResultsTotalBytes = computed(() => {
  const isAttachmentMode = scope.value === 'attachments';
  return mailResults.value.reduce(
    (sum, m) => sum + (isAttachmentMode ? m.attachmentsSize || m.size || 0 : m.size || 0),
    0
  );
});

const calendarResults = computed<CalendarEvent[]>(() => {
  if (!suiteStore.isAnyModuleEnabled('calendar')) return [];
  if (scope.value !== 'ALL' && scope.value !== 'calendar') return [];
  const q = lowerQuery.value;
  if (!q) return [];

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayMs = todayStart.getTime();
  const maxItems = scope.value === 'calendar' ? 20 : 8;

  return [...calendarStore.events, ...calendarStore.birthdayEvents]
    .filter((ev) => {
      const cal = calendarStore.getCalendarById(ev.calendarId);
      const attendeeStr = (ev.attendees || [])
        .map((a) => `${a.name || ''} ${a.email}`)
        .join(' ');
      const haystack = `${ev.title} ${ev.location || ''} ${ev.description || ''} ${cal?.name || ''} ${attendeeStr}`.toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => {
      const aTime = new Date(a.start).getTime();
      const bTime = new Date(b.start).getTime();
      const aUp = aTime >= todayMs;
      const bUp = bTime >= todayMs;
      if (aUp && !bUp) return -1;
      if (!aUp && bUp) return 1;
      return aUp ? aTime - bTime : bTime - aTime;
    })
    .slice(0, maxItems);
});

const contactResults = computed<Contact[]>(() => {
  if (!suiteStore.isAnyModuleEnabled('contacts')) return [];
  if (scope.value !== 'ALL' && scope.value !== 'contacts') return [];
  const q = lowerQuery.value;
  if (!q) return [];

  const maxItems = scope.value === 'contacts' ? 20 : 8;
  return contactsStore.contacts
    .filter((c) => {
      const haystack = [
        c.fullName,
        c.firstName,
        c.lastName,
        c.nickname || '',
        c.organization || '',
        c.title || '',
        c.notes || '',
        ...(c.emails || []).map((e) => e.value),
        ...(c.phones || []).map((p) => p.value),
        ...(c.categories || [])
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName, dateLocale.value))
    .slice(0, maxItems);
});

const flatResults = computed<FlatGlobalResult[]>(() => {
  const list: FlatGlobalResult[] = [];
  for (const m of mailResults.value) list.push({ kind: 'mail', id: `mail:${m.id}`, item: m });
  for (const ev of calendarResults.value) list.push({ kind: 'calendar', id: `cal:${ev.id}`, item: ev });
  for (const c of contactResults.value) list.push({ kind: 'contact', id: `cnt:${c.id}`, item: c });
  return list;
});

function flatIndexFor(kind: FlatGlobalResult['kind'], itemId: string): number {
  const key = `${kind === 'mail' ? 'mail' : kind === 'calendar' ? 'cal' : 'cnt'}:${itemId}`;
  return flatResults.value.findIndex((r) => r.id === key);
}

function selectResult(entry: FlatGlobalResult) {
  suiteStore.closeGlobalSearch();
  if (entry.kind === 'mail') {
    const msg = entry.item;
    suiteStore.setActiveModule('mail');
    void mailStore.openMessageByRef(msg.folder, msg.uid, msg.messageId);
    return;
  }
  if (entry.kind === 'calendar') {
    const ev = entry.item;
    calendarStore.selectedEventIds = [ev.id];
    calendarStore.selectedDateStr = ev.start.slice(0, 10);
    suiteStore.jumpToCalendarDate(ev.start);
    calendarStore.openEditEventModal(ev);
    return;
  }
  const c = entry.item;
  contactsStore.selectedAddressBookId = 'ALL';
  contactsStore.selectedCategory = 'ALL';
  contactsStore.searchQuery = '';
  contactsStore.selectContact(c);
  suiteStore.openContactDetailFromGlobal(c.id);
}

function handleKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault();
    suiteStore.closeGlobalSearch();
    return;
  }
  const len = flatResults.value.length;
  if (len === 0) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    activeIndex.value = (activeIndex.value + 1) % len;
    void scrollActiveIntoView();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    activeIndex.value = (activeIndex.value - 1 + len) % len;
    void scrollActiveIntoView();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const chosen = flatResults.value[activeIndex.value] || flatResults.value[0];
    if (chosen) selectResult(chosen);
  }
}

async function scrollActiveIntoView() {
  await nextTick();
  const el = resultsContainerRef.value?.querySelector<HTMLElement>(
    `[data-global-result-idx="${activeIndex.value}"]`
  );
  el?.scrollIntoView({ block: 'nearest' });
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 10 ? 1 : 2)} MB`;
}

function mailAttachmentBadges(m: MailHeader): Array<{ name: string; sizeText: string }> {
  if (m.attachmentsMeta && m.attachmentsMeta.length > 0) {
    return m.attachmentsMeta.map((a) => ({
      name: a.name,
      sizeText: a.size > 0 ? formatBytes(a.size) : ''
    }));
  }
  return (m.attachmentNames || []).map((name) => ({ name, sizeText: '' }));
}

function openMailResultsInList() {
  if (mailResults.value.length === 0) return;
  const q = trimmedQuery.value;
  const onlyAtt = scope.value === 'attachments';
  const results = mailResults.value;
  suiteStore.closeGlobalSearch();
  suiteStore.setActiveModule('mail');
  mailStore.openSearchResultsInList(q, onlyAtt, results);
}

function formatMailDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const now = new Date();
  if (
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate()
  ) {
    return dt.toLocaleTimeString(dateLocale.value, { hour: '2-digit', minute: '2-digit' });
  }
  return dt.toLocaleDateString(dateLocale.value, { day: '2-digit', month: 'short' });
}

function formatEventTime(ev: CalendarEvent): string {
  const dt = new Date(ev.start);
  if (Number.isNaN(dt.getTime())) return '';
  if (ev.allDay) {
    return dt.toLocaleDateString(dateLocale.value, {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }
  return dt.toLocaleString(dateLocale.value, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="suiteStore.isGlobalSearchOpen"
      class="fixed inset-0 z-[60] bg-slate-950/75 backdrop-blur-sm flex items-start justify-center p-3 sm:pt-16"
      @click.self="suiteStore.closeGlobalSearch()"
    >
      <div
        class="w-full max-w-2xl bg-slate-900/95 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        @keydown="handleKeyDown"
      >
        <!-- Søgefelt -->
        <div class="p-3.5 border-b border-slate-800 space-y-2.5 bg-slate-950/60">
          <div class="relative flex items-center gap-2">
            <Search class="w-4 h-4 text-blue-400 shrink-0 ml-1" />
            <input
              ref="inputRef"
              v-model="query"
              type="text"
              :placeholder="L('Søg i Mail, Kalender, Kontakter & vedhæftninger (fx pdf, faktura)...', 'Search Mail, Calendar, Contacts & attachments (e.g. pdf, invoice)...')"
              class="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none py-1"
            />
            <Loader2
              v-if="isSearchingServerMail"
              class="w-4 h-4 text-blue-400 animate-spin shrink-0"
              :title="L('Søger i alle IMAP-mapper...', 'Searching all IMAP folders...')"
            />
            <button
              v-if="query"
              type="button"
              class="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200"
              @click="query = ''; inputRef?.focus()"
            >
              <X class="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              class="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[10px] text-slate-400 hover:text-slate-200"
              @click="suiteStore.closeGlobalSearch()"
            >
              Esc
            </button>
          </div>

          <!-- Scope filter pills -->
          <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div class="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                class="px-2.5 py-1 rounded-lg border font-medium transition"
                :class="scope === 'ALL' ? 'dav-theme-btn border-transparent font-semibold' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'"
                @click="scope = 'ALL'"
              >
                {{ L('Alle', 'All') }}
              </button>
              <button
                v-if="suiteStore.isAnyModuleEnabled('mail')"
                type="button"
                class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-medium transition"
                :class="scope === 'mail' ? 'dav-theme-btn border-transparent font-semibold' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'"
                @click="scope = 'mail'"
              >
                <Mail class="w-3 h-3 text-blue-400" />
                <span>Mail</span>
                <span v-if="trimmedQuery" class="opacity-75">({{ mailResults.length }})</span>
              </button>
              <button
                v-if="suiteStore.isAnyModuleEnabled('mail')"
                type="button"
                class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-medium transition"
                :class="scope === 'attachments' ? 'dav-theme-btn border-transparent font-semibold' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'"
                @click="scope = 'attachments'"
              >
                <Paperclip class="w-3 h-3 text-amber-400" />
                <span>{{ L('Vedhæftninger', 'Attachments') }}</span>
                <span v-if="hasActiveQuery && scope === 'attachments'" class="opacity-75">({{ mailResults.length }})</span>
              </button>
              <button
                v-if="suiteStore.isAnyModuleEnabled('calendar')"
                type="button"
                class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-medium transition"
                :class="scope === 'calendar' ? 'dav-theme-btn border-transparent font-semibold' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'"
                @click="scope = 'calendar'"
              >
                <Calendar class="w-3 h-3 text-sky-400" />
                <span>{{ L('Kalender', 'Calendar') }}</span>
                <span v-if="trimmedQuery" class="opacity-75">({{ calendarResults.length }})</span>
              </button>
              <button
                v-if="suiteStore.isAnyModuleEnabled('contacts')"
                type="button"
                class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-medium transition"
                :class="scope === 'contacts' ? 'dav-theme-btn border-transparent font-semibold' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'"
                @click="scope = 'contacts'"
              >
                <Users class="w-3 h-3 text-emerald-400" />
                <span>{{ L('Kontakter', 'Contacts') }}</span>
                <span v-if="trimmedQuery" class="opacity-75">({{ contactResults.length }})</span>
              </button>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <select
                v-if="suiteStore.isAnyModuleEnabled('mail') && (scope === 'ALL' || scope === 'mail' || scope === 'attachments')"
                v-model.number="minSizeBytes"
                class="px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-800 text-[10.5px] text-slate-200 focus:outline-none focus:border-blue-500"
                :title="L('Filtrér mails og vedhæftninger efter minimumsstørrelse (du kan også skrive f.eks. >5mb)', 'Filter emails and attachments by minimum size (or type e.g. >5mb)')"
              >
                <option v-for="opt in sizeFilterOptions" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
              <div
                v-if="scope === 'attachments' || scope === 'mail' || minSizeBytes > 0"
                class="inline-flex items-center p-0.5 rounded-lg bg-slate-900 border border-slate-800 text-[10.5px]"
              >
                <button
                  type="button"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition"
                  :class="sortOrder === 'newest' ? 'bg-slate-800 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'"
                  @click="sortOrder = 'newest'"
                >
                  <Clock class="w-2.5 h-2.5" />
                  <span>{{ L('Nyeste', 'Newest') }}</span>
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition"
                  :class="sortOrder === 'largest' ? 'bg-slate-800 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'"
                  @click="sortOrder = 'largest'"
                >
                  <HardDrive class="w-2.5 h-2.5 text-amber-400" />
                  <span>{{ L('Største', 'Largest') }}</span>
                </button>
              </div>
              <span class="hidden sm:inline-flex items-center gap-1 text-[10px] text-slate-500">
                <kbd class="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">↑↓</kbd>
                {{ L('navigér', 'navigate') }} •
                <kbd class="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">Enter</kbd>
                {{ L('åbn', 'open') }}
              </span>
            </div>
          </div>
        </div>

        <!-- Resultater -->
        <div ref="resultsContainerRef" class="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
          <div
            v-if="!hasActiveQuery"
            class="py-10 text-center text-slate-400 space-y-2"
          >
            <Search class="w-8 h-8 text-slate-600 mx-auto" />
            <div class="font-semibold text-slate-200">
              {{ L('Global hurtigsøgning (Alt+K)', 'Global quick search (Alt+K)') }}
            </div>
            <p class="text-[11px] text-slate-500 max-w-md mx-auto">
              {{ L('Søg samtidigt i alle e-mails, vedhæftede filer, kalenderaftaler og kontakter — eller klik på Vedhæftninger for at se alle filer og deres størrelse.', 'Search simultaneously across emails, attachments, calendar events, and contacts — or click Attachments to browse all files and sizes.') }}
            </p>
          </div>

          <div
            v-else-if="flatResults.length === 0 && isSearchingServerMail"
            class="py-10 text-center text-slate-400 space-y-2"
          >
            <Loader2 class="w-6 h-6 text-blue-400 animate-spin mx-auto" />
            <div class="font-medium text-slate-300">
              {{ L('Søger i alle mapper på IMAP-serveren...', 'Searching all folders on the IMAP server...') }}
            </div>
          </div>

          <div
            v-else-if="flatResults.length === 0 && !isSearchingServerMail"
            class="py-10 text-center text-slate-400 space-y-1.5"
          >
            <div class="font-semibold text-slate-200">
              {{
                trimmedQuery
                  ? L(`Ingen resultater for "${trimmedQuery}"`, `No results for "${trimmedQuery}"`)
                  : L('Ingen e-mails med vedhæftede filer fundet', 'No emails with attachments found')
              }}
            </div>
            <p class="text-[11px] text-slate-500">
              {{ L('Prøv et andet søgeord, et filnavn eller en e-mailadresse.', 'Try a different keyword, filename, or email address.') }}
            </p>
          </div>

          <template v-else>
            <!-- Mail / Vedhæftninger resultater -->
            <div v-if="mailResults.length > 0" class="space-y-1">
              <div class="px-2 flex items-center justify-between gap-2">
                <div class="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Paperclip v-if="scope === 'attachments'" class="w-3.5 h-3.5 text-amber-400" />
                  <Mail v-else class="w-3.5 h-3.5 text-blue-400" />
                  <span>
                    {{ scope === 'attachments' ? L('Vedhæftninger', 'Attachments') : 'Mail' }} ({{ mailResults.length }}<template v-if="mailResultsTotalBytes > 0"> · {{ formatBytes(mailResultsTotalBytes) }}</template>)
                  </span>
                </div>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10.5px] font-medium text-blue-300 transition"
                  :title="L('Vis resultaterne i maillisten til f.eks. massevalg', 'Open results in the mail list for bulk actions')"
                  @click="openMailResultsInList"
                >
                  <ExternalLink class="w-2.5 h-2.5" />
                  <span>{{ L('Åbn i maillisten', 'Open in mail list') }}</span>
                </button>
              </div>
              <button
                v-for="m in mailResults"
                :key="m.id"
                type="button"
                :data-global-result-idx="flatIndexFor('mail', m.id)"
                class="w-full px-3 py-2 rounded-xl flex items-start justify-between gap-3 text-left transition"
                :class="
                  flatIndexFor('mail', m.id) === activeIndex
                    ? 'bg-blue-600/25 border border-blue-400/50 text-white'
                    : 'hover:bg-slate-800/80 border border-transparent text-slate-200'
                "
                @mouseenter="activeIndex = flatIndexFor('mail', m.id)"
                @click="selectResult({ kind: 'mail', id: `mail:${m.id}`, item: m })"
              >
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex items-center gap-1.5">
                    <span class="font-semibold truncate">{{ m.subject }}</span>
                    <Paperclip v-if="m.hasAttachments" class="w-3 h-3 text-blue-400 shrink-0" />
                  </div>
                  <div class="text-[11px] text-slate-400 truncate">
                    {{ m.from[0]?.name || m.from[0]?.address || L('Ukendt', 'Unknown') }} • {{ mailStore.getFolderDisplayName(m.folder) }}
                  </div>
                  <div v-if="mailAttachmentBadges(m).length > 0" class="flex flex-wrap items-center gap-1 pt-0.5">
                    <span
                      v-for="(att, idx) in mailAttachmentBadges(m).slice(0, 3)"
                      :key="`${m.id}-att-${idx}`"
                      class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-700/90 text-[10px] text-slate-300 max-w-[240px]"
                    >
                      <Paperclip class="w-2.5 h-2.5 text-amber-400 shrink-0" />
                      <span class="truncate">{{ att.name }}</span>
                      <span v-if="att.sizeText" class="text-slate-400 shrink-0">· {{ att.sizeText }}</span>
                    </span>
                    <span
                      v-if="mailAttachmentBadges(m).length > 3"
                      class="text-[10px] text-slate-400 px-1"
                    >
                      +{{ mailAttachmentBadges(m).length - 3 }}
                    </span>
                  </div>
                </div>
                <div class="flex items-center gap-2 shrink-0 pt-0.5">
                  <span
                    v-if="m.hasAttachments && formatBytes(m.attachmentsSize || m.size)"
                    class="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-200 text-[10px] font-medium whitespace-nowrap"
                    :title="L('Samlet størrelse på vedhæftede filer', 'Total attachment size')"
                  >
                    {{ formatBytes(m.attachmentsSize || m.size) }}
                  </span>
                  <span
                    v-else-if="m.size > 0 && (effectiveMinMailBytes > 0 || sortOrder === 'largest' || scope === 'mail')"
                    class="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 text-[10px] font-medium whitespace-nowrap"
                    :title="L('Samlet mailstørrelse', 'Total email size')"
                  >
                    {{ formatBytes(m.size) }}
                  </span>
                  <span class="text-[10.5px] text-slate-400 whitespace-nowrap">{{ formatMailDate(m.date) }}</span>
                  <CornerDownLeft v-if="flatIndexFor('mail', m.id) === activeIndex" class="w-3.5 h-3.5 text-blue-300" />
                </div>
              </button>
            </div>

            <!-- Kalender resultater -->
            <div v-if="calendarResults.length > 0" class="space-y-1">
              <div class="px-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Calendar class="w-3.5 h-3.5 text-sky-400" />
                <span>{{ L('Kalender', 'Calendar') }} ({{ calendarResults.length }})</span>
              </div>
              <button
                v-for="ev in calendarResults"
                :key="ev.id"
                type="button"
                :data-global-result-idx="flatIndexFor('calendar', ev.id)"
                class="w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 text-left transition"
                :class="
                  flatIndexFor('calendar', ev.id) === activeIndex
                    ? 'bg-blue-600/25 border border-blue-400/50 text-white'
                    : 'hover:bg-slate-800/80 border border-transparent text-slate-200'
                "
                @mouseenter="activeIndex = flatIndexFor('calendar', ev.id)"
                @click="selectResult({ kind: 'calendar', id: `cal:${ev.id}`, item: ev })"
              >
                <div class="flex items-center gap-2.5 min-w-0 flex-1">
                  <span
                    class="w-2.5 h-2.5 rounded-full shrink-0"
                    :style="{ backgroundColor: calendarStore.getCalendarById(ev.calendarId)?.color || '#3b82f6' }"
                  ></span>
                  <div class="min-w-0 flex-1">
                    <div class="font-semibold truncate flex items-center gap-1.5">
                      <Cake v-if="ev.isBirthdayEvent" class="w-3 h-3 text-pink-400 shrink-0" />
                      <span class="truncate">{{ ev.title }}</span>
                    </div>
                    <div class="text-[11px] text-slate-400 truncate flex items-center gap-1">
                      <span>{{ formatEventTime(ev) }}</span>
                      <span>• {{ calendarStore.getCalendarById(ev.calendarId)?.name }}</span>
                      <span v-if="ev.location" class="inline-flex items-center gap-0.5 truncate">
                        • <MapPin class="w-2.5 h-2.5 shrink-0" /> {{ ev.location }}
                      </span>
                    </div>
                  </div>
                </div>
                <CornerDownLeft v-if="flatIndexFor('calendar', ev.id) === activeIndex" class="w-3.5 h-3.5 text-blue-300 shrink-0" />
              </button>
            </div>

            <!-- Kontakter resultater -->
            <div v-if="contactResults.length > 0" class="space-y-1">
              <div class="px-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Users class="w-3.5 h-3.5 text-emerald-400" />
                <span>{{ L('Kontakter', 'Contacts') }} ({{ contactResults.length }})</span>
              </div>
              <button
                v-for="c in contactResults"
                :key="c.id"
                type="button"
                :data-global-result-idx="flatIndexFor('contact', c.id)"
                class="w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 text-left transition"
                :class="
                  flatIndexFor('contact', c.id) === activeIndex
                    ? 'bg-blue-600/25 border border-blue-400/50 text-white'
                    : 'hover:bg-slate-800/80 border border-transparent text-slate-200'
                "
                @mouseenter="activeIndex = flatIndexFor('contact', c.id)"
                @click="selectResult({ kind: 'contact', id: `cnt:${c.id}`, item: c })"
              >
                <div class="min-w-0 flex-1">
                  <div class="font-semibold truncate">{{ c.fullName }}</div>
                  <div class="text-[11px] text-slate-400 truncate">
                    {{
                      [c.organization, c.emails[0]?.value, c.phones[0]?.value]
                        .filter(Boolean)
                        .join(' • ') || L('Ingen detaljer', 'No details')
                    }}
                  </div>
                </div>
                <CornerDownLeft v-if="flatIndexFor('contact', c.id) === activeIndex" class="w-3.5 h-3.5 text-blue-300 shrink-0" />
              </button>
            </div>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>
