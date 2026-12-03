import { ref } from 'vue';
import { L } from '../i18n';
import type { CalendarEvent } from '../types/calendar';
import type { MailHeader } from '../types/mail';
import type { DesktopNotificationClickData } from '../vite-env';

export type BrowserNotificationPermission = NotificationPermission | 'unsupported';

const MAIL_NOTIFICATIONS_KEY = 'brogaard_suite_mail_notifications_v1';
const notifiedEventKeys = new Set<string>();
let reminderIntervalId: number | null = null;
let notificationClickHandler: ((data: DesktopNotificationClickData) => void) | null = null;

function loadMailNotificationsPref(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(MAIL_NOTIFICATIONS_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveMailNotificationsPref(enabled: boolean) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MAIL_NOTIFICATIONS_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignorér storage-fejl
  }
}

export function isDesktopNotificationSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.brogaardDesktop?.isDesktop && typeof window.brogaardDesktop.showNotification === 'function')
  );
}

export function getBrowserNotificationPermission(): BrowserNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export const mailNotificationsEnabled = ref<boolean>(loadMailNotificationsPref());
export const browserNotificationPermission = ref<BrowserNotificationPermission>(
  getBrowserNotificationPermission()
);

export function refreshNotificationPermissionState(): BrowserNotificationPermission {
  const state = getBrowserNotificationPermission();
  browserNotificationPermission.value = state;
  if (!isDesktopNotificationSupported() && state !== 'granted' && mailNotificationsEnabled.value) {
    mailNotificationsEnabled.value = false;
    saveMailNotificationsPref(false);
  }
  return state;
}

export function setNotificationClickHandler(
  handler: ((data: DesktopNotificationClickData) => void) | null
) {
  notificationClickHandler = handler;
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    browserNotificationPermission.value = 'unsupported';
    return 'denied';
  }
  if (window.Notification.permission === 'granted') {
    browserNotificationPermission.value = 'granted';
    return 'granted';
  }
  const result = await window.Notification.requestPermission();
  browserNotificationPermission.value = result;
  return result;
}

export async function dispatchSystemNotification(options: {
  title: string;
  body?: string;
  tag?: string;
  silent?: boolean;
  data?: DesktopNotificationClickData;
}): Promise<boolean> {
  if (isDesktopNotificationSupported()) {
    try {
      const res = await window.brogaardDesktop!.showNotification!({
        title: options.title,
        body: options.body || '',
        silent: options.silent,
        data: options.data
      });
      return Boolean(res?.shown);
    } catch {
      return false;
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (window.Notification.permission !== 'granted') {
    return false;
  }

  try {
    const notif = new window.Notification(options.title, {
      body: options.body || '',
      icon: '/suite-icon.svg',
      tag: options.tag,
      silent: options.silent
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignorér fokus-fejl
      }
      if (options.data && notificationClickHandler) {
        notificationClickHandler(options.data);
      }
      notif.close();
    };
    return true;
  } catch {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.showNotification(options.title, {
            body: options.body || '',
            icon: '/suite-icon.svg',
            tag: options.tag,
            silent: options.silent,
            data: options.data
          });
          return true;
        }
      } catch {
        // Ignorér Service Worker notifikationsfejl
      }
    }
    return false;
  }
}

export async function setMailNotificationsEnabled(enabled: boolean): Promise<{
  enabled: boolean;
  reason: 'granted' | 'disabled' | 'denied' | 'unsupported';
}> {
  if (!enabled) {
    mailNotificationsEnabled.value = false;
    saveMailNotificationsPref(false);
    return { enabled: false, reason: 'disabled' };
  }

  if (isDesktopNotificationSupported()) {
    mailNotificationsEnabled.value = true;
    saveMailNotificationsPref(true);
    return { enabled: true, reason: 'granted' };
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    browserNotificationPermission.value = 'unsupported';
    mailNotificationsEnabled.value = false;
    saveMailNotificationsPref(false);
    return { enabled: false, reason: 'unsupported' };
  }

  let perm = window.Notification.permission;
  if (perm === 'default') {
    perm = await window.Notification.requestPermission();
  }
  browserNotificationPermission.value = perm;

  if (perm === 'granted') {
    mailNotificationsEnabled.value = true;
    saveMailNotificationsPref(true);
    return { enabled: true, reason: 'granted' };
  }

  mailNotificationsEnabled.value = false;
  saveMailNotificationsPref(false);
  return { enabled: false, reason: 'denied' };
}

