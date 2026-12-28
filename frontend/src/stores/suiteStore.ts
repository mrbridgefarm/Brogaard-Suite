import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { SuiteModule, ToastMessage, SuiteAccountCapabilities } from '../types/suite';
import type { MailDetail, MailHeader } from '../types/mail';
import type { Contact } from '../types/contacts';
import {
  apiGetSuiteConfig,
  apiGetSuiteSession,
  apiLoginSuite,
  apiVerifyTwoFactorLogin,
  apiLogoutSuite,
  apiCheckMailcowStatus,
  type SuiteLoginResponse
} from '../services/authApi';
import { clearAllSuiteCaches } from '../db/database';
import { L, applyServerDefaultLanguage, type DefaultLanguageConfig } from '../i18n';
import {
  syncUserThemeOnLogin,
  syncUserThemeOffline,
  clearActiveUserTheme
} from '../composables/useTheme';
import { useMailStore } from './mailStore';
import { useCalendarStore } from './calendarStore';
import { useContactsStore } from './contactsStore';

export type GlobalSearchScope = 'ALL' | 'mail' | 'attachments' | 'calendar' | 'contacts';

const OFFLINE_SESSION_KEY = 'brogaard_offline_session_v1';
const SUITE_AUTO_REFRESH_KEY = 'brogaard_suite_auto_refresh_min_v1';

export type SuiteAutoRefreshMinutes = 0 | 1 | 2 | 5 | 10;

function loadInitialAutoRefreshMinutes(): SuiteAutoRefreshMinutes {
  if (typeof localStorage === 'undefined') return 2;
  const candidates = [
    localStorage.getItem(SUITE_AUTO_REFRESH_KEY),
    localStorage.getItem('imap_sync_mail_auto_refresh_min_v1'),
    localStorage.getItem('dav_sync_cal_auto_refresh_min_v1')
  ];
  for (const raw of candidates) {
    if (raw === null || raw.trim() === '') continue;
    const parsed = Number(raw);
    if (parsed === 0 || parsed === 1 || parsed === 2 || parsed === 5 || parsed === 10) {
      return parsed as SuiteAutoRefreshMinutes;
    }
  }
  return 2;
}

interface OfflineSessionMeta {
  username: string;
  enabledModules: SuiteModule[];
  sogoUrl: string | null;
  hasDefaultServer: boolean;
  defaultLanguage?: DefaultLanguageConfig;
}

function saveOfflineSessionMeta(meta: OfflineSessionMeta) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(OFFLINE_SESSION_KEY, JSON.stringify(meta));
  } catch {
    // Ignorér storage fejl
  }
}

function loadOfflineSessionMeta(): OfflineSessionMeta | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OFFLINE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineSessionMeta>;
    if (!parsed?.username || typeof parsed.username !== 'string') return null;
    return {
      username: parsed.username,
      enabledModules: Array.isArray(parsed.enabledModules) && parsed.enabledModules.length > 0
        ? (parsed.enabledModules as SuiteModule[])
        : ['mail', 'calendar', 'contacts'],
      sogoUrl: typeof parsed.sogoUrl === 'string' && parsed.sogoUrl ? parsed.sogoUrl : null,
      hasDefaultServer: parsed.hasDefaultServer !== false,
      defaultLanguage:
        parsed.defaultLanguage === 'en' || parsed.defaultLanguage === 'auto'
          ? parsed.defaultLanguage
          : 'da'
    };
  } catch {
    return null;
  }
}

function clearOfflineSessionMeta() {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(OFFLINE_SESSION_KEY);
  } catch {
    // Ignorér storage fejl
  }
}

function generateToastId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function detectInitialModule(enabled: SuiteModule[]): SuiteModule {
  if (typeof window !== 'undefined') {
    const p = window.location.pathname.toLowerCase();
    if (p.startsWith('/calendar') && enabled.includes('calendar')) return 'calendar';
    if (p.startsWith('/contacts') && enabled.includes('contacts')) return 'contacts';
    if (p.startsWith('/mail') && enabled.includes('mail')) return 'mail';
  }
  return enabled[0] || 'mail';
}

