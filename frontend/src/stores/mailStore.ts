import { defineStore } from 'pinia';
import { ref, computed, watch } from 'vue';
import { db } from '../db/database';
import { useSuiteStore } from './suiteStore';
import { apiUpdateUserPreferences } from '../services/authApi';
import { L, dateLocale } from '../i18n';
import { sendNewMailNotification } from '../services/notifications';
import type {
  MailFolder,
  MailHeader,
  MailDetail,
  MailQuota,
  SenderAlias,
  ScheduledMailItem,
  SieveOverview,
  SieveRule,
  SieveVacation,
  MailClipboardState,
  MailUndoAction,
  ComposeMode,
  ComposePrefill,
  LayoutMode,
  ReaderThemeMode
} from '../types/mail';
import {
  fetchFoldersApi,
  createFolderApi,
  renameFolderApi,
  deleteFolderApi,
  fetchFolderMessagesApi,
  fetchMessageDetailApi,
  fetchMailQuotaApi,
  updateFlagsApi,
  markAllFolderMessagesAsReadApi,
  emptyFolderApi,
  transferMessagesApi,
  deleteMessagesApi,
  reportSpamStatusApi,
  sendMailApi,
  fetchScheduledMailsApi,
  scheduleMailApi,
  cancelScheduledMailApi,
  sendScheduledMailNowApi,
  saveDraftApi,
  syncMailcowAliasesApi,
  upsertAliasApi,
  deleteAliasApi,
  fetchSieveOverviewApi,
  fetchSpecificSieveScriptApi,
  saveSieveApi
} from '../services/mailApi';

const UNDO_TTL_MS = 30000;
const MAIL_PAGE_SIZE = 120;
const LOCAL_ALIASES_PREFIX = 'imap_sync_mail_aliases_';
const LAYOUT_MODE_KEY = 'imap_sync_mail_layout_mode_v1';
const READER_THEME_KEY = 'imap_sync_mail_reader_theme_v1';
const THREAD_VIEW_KEY = 'brogaard_mail_thread_view_v1';
const SEND_DELAY_KEY = 'brogaard_mail_send_delay_sec_v1';

export type SendDelaySeconds = 0 | 6 | 10;

export interface UndoComposeRestoreSnapshot {
  fromEmail: string;
  fromName: string;
  customAliasMode: boolean;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  useRichHtml: boolean;
  attachments: Array<{
    filename: string;
    contentType: string;
    contentBase64: string;
    size: number;
  }>;
  inReplyTo?: string;
  references: string[];
  replyFolder?: string;
  replyUid?: number;
  draftRef?: { folder: string; uid: number };
}

export type AutoRefreshMinutes = 0 | 1 | 2 | 5 | 10;

export interface MailConfirmDialogState {
  title: string;
  message: string;
  detail?: string;
  starredCount?: number;
  confirmLabel: string;
  cancelLabel: string;
  tone: 'warning' | 'danger';
}