export function toggleMailNotifications() {
  return setMailNotificationsEnabled(!mailNotificationsEnabled.value);
}

function formatSenderLabel(msg: MailHeader): string {
  const firstFrom = msg.from?.[0];
  if (!firstFrom) return L('Ukendt afsender', 'Unknown sender');
  return (firstFrom.name || firstFrom.address || L('Ukendt afsender', 'Unknown sender')).trim();
}

export async function sendNewMailNotification(arrivals: MailHeader[]): Promise<boolean> {
  if (!mailNotificationsEnabled.value || arrivals.length === 0) return false;
  if (!isDesktopNotificationSupported() && getBrowserNotificationPermission() !== 'granted') {
    return false;
  }

  const first = arrivals[0];
  const sender = formatSenderLabel(first);
  const subject = (first.subject || L('(Intet emne)', '(No subject)')).trim();

  const title =
    arrivals.length === 1
      ? L(`Ny mail fra ${sender}`, `New email from ${sender}`)
      : L(`${arrivals.length} nye mails`, `${arrivals.length} new emails`);

  const body =
    arrivals.length === 1
      ? subject
      : `${sender}: ${subject}${arrivals.length > 1 ? ` (+${arrivals.length - 1})` : ''}`;

  return dispatchSystemNotification({
    title,
    body,
    tag: `brogaard-mail-${first.folder}-${first.uid}`,
    data: {
      module: 'mail',
      folder: first.folder,
      uid: first.uid,
      messageId: first.id
    }
  });
}

export async function sendTestMailNotification(): Promise<boolean> {
  return dispatchSystemNotification({
    title: L('Brogaard Suite — Testnotifikation', 'Brogaard Suite — Test Notification'),
    body: L(
      'Notifikationer for nye e-mails er aktive på denne enhed.',
      'New email notifications are active on this device.'
    ),
    tag: 'brogaard-mail-test',
    data: {
      module: 'mail'
    }
  });
}

export function startReminderWatcher(getEvents: () => CalendarEvent[]) {
  if (reminderIntervalId !== null) {
    window.clearInterval(reminderIntervalId);
  }

  const checkReminders = () => {
    const canNotify =
      isDesktopNotificationSupported() ||
      (typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted');
    if (!canNotify) {
      return;
    }

    const nowMs = Date.now();
    const events = getEvents();

    for (const ev of events) {
      if (typeof ev.reminderMinutes !== 'number' || ev.reminderMinutes < 0) continue;
      const startMs = new Date(ev.start).getTime();
      if (Number.isNaN(startMs)) continue;

      const triggerMs = startMs - ev.reminderMinutes * 60 * 1000;
      const diffMs = nowMs - triggerMs;

      // Udløs hvis vi er inden for et 90-sekunders vindue af VALARM tidspunktet
      const key = `${ev.id}::${ev.start}::${ev.reminderMinutes}`;
      if (diffMs >= 0 && diffMs <= 90_000 && !notifiedEventKeys.has(key)) {
        notifiedEventKeys.add(key);
        void dispatchSystemNotification({
          title: `${L('Påmindelse:', 'Reminder:')} ${ev.title}`,
          body: `${ev.reminderMinutes === 0 ? L('Starter nu', 'Starting now') : L(`Starter om ${ev.reminderMinutes} min.`, `Starts in ${ev.reminderMinutes} min.`)}${ev.location ? ` • ${ev.location}` : ''}`,
          tag: key,
          data: {
            module: 'calendar'
          }
        });
      }
    }
  };

  reminderIntervalId = window.setInterval(checkReminders, 30_000);
  checkReminders();
}
