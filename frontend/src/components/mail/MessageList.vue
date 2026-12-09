<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue';
import {
  Star,
  Paperclip,
  Reply,
  Pencil,
  Trash2,
  MailOpen,
  Mail,
  CheckSquare,
  Square,
  ShieldAlert,
  ShieldCheck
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
      class="h-11 px-3 border-b flex items-center justify-between gap-2 shrink-0"
      :class="currentTheme.wallpaper ? 'bg-black/25 border-white/10' : 'bg-slate-900/70 border-slate-800'"
    >
      <div class="flex items-center gap-2 min-w-0">
        <button
          type="button"
          class="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition"
          :title="allSelected ? L('Fravælg alle', 'Deselect all') : L('Markér alle i listen (Ctrl+A)', 'Select all in list (Ctrl+A)')"
          @click="toggleSelectAll"
        >
          <CheckSquare v-if="allSelected" class="w-4 h-4 text-blue-400" />
          <Square v-else class="w-4 h-4" />
        </button>
        <h2 class="text-xs font-bold text-slate-100 truncate">
          {{ store.searchQuery.trim() ? L('Søgeresultater (Alle mapper)', 'Search Results (All folders)') : store.getFolderDisplayName(store.activeFolderPath) }}
        </h2>
        <span class="text-[11px] text-slate-400 whitespace-nowrap">
          <template
            v-if="
              !store.searchQuery.trim() &&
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
        <span
          v-if="store.selectedMessageIds.length > 1"
          class="px-1.5 py-0.5 rounded-md bg-blue-500/20 border border-blue-400/35 text-blue-200 text-[10px] font-semibold whitespace-nowrap"
        >
          {{ L(`${store.selectedMessageIds.length} valgt`, `${store.selectedMessageIds.length} selected`) }}
        </span>
      </div>

      <!-- Hurtige batch-knapper når 1+ e-mails er markeret -->
      <div v-if="store.selectedMessageIds.length > 0" class="flex items-center gap-1">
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
          !store.searchQuery.trim() &&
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
        <p v-if="store.searchQuery" class="text-[11px] text-slate-500">
          {{ L('Tryk', 'Press') }} <kbd class="px-1.5 py-0.5 bg-slate-800 rounded text-slate-300">Enter</kbd> {{ L('i søgefeltet for at søge dybt på IMAP-serveren.', 'in the search box for a full IMAP server search.') }}
        </p>
      </div>

      <div
        v-for="msg in store.filteredMessages"
        :key="msg.id"
        :data-mail-row-id="msg.id"
        draggable="true"
        class="px-3 py-2.5 cursor-pointer transition relative group flex items-start gap-2.5"
        :class="[
          selectedIdSet.has(msg.id)
            ? store.selectionFocusId === msg.id && store.selectedMessageIds.length > 1
              ? 'bg-blue-600/30 border-l-2 border-l-blue-300 ring-1 ring-inset ring-blue-400/40'
              : 'bg-blue-600/20 border-l-2 border-l-blue-500'
            : store.activeMessageId === msg.id
              ? 'bg-blue-600/20 border-l-2 border-l-blue-500'
              : currentTheme.wallpaper
                ? msg.seen
                  ? 'bg-transparent hover:bg-white/5'
                  : 'bg-white/[0.04] hover:bg-white/[0.08]'
                : msg.seen
                  ? 'bg-slate-950 hover:bg-slate-900/80'
                  : 'bg-slate-900/95 hover:bg-slate-800/70',
          clipIdSet.has(msg.id) && store.clipboard.mode === 'CUT' ? 'opacity-50 outline-dashed outline-1 outline-amber-400' : '',
          clipIdSet.has(msg.id) && store.clipboard.mode === 'COPY' ? 'outline-dashed outline-1 outline-emerald-400' : ''
        ]"
        @click="handleRowClick($event, msg)"
        @dblclick="store.isDraftMessage(msg) ? store.editDraftMessage(msg) : undefined"
        @contextmenu.prevent="store.openMessageContextMenu($event, msg)"
        @dragstart="handleDragStart($event, msg)"
      >
        <!-- Ulæst prik & Stjerne -->
        <div class="flex flex-col items-center gap-1.5 pt-1 shrink-0">
          <span
            class="w-2 h-2 rounded-full transition"
            :class="msg.seen ? 'bg-transparent' : 'bg-blue-500 shadow-sm shadow-blue-500/50'"
            :title="msg.seen ? L('Læst', 'Read') : L('Ulæst', 'Unread')"
          ></span>
          <button
            type="button"
            class="text-slate-500 hover:text-amber-400 transition"
            :title="L('Stjernemarkér', 'Star message')"
            @click.stop="store.toggleFlaggedForMessages([msg])"
          >
            <Star
              class="w-3.5 h-3.5"
              :class="msg.flagged ? 'fill-amber-400 text-amber-400' : ''"
            />
          </button>
        </div>

        <!-- Afsender, Emne & Badges -->
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 min-w-0">
              <span
                class="text-xs truncate"
                :class="msg.seen ? 'font-medium text-slate-300' : 'font-bold text-white'"
              >
                {{ formatPrimaryParty(msg) }}
              </span>
              <span
                v-if="formatSecondaryAddress(msg)"
                class="text-[10px] text-slate-500 truncate hidden sm:inline"
              >
                &lt;{{ formatSecondaryAddress(msg) }}&gt;
              </span>
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
              <button
                v-if="store.isDraftMessage(msg)"
                type="button"
                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 text-[10px] font-semibold transition"
                :title="L('Klik for at redigere kladden videre', 'Click to continue editing draft')"
                @click.stop="store.editDraftMessage(msg)"
              >
                <Pencil class="w-2.5 h-2.5" />
                <span>{{ L('Redigér', 'Edit') }}</span>
              </button>
              <span
                v-if="store.searchQuery.trim() || msg.folder !== store.activeFolderPath"
                class="px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700 text-blue-300 text-[10px] font-semibold"
                :title="`${L('Mappe', 'Folder')}: ${store.getFolderDisplayName(msg.folder)}`"
              >
                {{ store.getFolderDisplayName(msg.folder) }}
              </span>
              <Reply
                v-if="msg.answered"
                class="w-3 h-3 text-emerald-400"
                :title="L('Besvaret', 'Replied')"
              />
              <Paperclip
                v-if="msg.hasAttachments"
                class="w-3 h-3 text-blue-400"
                :title="L('Har vedhæftede filer', 'Has attachments')"
              />
              <span
                class="text-[11px] whitespace-nowrap"
                :class="msg.seen ? 'text-slate-500' : 'text-blue-400 font-semibold'"
              >
                {{ formatSmartDate(msg.date) }}
              </span>
            </div>
          </div>

          <div
            class="text-xs mt-0.5 truncate"
            :class="msg.seen ? 'text-slate-400' : 'font-semibold text-slate-100'"
          >
            {{ msg.subject }}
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