export const useMailStore = defineStore('mail', () => {
  const suiteStore = useSuiteStore();

  const isAuthenticated = computed(() => suiteStore.isAuthenticated);
  const username = computed(() => suiteStore.username);
  const isOnline = computed(() => suiteStore.isOnline);

  // Synkronisering & loading state
  const isSyncing = ref(false);
  const isLoadingMessage = ref(false);
  const isSendingMail = ref(false);
  const isCachingOffline = ref(false);
  const isClearingOfflineCache = ref(false);
  const offlineCachedCount = ref(0);
  const offlineCacheProgress = ref<{ done: number; total: number }>({ done: 0, total: 0 });
  const lastSyncedAt = ref<string | null>(null);

  const autoRefreshMinutes = computed<AutoRefreshMinutes>(() => suiteStore.autoRefreshMinutes);
  let autoRefreshTimer: ReturnType<typeof setInterval> | null = null;
  let hasSeededInboxSnapshot = false;
  const knownInboxIds = new Set<string>();
  const notifiedMailIds = new Set<string>();
  let lastInboxUnreadCount = 0;
  let lastInboxTotalCount = 0;

  watch(
    () => suiteStore.autoRefreshMinutes,
    () => {
      setupAutoRefreshTimer();
    }
  );

  // Mapper & Beskeder
  const folders = ref<MailFolder[]>([]);
  const activeFolderPath = ref('INBOX');
  const messages = ref<MailHeader[]>([]);
  const totalFolderMessages = ref(0);
  const isLoadingMore = ref(false);
  const isLoadingAll = ref(false);
  const isEmptyingFolder = ref(false);
  const selectedMessageIds = ref<string[]>([]);
  const selectionAnchorId = ref<string | null>(null);
  const selectionFocusId = ref<string | null>(null);
  const activeMessageId = ref<string | null>(null);
  const activeMessageDetail = ref<MailDetail | null>(null);

  // Bekræftelsesdialog til sletning (inkl. advarsel ved stjernemarkerede mails)
  const pendingConfirm = ref<MailConfirmDialogState | null>(null);
  let pendingConfirmResolver: ((confirmed: boolean) => void) | null = null;

  function requestMailConfirm(dialog: MailConfirmDialogState): Promise<boolean> {
    if (pendingConfirmResolver) {
      pendingConfirmResolver(false);
      pendingConfirmResolver = null;
    }
    pendingConfirm.value = dialog;
    return new Promise<boolean>((resolve) => {
      pendingConfirmResolver = resolve;
    });
  }

  function resolveMailConfirm(confirmed: boolean) {
    const resolver = pendingConfirmResolver;
    pendingConfirmResolver = null;
    pendingConfirm.value = null;
    if (resolver) {
      resolver(confirmed);
    }
  }

  async function confirmStarredMoveToTrash(targets: MailHeader[]): Promise<boolean> {
    const starred = targets.filter((m) => m.flagged);
    if (starred.length === 0) return true;

    const isSingle = targets.length === 1;
    const subjectLabel = targets[0].subject?.trim() || L('(Intet emne)', '(No subject)');

    return requestMailConfirm({
      title:
        starred.length === 1
          ? L('Slet stjernemarkeret e-mail?', 'Delete starred email?')
          : L(
              `Slet ${starred.length} stjernemarkerede e-mails?`,
              `Delete ${starred.length} starred emails?`
            ),
      message: isSingle
        ? L(
            `E-mailen "${subjectLabel}" er markeret med en stjerne. Er du sikker på, at du vil flytte den til Papirkurv?`,
            `The email "${subjectLabel}" is starred. Are you sure you want to move it to Trash?`
          )
        : starred.length === targets.length
          ? L(
              `Alle ${targets.length} valgte e-mails er markeret med stjerne. Er du sikker på, at du vil flytte dem til Papirkurv?`,
              `All ${targets.length} selected emails are starred. Are you sure you want to move them to Trash?`
            )
          : L(
              `${starred.length} ud af ${targets.length} valgte e-mails er markeret med stjerne. Er du sikker på, at du vil flytte dem til Papirkurv?`,
              `${starred.length} of ${targets.length} selected emails are starred. Are you sure you want to move them to Trash?`
            ),
      detail: L(
        'Du kan stadig gendanne e-mailen fra Papirkurv eller fortryde med Ctrl+Z.',
        'You can still restore the email from Trash or undo with Ctrl+Z.'
      ),
      starredCount: starred.length,
      confirmLabel: L('Ja, flyt til Papirkurv', 'Yes, move to Trash'),
      cancelLabel: L('Behold e-mail', 'Keep email'),
      tone: 'warning'
    });
  }

  // Filtrering & Søgning
  const searchQuery = ref('');
  const searchOnlyAttachments = ref(false);
  const filterMode = ref<'ALL' | 'UNREAD' | 'FLAGGED' | 'ATTACHMENTS'>('ALL');
  const threadViewEnabled = ref<boolean>(localStorage.getItem(THREAD_VIEW_KEY) === 'true');
  const cachedAllHeaders = ref<MailHeader[]>([]);
  const isGlobalSearchActive = ref(false);
  const quota = ref<MailQuota | null>(null);
  const isLoadingQuota = ref(false);
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let skipNextSearchWatch = false;

  const hasActiveSearch = computed(
    () => searchQuery.value.trim().length > 0 || searchOnlyAttachments.value
  );

  function parseClientSearchQuery(
    raw: string,
    forceAttachments = false
  ): {
    textQuery: string;
    filenameTerms: string[];
    onlyWithAttachments: boolean;
  } {
    let onlyWithAttachments = forceAttachments;
    const filenameTerms: string[] = [];
    let remaining = String(raw || '').trim();

    remaining = remaining.replace(
      /(?:^|\s)(?:fil|file|filename|attachment):(?:"([^"]+)"|(\S+))/gi,
      (_m, quoted, plain) => {
        const term = String(quoted || plain || '').trim().toLowerCase();
        if (term) {
          filenameTerms.push(term);
          onlyWithAttachments = true;
        }
        return ' ';
      }
    );

    remaining = remaining.replace(
      /(?:^|\s)(?:has:attachments?|har:vedhæftning(?:er)?)(?=\s|$)/gi,
      () => {
        onlyWithAttachments = true;
        return ' ';
      }
    );

    remaining = remaining.replace(/(?:^|\s)vedhæftet(?=\s|$)/gi, () => {
      onlyWithAttachments = true;
      return ' ';
    });

    const textQuery = remaining.replace(/\s+/g, ' ').trim().toLowerCase();
    return { textQuery, filenameTerms, onlyWithAttachments };
  }

  function toggleSearchAttachments() {
    searchOnlyAttachments.value = !searchOnlyAttachments.value;
  }

  function toggleThreadView() {
    threadViewEnabled.value = !threadViewEnabled.value;
    try {
      localStorage.setItem(THREAD_VIEW_KEY, String(threadViewEnabled.value));
    } catch {
      // Ignorér
    }
  }

  function clearSearch() {
    searchQuery.value = '';
    searchOnlyAttachments.value = false;
  }

  watch([searchQuery, searchOnlyAttachments], ([newQ, onlyAtt]) => {
    if (skipNextSearchWatch) {
      skipNextSearchWatch = false;
      return;
    }
    const q = newQ.trim();
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    if (!q && !onlyAtt) {
      if (isGlobalSearchActive.value) {
        isGlobalSearchActive.value = false;
        void loadFolderMessages(activeFolderPath.value, true);
      }
      return;
    }
    void db.mailHeaders
      .toArray()
      .then((all) => {
        cachedAllHeaders.value = all;
      })
      .catch(() => {});

    const delayMs = !q && onlyAtt ? 50 : 450;
    searchDebounceTimer = setTimeout(() => {
      void runServerSearch(true);
    }, delayMs);
  });

  // Afsender-aliaser & midlertidige kaldenavne
  const aliases = ref<SenderAlias[]>([]);
  const scheduledMails = ref<ScheduledMailItem[]>([]);
  const isAliasModalOpen = ref(false);
  const aliasModalTab = ref<'sender' | 'temp'>('sender');
  const isSyncingAliases = ref(false);

  function openAliasModal(tab: 'sender' | 'temp' = 'sender') {
    aliasModalTab.value = tab;
    isAliasModalOpen.value = true;
  }

  // Sieve-filterregler
  const isSieveModalOpen = ref(false);
  const isLoadingSieve = ref(false);
  const sieveOverview = ref<SieveOverview | null>(null);
  const sievePrefillRule = ref<SieveRule | null>(null);

  // Layout & Læser-tema
  const layoutMode = ref<LayoutMode>(
    (localStorage.getItem(LAYOUT_MODE_KEY) as LayoutMode) === 'ROUNDCUBE_SPLIT'
      ? 'ROUNDCUBE_SPLIT'
      : 'THREE_COL'
  );
  const readerThemeMode = ref<ReaderThemeMode>(
    (localStorage.getItem(READER_THEME_KEY) as ReaderThemeMode) === 'LIGHT_PAPER'
      ? 'LIGHT_PAPER'
      : 'SMART_DARK'
  );
  const savedSendDelay = localStorage.getItem(SEND_DELAY_KEY);
  const sendDelaySeconds = ref<SendDelaySeconds>(
    savedSendDelay === '0' ? 0 : savedSendDelay === '10' ? 10 : 6
  );

  function applyServerSendDelay(seconds?: number) {
    const resolved: SendDelaySeconds = seconds === 0 ? 0 : seconds === 10 ? 10 : 6;
    sendDelaySeconds.value = resolved;
    try {
      localStorage.setItem(SEND_DELAY_KEY, String(resolved));
    } catch {
      // Ignorér
    }
  }

  function setSendDelaySeconds(seconds: SendDelaySeconds) {
    sendDelaySeconds.value = seconds;
    try {
      localStorage.setItem(SEND_DELAY_KEY, String(seconds));
    } catch {
      // Ignorér
    }
    if (suiteStore.isAuthenticated) {
      void apiUpdateUserPreferences({ sendDelaySeconds: seconds });
    }
  }

  // Ny besked / Svar / Videresend
  const isComposeModalOpen = ref(false);
  const composeMode = ref<ComposeMode>('NEW');
  const composeSourceMessage = ref<MailDetail | null>(null);
  const composePrefill = ref<ComposePrefill | null>(null);

  // Udklipsholder
  const clipboard = ref<MailClipboardState>({
    mode: null,
    sourceFolder: '',
    messages: []
  });

  // Fortryd-stak
  const undoStack = ref<MailUndoAction[]>([]);

  // Kontekstmenu
  const contextMenu = ref<{
    visible: boolean;
    x: number;
    y: number;
    targetMessage: MailHeader | null;
    targetFolder: MailFolder | null;
  }>({
    visible: false,
    x: 0,
    y: 0,
    targetMessage: null,
    targetFolder: null
  });

  const activeFolder = computed<MailFolder | undefined>(() =>
    folders.value.find((f) => f.path === activeFolderPath.value)
  );

  const archiveFolder = computed<MailFolder | null>(() => {
    return (
      folders.value.find((f) => f.specialUse === 'archive') ||
      folders.value.find((f) => /^(archive|archives|arkiv|arkiver)$/i.test(f.name.trim())) ||
      folders.value.find((f) => /(?:^|[./])(archive|archives|arkiv|arkiver)$/i.test(f.path.trim())) ||
      null
    );
  });

  const inboxUnreadCount = computed<number>(() => {
    const inbox =
      folders.value.find((f) => f.specialUse === 'inbox') ||
      folders.value.find((f) => f.path.toUpperCase() === 'INBOX');
    return inbox ? Number(inbox.unreadMessages || 0) : 0;
  });

  const defaultAlias = computed<SenderAlias | undefined>(() => {
    return (
      aliases.value.find((a) => a.isDefault) ||
      aliases.value[0] ||
      (username.value
        ? {
            id: `primary::${username.value}`,
            email: username.value,
            displayName: '',
            signature: '',
            isDefault: true,
            createdAt: ''
          }
        : undefined)
    );
  });

  const filteredMessages = computed<MailHeader[]>(() => {
    const { textQuery, filenameTerms, onlyWithAttachments } = parseClientSearchQuery(
      searchQuery.value,
      searchOnlyAttachments.value
    );
    let sourceList = messages.value;
    if (hasActiveSearch.value && !isGlobalSearchActive.value && cachedAllHeaders.value.length > 0) {
      const byId = new Map<string, MailHeader>();
      for (const m of messages.value) byId.set(m.id, m);
      for (const m of cachedAllHeaders.value) {
        if (!byId.has(m.id)) byId.set(m.id, m);
      }
      sourceList = Array.from(byId.values()).sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
    }

    return sourceList.filter((m) => {
      if (filterMode.value === 'UNREAD' && m.seen) return false;
      if (filterMode.value === 'FLAGGED' && !m.flagged) return false;
      if (filterMode.value === 'ATTACHMENTS' && !m.hasAttachments) return false;
      if ((onlyWithAttachments || searchOnlyAttachments.value) && !m.hasAttachments) return false;

      if (isGlobalSearchActive.value) {
        return true;
      }

      if (filenameTerms.length > 0) {
        const names = (m.attachmentNames || []).map((n) => n.toLowerCase());
        const allFilesMatched = filenameTerms.every((term) =>
          names.some((name) => name.includes(term) || (term.startsWith('.') && name.endsWith(term)))
        );
        if (!allFilesMatched) return false;
      }

      if (!textQuery) return true;
      const inSubject = m.subject.toLowerCase().includes(textQuery);
      const inFrom = m.from.some(
        (f) => f.name.toLowerCase().includes(textQuery) || f.address.toLowerCase().includes(textQuery)
      );
      const inTo = m.to.some(
        (t) => t.name.toLowerCase().includes(textQuery) || t.address.toLowerCase().includes(textQuery)
      );
      const folderName = getFolderDisplayName(m.folder).toLowerCase();
      const inAttachments = (m.attachmentNames || []).some((n) =>
        n.toLowerCase().includes(textQuery)
      );
      return inSubject || inFrom || inTo || folderName.includes(textQuery) || inAttachments;
    });
  });

  function getFolderDisplayName(folderPath: string): string {
    const folder = folders.value.find((f) => f.path === folderPath);
    if (!folder) return folderPath;
    switch (folder.specialUse) {
      case 'inbox':
        return L('Indbakke', 'Inbox');
      case 'sent':
        return L('Sendt', 'Sent');
      case 'drafts':
        return L('Kladder', 'Drafts');
      case 'templates':
        return L('Skabeloner', 'Templates');
      case 'trash':
        return L('Papirkurv', 'Trash');
      case 'archive':
        return L('Arkiv', 'Archive');
      case 'junk':
        return 'Spam';
      default:
        return folder.name || folderPath;
    }
  }

  function isDraftMessage(msg?: MailHeader | MailDetail | null): boolean {
    if (!msg) return false;
    if (msg.draft) return true;
    const folderObj = folders.value.find((f) => f.path === msg.folder);
    return folderObj?.specialUse === 'drafts';
  }

  const searchResults = computed<MailHeader[]>(() => {
    if (!hasActiveSearch.value) return [];
    return filteredMessages.value.slice(0, 12);
  });

  function notify(
    title: string,
    detail?: string,
    type: 'info' | 'success' | 'warning' | 'error' = 'info'
  ) {
    suiteStore.notify(title, detail, type);
  }

  function toPlainObject<T>(val: T): T {
    return JSON.parse(JSON.stringify(val)) as T;
  }

  function syncLocalAliasesCache(user: string, serverAliases: SenderAlias[]) {
    if (!user) return;
    const key = `${LOCAL_ALIASES_PREFIX}${user.toLowerCase().trim()}`;
    try {
      if (serverAliases.length > 0) {
        localStorage.setItem(key, JSON.stringify(serverAliases));
        aliases.value = serverAliases;
      } else {
        const cached = localStorage.getItem(key);
        if (cached) {
          aliases.value = JSON.parse(cached);
        }
      }
    } catch {
      aliases.value = serverAliases;
    }
  }

  function setupAutoRefreshTimer() {
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
    if (autoRefreshMinutes.value > 0 && typeof window !== 'undefined') {
      const intervalMs = autoRefreshMinutes.value * 60 * 1000;
      autoRefreshTimer = setInterval(() => {
        if (
          isAuthenticated.value &&
          isOnline.value &&
          !isSyncing.value &&
          !hasActiveSearch.value
        ) {
          void syncWithServer(true, true);
        }
      }, intervalMs);
    }
  }

  function setAutoRefreshMinutes(minutes: AutoRefreshMinutes) {
    suiteStore.setAutoRefreshMinutes(minutes);
  }

  async function refreshOfflineCachedCount() {
    try {
      offlineCachedCount.value = await db.mailDetails.count();
    } catch {
      // Ignorér IndexedDB fejl
    }
  }

  function resolveInboxPath(): string {
    const inbox =
      folders.value.find((f) => f.specialUse === 'inbox') ||
      folders.value.find((f) => f.path.toUpperCase() === 'INBOX');
    return inbox ? inbox.path : 'INBOX';
  }

  function seedInboxSnapshot(list: MailHeader[]) {
    const inboxFolder = folders.value.find((f) => f.path === resolveInboxPath());
    for (const msg of list) {
      knownInboxIds.add(msg.id);
    }
    hasSeededInboxSnapshot = true;
    lastInboxUnreadCount = inboxFolder ? inboxFolder.unreadMessages : list.filter((m) => !m.seen).length;
    lastInboxTotalCount = inboxFolder ? inboxFolder.totalMessages : list.length;
  }

  async function hydrateSession(user: string, serverAliases: SenderAlias[]) {
    setupAutoRefreshTimer();
    syncLocalAliasesCache(user, serverAliases);

    try {
      const cachedFolders = await db.mailFolders.toArray();
      if (cachedFolders.length > 0) {
        folders.value = cachedFolders;
      }
    } catch {
      // Ignorér IndexedDB fejl
    }

    await refreshOfflineCachedCount();
    if (folders.value.length > 0) {
      const inbox = folders.value.find((f) => f.specialUse === 'inbox') || folders.value[0];
      activeFolderPath.value = inbox ? inbox.path : 'INBOX';
      await loadFolderMessages(activeFolderPath.value, true);
    }

    if (suiteStore.browserOnline) {
      await syncWithServer(true);
    }
  }

  async function hydrateAfterLogin(res: {
    username: string;
    folders: MailFolder[];
    aliases: SenderAlias[];
  }) {
    setupAutoRefreshTimer();
    folders.value = res.folders;
    syncLocalAliasesCache(res.username, res.aliases || []);

    try {
      await db.mailFolders.clear();
      if (res.folders.length > 0) {
        await db.mailFolders.bulkPut(toPlainObject(res.folders));
      }
    } catch {
      // Ignorér IndexedDB fejl
    }

    await refreshOfflineCachedCount();
    const inbox = res.folders.find((f) => f.specialUse === 'inbox') || res.folders[0];
    activeFolderPath.value = inbox ? inbox.path : 'INBOX';
    await loadFolderMessages(activeFolderPath.value, true);
    if (activeFolderPath.value === resolveInboxPath()) {
      seedInboxSnapshot(messages.value);
    }
    void loadScheduledMails();
  }

  function resetState() {
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
    hasSeededInboxSnapshot = false;
    knownInboxIds.clear();
    notifiedMailIds.clear();
    lastInboxUnreadCount = 0;
    lastInboxTotalCount = 0;
    folders.value = [];
    messages.value = [];
    totalFolderMessages.value = 0;
    isLoadingMore.value = false;
    isLoadingAll.value = false;
    isEmptyingFolder.value = false;
    isCachingOffline.value = false;
    isClearingOfflineCache.value = false;
    offlineCachedCount.value = 0;
    offlineCacheProgress.value = { done: 0, total: 0 };
    selectedMessageIds.value = [];
    selectionAnchorId.value = null;
    selectionFocusId.value = null;
    activeMessageId.value = null;
    activeMessageDetail.value = null;
    aliases.value = [];
    scheduledMails.value = [];
    searchQuery.value = '';
    searchOnlyAttachments.value = false;
    isGlobalSearchActive.value = false;
    quota.value = null;
    isLoadingQuota.value = false;
    clearClipboard();
    undoStack.value = [];
    closeContextMenu();
    resolveMailConfirm(false);
  }

  function logout() {
    void suiteStore.logout();
  }

  async function syncWithServer(silent = false, isAutoBackground = false) {
    if (!isAuthenticated.value) return;
    isSyncing.value = true;
    try {
      const updatedFolders = await fetchFoldersApi();
      folders.value = updatedFolders;
      try {
        await db.mailFolders.clear();
        await db.mailFolders.bulkPut(toPlainObject(updatedFolders));
      } catch {
        // Ignorér IndexedDB cache-fejl
      }

      await loadFolderMessages(activeFolderPath.value, true, true);
      void loadScheduledMails();
      lastSyncedAt.value = new Date().toLocaleTimeString(dateLocale.value, {
        hour: '2-digit',
        minute: '2-digit'
      });
      suiteStore.reportMailcowStatus(true);

      const inboxPath = resolveInboxPath();
      const inboxFolder = folders.value.find((f) => f.path === inboxPath);
      let inboxMessages: MailHeader[] | null = null;

      if (activeFolderPath.value === inboxPath) {
        inboxMessages = messages.value;
      } else if (
        inboxFolder &&
        (!hasSeededInboxSnapshot ||
          inboxFolder.unreadMessages > lastInboxUnreadCount ||
          inboxFolder.totalMessages > lastInboxTotalCount)
      ) {
        try {
          const inboxRes = await fetchFolderMessagesApi({
            folder: inboxPath,
            limit: 20,
            page: 1
          });
          inboxMessages = inboxRes.messages;
          if (inboxRes.messages.length > 0) {
            await db.mailHeaders.bulkPut(toPlainObject(inboxRes.messages)).catch(() => {});
          }
        } catch {
          // Ignorér fejl ved baggrundstjek af indbakke
        }
      }

      if (inboxMessages !== null) {
        if (!hasSeededInboxSnapshot) {
          seedInboxSnapshot(inboxMessages);
        } else {
          if (isAutoBackground) {
            const newArrivals = inboxMessages.filter(
              (m) => !knownInboxIds.has(m.id) && !notifiedMailIds.has(m.id) && !m.seen
            );
            if (newArrivals.length > 0) {
              for (const item of newArrivals) {
                notifiedMailIds.add(item.id);
              }
              const firstSender = newArrivals[0].from?.[0]?.name || newArrivals[0].from?.[0]?.address || '';
              notify(
                L(`Ny e-mail (${newArrivals.length})`, `New email (${newArrivals.length})`),
                firstSender ? `${firstSender}: ${newArrivals[0].subject}` : newArrivals[0].subject,
                'info'
              );
              void sendNewMailNotification(newArrivals);
            }
          }
          for (const msg of inboxMessages) {
            knownInboxIds.add(msg.id);
          }
          lastInboxUnreadCount = inboxFolder
            ? inboxFolder.unreadMessages
            : inboxMessages.filter((m) => !m.seen).length;
          lastInboxTotalCount = inboxFolder
            ? inboxFolder.totalMessages
            : Math.max(lastInboxTotalCount, inboxMessages.length);
        }
      } else if (inboxFolder) {
        lastInboxUnreadCount = inboxFolder.unreadMessages;
        lastInboxTotalCount = inboxFolder.totalMessages;
      }

      if (!silent) {
        notify(
          L('Synkroniseret', 'Synced'),
          L('Mapper og e-mails er opdateret fra IMAP-serveren.', 'Folders and emails updated from the IMAP server.'),
          'success'
        );
      }

      if (!isAutoBackground || !quota.value) {
        void refreshQuota(true);
      }
    } catch (err: any) {
      suiteStore.reportMailcowStatus(false);
      if (!silent) {
        notify(
          L('Synkroniseringsfejl', 'Sync error'),
          err?.message || L('Kunne ikke kontakte IMAP-serveren.', 'Could not contact the IMAP server.'),
          'error'
        );
      }
    } finally {
      isSyncing.value = false;
    }
  }

  async function selectFolder(folderPath: string) {
    if (searchQuery.value.trim()) {
      searchQuery.value = '';
      isGlobalSearchActive.value = false;
    } else if (activeFolderPath.value === folderPath && messages.value.length > 0) {
      return;
    }
    activeFolderPath.value = folderPath;
    selectedMessageIds.value = [];
    selectionAnchorId.value = null;
    selectionFocusId.value = null;
    activeMessageId.value = null;
    activeMessageDetail.value = null;
    await loadFolderMessages(folderPath, false);
  }

  const hasMoreMessages = computed<boolean>(
    () =>
      !searchQuery.value.trim() &&
      !isGlobalSearchActive.value &&
      messages.value.length < totalFolderMessages.value
  );

  async function loadFolderMessages(
    folderPath: string,
    silent = false,
    preserveLoadedCount = false
  ) {
    if (!isAuthenticated.value) return;
    isSyncing.value = true;

    let loadedFromCache = false;
    try {
      const cached = await db.mailHeaders.where('folder').equals(folderPath).toArray();
      if (activeFolderPath.value === folderPath) {
        if (cached.length > 0) {
          cached.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
          messages.value = cached;
          totalFolderMessages.value = Math.max(totalFolderMessages.value, cached.length);
          loadedFromCache = true;
        } else if (!suiteStore.isOnline) {
          messages.value = [];
          totalFolderMessages.value = 0;
        }
      }
    } catch {
      // Ignorér
    }

    if (!suiteStore.browserOnline) {
      isSyncing.value = false;
      return;
    }

    try {
      const requestLimit = preserveLoadedCount
        ? Math.min(1000, Math.max(MAIL_PAGE_SIZE, messages.value.length))
        : MAIL_PAGE_SIZE;
      const res = await fetchFolderMessagesApi({
        folder: folderPath,
        limit: requestLimit,
        page: 1
      });
      if (activeFolderPath.value !== folderPath) return;

      messages.value = res.messages;
      totalFolderMessages.value = res.total;
      suiteStore.reportMailcowStatus(true);

      try {
        if (res.messages.length >= res.total) {
          await db.mailHeaders.where('folder').equals(folderPath).delete();
        }
        if (res.messages.length > 0) {
          await db.mailHeaders.bulkPut(toPlainObject(res.messages));
        }
      } catch {
        // Ignorér
      }

      const folderObj = folders.value.find((f) => f.path === folderPath);
      if (folderObj) {
        folderObj.totalMessages = res.total;
        folderObj.unreadMessages = res.unread;
      }
    } catch (err: any) {
      suiteStore.reportMailcowStatus(false);
      if (!silent && !loadedFromCache) {
        notify(
          L('Kunne ikke hente mappe', 'Could not load folder'),
          err?.message || L('Fejl ved læsning af IMAP-mappe.', 'Error reading IMAP folder.'),
          'error'
        );
      }
    } finally {
      isSyncing.value = false;
    }
  }

  async function loadMoreMessages(batchSize = MAIL_PAGE_SIZE): Promise<boolean> {
    if (!isAuthenticated.value || !hasMoreMessages.value || isLoadingMore.value || isSyncing.value) {
      return false;
    }
    const targetFolder = activeFolderPath.value;
    const safeBatch = Math.min(1000, Math.max(20, Number(batchSize || MAIL_PAGE_SIZE)));
    isLoadingMore.value = true;
    try {
      const res = await fetchFolderMessagesApi({
        folder: targetFolder,
        limit: safeBatch,
        offset: messages.value.length
      });
      if (activeFolderPath.value !== targetFolder) return false;

      const byId = new Map<string, MailHeader>();
      for (const m of messages.value) byId.set(m.id, m);
      for (const m of res.messages) byId.set(m.id, m);

      const merged = Array.from(byId.values()).sort((a, b) => {
        const diff = new Date(b.date).getTime() - new Date(a.date).getTime();
        return diff !== 0 ? diff : b.uid - a.uid;
      });
      const grew = merged.length > messages.value.length;
      messages.value = merged;

      if (res.messages.length === 0 || !grew) {
        totalFolderMessages.value = merged.length;
      } else {
        totalFolderMessages.value = res.total;
      }

      try {
        if (res.messages.length > 0) {
          await db.mailHeaders.bulkPut(toPlainObject(res.messages));
        }
      } catch {
        // Ignorér
      }

      return grew && res.messages.length > 0;
    } catch (err: any) {
      notify(
        L('Kunne ikke indlæse flere', 'Could not load more'),
        err?.message || L('Fejl ved hentning af ældre e-mails.', 'Error fetching older emails.'),
        'error'
      );
      return false;
    } finally {
      isLoadingMore.value = false;
    }
  }

  async function loadAllMessages() {
    if (
      !isAuthenticated.value ||
      !hasMoreMessages.value ||
      isLoadingMore.value ||
      isLoadingAll.value ||
      isSyncing.value
    ) {
      return;
    }
    const targetFolder = activeFolderPath.value;
    isLoadingAll.value = true;
    try {
      while (
        hasMoreMessages.value &&
        activeFolderPath.value === targetFolder &&
        messages.value.length < 10000
      ) {
        const loaded = await loadMoreMessages(500);
        if (!loaded) break;
      }
    } finally {
      isLoadingAll.value = false;
    }
  }

  async function emptyFolder(folderPath?: string) {
    const targetPath = folderPath || activeFolderPath.value;
    const folderObj = folders.value.find((f) => f.path === targetPath);
    if (!folderObj || (folderObj.specialUse !== 'trash' && folderObj.specialUse !== 'junk')) {
      notify(
        L('Ikke tilladt', 'Not allowed'),
        L('Kun Papirkurv og Spam kan tømmes helt.', 'Only Trash and Spam can be emptied completely.'),
        'warning'
      );
      return;
    }
    const displayName = getFolderDisplayName(folderObj.path);
    const countLabel =
      folderObj.totalMessages > 0 ? ` (${folderObj.totalMessages} ${L('e-mail(s)', 'email(s)')})` : '';
    const starredInFolder = messages.value.filter((m) => m.folder === targetPath && m.flagged).length;
    const confirmed = await requestMailConfirm({
      title: L(`Tøm "${displayName}"${countLabel}?`, `Empty "${displayName}"${countLabel}?`),
      message:
        starredInFolder > 0
          ? L(
              `Mappen indeholder mindst ${starredInFolder} stjernemarkeret/stjernemarkerede e-mail(s). Er du sikker på, at du vil tømme hele mappen?`,
              `This folder contains at least ${starredInFolder} starred email(s). Are you sure you want to empty the entire folder?`
            )
          : L(
              `Er du sikker på, at du vil slette alle e-mails i "${displayName}" permanent?`,
              `Are you sure you want to permanently delete all emails in "${displayName}"?`
            ),
      detail: L(
        'Alle e-mails i mappen slettes permanent og kan ikke fortrydes.',
        'All emails in this folder will be permanently deleted and cannot be undone.'
      ),
      starredCount: starredInFolder,
      confirmLabel: L('Tøm permanent', 'Empty permanently'),
      cancelLabel: L('Annuller', 'Cancel'),
      tone: 'danger'
    });
    if (!confirmed) return;

    isEmptyingFolder.value = true;
    try {
      const res = await emptyFolderApi(targetPath);
      try {
        await db.mailHeaders.where('folder').equals(targetPath).delete();
      } catch {
        // Ignorér
      }

      folderObj.totalMessages = 0;
      folderObj.unreadMessages = 0;

      if (activeFolderPath.value === targetPath) {
        messages.value = [];
        totalFolderMessages.value = 0;
        selectedMessageIds.value = [];
        selectionAnchorId.value = null;
        selectionFocusId.value = null;
        activeMessageId.value = null;
        activeMessageDetail.value = null;
      }

      notify(
        folderObj.specialUse === 'trash' ? L('Papirkurv tømt', 'Trash emptied') : L('Spam tømt', 'Spam emptied'),
        L(`${res.deletedCount} e-mail(s) blev slettet permanent.`, `${res.deletedCount} email(s) permanently deleted.`),
        'success'
      );
      void fetchFoldersApi().then((f) => (folders.value = f));
    } catch (err: any) {
      notify(
        L('Kunne ikke tømme mappe', 'Could not empty folder'),
        err?.message || L('Fejl ved tømning af mappe.', 'Error emptying folder.'),
        'error'
      );
    } finally {
      isEmptyingFolder.value = false;
    }
  }

  async function refreshQuota(silent = true) {
    if (!isAuthenticated.value || !isOnline.value) return;
    isLoadingQuota.value = true;
    try {
      quota.value = await fetchMailQuotaApi();
    } catch (err: any) {
      if (!silent) {
        notify(
          L('Kunne ikke hente lagerplads', 'Could not fetch server storage'),
          err?.message || L('Fejl ved hentning af serverkvote.', 'Error fetching server quota.'),
          'warning'
        );
      }
    } finally {
      isLoadingQuota.value = false;
    }
  }

  function openSearchResultsInList(
    queryText: string,
    onlyAttachments: boolean,
    results: MailHeader[]
  ) {
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    const nextQ = queryText.trim();
    const changed =
      searchQuery.value !== nextQ || searchOnlyAttachments.value !== onlyAttachments;
    skipNextSearchWatch = changed;
    searchQuery.value = nextQ;
    searchOnlyAttachments.value = onlyAttachments;
    isGlobalSearchActive.value = true;
    messages.value = [...results];
    selectedMessageIds.value = [];
  }

  async function runServerSearch(silent = false) {
    const q = searchQuery.value.trim();
    const onlyAtt = searchOnlyAttachments.value;
    if (!q && !onlyAtt) {
      isGlobalSearchActive.value = false;
      await loadFolderMessages(activeFolderPath.value, true);
      return;
    }
    isSyncing.value = true;
    try {
      const res = await fetchFolderMessagesApi({
        folder: activeFolderPath.value,
        searchQuery: q,
        searchAllFolders: true,
        onlyWithAttachments: onlyAtt,
        limit: 150
      });
      if (searchQuery.value.trim() === q && searchOnlyAttachments.value === onlyAtt) {
        isGlobalSearchActive.value = true;
        messages.value = res.messages;
        if (!silent) {
          notify(
            L('Søgning i alle mapper', 'Search across all folders'),
            L(
              `Fandt ${res.messages.length} e-mail(s) på tværs af alle mapper (inkl. Papirkurv).`,
              `Found ${res.messages.length} email(s) across all folders (incl. Trash).`
            ),
            'info'
          );
        }
      }
    } catch (err: any) {
      if (!silent) {
        notify(
          L('Søgefejl', 'Search error'),
          err?.message || L('Kunne ikke udføre søgning på serveren.', 'Could not search on the server.'),
          'error'
        );
      }
    } finally {
      isSyncing.value = false;
    }
  }

  async function openMessage(msg: MailHeader, addToSelection = false) {
    if (addToSelection) {
      if (selectedMessageIds.value.includes(msg.id)) {
        selectedMessageIds.value = selectedMessageIds.value.filter((id) => id !== msg.id);
      } else {
        selectedMessageIds.value = [...selectedMessageIds.value, msg.id];
      }
      selectionAnchorId.value = msg.id;
      selectionFocusId.value = msg.id;
      return;
    }

    selectedMessageIds.value = [msg.id];
    selectionAnchorId.value = msg.id;
    selectionFocusId.value = msg.id;
    activeMessageId.value = msg.id;

    let hasCachedDetail = false;
    try {
      const cachedDetail = await db.mailDetails.get(msg.id);
      if (activeMessageId.value !== msg.id) return;
      if (cachedDetail) {
        activeMessageDetail.value = cachedDetail;
        hasCachedDetail = true;
      } else {
        activeMessageDetail.value = null;
      }
    } catch {
      if (activeMessageId.value !== msg.id) return;
    }

    if (!suiteStore.isOnline) {
      if (!hasCachedDetail) {
        notify(
          L('Ikke gemt til offline', 'Not saved for offline'),
          L('Denne e-mail er endnu ikke hentet til lokal offline-visning.', 'This email has not yet been downloaded for local offline viewing.'),
          'warning'
        );
      }
      return;
    }

    isLoadingMessage.value = true;
    try {
      const detail = await fetchMessageDetailApi(msg.folder, msg.uid, true);
      if (activeMessageId.value !== msg.id) return;
      activeMessageDetail.value = detail;
      suiteStore.reportMailcowStatus(true);

      const idx = messages.value.findIndex((m) => m.id === msg.id);
      if (idx >= 0 && !messages.value[idx].seen) {
        messages.value[idx].seen = true;
        const folderObj = folders.value.find((f) => f.path === msg.folder);
        if (folderObj && folderObj.unreadMessages > 0) {
          folderObj.unreadMessages -= 1;
        }
      }

      try {
        await db.mailDetails.put(toPlainObject(detail));
        if (idx >= 0) {
          await db.mailHeaders.put(toPlainObject(messages.value[idx]));
        }
        await refreshOfflineCachedCount();
      } catch {
        // Ignorér
      }
    } catch (err: any) {
      suiteStore.reportMailcowStatus(false);
      if (activeMessageId.value === msg.id && !hasCachedDetail) {
        notify(
          L('Fejl ved åbning af mail', 'Error opening email'),
          err?.message || L('Kunne ikke hente beskedens indhold.', 'Could not fetch message content.'),
          'error'
        );
      }
    } finally {
      if (activeMessageId.value === msg.id) {
        isLoadingMessage.value = false;
      }
    }
  }

  function clearActiveMessage() {
    activeMessageId.value = null;
    activeMessageDetail.value = null;
    selectedMessageIds.value = [];
    selectionAnchorId.value = null;
    selectionFocusId.value = null;
  }

  async function openMessageByRef(folderPath?: string, uid?: number, messageId?: string) {
    if (!isAuthenticated.value) return;
    const targetFolder = folderPath || resolveInboxPath();
    if (activeFolderPath.value !== targetFolder || messages.value.length === 0) {
      await selectFolder(targetFolder);
    }

    const findTarget = () =>
      messages.value.find(
        (m) =>
          (typeof messageId === 'string' && messageId && m.id === messageId) ||
          (typeof uid === 'number' && Number.isFinite(uid) && m.uid === uid)
      );

    let target = findTarget();
    if (!target && suiteStore.isOnline) {
      await loadFolderMessages(targetFolder, true, false);
      target = findTarget();
    }
    if (target) {
      await openMessage(target, false);
    }
  }

  async function prefetchFolderForOffline(limit = 50): Promise<number> {
    if (!isAuthenticated.value || !suiteStore.isOnline || isCachingOffline.value) return 0;
    const candidates = messages.value.slice(0, Math.max(1, limit));
    if (candidates.length === 0) return 0;

    isCachingOffline.value = true;
    try {
      const existingKeys = new Set<string>();
      const existingList = await db.mailDetails.bulkGet(candidates.map((m) => m.id));
      for (const item of existingList) {
        if (item?.id) existingKeys.add(item.id);
      }

      const missing = candidates.filter((m) => !existingKeys.has(m.id));
      if (missing.length === 0) {
        await refreshOfflineCachedCount();
        notify(
          L('Allerede klar til offline', 'Already ready for offline'),
          L(
            `De seneste ${candidates.length} e-mail(s) i denne mappe er allerede gemt lokalt.`,
            `The latest ${candidates.length} email(s) in this folder are already saved locally.`
          ),
          'info'
        );
        return 0;
      }

      offlineCacheProgress.value = { done: 0, total: missing.length };
      let nextIndex = 0;
      let savedCount = 0;
      const concurrency = Math.min(3, missing.length);

      const worker = async () => {
        while (nextIndex < missing.length) {
          const item = missing[nextIndex++];
          try {
            // markSeen=false så ulæste e-mails ikke markeres som læst under offline-caching
            const detail = await fetchMessageDetailApi(item.folder, item.uid, false);
            await db.mailDetails.put(toPlainObject(detail));
            savedCount++;
          } catch {
            // Ignorér enkelte fejlede beskeder og fortsæt
          } finally {
            offlineCacheProgress.value = {
              done: offlineCacheProgress.value.done + 1,
              total: missing.length
            };
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      await refreshOfflineCachedCount();
      notify(
        L('Offline-cache opdateret', 'Offline cache updated'),
        L(
          `Gemte ${savedCount} e-mail(s) lokalt på denne enhed (i alt ${offlineCachedCount.value} cached).`,
          `Saved ${savedCount} email(s) locally on this device (${offlineCachedCount.value} total cached).`
        ),
        'success'
      );
      return savedCount;
    } finally {
      isCachingOffline.value = false;
    }
  }

  async function clearOfflineMailCache(options?: {
    keepLatestCount?: number;
  }): Promise<void> {
    if (isClearingOfflineCache.value) return;
    const keepLatestCount = Math.max(0, options?.keepLatestCount ?? 50);

    isClearingOfflineCache.value = true;
    try {
      const keptHeaders =
        keepLatestCount > 0 ? toPlainObject(messages.value.slice(0, keepLatestCount)) : [];

      await db.transaction('rw', [db.mailDetails, db.mailHeaders], async () => {
        await db.mailDetails.clear();
        await db.mailHeaders.clear();
        if (keptHeaders.length > 0) {
          await db.mailHeaders.bulkPut(keptHeaders);
        }
      });

      offlineCacheProgress.value = { done: 0, total: 0 };
      await refreshOfflineCachedCount();

      notify(
        L('Offline-mailcache ryddet', 'Offline mail cache cleared'),
        keepLatestCount > 0
          ? L(
              `Alle lokalt gemte e-mailtekster blev slettet (beholder maks. ${keepLatestCount} overskrifter i aktiv mappe).`,
              `All locally saved email bodies were deleted (keeping max ${keepLatestCount} headers in the active folder).`
            )
          : L(
              'Al lokal offline-mailcache er nu slettet fra enheden.',
              'All local offline mail cache has been deleted from this device.'
            ),
        'success'
      );
    } catch (err: any) {
      notify(
        L('Kunne ikke rydde offline-cache', 'Could not clear offline cache'),
        err?.message || L('Fejl ved rydning af lokal database.', 'Error clearing local database.'),
        'error'
      );
    } finally {
      isClearingOfflineCache.value = false;
    }
  }

  function selectMessageRange(targetMsg: MailHeader) {
    const list = filteredMessages.value;
    const anchorId =
      selectionAnchorId.value ||
      activeMessageId.value ||
      selectedMessageIds.value[0] ||
      null;

    if (!anchorId) {
      selectedMessageIds.value = [targetMsg.id];
      selectionAnchorId.value = targetMsg.id;
      selectionFocusId.value = targetMsg.id;
      return;
    }

    const startIdx = list.findIndex((m) => m.id === anchorId);
    const endIdx = list.findIndex((m) => m.id === targetMsg.id);
    if (startIdx === -1 || endIdx === -1) {
      selectedMessageIds.value = [targetMsg.id];
      selectionAnchorId.value = targetMsg.id;
      selectionFocusId.value = targetMsg.id;
      return;
    }

    const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
    selectedMessageIds.value = list.slice(from, to + 1).map((m) => m.id);
    selectionAnchorId.value = list[startIdx].id;
    selectionFocusId.value = targetMsg.id;
  }

  function selectAllInCurrentList() {
    selectedMessageIds.value = filteredMessages.value.map((m) => m.id);
    if (filteredMessages.value.length > 0) {
      selectionAnchorId.value = filteredMessages.value[0].id;
      selectionFocusId.value = filteredMessages.value[filteredMessages.value.length - 1].id;
    }
  }

  function navigateSelection(delta: 1 | -1, extendSelection = false) {
    const list = filteredMessages.value;
    if (list.length === 0) return;

    if (extendSelection) {
      const currentFocusId =
        selectionFocusId.value ||
        activeMessageId.value ||
        selectedMessageIds.value[selectedMessageIds.value.length - 1] ||
        null;
      const currentFocusIdx = currentFocusId
        ? list.findIndex((m) => m.id === currentFocusId)
        : -1;

      if (currentFocusIdx === -1) {
        const initial = delta > 0 ? list[0] : list[list.length - 1];
        selectionAnchorId.value = initial.id;
        selectionFocusId.value = initial.id;
        selectedMessageIds.value = [initial.id];
        return;
      }

      const anchorId = selectionAnchorId.value || list[currentFocusIdx].id;
      const anchorIdx = list.findIndex((m) => m.id === anchorId);
      const effectiveAnchorIdx = anchorIdx === -1 ? currentFocusIdx : anchorIdx;
      const nextFocusIdx = Math.max(0, Math.min(list.length - 1, currentFocusIdx + delta));

      const [from, to] =
        effectiveAnchorIdx < nextFocusIdx
          ? [effectiveAnchorIdx, nextFocusIdx]
          : [nextFocusIdx, effectiveAnchorIdx];

      selectionAnchorId.value = list[effectiveAnchorIdx].id;
      selectionFocusId.value = list[nextFocusIdx].id;
      selectedMessageIds.value = list.slice(from, to + 1).map((m) => m.id);
      return;
    }

    const currentId =
      selectionFocusId.value || activeMessageId.value || selectedMessageIds.value[0];
    const currentIdx = list.findIndex((m) => m.id === currentId);
    const nextIdx =
      currentIdx === -1 ? 0 : Math.max(0, Math.min(list.length - 1, currentIdx + delta));
    const target = list[nextIdx];
    if (target) {
      void openMessage(target, false);
    }
  }

  function pushUndoAction(action: Omit<MailUndoAction, 'id' | 'createdAt'>) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const entry: MailUndoAction = {
      ...action,
      id,
      createdAt: Date.now()
    };
    undoStack.value.push(entry);
    setTimeout(() => {
      undoStack.value = undoStack.value.filter((u) => u.id !== id);
    }, UNDO_TTL_MS);
  }

  async function triggerUndo() {
    const latest = undoStack.value.pop();
    if (!latest) return;

    try {
      if (latest.type === 'FLAGS' && latest.previousSeen !== undefined) {
        await updateFlagsApi({
          folder: latest.sourceFolder,
          uids: latest.uids,
          seen: latest.previousSeen
        });
        await loadFolderMessages(activeFolderPath.value, true, true);
        notify(L('Fortrudt (Ctrl+Z)', 'Undone (Ctrl+Z)'), latest.label, 'info');
      } else if (latest.type === 'TRANSFER' && latest.targetFolder) {
        await selectFolder(latest.targetFolder);
        notify(
          L('Åbnede mål-mappen', 'Opened target folder'),
          L(
            `Beskederne ligger i "${getFolderDisplayName(latest.targetFolder)}" og kan flyttes tilbage med Ctrl+X / Ctrl+V.`,
            `Messages are in "${getFolderDisplayName(latest.targetFolder)}" and can be moved back with Ctrl+X / Ctrl+V.`
          ),
          'info'
        );
      }
    } catch (err: any) {
      notify(
        L('Kunne ikke fortryde', 'Could not undo'),
        err?.message || L('Handling kunne ikke fortrydes.', 'Action could not be undone.'),
        'error'
      );
    }
  }

  async function toggleSeenForMessages(msgs: MailHeader[], forceSeen?: boolean) {
    if (msgs.length === 0) return;
    const folder = msgs[0].folder;
    const uids = msgs.map((m) => m.uid);
    const newSeen = forceSeen !== undefined ? forceSeen : !msgs[0].seen;

    try {
      await updateFlagsApi({ folder, uids, seen: newSeen });
      for (const m of msgs) {
        const found = messages.value.find((item) => item.id === m.id);
        if (found) found.seen = newSeen;
        if (activeMessageDetail.value?.id === m.id) {
          activeMessageDetail.value.seen = newSeen;
        }
      }
      pushUndoAction({
        label: newSeen ? L('Markeret som læst', 'Marked as read') : L('Markeret som ulæst', 'Marked as unread'),
        type: 'FLAGS',
        sourceFolder: folder,
        uids,
        previousSeen: !newSeen
      });
      void fetchFoldersApi().then((f) => (folders.value = f));
    } catch (err: any) {
      notify(
        L('Fejl', 'Error'),
        err?.message || L('Kunne ikke ændre læst-status.', 'Could not update read status.'),
        'error'
      );
    }
  }

  async function markFolderAllAsRead(folderPath: string) {
    isSyncing.value = true;
    try {
      const res = await markAllFolderMessagesAsReadApi(folderPath);
      const folderObj = folders.value.find((f) => f.path === folderPath);
      const folderName = getFolderDisplayName(folderPath);
      if (folderObj) {
        folderObj.unreadMessages = 0;
      }

      if (activeFolderPath.value === folderPath) {
        messages.value = messages.value.map((m) => ({ ...m, seen: true }));
        if (activeMessageDetail.value && activeMessageDetail.value.folder === folderPath) {
          activeMessageDetail.value.seen = true;
        }
      }

      notify(
        L('Mappe markeret som læst', 'Folder marked as read'),
        res.markedCount > 0
          ? L(
              `${res.markedCount} e-mail(s) i "${folderName}" blev markeret som læst.`,
              `${res.markedCount} email(s) in "${folderName}" marked as read.`
            )
          : L(
              `Alle e-mails i "${folderName}" var allerede læst.`,
              `All emails in "${folderName}" were already read.`
            ),
        'success'
      );
      void fetchFoldersApi().then((f) => (folders.value = f));
    } catch (err: any) {
      notify(
        L('Fejl', 'Error'),
        err?.message || L('Kunne ikke markere mappen som læst.', 'Could not mark folder as read.'),
        'error'
      );
    } finally {
      isSyncing.value = false;
    }
  }

  async function toggleFlaggedForMessages(msgs: MailHeader[]) {
    if (msgs.length === 0) return;
    const folder = msgs[0].folder;
    const uids = msgs.map((m) => m.uid);
    const newFlagged = !msgs[0].flagged;

    try {
      await updateFlagsApi({ folder, uids, flagged: newFlagged });
      for (const m of msgs) {
        const found = messages.value.find((item) => item.id === m.id);
        if (found) found.flagged = newFlagged;
        if (activeMessageDetail.value?.id === m.id) {
          activeMessageDetail.value.flagged = newFlagged;
        }
      }
    } catch (err: any) {
      notify(
        L('Fejl', 'Error'),
        err?.message || L('Kunne ikke ændre stjernemarkering.', 'Could not update star status.'),
        'error'
      );
    }
  }

  function copyOrCutSelection(mode: 'COPY' | 'CUT', explicitMessages?: MailHeader[]) {
    const selected =
      explicitMessages || messages.value.filter((m) => selectedMessageIds.value.includes(m.id));

    if (selected.length === 0) {
      notify(
        L('Ingen e-mails valgt', 'No emails selected'),
        L('Klik på én eller flere e-mails først.', 'Click one or more emails first.'),
        'warning'
      );
      return;
    }

    clipboard.value = {
      mode,
      sourceFolder: selected[0].folder,
      messages: selected
    };

    notify(
      mode === 'CUT'
        ? L(`${selected.length} e-mail(s) klippet (Ctrl+X)`, `${selected.length} email(s) cut (Ctrl+X)`)
        : L(`${selected.length} e-mail(s) kopieret (Ctrl+C)`, `${selected.length} email(s) copied (Ctrl+C)`),
      L(
        'Vælg en mål-mappe i sidepanelet og tryk Ctrl+V (eller klik Indsæt).',
        'Select a target folder in the sidebar and press Ctrl+V (or click Paste).'
      ),
      'info'
    );
  }

  function clearClipboard() {
    clipboard.value = {
      mode: null,
      sourceFolder: '',
      messages: []
    };
  }

  async function pasteClipboardToFolder(targetFolderPath?: string) {
    const target = targetFolderPath || activeFolderPath.value;
    const { mode, sourceFolder, messages: clipMsgs } = clipboard.value;

    if (!mode || clipMsgs.length === 0) return;
    if (sourceFolder === target && mode === 'CUT') {
      notify(
        L('Samme mappe', 'Same folder'),
        L('Beskederne ligger allerede i denne mappe.', 'These messages are already in this folder.'),
        'warning'
      );
      return;
    }

    const targetFolderObj = folders.value.find((f) => f.path === target);
    if (mode === 'CUT' && targetFolderObj?.specialUse === 'trash') {
      const confirmed = await confirmStarredMoveToTrash(clipMsgs);
      if (!confirmed) return;
    }

    const uids = clipMsgs.map((m) => m.uid);
    isSyncing.value = true;
    try {
      await transferMessagesApi({
        sourceFolder,
        targetFolder: target,
        uids,
        mode: mode === 'CUT' ? 'MOVE' : 'COPY'
      });

      const targetName = getFolderDisplayName(target);
      notify(
        mode === 'CUT' ? L('E-mails flyttet (Ctrl+V)', 'Emails moved (Ctrl+V)') : L('E-mails kopieret (Ctrl+V)', 'Emails copied (Ctrl+V)'),
        mode === 'CUT'
          ? L(`${uids.length} e-mail(s) blev flyttet til "${targetName}".`, `${uids.length} email(s) moved to "${targetName}".`)
          : L(`${uids.length} e-mail(s) blev kopieret til "${targetName}".`, `${uids.length} email(s) copied to "${targetName}".`),
        'success'
      );

      if (mode === 'CUT') {
        pushUndoAction({
          label: L(`Flyttede ${uids.length} e-mail(s) til ${targetName}`, `Moved ${uids.length} email(s) to ${targetName}`),
          type: 'TRANSFER',
          sourceFolder,
          targetFolder: target,
          uids
        });
        clearClipboard();
      }

      await syncWithServer(true);
    } catch (err: any) {
      notify(
        L('Fejl ved indsæt', 'Paste error'),
        err?.message || L('Kunne ikke overføre e-mails.', 'Could not transfer emails.'),
        'error'
      );
    } finally {
      isSyncing.value = false;
    }
  }

  function removeMessagesFromActiveList(
    idSet: Set<string>,
    options?: { selectNextIfActiveRemoved?: boolean }
  ) {
    const wasActiveRemoved = Boolean(activeMessageId.value && idSet.has(activeMessageId.value));
    let nextMessageToOpen: MailHeader | null = null;
    if (wasActiveRemoved && options?.selectNextIfActiveRemoved) {
      const currentList = filteredMessages.value;
      const activeIdx = currentList.findIndex((m) => m.id === activeMessageId.value);
      if (activeIdx >= 0) {
        nextMessageToOpen =
          currentList.slice(activeIdx + 1).find((m) => !idSet.has(m.id)) ||
          currentList
            .slice(0, activeIdx)
            .reverse()
            .find((m) => !idSet.has(m.id)) ||
          null;
      }
    }

    const beforeLen = messages.value.length;
    messages.value = messages.value.filter((m) => !idSet.has(m.id));
    const removedCount = beforeLen - messages.value.length;
    if (removedCount > 0 && !searchQuery.value.trim() && !isGlobalSearchActive.value) {
      totalFolderMessages.value = Math.max(
        messages.value.length,
        totalFolderMessages.value - removedCount
      );
    }

    if (wasActiveRemoved) {
      if (nextMessageToOpen) {
        void openMessage(nextMessageToOpen, false);
        return;
      }
      activeMessageId.value = null;
      activeMessageDetail.value = null;
    }

    if (selectionAnchorId.value && idSet.has(selectionAnchorId.value)) {
      selectionAnchorId.value = null;
    }
    if (selectionFocusId.value && idSet.has(selectionFocusId.value)) {
      selectionFocusId.value = null;
    }
    selectedMessageIds.value = selectedMessageIds.value.filter((id) => !idSet.has(id));
  }

  function refreshFoldersAndSyncTotal() {
    void fetchFoldersApi()
      .then((f) => {
        folders.value = f;
        if (!searchQuery.value.trim() && !isGlobalSearchActive.value) {
          const active = f.find((item) => item.path === activeFolderPath.value);
          if (active) {
            totalFolderMessages.value = Math.max(messages.value.length, active.totalMessages);
          }
        }
      })
      .catch(() => {});
  }

  async function moveMessagesToFolder(msgs: MailHeader[], targetFolderPath: string) {
    if (msgs.length === 0) return;
    const sourceFolder = msgs[0].folder;
    if (sourceFolder === targetFolderPath) return;

    const targetFolderObj = folders.value.find((f) => f.path === targetFolderPath);
    if (targetFolderObj?.specialUse === 'trash') {
      const confirmed = await confirmStarredMoveToTrash(msgs);
      if (!confirmed) return;
    }

    const uids = msgs.map((m) => m.uid);
    isSyncing.value = true;
    try {
      await transferMessagesApi({
        sourceFolder,
        targetFolder: targetFolderPath,
        uids,
        mode: 'MOVE'
      });

      const idSet = new Set(msgs.map((m) => m.id));
      removeMessagesFromActiveList(idSet, { selectNextIfActiveRemoved: true });
      void db.mailHeaders.bulkDelete(Array.from(idSet)).catch(() => {});

      const targetName = getFolderDisplayName(targetFolderPath);
      pushUndoAction({
        label: L(`Flyttede ${uids.length} e-mail(s) til ${targetName}`, `Moved ${uids.length} email(s) to ${targetName}`),
        type: 'TRANSFER',
        sourceFolder,
        targetFolder: targetFolderPath,
        uids
      });

      notify(
        L('Flyttet', 'Moved'),
        L(`${uids.length} e-mail(s) flyttet til "${targetName}".`, `${uids.length} email(s) moved to "${targetName}".`),
        'success'
      );
      refreshFoldersAndSyncTotal();
    } catch (err: any) {
      notify(
        L('Fejl ved flytning', 'Move error'),
        err?.message || L('Kunne ikke flytte e-mails.', 'Could not move emails.'),
        'error'
      );
    } finally {
      isSyncing.value = false;
    }
  }

  async function archiveMessages(explicitMessages?: MailHeader[]) {
    const selected =
      explicitMessages && explicitMessages.length > 0
        ? explicitMessages
        : messages.value.filter((m) => selectedMessageIds.value.includes(m.id));
    const targets =
      selected.length > 0
        ? selected
        : activeMessageDetail.value
          ? [activeMessageDetail.value]
          : [];

    if (targets.length === 0) return;

    let targetArchive = archiveFolder.value;
    if (!targetArchive) {
      try {
        await createFolderApi('Archive');
        const updatedFolders = await fetchFoldersApi();
        folders.value = updatedFolders;
        targetArchive = archiveFolder.value;
      } catch (err: any) {
        notify(
          L('Arkiv-mappe ikke fundet', 'Archive folder not found'),
          err?.message ||
            L(
              'Kunne ikke finde eller oprette en Arkiv-mappe på mailserveren.',
              'Could not find or create an Archive folder on the mail server.'
            ),
          'error'
        );
        return;
      }
    }

    if (!targetArchive) {
      notify(
        L('Arkiv-mappe ikke fundet', 'Archive folder not found'),
        L(
          'Opret en mappe med navnet "Arkiv" eller "Archive" for at kunne arkivere e-mails.',
          'Create a folder named "Archive" to archive emails.'
        ),
        'warning'
      );
      return;
    }

    const toArchive = targets.filter((m) => m.folder !== targetArchive!.path);
    if (toArchive.length === 0) {
      notify(
        L('Allerede arkiveret', 'Already archived'),
        L('Valgte e-mail(s) ligger allerede i Arkiv.', 'Selected email(s) are already in Archive.'),
        'info'
      );
      return;
    }

    const byFolder = new Map<string, number[]>();
    for (const m of toArchive) {
      const list = byFolder.get(m.folder) || [];
      list.push(m.uid);
      byFolder.set(m.folder, list);
    }

    isSyncing.value = true;
    try {
      const movedBackups: Array<{ folder: string; uids: number[] }> = [];
      for (const [folderPath, folderUids] of byFolder.entries()) {
        await transferMessagesApi({
          sourceFolder: folderPath,
          targetFolder: targetArchive.path,
          uids: folderUids,
          mode: 'MOVE'
        });
        movedBackups.push({ folder: folderPath, uids: folderUids });
      }

      const ids = toArchive.map((m) => m.id);
      const idSet = new Set(ids);
      removeMessagesFromActiveList(idSet, { selectNextIfActiveRemoved: true });
      void db.mailHeaders.bulkDelete(ids).catch(() => {});

      const targetName = getFolderDisplayName(targetArchive.path);
      if (movedBackups.length === 1) {
        pushUndoAction({
          label: L(`Arkiverede ${toArchive.length} e-mail(s)`, `Archived ${toArchive.length} email(s)`),
          type: 'TRANSFER',
          sourceFolder: movedBackups[0].folder,
          targetFolder: targetArchive.path,
          uids: movedBackups[0].uids
        });
      }

      notify(
        L('Arkiveret', 'Archived'),
        L(
          `${toArchive.length} e-mail(s) flyttet til "${targetName}".`,
          `${toArchive.length} email(s) moved to "${targetName}".`
        ),
        'success'
      );
      refreshFoldersAndSyncTotal();
    } catch (err: any) {
      notify(
        L('Arkivering mislykkedes', 'Archive failed'),
        err?.message || L('Kunne ikke arkivere e-mails.', 'Could not archive emails.'),
        'error'
      );
    } finally {
      isSyncing.value = false;
    }
  }

  async function deleteSelectedMessages(explicitMessages?: MailHeader[], forcePermanent = false) {
    const selected =
      explicitMessages && explicitMessages.length > 0
        ? explicitMessages
        : messages.value.filter((m) => selectedMessageIds.value.includes(m.id));
    const targets =
      selected.length > 0
        ? selected
        : activeMessageDetail.value
          ? [activeMessageDetail.value]
          : [];

    if (targets.length === 0) return;

    const trashFolderPaths = new Set(
      folders.value.filter((f) => f.specialUse === 'trash').map((f) => f.path)
    );
    const allAlreadyInTrash = targets.every((m) => trashFolderPaths.has(m.folder));
    const needsPermanentConfirm =
      forcePermanent || allAlreadyInTrash || activeFolder.value?.specialUse === 'trash';
    const starredCount = targets.filter((m) => m.flagged).length;
    const subjectLabel = targets[0].subject?.trim() || L('(Intet emne)', '(No subject)');

    if (needsPermanentConfirm) {
      const confirmed = await requestMailConfirm({
        title:
          starredCount > 0
            ? L('Slet stjernemarkeret e-mail permanent?', 'Permanently delete starred email?')
            : targets.length === 1
              ? L('Slet e-mail permanent?', 'Permanently delete email?')
              : L(`Slet ${targets.length} e-mails permanent?`, `Permanently delete ${targets.length} emails?`),
        message:
          targets.length === 1
            ? starredCount > 0
              ? L(
                  `E-mailen "${subjectLabel}" er markeret med en stjerne. Vil du slette den permanent?`,
                  `The email "${subjectLabel}" is starred. Permanently delete it?`
                )
              : L(
                  `Vil du slette "${subjectLabel}" permanent?`,
                  `Permanently delete "${subjectLabel}"?`
                )
            : starredCount > 0
              ? L(
                  `${starredCount} ud af ${targets.length} valgte e-mails er markeret med stjerne. Vil du slette alle ${targets.length} e-mails permanent?`,
                  `${starredCount} of ${targets.length} selected emails are starred. Permanently delete all ${targets.length} emails?`
                )
              : L(
                  `Vil du slette ${targets.length} e-mails permanent?`,
                  `Permanently delete ${targets.length} emails?`
                ),
        detail: L(
          'E-mails flyttes IKKE til papirkurven og kan ikke gendannes.',
          'Emails will NOT be moved to Trash and cannot be recovered.'
        ),
        starredCount,
        confirmLabel: L('Slet permanent', 'Delete permanently'),
        cancelLabel: L('Annuller', 'Cancel'),
        tone: 'danger'
      });
      if (!confirmed) {
        return;
      }
    } else if (starredCount > 0) {
      const confirmed = await confirmStarredMoveToTrash(targets);
      if (!confirmed) {
        return;
      }
    }

    const byFolder = new Map<string, number[]>();
    for (const m of targets) {
      const list = byFolder.get(m.folder) || [];
      list.push(m.uid);
      byFolder.set(m.folder, list);
    }

    isSyncing.value = true;
    try {
      let movedToTrashCount = 0;
      let deletedPermanentCount = 0;
      let lastTrashFolder = '';
      const movedBackups: Array<{ folder: string; trashFolder: string; uids: number[] }> = [];

      for (const [folderPath, folderUids] of byFolder.entries()) {
        const permanentForFolder = forcePermanent || trashFolderPaths.has(folderPath);
        const res = await deleteMessagesApi({
          folder: folderPath,
          uids: folderUids,
          permanent: permanentForFolder
        });

        if (res.movedToTrash && res.trashFolder) {
          movedToTrashCount += folderUids.length;
          lastTrashFolder = res.trashFolder;
          movedBackups.push({ folder: folderPath, trashFolder: res.trashFolder, uids: folderUids });
        } else {
          deletedPermanentCount += folderUids.length;
        }
      }

      const ids = targets.map((m) => m.id);
      const idSet = new Set(ids);
      removeMessagesFromActiveList(idSet, { selectNextIfActiveRemoved: true });

      try {
        await db.mailHeaders.bulkDelete(ids);
        await db.mailDetails.bulkDelete(ids);
      } catch {
        // Ignorér cache-oprydningsfejl
      }

      if (movedToTrashCount > 0 && deletedPermanentCount === 0) {
        if (movedBackups.length === 1) {
          pushUndoAction({
            label: L(`Flyttede ${movedToTrashCount} e-mail(s) til Papirkurv`, `Moved ${movedToTrashCount} email(s) to Trash`),
            type: 'TRANSFER',
            sourceFolder: movedBackups[0].folder,
            targetFolder: lastTrashFolder,
            uids: movedBackups[0].uids
          });
        }
        notify(
          L('Flyttet til Papirkurv', 'Moved to Trash'),
          L(`${movedToTrashCount} e-mail(s) blev lagt i papirkurven.`, `${movedToTrashCount} email(s) moved to Trash.`),
          'info'
        );
      } else if (deletedPermanentCount > 0 && movedToTrashCount === 0) {
        notify(
          L('Slettet permanent', 'Deleted permanently'),
          L(`${deletedPermanentCount} e-mail(s) blev slettet permanent uden om papirkurven.`, `${deletedPermanentCount} email(s) permanently deleted.`),
          'warning'
        );
      } else {
        notify(
          L('Sletning fuldført', 'Deletion complete'),
          L(`${movedToTrashCount} lagt i papirkurv, ${deletedPermanentCount} slettet permanent.`, `${movedToTrashCount} moved to Trash, ${deletedPermanentCount} deleted permanently.`),
          'info'
        );
      }

      refreshFoldersAndSyncTotal();
    } catch (err: any) {
      notify(
        L('Sletning mislykkedes', 'Delete failed'),
        err?.message || L('Kunne ikke slette e-mails.', 'Could not delete emails.'),
        'error'
      );
    } finally {
      isSyncing.value = false;
    }
  }

  async function markMessagesAsSpam(explicitMessages?: MailHeader[], forceSpam?: boolean) {
    const targets =
      explicitMessages || messages.value.filter((m) => selectedMessageIds.value.includes(m.id));

    if (targets.length === 0) return;
    const folder = targets[0].folder;
    const uids = targets.map((m) => m.uid);
    const isCurrentlyInJunk = activeFolder.value?.specialUse === 'junk';
    const isSpam = forceSpam !== undefined ? forceSpam : !isCurrentlyInJunk;

    isSyncing.value = true;
    try {
      const res = await reportSpamStatusApi({
        folder,
        uids,
        isSpam
      });

      const idSet = new Set(targets.map((m) => m.id));
      removeMessagesFromActiveList(idSet, { selectNextIfActiveRemoved: true });
      void db.mailHeaders.bulkDelete(Array.from(idSet)).catch(() => {});

      pushUndoAction({
        label: isSpam
          ? L(`Markerede ${uids.length} e-mail(s) som Spam`, `Marked ${uids.length} email(s) as Spam`)
          : L(`Flyttede ${uids.length} e-mail(s) tilbage til Indbakke`, `Moved ${uids.length} email(s) back to Inbox`),
        type: 'TRANSFER',
        sourceFolder: folder,
        targetFolder: res.targetFolder,
        uids
      });

      if (isSpam) {
        notify(
          L('Markeret som Spam', 'Marked as Spam'),
          L(`${uids.length} e-mail(s) blev flyttet til Spam-mappen, så spamfilteret lærer af det.`, `${uids.length} email(s) moved to Spam so the spam filter can learn.`),
          'warning'
        );
      } else {
        notify(
          L('Markeret som Ikke-spam', 'Marked as Not spam'),
          L(`${uids.length} e-mail(s) blev flyttet tilbage til Indbakke.`, `${uids.length} email(s) moved back to Inbox.`),
          'success'
        );
      }

      refreshFoldersAndSyncTotal();
    } catch (err: any) {
      notify(
        L('Fejl ved spam-markering', 'Spam marking error'),
        err?.message || L('Kunne ikke flytte e-mails til Spam.', 'Could not move emails to Spam.'),
        'error'
      );
    } finally {
      isSyncing.value = false;
    }
  }

  async function createFolder(path: string): Promise<boolean> {
    try {
      const updated = await createFolderApi(path);
      folders.value = updated;
      notify(
        L('Mappe oprettet', 'Folder created'),
        L(`Mappen "${path}" blev oprettet på serveren.`, `Folder "${path}" created on server.`),
        'success'
      );
      return true;
    } catch (err: any) {
      notify(
        L('Fejl ved oprettelse', 'Creation error'),
        err?.message || L('Kunne ikke oprette mappen.', 'Could not create folder.'),
        'error'
      );
      return false;
    }
  }

  async function renameFolder(oldPath: string, newPath: string): Promise<boolean> {
    try {
      const updated = await renameFolderApi(oldPath, newPath);
      folders.value = updated;
      if (activeFolderPath.value === oldPath) {
        activeFolderPath.value = newPath;
      }
      notify(
        L('Mappe omdøbt', 'Folder renamed'),
        L(`Omdøbt til "${newPath}".`, `Renamed to "${newPath}".`),
        'success'
      );
      return true;
    } catch (err: any) {
      notify(
        L('Fejl ved omdøbning', 'Rename error'),
        err?.message || L('Kunne ikke omdøbe mappen.', 'Could not rename folder.'),
        'error'
      );
      return false;
    }
  }

  async function deleteFolder(path: string): Promise<boolean> {
    try {
      const updated = await deleteFolderApi(path);
      folders.value = updated;
      if (activeFolderPath.value === path) {
        activeFolderPath.value = 'INBOX';
        await loadFolderMessages('INBOX', true);
      }
      notify(
        L('Mappe slettet', 'Folder deleted'),
        L(`Mappen "${path}" blev slettet.`, `Folder "${path}" deleted.`),
        'warning'
      );
      return true;
    } catch (err: any) {
      notify(
        L('Fejl ved sletning', 'Delete error'),
        err?.message || L('Kunne ikke slette mappen.', 'Could not delete folder.'),
        'error'
      );
      return false;
    }
  }

  async function saveAlias(params: {
    id?: string;
    email: string;
    displayName?: string;
    signature?: string;
    isDefault?: boolean;
  }): Promise<boolean> {
    try {
      const updated = await upsertAliasApi(params);
      syncLocalAliasesCache(username.value, updated);
      notify(
        L('Afsender-alias gemt', 'Sender alias saved'),
        L(`${params.email} er nu gemt i dine afsenderadresser.`, `${params.email} is now saved in your sender addresses.`),
        'success'
      );
      return true;
    } catch (err: any) {
      notify(
        L('Kunne ikke gemme alias', 'Could not save alias'),
        err?.message || L('Kontrollér e-mailadressen.', 'Check the email address.'),
        'error'
      );
      return false;
    }
  }

  async function removeAlias(id: string): Promise<boolean> {
    try {
      const updated = await deleteAliasApi(id);
      syncLocalAliasesCache(username.value, updated);
      notify(L('Alias fjernet', 'Alias removed'), L('Afsender-aliaset er slettet.', 'Sender alias deleted.'), 'info');
      return true;
    } catch (err: any) {
      notify(
        L('Kunne ikke fjerne alias', 'Could not remove alias'),
        err?.message || L('Fejl ved sletning af alias.', 'Error deleting alias.'),
        'error'
      );
      return false;
    }
  }

  async function syncAliasesFromMailcow(options?: {
    silent?: boolean;
    clearDismissed?: boolean;
  }): Promise<boolean> {
    if (isSyncingAliases.value) return false;
    isSyncingAliases.value = true;
    try {
      const res = await syncMailcowAliasesApi({
        clearDismissed: options?.clearDismissed ?? true
      });
      syncLocalAliasesCache(username.value, res.aliases);
      if (!options?.silent) {
        const viaLabel =
          res.sources.sogoDav && res.sources.mailcowApi
            ? L('konto & server', 'account & server')
            : res.sources.mailcowApi || res.sources.sogoDav
              ? L('serveren', 'the server')
              : L('serveren', 'the server');
        notify(
          L('Aliaser synkroniseret', 'Aliases synced'),
          L(
            `Fandt ${res.discoveredCount} adresse(r) fra ${viaLabel}. Du har i alt ${res.aliases.length} afsender-alias(er).`,
            `Found ${res.discoveredCount} address(es) from ${viaLabel}. You have ${res.aliases.length} sender alias(es) total.`
          ),
          'success'
        );
      }
      return true;
    } catch (err: any) {
      if (!options?.silent) {
        notify(
          L('Alias-synkronisering fejlede', 'Alias sync failed'),
          err?.message || L('Kunne ikke hente aliaser fra serveren.', 'Could not fetch aliases from server.'),
          'error'
        );
      }
      return false;
    } finally {
      isSyncingAliases.value = false;
    }
  }

  function openComposeModal(
    mode: ComposeMode = 'NEW',
    sourceMsg?: MailDetail | null,
    prefill?: ComposePrefill | null
  ) {
    composeMode.value = mode;
    composeSourceMessage.value = mode === 'NEW' ? null : (sourceMsg || activeMessageDetail.value || null);
    composePrefill.value = prefill || null;
    isComposeModalOpen.value = true;
  }

  async function editDraftMessage(msg: MailHeader | MailDetail) {
    if (
      activeMessageDetail.value &&
      activeMessageDetail.value.folder === msg.folder &&
      activeMessageDetail.value.uid === msg.uid
    ) {
      openComposeModal('DRAFT', activeMessageDetail.value);
      return;
    }

    await openMessage(msg, false);
    if (
      activeMessageDetail.value &&
      activeMessageDetail.value.folder === msg.folder &&
      activeMessageDetail.value.uid === msg.uid
    ) {
      openComposeModal('DRAFT', activeMessageDetail.value);
    }
  }

  async function purgeReplacedDraftLocally(replaceDraft?: { folder: string; uid: number }) {
    if (!replaceDraft?.folder || !replaceDraft?.uid) return;
    const oldId = `${replaceDraft.folder}::${replaceDraft.uid}`;
    removeMessagesFromActiveList(new Set([oldId]));
    await db.mailHeaders.delete(oldId).catch(() => {});
    await db.mailDetails.delete(oldId).catch(() => {});
  }

  type SendMailParams = {
    fromEmail: string;
    fromName?: string;
    saveAlias?: boolean;
    to: string[];
    cc?: string[];
    bcc?: string[];
    subject: string;
    textBody: string;
    htmlBody?: string;
    inReplyTo?: string;
    references?: string[];
    replyFolder?: string;
    replyUid?: number;
    replaceDraft?: { folder: string; uid: number };
    attachments?: Array<{
      filename: string;
      contentType: string;
      contentBase64: string;
    }>;
  };

  const pendingUndoComposeRestore = ref<UndoComposeRestoreSnapshot | null>(null);
  let pendingUndoSendState: {
    params: SendMailParams;
    restore: UndoComposeRestoreSnapshot;
    timer: ReturnType<typeof setTimeout>;
    toastId: string;
  } | null = null;

  function cancelPendingUndoSend() {
    if (!pendingUndoSendState) return;
    const { timer, toastId, restore } = pendingUndoSendState;
    clearTimeout(timer);
    pendingUndoSendState = null;
    suiteStore.dismissToast(toastId);
    pendingUndoComposeRestore.value = restore;
    isComposeModalOpen.value = true;
    notify(
      L('Afsendelse fortrudt', 'Sending cancelled'),
      L('Din e-mail er åbnet igen, så du kan rette i den.', 'Your email is open again so you can edit it.'),
      'info'
    );
  }

  function queueSendMailWithUndo(
    params: SendMailParams,
    restore: UndoComposeRestoreSnapshot,
    delayMs?: number
  ) {
    if (pendingUndoSendState) {
      const prev = pendingUndoSendState;
      clearTimeout(prev.timer);
      suiteStore.dismissToast(prev.toastId);
      pendingUndoSendState = null;
      void sendMail(prev.params);
    }

    const effectiveDelayMs =
      typeof delayMs === 'number' ? delayMs : sendDelaySeconds.value * 1000;

    if (effectiveDelayMs <= 0) {
      isComposeModalOpen.value = false;
      void sendMail(params);
      return;
    }

    isComposeModalOpen.value = false;
    const delaySec = Math.max(1, Math.round(effectiveDelayMs / 1000));
    const recipientSummary =
      params.to.length > 0
        ? params.to.join(', ')
        : params.cc && params.cc.length > 0
          ? `CC: ${params.cc.join(', ')}`
          : params.bcc && params.bcc.length > 0
            ? `BCC: ${params.bcc.join(', ')}`
            : '';

    const timer = setTimeout(() => {
      const active = pendingUndoSendState;
      if (!active) return;
      pendingUndoSendState = null;
      suiteStore.dismissToast(active.toastId);
      void sendMail(active.params);
    }, effectiveDelayMs);

    const toastId = suiteStore.notify(
      L(`Sender e-mail om ${delaySec} sekunder...`, `Sending email in ${delaySec} seconds...`),
      recipientSummary ? L(`Til ${recipientSummary}`, `To ${recipientSummary}`) : undefined,
      'info',
      effectiveDelayMs + 500,
      {
        actionLabel: L('Fortryd', 'Undo'),
        onAction: cancelPendingUndoSend
      }
    );

    pendingUndoSendState = {
      params,
      restore,
      timer,
      toastId
    };
  }

  async function sendMail(params: SendMailParams): Promise<boolean> {
    isSendingMail.value = true;
    try {
      const res = await sendMailApi(params);
      if (res.aliases) {
        syncLocalAliasesCache(username.value, res.aliases);
      }
      await purgeReplacedDraftLocally(params.replaceDraft);
      isComposeModalOpen.value = false;
      const recipientSummary =
        params.to.length > 0
          ? params.to.join(', ')
          : params.cc && params.cc.length > 0
            ? `CC: ${params.cc.join(', ')}`
            : params.bcc && params.bcc.length > 0
              ? `BCC: ${params.bcc.join(', ')}`
              : '';
      notify(
        L('E-mail sendt', 'Email sent'),
        L(`Sendt fra ${params.fromEmail} til ${recipientSummary}`, `Sent from ${params.fromEmail} to ${recipientSummary}`),
        'success'
      );
      void syncWithServer(true);
      return true;
    } catch (err: any) {
      notify(
        L('Kunne ikke sende e-mail', 'Could not send email'),
        err?.message || L('SMTP-afsendelse fejlede.', 'SMTP sending failed.'),
        'error'
      );
      return false;
    } finally {
      isSendingMail.value = false;
    }
  }

  async function loadScheduledMails() {
    if (!isAuthenticated.value || !suiteStore.isOnline) return;
    try {
      scheduledMails.value = await fetchScheduledMailsApi();
    } catch {
      // Ignorér stille hvis offline eller ikke understøttet
    }
  }

  async function scheduleMail(params: SendMailParams, sendAtIso: string): Promise<boolean> {
    isSendingMail.value = true;
    try {
      const item = await scheduleMailApi({
        ...params,
        sendAt: sendAtIso
      });
      await purgeReplacedDraftLocally(params.replaceDraft);
      isComposeModalOpen.value = false;
      scheduledMails.value = [...scheduledMails.value, item].sort(
        (a, b) => new Date(a.sendAt).getTime() - new Date(b.sendAt).getTime()
      );
      const whenLabel = new Date(item.sendAt).toLocaleString(dateLocale.value, {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      });
      notify(
        L('Afsendelse planlagt', 'Send scheduled'),
        L(`E-mailen sendes automatisk ${whenLabel}.`, `Email will be sent automatically on ${whenLabel}.`),
        'success'
      );
      return true;
    } catch (err: any) {
      notify(
        L('Kunne ikke planlægge e-mail', 'Could not schedule email'),
        err?.message || L('Planlagt afsendelse fejlede.', 'Scheduled send failed.'),
        'error'
      );
      return false;
    } finally {
      isSendingMail.value = false;
    }
  }

  async function cancelScheduledMail(id: string): Promise<boolean> {
    try {
      const ok = await cancelScheduledMailApi(id);
      if (ok) {
        scheduledMails.value = scheduledMails.value.filter((item) => item.id !== id);
        notify(
          L('Planlagt afsendelse annulleret', 'Scheduled send cancelled'),
          L('E-mailen er fjernet fra afsendelseskøen.', 'The email was removed from the send queue.'),
          'info'
        );
      }
      return ok;
    } catch (err: any) {
      notify(
        L('Fejl ved annullering', 'Cancellation error'),
        err?.message || L('Kunne ikke annullere planlagt e-mail.', 'Could not cancel scheduled email.'),
        'error'
      );
      return false;
    }
  }

  async function sendScheduledMailNow(id: string): Promise<boolean> {
    try {
      const ok = await sendScheduledMailNowApi(id);
      if (ok) {
        scheduledMails.value = scheduledMails.value.filter((item) => item.id !== id);
        notify(
          L('Planlagt e-mail sendt', 'Scheduled email sent'),
          L('E-mailen blev afsendt med det samme.', 'The email was sent immediately.'),
          'success'
        );
        void syncWithServer(true);
      }
      return ok;
    } catch (err: any) {
      notify(
        L('Afsendelse fejlede', 'Send failed'),
        err?.message || L('Kunne ikke sende planlagt e-mail.', 'Could not send scheduled email.'),
        'error'
      );
      void loadScheduledMails();
      return false;
    }
  }

  async function saveDraft(params: {
    fromEmail: string;
    fromName?: string;
    to: string[];
    cc?: string[];
    bcc?: string[];
    subject: string;
    textBody: string;
    htmlBody?: string;
    inReplyTo?: string;
    references?: string[];
    replaceDraft?: { folder: string; uid: number };
    attachments?: Array<{
      filename: string;
      contentType: string;
      contentBase64: string;
    }>;
  }): Promise<boolean> {
    isSendingMail.value = true;
    try {
      await saveDraftApi(params);
      await purgeReplacedDraftLocally(params.replaceDraft);
      isComposeModalOpen.value = false;
      notify(
        L('Kladde gemt', 'Draft saved'),
        L('E-mailen blev gemt i mappen Kladder på IMAP-serveren.', 'The email was saved in the Drafts folder on the IMAP server.'),
        'info'
      );
      void syncWithServer(true);
      return true;
    } catch (err: any) {
      notify(
        L('Kunne ikke gemme kladde', 'Could not save draft'),
        err?.message || L('Fejl ved gem af kladde.', 'Error saving draft.'),
        'error'
      );
      return false;
    } finally {
      isSendingMail.value = false;
    }
  }

  async function autoSaveDraft(params: {
    fromEmail: string;
    fromName?: string;
    to: string[];
    cc?: string[];
    bcc?: string[];
    subject: string;
    textBody: string;
    htmlBody?: string;
    inReplyTo?: string;
    references?: string[];
    replaceDraft?: { folder: string; uid: number };
    attachments?: Array<{
      filename: string;
      contentType: string;
      contentBase64: string;
    }>;
  }): Promise<{ folder: string; uid?: number } | null> {
    try {
      const res = await saveDraftApi(params);
      await purgeReplacedDraftLocally(params.replaceDraft);
      if (activeFolder.value?.specialUse === 'drafts') {
        void syncWithServer(true);
      }
      return { folder: res.folder, uid: res.uid };
    } catch (err) {
      console.warn('Automatisk lagring af kladde fejlede:', err);
      return null;
    }
  }

  async function discardDraftByRef(ref: { folder: string; uid: number }): Promise<boolean> {
    try {
      await deleteMessagesApi({ folder: ref.folder, uids: [ref.uid], permanent: false });
      await purgeReplacedDraftLocally(ref);
      notify(
        L('Kladde kasseret', 'Draft discarded'),
        L('Kladden blev flyttet til Papirkurv.', 'The draft was moved to Trash.'),
        'info'
      );
      void syncWithServer(true);
      return true;
    } catch (err: any) {
      notify(
        L('Kunne ikke kassere kladde', 'Could not discard draft'),
        err?.message || L('Fejl ved sletning af kladde.', 'Error discarding draft.'),
        'error'
      );
      return false;
    }
  }

  function openMessageContextMenu(e: MouseEvent, msg: MailHeader) {
    if (!selectedMessageIds.value.includes(msg.id)) {
      selectedMessageIds.value = [msg.id];
    }
    contextMenu.value = {
      visible: true,
      x: Math.max(8, Math.min(window.innerWidth - 270, e.clientX)),
      y: Math.max(8, Math.min(window.innerHeight - 480, e.clientY)),
      targetMessage: msg,
      targetFolder: null
    };
  }

  function openFolderContextMenu(e: MouseEvent, folder: MailFolder) {
    contextMenu.value = {
      visible: true,
      x: Math.min(window.innerWidth - 250, e.clientX),
      y: Math.min(window.innerHeight - 220, e.clientY),
      targetMessage: null,
      targetFolder: folder
    };
  }

  function closeContextMenu() {
    contextMenu.value.visible = false;
  }

  function setLayoutMode(mode: LayoutMode) {
    layoutMode.value = mode;
    localStorage.setItem(LAYOUT_MODE_KEY, mode);
  }

  function setReaderThemeMode(mode: ReaderThemeMode) {
    readerThemeMode.value = mode;
    localStorage.setItem(READER_THEME_KEY, mode);
  }

  async function openSieveModal(prefillFromMessage?: MailHeader | MailDetail | null) {
    if (prefillFromMessage) {
      const senderAddr = prefillFromMessage.from[0]?.address || '';
      sievePrefillRule.value = {
        id: `new-${Date.now()}`,
        name: senderAddr
          ? `Filter for ${prefillFromMessage.from[0]?.name || senderAddr}`
          : `Filter: ${prefillFromMessage.subject.slice(0, 30)}`,
        enabled: true,
        matchType: 'anyof',
        conditions: [
          {
            field: senderAddr ? 'from' : 'subject',
            comparator: 'contains',
            value: senderAddr || prefillFromMessage.subject
          }
        ],
        actions: [
          {
            type: 'fileinto',
            target:
              activeFolderPath.value !== 'INBOX'
                ? activeFolderPath.value
                : folders.value.find((f) => f.specialUse === 'archive')?.path || 'INBOX'
          }
        ],
        stopProcessing: true
      };
    } else {
      sievePrefillRule.value = null;
    }

    isSieveModalOpen.value = true;
    await loadSieveOverview();
  }

  async function loadSieveOverview() {
    isLoadingSieve.value = true;
    try {
      const ov = await fetchSieveOverviewApi();
      sieveOverview.value = ov;
    } catch (err: any) {
      notify(
        'ManageSieve (Port 4190)',
        err?.message || L('Kunne ikke hente Sieve-regler fra serveren.', 'Could not load Sieve rules from server.'),
        'warning'
      );
    } finally {
      isLoadingSieve.value = false;
    }
  }

  async function selectSieveScript(scriptName: string) {
    isLoadingSieve.value = true;
    try {
      const res = await fetchSpecificSieveScriptApi(scriptName);
      if (sieveOverview.value) {
        sieveOverview.value.activeScriptName = res.scriptName;
        sieveOverview.value.rawScript = res.rawScript;
        sieveOverview.value.rules = res.rules;
        sieveOverview.value.vacation = res.vacation;
      }
    } catch (err: any) {
      notify(
        L('Sieve fejl', 'Sieve error'),
        err?.message || L('Kunne ikke indlæse det valgte Sieve-script.', 'Could not load the selected Sieve script.'),
        'error'
      );
    } finally {
      isLoadingSieve.value = false;
    }
  }

  async function saveSieveConfig(params: {
    scriptName?: string;
    rules?: SieveRule[];
    vacation?: SieveVacation;
    rawScript?: string;
  }): Promise<boolean> {
    isLoadingSieve.value = true;
    try {
      const ov = await saveSieveApi(params);
      sieveOverview.value = ov;
      notify(
        L('Sieve-filterregler gemt', 'Sieve filter rules saved'),
        L(`Reglerne er nu aktive på serveren (${ov.activeScriptName}).`, `Rules are now active on the server (${ov.activeScriptName}).`),
        'success'
      );
      return true;
    } catch (err: any) {
      notify(
        L('Kunne ikke gemme Sieve-regler', 'Could not save Sieve rules'),
        err?.message || L('Syntaks- eller forbindelsesfejl.', 'Syntax or connection error.'),
        'error'
      );
      return false;
    } finally {
      isLoadingSieve.value = false;
    }
  }

  return {
    isAuthenticated,
    username,
    isOnline,
    isSyncing,
    isLoadingMessage,
    isSendingMail,
    isCachingOffline,
    isClearingOfflineCache,
    offlineCachedCount,
    offlineCacheProgress,
    lastSyncedAt,
    autoRefreshMinutes,
    setAutoRefreshMinutes,
    folders,
    activeFolderPath,
    activeFolder,
    archiveFolder,
    inboxUnreadCount,
    messages,
    totalFolderMessages,
    isLoadingMore,
    isLoadingAll,
    isEmptyingFolder,
    hasMoreMessages,
    selectedMessageIds,
    selectionAnchorId,
    selectionFocusId,
    activeMessageId,
    activeMessageDetail,
    searchQuery,
    searchOnlyAttachments,
    hasActiveSearch,
    isGlobalSearchActive,
    quota,
    isLoadingQuota,
    toggleSearchAttachments,
    toggleThreadView,
    threadViewEnabled,
    sendDelaySeconds,
    applyServerSendDelay,
    setSendDelaySeconds,
    pendingUndoComposeRestore,
    queueSendMailWithUndo,
    cancelPendingUndoSend,
    clearSearch,
    refreshQuota,
    getFolderDisplayName,
    isDraftMessage,
    filterMode,
    filteredMessages,
    searchResults,
    aliases,
    scheduledMails,
    loadScheduledMails,
    scheduleMail,
    cancelScheduledMail,
    sendScheduledMailNow,
    defaultAlias,
    isAliasModalOpen,
    aliasModalTab,
    openAliasModal,
    isSyncingAliases,
    isSieveModalOpen,
    isLoadingSieve,
    sieveOverview,
    sievePrefillRule,
    layoutMode,
    readerThemeMode,
    isComposeModalOpen,
    composeMode,
    composeSourceMessage,
    composePrefill,
    clipboard,
    undoStack,
    contextMenu,
    pendingConfirm,
    resolveMailConfirm,
    notify,
    logout,
    hydrateSession,
    hydrateAfterLogin,
    resetState,
    syncWithServer,
    selectFolder,
    loadFolderMessages,
    loadMoreMessages,
    loadAllMessages,
    emptyFolder,
    runServerSearch,
    openSearchResultsInList,
    openMessage,
    openMessageByRef,
    clearActiveMessage,
    refreshOfflineCachedCount,
    prefetchFolderForOffline,
    clearOfflineMailCache,
    selectMessageRange,
    selectAllInCurrentList,
    navigateSelection,
    triggerUndo,
    toggleSeenForMessages,
    markFolderAllAsRead,
    toggleFlaggedForMessages,
    copyOrCutSelection,
    clearClipboard,
    pasteClipboardToFolder,
    moveMessagesToFolder,
    archiveMessages,
    deleteSelectedMessages,
    markMessagesAsSpam,
    createFolder,
    renameFolder,
    deleteFolder,
    saveAlias,
    removeAlias,
    syncAliasesFromMailcow,
    openComposeModal,
    editDraftMessage,
    sendMail,
    saveDraft,
    autoSaveDraft,
    discardDraftByRef,
    openMessageContextMenu,
    openFolderContextMenu,
    closeContextMenu,
    setLayoutMode,
    setReaderThemeMode,
    openSieveModal,
    loadSieveOverview,
    selectSieveScript,
    saveSieveConfig
  };
});
