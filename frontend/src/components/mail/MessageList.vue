<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue';
import {
  Star,
  Paperclip,
  Reply,
  Pencil,
  Trash2,
  Archive,
  MailOpen,
  Mail,
  CheckSquare,
  Square,
  ChevronDown,
  ChevronRight,
  MessagesSquare,
  ShieldAlert,
  ShieldCheck,
  X
} from 'lucide-vue-next';
import { useMailStore } from '../../stores/mailStore';
import { useTheme } from '../../composables/useTheme';
import { useI18n } from '../../i18n';
import type { MailHeader } from '../../types/mail';

const props = defineProps<{
  width?: number;
  height?: number;
  splitMode?: boolean;
  fullWidth?: boolean;
}>();

const emit = defineEmits<{
  (e: 'open-message', msg: MailHeader): void;
}>();

const store = useMailStore();
const { currentTheme } = useTheme();
const { dateLocale, L } = useI18n();
const listScrollRef = ref<HTMLElement | null>(null);
const expandedThreadKeys = ref<Set<string>>(new Set());

function normalizeThreadSubject(rawSubject: string): string {
  return (rawSubject || '')
    .replace(/^(?:(?:re|sv|fwd|fw|vs|aw)\s*:\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

interface ThreadDisplayRow {
  msg: MailHeader;
  threadKey: string;
  threadCount: number;
  isThreadHeader: boolean;
  isThreadChild: boolean;
}

const displayRows = computed<ThreadDisplayRow[]>(() => {
  const flat = store.filteredMessages;
  if (!store.threadViewEnabled) {
    return flat.map((msg) => ({
      msg,
      threadKey: msg.id,
      threadCount: 1,
      isThreadHeader: false,
      isThreadChild: false
    }));
  }

  const byMsgId = new Map<string, MailHeader>();
  for (const m of flat) {
    if (m.messageId) byMsgId.set(m.messageId, m);
  }

  const groups = new Map<string, MailHeader[]>();
  const msgToGroupKey = new Map<string, string>();

  const resolveKey = (m: MailHeader): string => {
    if (m.inReplyTo && byMsgId.has(m.inReplyTo)) {
      const parent = byMsgId.get(m.inReplyTo)!;
      const parentKey = msgToGroupKey.get(parent.id);
      if (parentKey) return parentKey;
    }
    const norm = normalizeThreadSubject(m.subject);
    return norm ? `subj:${norm}` : `id:${m.id}`;
  };

  const chronoAsc = [...flat].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  for (const m of chronoAsc) {
    const k = resolveKey(m);
    msgToGroupKey.set(m.id, k);
    const arr = groups.get(k);
    if (arr) arr.push(m);
    else groups.set(k, [m]);
  }

  const threadList = Array.from(groups.entries()).map(([key, items]) => {
    const sortedDesc = [...items].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
    return { key, items: sortedDesc };
  });

  threadList.sort(
    (a, b) => new Date(b.items[0].date).getTime() - new Date(a.items[0].date).getTime()
  );

  const rows: ThreadDisplayRow[] = [];
  for (const t of threadList) {
    const head = t.items[0];
    rows.push({
      msg: head,
      threadKey: t.key,
      threadCount: t.items.length,
      isThreadHeader: t.items.length > 1,
      isThreadChild: false
    });
    if (t.items.length > 1 && expandedThreadKeys.value.has(t.key)) {
      for (const child of t.items.slice(1)) {
        rows.push({
          msg: child,
          threadKey: t.key,
          threadCount: t.items.length,
          isThreadHeader: false,
          isThreadChild: true
        });
      }
    }
  }
  return rows;
});

function toggleThreadExpand(threadKey: string) {
  const next = new Set(expandedThreadKeys.value);
  if (next.has(threadKey)) next.delete(threadKey);
  else next.add(threadKey);
  expandedThreadKeys.value = next;
}

function handleListScroll() {
  const el = listScrollRef.value;
  if (
    !el ||
    !store.hasMoreMessages ||
    store.isLoadingMore ||
    store.isLoadingAll ||
    store.isSyncing
  ) {
    return;
  }
  const distanceToBottom = el.scrollHeight - (el.scrollTop + el.clientHeight);
  if (distanceToBottom <= 220) {
    void store.loadMoreMessages();
  }
}

watch(
  () => store.selectionFocusId || store.activeMessageId,
  async (focusId) => {
    if (!focusId || !listScrollRef.value) return;
    await nextTick();
    const rows = listScrollRef.value.querySelectorAll<HTMLElement>('[data-mail-row-id]');
    for (const row of rows) {
      if (row.dataset.mailRowId === focusId) {
        row.scrollIntoView({ block: 'nearest' });
        break;
      }
    }
  }
);

const selectedIdSet = computed(() => new Set(store.selectedMessageIds));
const clipIdSet = computed(() => new Set(store.clipboard.messages.map((m) => m.id)));

const allSelected = computed(
  () =>
    store.filteredMessages.length > 0 &&
    store.selectedMessageIds.length >= store.filteredMessages.length
);

function toggleSelectAll() {
  if (allSelected.value) {
    store.selectedMessageIds = [];
    store.selectionAnchorId = null;
    store.selectionFocusId = null;
  } else {
    store.selectAllInCurrentList();
  }
}

function handleRowClick(e: MouseEvent, msg: MailHeader) {
  if (e.shiftKey) {
    store.selectMessageRange(msg);
  } else if (e.ctrlKey || e.metaKey) {
    void store.openMessage(msg, true);
  } else {
    void store.openMessage(msg, false);
    emit('open-message', msg);
  }
}

function handleDragStart(e: DragEvent, msg: MailHeader) {
  if (!selectedIdSet.value.has(msg.id)) {
    store.selectedMessageIds = [msg.id];
  }
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', msg.id);
  }
}

function resolveSentOrDraftParty(msg: MailHeader): { prefix: string; addr: MailHeader['to'][number] } | null {
  if (msg.to && msg.to.length > 0) {
    return { prefix: '', addr: msg.to[0] };
  }
  if (msg.cc && msg.cc.length > 0) {
    return { prefix: 'CC: ', addr: msg.cc[0] };
  }
  if (msg.bcc && msg.bcc.length > 0) {
    return { prefix: 'BCC: ', addr: msg.bcc[0] };
  }
  return null;
}

function formatPrimaryParty(msg: MailHeader): string {
  const isSentOrDraft =
    store.activeFolder?.specialUse === 'sent' ||
    store.activeFolder?.specialUse === 'drafts';
  if (isSentOrDraft) {
    const party = resolveSentOrDraftParty(msg);
    if (!party) return L('(Ingen modtager)', '(No recipient)');
    return `${party.prefix}${party.addr.name || party.addr.address}`;
  }
  const first = msg.from[0];
  if (!first) return L('Ukendt afsender', 'Unknown sender');
  return first.name || first.address;
}

function formatSecondaryAddress(msg: MailHeader): string {
  const isSentOrDraft =
    store.activeFolder?.specialUse === 'sent' ||
    store.activeFolder?.specialUse === 'drafts';
  const first = isSentOrDraft ? resolveSentOrDraftParty(msg)?.addr : msg.from[0];
  if (!first || !first.name) return '';
  return first.address;
}

function formatSmartDate(iso: string): string {
  const dt = new Date(iso);
  const now = new Date();
  const isSameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();

  if (isSameDay) {
    return dt.toLocaleTimeString(dateLocale.value, { hour: '2-digit', minute: '2-digit' });
  }
  const isSameYear = dt.getFullYear() === now.getFullYear();
  if (isSameYear) {
    return dt.toLocaleDateString(dateLocale.value, { day: '2-digit', month: 'short' });
  }
  return dt.toLocaleDateString(dateLocale.value, { day: '2-digit', month: '2-digit', year: '2-digit' });
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 10 ? 1 : 2)} MB`;
}

function messageAttachmentBadges(msg: MailHeader): Array<{ name: string; sizeText: string }> {
  if (msg.attachmentsMeta && msg.attachmentsMeta.length > 0) {
    return msg.attachmentsMeta.map((a) => ({
      name: a.name,
      sizeText: a.size > 0 ? formatBytes(a.size) : ''
    }));
  }
  return (msg.attachmentNames || []).map((name) => ({ name, sizeText: '' }));
}

function formatAttachmentTooltip(msg: MailHeader): string {
  const badges = messageAttachmentBadges(msg);
  if (badges.length === 0) return L('Har vedhæftede filer', 'Has attachments');
  return badges.map((b) => (b.sizeText ? `${b.name} (${b.sizeText})` : b.name)).join(', ');
}

const activeSearchTotalSize = computed(() => {
  if (!store.hasActiveSearch) return 0;
  return store.filteredMessages.reduce(
    (sum, m) => sum + (store.searchOnlyAttachments ? m.attachmentsSize || m.size || 0 : m.size || 0),
    0
  );
});
</script>

<template>
  <section
    class="flex flex-col select-none overflow-hidden transition-all duration-300"
    :class="[
      props.fullWidth ? 'w-full flex-1 h-full' : props.splitMode ? 'w-full shrink-0' : 'h-full shrink-0',
      currentTheme.wallpaper
        ? 'rounded-2xl border backdrop-blur-lg shadow-xl'
        : props.splitMode
          ? 'bg-slate-950 border-b border-slate-800'
          : 'bg-slate-950 border-r border-slate-800'
    ]"
    :style="{
      ...(props.fullWidth
        ? {}
        : props.splitMode
          ? { height: `${props.height || 280}px` }
          : { width: `${props.width || 380}px` }),
      ...(currentTheme.wallpaper
        ? { backgroundColor: currentTheme.gridBg, borderColor: currentTheme.border }
        : {})
    }"
  >
    <!-- Topbjælke over beskedlisten: Mappe-titel & Batch-handlinger -->
    <div
      class="min-h-[44px] py-1.5 px-3 border-b flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 shrink-0"
      :class="currentTheme.wallpaper ? 'bg-black/25 border-white/10' : 'bg-slate-900/70 border-slate-800'"
    >
      <div class="flex items-center gap-1.5 min-w-0 flex-1">
        <button
          type="button"
          class="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition shrink-0"
          :title="allSelected ? L('Fravælg alle', 'Deselect all') : L('Markér alle i listen (Ctrl+A)', 'Select all in list (Ctrl+A)')"
          @click="toggleSelectAll"
        >
          <CheckSquare v-if="allSelected" class="w-4 h-4 text-blue-400" />
          <Square v-else class="w-4 h-4" />
        </button>

        <span
          v-if="store.selectedMessageIds.length > 1"
          class="px-2 py-0.5 rounded-md bg-blue-500/20 border border-blue-400/35 text-blue-200 text-[11px] font-semibold whitespace-nowrap"
        >
          {{ L(`${store.selectedMessageIds.length} valgt`, `${store.selectedMessageIds.length} selected`) }}
        </span>

        <template v-else>
          <h2 class="text-xs font-bold text-slate-100 truncate">
            {{
              store.hasActiveSearch
                ? L('Søgning', 'Search')
                : store.getFolderDisplayName(store.activeFolderPath)
            }}
          </h2>
          <span class="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
            <template
              v-if="
                !store.hasActiveSearch &&
                store.filterMode === 'ALL' &&
                store.totalFolderMessages > store.filteredMessages.length
              "
            >
              ({{ store.filteredMessages.length }} {{ L('af', 'of') }} {{ store.totalFolderMessages }})
            </template>
            <template v-else>
              ({{ store.filteredMessages.length }})
            </template>
          </span>
          <button
            type="button"
            class="p-1 rounded border transition shrink-0"
            :class="
              store.threadViewEnabled
                ? 'bg-blue-500/20 border-blue-400/45 text-blue-300'
                : 'border-transparent text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            "
            :title="store.threadViewEnabled ? L('Samtaletråde aktiveret (klik for flad liste)', 'Threaded view enabled (click for flat list)') : L('Gruppér e-mails i samtaletråde', 'Group emails into conversation threads')"
            @click="store.toggleThreadView()"
          >
            <MessagesSquare class="w-3.5 h-3.5" />
          </button>
        </template>
      </div>

      <!-- Hurtige batch-knapper når 1+ e-mails er markeret -->
      <div v-if="store.selectedMessageIds.length > 0" class="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 transition"
          :title="L('Skift læst/ulæst', 'Toggle read/unread')"
          @click="
            store.toggleSeenForMessages(
              store.filteredMessages.filter((m) => selectedIdSet.has(m.id))
            )
          "
        >
          <MailOpen class="w-3.5 h-3.5 text-blue-400" />
        </button>
        <button
          type="button"
          class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 transition"
          :title="L('Skift stjernemarkering', 'Toggle star')"
          @click="
            store.toggleFlaggedForMessages(
              store.filteredMessages.filter((m) => selectedIdSet.has(m.id))
            )
          "
        >
          <Star class="w-3.5 h-3.5 text-amber-400" />
        </button>
        <button
          v-if="store.activeFolder?.specialUse !== 'archive'"
          type="button"
          class="p-1.5 rounded-lg hover:bg-teal-500/20 text-slate-300 hover:text-teal-300 transition"
          :title="L('Arkivér valgte e-mails (Alt+E)', 'Archive selected emails (Alt+E)')"
          @click="
            store.archiveMessages(
              store.filteredMessages.filter((m) => selectedIdSet.has(m.id))
            )
          "
        >
          <Archive class="w-3.5 h-3.5 text-teal-400" />
        </button>
        <button
          type="button"
          class="p-1.5 rounded-lg hover:bg-orange-500/20 text-slate-300 hover:text-orange-400 transition"
          :title="store.activeFolder?.specialUse === 'junk'
            ? L('Markér valgte som Ikke-spam (flyt til Indbakke og træn spamfilteret)', 'Mark selected as Not spam (move to Inbox and train spam filter)')
            : L('Markér valgte som Spam (flyt til Spam-mappen så spamfilteret lærer af det)', 'Mark selected as Spam (move to Spam folder to train spam filter)')"
          @click="
            store.markMessagesAsSpam(
              store.filteredMessages.filter((m) => selectedIdSet.has(m.id))
            )
          "
        >
          <ShieldCheck v-if="store.activeFolder?.specialUse === 'junk'" class="w-3.5 h-3.5 text-emerald-400" />
          <ShieldAlert v-else class="w-3.5 h-3.5 text-orange-400" />
        </button>
        <button
          type="button"
          class="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-300 hover:text-rose-400 transition"
          :title="L('Flyt til papirkurv (Del) • Hold Shift for permanent sletning (Shift+Del)', 'Move to Trash (Del) • Hold Shift to delete permanently (Shift+Del)')"
          @click="store.deleteSelectedMessages(undefined, $event.shiftKey)"
        >
          <Trash2 class="w-3.5 h-3.5" />
        </button>
      </div>

      <!-- Hurtig Tøm papirkurv / Tøm spam knap -->
      <div
        v-else-if="
          !store.hasActiveSearch &&
          (store.activeFolder?.specialUse === 'trash' || store.activeFolder?.specialUse === 'junk') &&
          (store.totalFolderMessages > 0 || store.messages.length > 0)
        "
        class="flex items-center shrink-0"
      >
        <button
          type="button"
          :disabled="store.isEmptyingFolder || store.isSyncing"
          class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-400/35 text-rose-200 text-[11px] font-semibold disabled:opacity-50 transition whitespace-nowrap"
          :title="store.activeFolder?.specialUse === 'trash' ? L('Slet alle e-mails i Papirkurv permanent', 'Permanently delete all emails in Trash') : L('Slet alle e-mails i Spam permanent', 'Permanently delete all emails in Spam')"
          @click="store.emptyFolder(store.activeFolderPath)"
        >
          <Trash2 class="w-3 h-3 text-rose-400" />
          <span>
            {{
              store.isEmptyingFolder
                ? L('Tømmer...', 'Emptying...')
                : store.activeFolder?.specialUse === 'trash'
                  ? L('Tøm papirkurv', 'Empty Trash')
                  : L('Tøm spam', 'Empty Spam')
            }}
          </span>
        </button>
      </div>
    </div>

    <!-- Aktiv søgnings-bjælke under topbjælken så knapper aldrig overlapper -->
    <div
      v-if="store.hasActiveSearch"
      class="px-3 py-1.5 border-b flex items-center justify-between gap-2 shrink-0 text-[11px]"
      :class="
        currentTheme.wallpaper
          ? 'bg-blue-500/15 border-white/10 text-blue-100'
          : 'bg-blue-500/10 border-slate-800 text-blue-200'
      "
    >
      <div class="flex items-center gap-1.5 min-w-0">
        <span class="font-semibold truncate">
          {{
            store.searchOnlyAttachments && !store.searchQuery.trim()
              ? L('Vedhæftede filer (Alle mapper)', 'Attachments (All folders)')
              : store.searchOnlyAttachments
                ? L('Søgeresultater · Vedhæftede', 'Search Results · Attachments')
                : L('Søgeresultater (Alle mapper)', 'Search Results (All folders)')
          }}
        </span>
        <span class="text-blue-300/85 whitespace-nowrap shrink-0">
          ({{ store.filteredMessages.length }}<template v-if="activeSearchTotalSize > 0"> · {{ formatBytes(activeSearchTotalSize) }}</template>)
        </span>
      </div>
      <button
        type="button"
        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/20 hover:bg-blue-500/35 border border-blue-400/40 text-blue-100 text-[10.5px] font-medium transition shrink-0"
        :title="L('Ryd søgning og vend tilbage til mappen', 'Clear search and return to folder')"
        @click="store.clearSearch()"
      >
        <X class="w-3 h-3" />
        <span>{{ L('Ryd', 'Clear') }}</span>
      </button>
    </div>

    <!-- Beskedliste -->
    <div
      ref="listScrollRef"
      class="flex-1 overflow-y-auto divide-y divide-slate-800/70"
      @scroll.passive="handleListScroll"
    >
      <div
        v-if="store.filteredMessages.length === 0"
        class="p-8 text-center text-xs text-slate-400 space-y-2"
      >
        <Mail class="w-8 h-8 text-slate-600 mx-auto" />
        <div class="font-medium text-slate-300">{{ L('Ingen e-mails i denne visning', 'No emails in this view') }}</div>
        <button
          v-if="store.hasActiveSearch"
          type="button"
          class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs transition"
          @click="store.clearSearch()"
        >
          {{ L('Ryd søgning og vis mappen', 'Clear search and show folder') }}
        </button>
      </div>

      <div
        v-for="row in displayRows"
        :key="row.msg.id"
        :data-mail-row-id="row.msg.id"
        draggable="true"
        class="py-2.5 cursor-pointer transition relative group flex items-start gap-2.5"
        :class="[
          row.isThreadChild ? 'pl-8 pr-3 bg-black/15' : 'px-3',
          selectedIdSet.has(row.msg.id)
            ? store.selectionFocusId === row.msg.id && store.selectedMessageIds.length > 1
              ? 'bg-blue-600/30 border-l-2 border-l-blue-300 ring-1 ring-inset ring-blue-400/40'
              : 'bg-blue-600/20 border-l-2 border-l-blue-500'
            : store.activeMessageId === row.msg.id
              ? 'bg-blue-600/20 border-l-2 border-l-blue-500'
              : currentTheme.wallpaper
                ? row.msg.seen
                  ? 'bg-transparent hover:bg-white/5'
                  : 'bg-white/[0.04] hover:bg-white/[0.08]'
                : row.msg.seen
                  ? 'bg-slate-950 hover:bg-slate-900/80'
                  : 'bg-slate-900/95 hover:bg-slate-800/70',
          clipIdSet.has(row.msg.id) && store.clipboard.mode === 'CUT' ? 'opacity-50 outline-dashed outline-1 outline-amber-400' : '',
          clipIdSet.has(row.msg.id) && store.clipboard.mode === 'COPY' ? 'outline-dashed outline-1 outline-emerald-400' : ''
        ]"
        @click="handleRowClick($event, row.msg)"
        @dblclick="store.isDraftMessage(row.msg) ? store.editDraftMessage(row.msg) : undefined"
        @contextmenu.prevent="store.openMessageContextMenu($event, row.msg)"
        @dragstart="handleDragStart($event, row.msg)"
      >
        <!-- Ulæst prik & Stjerne -->
        <div class="flex flex-col items-center gap-1.5 pt-1 shrink-0">
          <span
            class="w-2 h-2 rounded-full transition"
            :class="row.msg.seen ? 'bg-transparent' : 'bg-blue-500 shadow-sm shadow-blue-500/50'"
            :title="row.msg.seen ? L('Læst', 'Read') : L('Ulæst', 'Unread')"
          ></span>
          <button
            type="button"
            class="text-slate-500 hover:text-amber-400 transition"
            :title="L('Stjernemarkér', 'Star message')"
            @click.stop="store.toggleFlaggedForMessages([row.msg])"
          >
            <Star
              class="w-3.5 h-3.5"
              :class="row.msg.flagged ? 'fill-amber-400 text-amber-400' : ''"
            />
          </button>
        </div>

        <!-- Afsender, Emne & Badges -->
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 min-w-0">
              <button
                v-if="row.isThreadHeader"
                type="button"
                class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-blue-500/20 hover:bg-blue-500/35 border border-blue-400/35 text-blue-200 text-[10px] font-bold shrink-0 transition"
                :title="expandedThreadKeys.has(row.threadKey) ? L('Skjul samtale', 'Collapse thread') : L(`Vis alle ${row.threadCount} mails i samtale`, `Show all ${row.threadCount} emails in thread`)"
                @click.stop="toggleThreadExpand(row.threadKey)"
              >
                <ChevronDown v-if="expandedThreadKeys.has(row.threadKey)" class="w-3 h-3" />
                <ChevronRight v-else class="w-3 h-3" />
                <span>{{ row.threadCount }}</span>
              </button>
              <span
                class="text-xs truncate"
                :class="row.msg.seen ? 'font-medium text-slate-300' : 'font-bold text-white'"
              >
                {{ formatPrimaryParty(row.msg) }}
              </span>
              <span
                v-if="formatSecondaryAddress(row.msg)"
                class="text-[10px] text-slate-500 truncate hidden sm:inline"
              >
                &lt;{{ formatSecondaryAddress(row.msg) }}&gt;
              </span>
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
              <button
                v-if="store.isDraftMessage(row.msg)"
                type="button"
                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 text-[10px] font-semibold transition"
                :title="L('Klik for at redigere kladden videre', 'Click to continue editing draft')"
                @click.stop="store.editDraftMessage(row.msg)"
              >
                <Pencil class="w-2.5 h-2.5" />
                <span>{{ L('Redigér', 'Edit') }}</span>
              </button>
              <span
                v-if="store.hasActiveSearch || row.msg.folder !== store.activeFolderPath"
                class="px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700 text-blue-300 text-[10px] font-semibold"
                :title="`${L('Mappe', 'Folder')}: ${store.getFolderDisplayName(row.msg.folder)}`"
              >
                {{ store.getFolderDisplayName(row.msg.folder) }}
              </span>
              <Reply
                v-if="row.msg.answered"
                class="w-3 h-3 text-emerald-400"
                :title="L('Besvaret', 'Replied')"
              />
              <span
                v-if="store.hasActiveSearch && row.msg.hasAttachments"
                class="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-amber-500/15 border border-amber-500/30 text-amber-200 text-[10px] font-medium whitespace-nowrap"
                :title="formatAttachmentTooltip(row.msg)"
              >
                <Paperclip class="w-2.5 h-2.5 text-amber-400 shrink-0" />
                <span v-if="formatBytes(row.msg.attachmentsSize || row.msg.size)">
                  {{ formatBytes(row.msg.attachmentsSize || row.msg.size) }}
                </span>
              </span>
              <span
                v-else-if="store.hasActiveSearch && row.msg.size > 0"
                class="px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700 text-slate-300 text-[10px] font-medium whitespace-nowrap"
              >
                {{ formatBytes(row.msg.size) }}
              </span>
              <span
                class="text-[11px] whitespace-nowrap"
                :class="row.msg.seen ? 'text-slate-500' : 'text-blue-400 font-semibold'"
              >
                {{ formatSmartDate(row.msg.date) }}
              </span>
            </div>
          </div>

          <div
            class="text-xs mt-0.5 truncate"
            :class="row.msg.seen ? 'text-slate-400' : 'font-semibold text-slate-100'"
          >
            {{ row.msg.subject }}
          </div>
          <div
            v-if="store.hasActiveSearch && row.msg.hasAttachments && messageAttachmentBadges(row.msg).length > 0"
            class="flex flex-wrap items-center gap-1 mt-1"
          >
            <span
              v-for="(att, idx) in messageAttachmentBadges(row.msg).slice(0, 2)"
              :key="`${row.msg.id}-list-att-${idx}`"
              class="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-slate-900 border border-slate-700/80 text-[10px] text-slate-300 max-w-[200px]"
            >
              <Paperclip class="w-2.5 h-2.5 text-amber-400 shrink-0" />
              <span class="truncate">{{ att.name }}</span>
              <span v-if="att.sizeText" class="text-slate-400 shrink-0">· {{ att.sizeText }}</span>
            </span>
            <span
              v-if="messageAttachmentBadges(row.msg).length > 2"
              class="text-[10px] text-slate-400"
            >
              +{{ messageAttachmentBadges(row.msg).length - 2 }}
            </span>
          </div>
        </div>
      </div>

      <div v-if="store.hasMoreMessages" class="p-3 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          :disabled="store.isLoadingMore || store.isLoadingAll || store.isSyncing"
          class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700 text-slate-200 disabled:opacity-50 transition"
          @click="store.loadMoreMessages()"
        >
          {{
            store.isLoadingMore
              ? L('Indlæser flere...', 'Loading more...')
              : L(`Indlæs flere (${store.messages.length} af ${store.totalFolderMessages})`, `Load more (${store.messages.length} of ${store.totalFolderMessages})`)
          }}
        </button>
        <button
          type="button"
          :disabled="store.isLoadingMore || store.isLoadingAll || store.isSyncing"
          class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-600/20 hover:bg-blue-600/35 border border-blue-400/35 text-blue-200 disabled:opacity-50 transition"
          @click="store.loadAllMessages()"
        >
          {{
            store.isLoadingAll
              ? L(`Indlæser alle (${store.messages.length} af ${store.totalFolderMessages})...`, `Loading all (${store.messages.length} of ${store.totalFolderMessages})...`)
              : L(`Indlæs alle (${store.totalFolderMessages})`, `Load all (${store.totalFolderMessages})`)
          }}
        </button>
      </div>
    </div>
  </section>
</template>