export const useSuiteStore = defineStore('suite', () => {
  // Konfiguration & Autentificering
  const hasDefaultServer = ref<boolean>(true);
  const enabledModules = ref<SuiteModule[]>(['mail', 'calendar', 'contacts']);
  const defaultLanguage = ref<DefaultLanguageConfig>('da');
  const sogoUrl = ref<string | null>(null);
  const autoRefreshMinutes = ref<SuiteAutoRefreshMinutes>(loadInitialAutoRefreshMinutes());

  function setAutoRefreshMinutes(minutes: SuiteAutoRefreshMinutes) {
    autoRefreshMinutes.value = minutes;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(SUITE_AUTO_REFRESH_KEY, String(minutes));
      } catch {
        // Ignorér storage fejl
      }
    }
    if (minutes === 0) {
      notify(
        L('Auto-synkronisering slået fra', 'Auto-sync disabled'),
        L(
          'Mail, Kalender og Kontakter opdateres nu kun ved manuelt klik.',
          'Mail, Calendar, and Contacts now refresh manually only.'
        ),
        'info'
      );
    } else {
      notify(
        L('Auto-synkronisering aktiv', 'Auto-sync active'),
        L(
          `Synkroniserer automatisk Mail, Kalender og Kontakter hvert ${minutes}. minut.`,
          `Automatically syncing Mail, Calendar, and Contacts every ${minutes} minute(s).`
        ),
        'success'
      );
    }
  }

  const isAuthenticated = ref<boolean>(false);
  const isPublicShareMode = ref<boolean>(false);
  const username = ref<string>('');
  const isLoginModalOpen = ref<boolean>(false);
  const isLoggingIn = ref<boolean>(false);
  const isPasswordModalOpen = ref<boolean>(false);
  const is2faModalOpen = ref<boolean>(false);
  const isAppPasswordsModalOpen = ref<boolean>(false);
  const isRetentionModalOpen = ref<boolean>(false);
  const retentionModalTab = ref<'mail' | 'calendar'>('mail');
  const isGlobalSearchOpen = ref<boolean>(false);
  const globalSearchInitialScope = ref<GlobalSearchScope>('ALL');
  const isShortcutsModalOpen = ref<boolean>(false);
  const pendingCalendarJumpDate = ref<string | null>(null);
  const pendingContactOpenId = ref<string | null>(null);
  const canChangePassword = ref<boolean>(false);
  const canManageTempAliases = ref<boolean>(false);
  const canManageAppPasswords = ref<boolean>(false);
  const twoFactorEnabled = ref<boolean>(false);
  const mailcowPortalUrl = ref<string | null>(null);

  function applyCapabilities(caps?: SuiteAccountCapabilities) {
    canChangePassword.value = Boolean(caps?.canChangePassword);
    canManageTempAliases.value = Boolean(caps?.canManageTempAliases);
    canManageAppPasswords.value = Boolean(caps?.canManageAppPasswords);
    twoFactorEnabled.value = Boolean(caps?.twoFactorEnabled);
    mailcowPortalUrl.value =
      typeof caps?.mailcowPortalUrl === 'string' && caps.mailcowPortalUrl
        ? caps.mailcowPortalUrl
        : null;
  }

  function openPasswordModal() {
    isPasswordModalOpen.value = true;
  }

  function open2faModal() {
    is2faModalOpen.value = true;
  }

  function openAppPasswordsModal() {
    isAppPasswordsModalOpen.value = true;
  }

  function openRetentionModal(tab?: 'mail' | 'calendar') {
    if (tab === 'mail' || tab === 'calendar') {
      retentionModalTab.value = tab;
    } else {
      retentionModalTab.value = activeModule.value === 'calendar' ? 'calendar' : 'mail';
    }
    isRetentionModalOpen.value = true;
  }

  function setTwoFactorEnabled(enabled: boolean) {
    twoFactorEnabled.value = enabled;
  }
  const browserOnline = ref<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const mailcowReachable = ref<boolean>(true);
  const isCheckingConnection = ref<boolean>(false);
  const connectionStatus = computed<'online' | 'mailcow_offline' | 'offline'>(() => {
    if (!browserOnline.value) return 'offline';
    if (!mailcowReachable.value) return 'mailcow_offline';
    return 'online';
  });
  const isOnline = computed<boolean>(() => browserOnline.value && mailcowReachable.value);
  let connectionHeartbeatTimer: ReturnType<typeof setInterval> | null = null;

  // Aktivt modul & Lazy-mounting af moduler (holder allerede besøgte moduler i live)
  const activeModule = ref<SuiteModule>('mail');
  const visitedModules = ref<Record<SuiteModule, boolean>>({
    mail: true,
    calendar: false,
    contacts: false
  });

  // Samlede Toast-notifikationer
  const toasts = ref<ToastMessage[]>([]);

  const isAnyModuleEnabled = computed(() => (mod: SuiteModule) =>
    enabledModules.value.includes(mod)
  );

  function notify(
    title: string,
    detail?: string,
    type: ToastMessage['type'] = 'info',
    durationMs = 4500,
    options?: { actionLabel?: string; onAction?: () => void }
  ): string {
    const id = generateToastId();
    toasts.value.push({
      id,
      title,
      detail,
      type,
      ...(options?.actionLabel ? { actionLabel: options.actionLabel } : {}),
      ...(options?.onAction ? { onAction: options.onAction } : {})
    });
    window.setTimeout(() => {
      dismissToast(id);
    }, durationMs);
    return id;
  }

  function dismissToast(id: string) {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }

  function resetUrlToRoot() {
    const defaultMod = enabledModules.value[0] || 'mail';
    activeModule.value = defaultMod;
    visitedModules.value = {
      mail: defaultMod === 'mail',
      calendar: defaultMod === 'calendar',
      contacts: defaultMod === 'contacts'
    };
    if (typeof window !== 'undefined' && !window.location.search.includes('share=')) {
      const targetUrl = '/';
      if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== targetUrl) {
        window.history.replaceState(null, '', targetUrl);
      }
    }
  }

  function setActiveModule(mod: SuiteModule) {
    if (isPublicShareMode.value && mod !== 'calendar') return;
    if (!enabledModules.value.includes(mod)) return;
    activeModule.value = mod;
    visitedModules.value[mod] = true;
    if (typeof window !== 'undefined' && !window.location.search.includes('share=')) {
      const targetPath = `/${mod}`;
      if (`${window.location.pathname}${window.location.search}` !== targetPath) {
        window.history.replaceState(null, '', targetPath);
      }
    }
  }

  function triggerRecoverySync() {
    if (!isAuthenticated.value || isPublicShareMode.value) return;
    const mailStore = useMailStore();
    const calendarStore = useCalendarStore();
    const contactsStore = useContactsStore();
    if (enabledModules.value.includes('mail')) void mailStore.syncWithServer(true);
    if (enabledModules.value.includes('calendar')) void calendarStore.flushAndSyncOnReconnect();
    if (enabledModules.value.includes('contacts') || enabledModules.value.includes('mail') || enabledModules.value.includes('calendar')) {
      void contactsStore.syncWithServer(true);
    }
  }

  function reportMailcowStatus(reachable: boolean) {
    const wasReachable = mailcowReachable.value;
    mailcowReachable.value = reachable;
    if (!reachable && wasReachable && isAuthenticated.value && !isPublicShareMode.value && browserOnline.value) {
      notify(
        L('Mailserveren svarer ikke', 'Mail server unreachable'),
        L(
          'Viser lokalt gemte data fra denne enhed, indtil serveren er online igen.',
          'Showing locally cached data from this device until the server is back online.'
        ),
        'warning'
      );
    } else if (reachable && !wasReachable && isAuthenticated.value && !isPublicShareMode.value && browserOnline.value) {
      notify(
        L('Forbindelse til serveren genoprettet', 'Connection to server restored'),
        L('Synkroniserer Mail, Kalender & Kontakter...', 'Syncing Mail, Calendar & Contacts...'),
        'success'
      );
      triggerRecoverySync();
    }
  }

  async function checkMailcowReachability(triggerSyncOnRecovery = true): Promise<boolean> {
    if (!browserOnline.value) {
      mailcowReachable.value = false;
      return false;
    }
    if (isCheckingConnection.value) return mailcowReachable.value;
    isCheckingConnection.value = true;
    try {
      const res = await apiCheckMailcowStatus();
      const wasReachable = mailcowReachable.value;
      mailcowReachable.value = Boolean(res.reachable);
      if (
        res.reachable &&
        !wasReachable &&
        triggerSyncOnRecovery &&
        isAuthenticated.value &&
        !isPublicShareMode.value
      ) {
        notify(
          L('Forbindelse til serveren genoprettet', 'Connection to server restored'),
          L('Synkroniserer Mail, Kalender & Kontakter...', 'Syncing Mail, Calendar & Contacts...'),
          'success'
        );
        triggerRecoverySync();
      }
      return Boolean(res.reachable);
    } finally {
      isCheckingConnection.value = false;
    }
  }

  function stopConnectionHeartbeat() {
    if (connectionHeartbeatTimer) {
      clearInterval(connectionHeartbeatTimer);
      connectionHeartbeatTimer = null;
    }
  }

  function startConnectionHeartbeat() {
    stopConnectionHeartbeat();
    if (typeof window === 'undefined' || isPublicShareMode.value) return;
    connectionHeartbeatTimer = setInterval(() => {
      if (
        isAuthenticated.value &&
        !isPublicShareMode.value &&
        browserOnline.value &&
        document.visibilityState === 'visible'
      ) {
        void checkMailcowReachability(true);
      }
    }, 45_000);
  }

  async function initSuite() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        browserOnline.value = true;
        if (isAuthenticated.value && !isPublicShareMode.value) {
          void checkMailcowReachability(true);
        }
      });

      window.addEventListener('offline', () => {
        browserOnline.value = false;
        if (isAuthenticated.value) {
          notify(
            L('Offline-tilstand aktiv', 'Offline mode active'),
            L(
              'Ingen netværksforbindelse — viser lokalt gemte data fra denne enhed.',
              'No network connection — showing locally cached data from this device.'
            ),
            'warning'
          );
        }
      });

      document.addEventListener('visibilitychange', () => {
        if (
          document.visibilityState === 'visible' &&
          isAuthenticated.value &&
          !isPublicShareMode.value &&
          browserOnline.value
        ) {
          void checkMailcowReachability(true);
        }
      });
    }

    const calendarStore = useCalendarStore();
    const mailStore = useMailStore();
    const contactsStore = useContactsStore();

    // 1. Tjek offentligt delingslink (?share=<token>) først
    const urlParams = new URLSearchParams(window.location.search);
    const shareToken = urlParams.get('share')?.trim();
    if (shareToken) {
      isPublicShareMode.value = true;
      activeModule.value = 'calendar';
      visitedModules.value.calendar = true;
      await calendarStore.loadPublicSharedCalendar(shareToken);
      return;
    }

    // 2. Hent server-konfiguration (uden at afsløre serveradresse fra .env)
    const cfg = await apiGetSuiteConfig();
    hasDefaultServer.value = cfg.hasDefaultServer;
    enabledModules.value = cfg.enabledModules;
    sogoUrl.value = cfg.sogoUrl;
    if (!cfg.networkError && cfg.defaultLanguage) {
      defaultLanguage.value = cfg.defaultLanguage;
      applyServerDefaultLanguage(cfg.defaultLanguage);
    }

    const initialMod = detectInitialModule(enabledModules.value);
    activeModule.value = initialMod;
    visitedModules.value[initialMod] = true;

    // 3. Tjek eksisterende SSO HttpOnly session-cookie (med offline PWA-opstart fallback)
    try {
      const sess = await apiGetSuiteSession();
      if (sess.authenticated && sess.username) {
        isAuthenticated.value = true;
        username.value = sess.username;
        isLoginModalOpen.value = false;
        applyCapabilities(sess.capabilities);
        syncUserThemeOnLogin(sess.username, sess.preferences);
        mailStore.applyServerSendDelay(sess.preferences?.sendDelaySeconds);
        saveOfflineSessionMeta({
          username: sess.username,
          enabledModules: cfg.enabledModules,
          sogoUrl: sogoUrl.value,
          hasDefaultServer: hasDefaultServer.value,
          defaultLanguage: defaultLanguage.value
        });
        startConnectionHeartbeat();
        void checkMailcowReachability(false);

        await Promise.all([
          enabledModules.value.includes('mail')
            ? mailStore.hydrateSession(sess.username, sess.aliases || [])
            : Promise.resolve(),
          enabledModules.value.includes('calendar')
            ? calendarStore.hydrateSession(sess.username)
            : Promise.resolve(),
          enabledModules.value.includes('contacts') ||
          enabledModules.value.includes('mail') ||
          enabledModules.value.includes('calendar')
            ? contactsStore.hydrateSession()
            : Promise.resolve()
        ]);
      } else if (sess.networkError) {
        const offlineMeta = loadOfflineSessionMeta();
        if (offlineMeta) {
          isAuthenticated.value = true;
          username.value = offlineMeta.username;
          syncUserThemeOffline(offlineMeta.username);
          enabledModules.value = offlineMeta.enabledModules;
          sogoUrl.value = offlineMeta.sogoUrl;
          hasDefaultServer.value = offlineMeta.hasDefaultServer;
          if (offlineMeta.defaultLanguage) {
            defaultLanguage.value = offlineMeta.defaultLanguage;
            applyServerDefaultLanguage(offlineMeta.defaultLanguage);
          }
          mailcowReachable.value = false;
          isLoginModalOpen.value = false;
          startConnectionHeartbeat();

          await Promise.all([
            enabledModules.value.includes('mail')
              ? mailStore.hydrateSession(offlineMeta.username, [])
              : Promise.resolve(),
            enabledModules.value.includes('calendar')
              ? calendarStore.hydrateSession(offlineMeta.username)
              : Promise.resolve(),
            enabledModules.value.includes('contacts') ||
            enabledModules.value.includes('mail') ||
            enabledModules.value.includes('calendar')
              ? contactsStore.hydrateSession()
              : Promise.resolve()
          ]);
          notify(
            L('Offline-tilstand aktiv', 'Offline mode active'),
            L(
              'Viser lokalt gemte e-mails, kalendere og kontakter fra denne enhed.',
              'Showing locally cached emails, calendars, and contacts from this device.'
            ),
            'warning'
          );
        } else {
          clearActiveUserTheme();
          isAuthenticated.value = false;
          resetUrlToRoot();
          isLoginModalOpen.value = true;
        }
      } else {
        clearActiveUserTheme();
        clearOfflineSessionMeta();
        isAuthenticated.value = false;
        resetUrlToRoot();
        await clearAllSuiteCaches().catch(() => {});
        isLoginModalOpen.value = true;
      }
    } catch {
      const offlineMeta = loadOfflineSessionMeta();
      if (offlineMeta) {
        isAuthenticated.value = true;
        username.value = offlineMeta.username;
        syncUserThemeOffline(offlineMeta.username);
        enabledModules.value = offlineMeta.enabledModules;
        mailcowReachable.value = false;
        isLoginModalOpen.value = false;
        startConnectionHeartbeat();
        await Promise.all([
          enabledModules.value.includes('mail')
            ? mailStore.hydrateSession(offlineMeta.username, [])
            : Promise.resolve(),
          enabledModules.value.includes('calendar')
            ? calendarStore.hydrateSession(offlineMeta.username)
            : Promise.resolve(),
          enabledModules.value.includes('contacts') ||
          enabledModules.value.includes('mail') ||
          enabledModules.value.includes('calendar')
            ? contactsStore.hydrateSession()
            : Promise.resolve()
        ]);
      } else {
        clearActiveUserTheme();
        isAuthenticated.value = false;
        resetUrlToRoot();
        isLoginModalOpen.value = true;
      }
    }
  }

  async function finishAuthenticatedLogin(res: Extract<SuiteLoginResponse, { requiresTwoFactor?: false }>) {
    isAuthenticated.value = true;
    isPublicShareMode.value = false;
    username.value = res.username;
    isLoginModalOpen.value = false;
    applyCapabilities(res.capabilities);
    syncUserThemeOnLogin(res.username, res.preferences);
    browserOnline.value = typeof navigator !== 'undefined' ? navigator.onLine : true;
    mailcowReachable.value = true;
    saveOfflineSessionMeta({
      username: res.username,
      enabledModules: enabledModules.value,
      sogoUrl: sogoUrl.value,
      hasDefaultServer: hasDefaultServer.value,
      defaultLanguage: defaultLanguage.value
    });
    startConnectionHeartbeat();

    const mailStore = useMailStore();
    const calendarStore = useCalendarStore();
    const contactsStore = useContactsStore();
    mailStore.applyServerSendDelay(res.preferences?.sendDelaySeconds);

    await Promise.all([
      enabledModules.value.includes('mail')
        ? mailStore.hydrateAfterLogin(res)
        : Promise.resolve(),
      enabledModules.value.includes('calendar')
        ? calendarStore.hydrateAfterLogin(
            res.username,
            res.calendars || [],
            res.nameOverrides,
            res.dismissedSharedCount
          )
        : Promise.resolve(),
      enabledModules.value.includes('contacts') ||
      enabledModules.value.includes('mail') ||
      enabledModules.value.includes('calendar')
        ? contactsStore.syncWithServer(true)
        : Promise.resolve()
    ]);

    setActiveModule(activeModule.value);
    notify(
      L('Logget ind i Brogaard Suite', 'Signed in to Brogaard Suite'),
      L(`Velkommen ${res.username}`, `Welcome ${res.username}`),
      'success'
    );
  }

  async function login(params: {
    username: string;
    password: string;
    serverHost?: string;
    imapHost?: string;
    imapPort?: number;
    imapSecure?: boolean;
    smtpHost?: string;
    smtpPort?: number;
    smtpSecure?: boolean;
    caldavUrl?: string;
  }): Promise<{ requiresTwoFactor: boolean; challengeId?: string; username?: string }> {
    isLoggingIn.value = true;
    try {
      const res = await apiLoginSuite(params);
      if ('requiresTwoFactor' in res && res.requiresTwoFactor) {
        return {
          requiresTwoFactor: true,
          challengeId: res.challengeId,
          username: res.username
        };
      }
      await finishAuthenticatedLogin(res);
      return { requiresTwoFactor: false };
    } finally {
      isLoggingIn.value = false;
    }
  }

  async function verifyTwoFactorLogin(params: {
    challengeId: string;
    code: string;
    trustDevice: boolean;
  }) {
    isLoggingIn.value = true;
    try {
      const res = await apiVerifyTwoFactorLogin(params);
      if ('requiresTwoFactor' in res && res.requiresTwoFactor) {
        throw new Error('2FA-verifikation fejlede.');
      }
      await finishAuthenticatedLogin(res);
    } finally {
      isLoggingIn.value = false;
    }
  }

  async function logout() {
    stopConnectionHeartbeat();
    clearOfflineSessionMeta();
    clearActiveUserTheme();
    await apiLogoutSuite();
    isAuthenticated.value = false;
    isPublicShareMode.value = false;
    username.value = '';
    mailcowReachable.value = true;
    isPasswordModalOpen.value = false;
    is2faModalOpen.value = false;
    isAppPasswordsModalOpen.value = false;
    isRetentionModalOpen.value = false;
    applyCapabilities(undefined);

    const mailStore = useMailStore();
    const calendarStore = useCalendarStore();
    const contactsStore = useContactsStore();

    mailStore.resetState();
    calendarStore.resetState();
    contactsStore.resetState();

    await clearAllSuiteCaches().catch(() => {});
    resetUrlToRoot();
    isLoginModalOpen.value = true;
  }

  // --- Kryds-modulær integration (Mail <-> Kalender <-> Kontakter) ---
  function composeMailTo(email: string, name?: string) {
    if (!enabledModules.value.includes('mail')) return;
    const mailStore = useMailStore();
    setActiveModule('mail');
    const formatted = name?.trim() ? `${name.trim()} <${email.trim()}>` : email.trim();
    mailStore.openComposeModal('NEW', null, { to: [formatted] });
  }

  function composeMailToMany(
    recipients: Array<{ email: string; name?: string }>,
    field: 'to' | 'bcc' = 'bcc'
  ) {
    if (!enabledModules.value.includes('mail')) return;
    const seen = new Set<string>();
    const formatted: string[] = [];
    for (const r of recipients) {
      const cleanEmail = r.email.trim();
      const key = cleanEmail.toLowerCase();
      if (!cleanEmail || seen.has(key)) continue;
      seen.add(key);
      formatted.push(r.name?.trim() ? `${r.name.trim()} <${cleanEmail}>` : cleanEmail);
    }
    if (formatted.length === 0) return;
    const mailStore = useMailStore();
    setActiveModule('mail');
    mailStore.openComposeModal(
      'NEW',
      null,
      field === 'bcc' ? { bcc: formatted } : { to: formatted }
    );
  }

  function createEventFromMail(msg: MailDetail | MailHeader) {
    if (!enabledModules.value.includes('calendar')) return;
    const calendarStore = useCalendarStore();
    setActiveModule('calendar');
    calendarStore.openCreateEventFromMail({
      subject: msg.subject,
      from: msg.from,
      to: msg.to,
      date: msg.date,
      textBody: 'textBody' in msg ? msg.textBody : ''
    });
  }

  function saveSenderAsContact(name: string, email: string, emailImages?: string[]) {
    if (!enabledModules.value.includes('contacts')) return;
    const contactsStore = useContactsStore();
    contactsStore.openCreateContactModal({
      fullName: name,
      email,
      emailImages
    });
  }

  function mergeSenderIntoContact(
    contact: Contact,
    name: string,
    email: string,
    emailImages?: string[]
  ) {
    if (!enabledModules.value.includes('contacts')) return;
    const contactsStore = useContactsStore();
    contactsStore.openMergeSenderIntoContact(contact, {
      fullName: name,
      email,
      emailImages
    });
  }

  function openGlobalSearch(initialScope: GlobalSearchScope = 'ALL') {
    if (isPublicShareMode.value || !isAuthenticated.value) return;
    globalSearchInitialScope.value = initialScope;
    isGlobalSearchOpen.value = true;
  }

  function closeGlobalSearch() {
    isGlobalSearchOpen.value = false;
  }

  function toggleGlobalSearch() {
    if (isGlobalSearchOpen.value) closeGlobalSearch();
    else openGlobalSearch();
  }

  function openShortcutsModal() {
    if (!isAuthenticated.value) return;
    isShortcutsModalOpen.value = true;
  }

  function closeShortcutsModal() {
    isShortcutsModalOpen.value = false;
  }

  function toggleShortcutsModal() {
    if (isShortcutsModalOpen.value) closeShortcutsModal();
    else openShortcutsModal();
  }

  function jumpToCalendarDate(dateIso: string) {
    if (!enabledModules.value.includes('calendar')) return;
    pendingCalendarJumpDate.value = dateIso;
    setActiveModule('calendar');
  }

  function openContactDetailFromGlobal(contactId: string) {
    if (!enabledModules.value.includes('contacts')) return;
    pendingContactOpenId.value = contactId;
    setActiveModule('contacts');
  }

  function viewMailsForContact(contact: Contact) {
    if (!enabledModules.value.includes('mail')) return;
    const mailStore = useMailStore();
    const queryEmail = contact.emails?.find((e) => e.value?.trim())?.value.trim();
    const query = queryEmail || contact.fullName?.trim() || '';
    if (!query) return;
    setActiveModule('mail');
    mailStore.searchOnlyAttachments = false;
    mailStore.searchQuery = query;
    void mailStore.runServerSearch(true);
  }

  return {
    hasDefaultServer,
    enabledModules,
    defaultLanguage,
    sogoUrl,
    autoRefreshMinutes,
    setAutoRefreshMinutes,
    isAuthenticated,
    isPublicShareMode,
    username,
    isLoginModalOpen,
    isLoggingIn,
    isPasswordModalOpen,
    is2faModalOpen,
    isAppPasswordsModalOpen,
    isRetentionModalOpen,
    retentionModalTab,
    isGlobalSearchOpen,
    globalSearchInitialScope,
    isShortcutsModalOpen,
    pendingCalendarJumpDate,
    pendingContactOpenId,
    canChangePassword,
    canManageTempAliases,
    canManageAppPasswords,
    twoFactorEnabled,
    mailcowPortalUrl,
    openPasswordModal,
    open2faModal,
    openAppPasswordsModal,
    openRetentionModal,
    openGlobalSearch,
    closeGlobalSearch,
    toggleGlobalSearch,
    openShortcutsModal,
    closeShortcutsModal,
    toggleShortcutsModal,
    jumpToCalendarDate,
    openContactDetailFromGlobal,
    setTwoFactorEnabled,
    browserOnline,
    mailcowReachable,
    isCheckingConnection,
    connectionStatus,
    isOnline,
    reportMailcowStatus,
    checkMailcowReachability,
    activeModule,
    visitedModules,
    toasts,
    isAnyModuleEnabled,
    notify,
    dismissToast,
    setActiveModule,
    initSuite,
    login,
    verifyTwoFactorLogin,
    logout,
    composeMailTo,
    composeMailToMany,
    createEventFromMail,
    saveSenderAsContact,
    mergeSenderIntoContact,
    viewMailsForContact
  };
});
