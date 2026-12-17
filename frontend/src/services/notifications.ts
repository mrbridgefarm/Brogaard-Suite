import { ref } from 'vue';
import { L } from '../i18n';
import type { CalendarEvent } from '../types/calendar';
import type { MailHeader } from '../types/mail';
export interface SystemNotificationClickData {
  module: 'mail' | 'calendar';
  folder?: string;
  uid?: number;
  messageId?: string;
}

export type BrowserNotificationPermission = NotificationPermission | 'unsupported';

const MAIL_NOTIFICATIONS_KEY = 'brogaard_suite_mail_notifications_v1';
const notifiedEventKeys = new Set<string>();
let reminderIntervalId: number | null = null;
let notificationClickHandler: ((data: SystemNotificationClickData) => void) | null = null;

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
  if (state !== 'granted' && mailNotificationsEnabled.value) {
    mailNotificationsEnabled.value = false;
    saveMailNotificationsPref(false);
  }
  return state;
}

export function setNotificationClickHandler(
  handler: ((data: SystemNotificationClickData) => void) | null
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
  data?: SystemNotificationClickData;
}): Promise<boolean> {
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
  if (getBrowserNotificationPermission() !== 'granted') {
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
      typeof window !== 'undefined' &&
      'Notification' in window &&
      window.Notification.permission === 'granted';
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

// --- Rigtige baggrunds-Web Push notifikationer (VAPID + Service Worker) ---
export const webPushSupported = ref<boolean>(
  typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
);
export const webPushEnabled = ref<boolean>(false);
export const webPushSubscriptionCount = ref<number>(0);

let swMessageListenerBound = false;
function bindServiceWorkerMessageListener() {
  if (swMessageListenerBound || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  swMessageListenerBound = true;
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    const msg = event.data;
    if (msg && msg.type === 'BROGAARD_NOTIFICATION_CLICK' && msg.data && notificationClickHandler) {
      notificationClickHandler(msg.data as SystemNotificationClickData);
    }
  });
}
bindServiceWorkerMessageListener();

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buf = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buf);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function refreshWebPushStatus(): Promise<{
  supported: boolean;
  enabled: boolean;
  subscriptionCount: number;
}> {
  if (!webPushSupported.value) {
    webPushEnabled.value = false;
    webPushSubscriptionCount.value = 0;
    return { supported: false, enabled: false, subscriptionCount: 0 };
  }
  try {
    const res = await fetch('/api/push/status', { credentials: 'include' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      return {
        supported: webPushSupported.value,
        enabled: webPushEnabled.value,
        subscriptionCount: webPushSubscriptionCount.value
      };
    }
    const reg = await navigator.serviceWorker.getRegistration();
    const localSub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
    webPushSubscriptionCount.value = Number(data.subscriptionCount || 0);
    webPushEnabled.value = Boolean(localSub && data.subscriptionCount > 0);
    return {
      supported: true,
      enabled: webPushEnabled.value,
      subscriptionCount: webPushSubscriptionCount.value
    };
  } catch {
    return {
      supported: webPushSupported.value,
      enabled: webPushEnabled.value,
      subscriptionCount: webPushSubscriptionCount.value
    };
  }
}

export async function enableWebPush(): Promise<{
  enabled: boolean;
  subscriptionCount: number;
  error?: string;
}> {
  if (!webPushSupported.value) {
    return {
      enabled: false,
      subscriptionCount: 0,
      error: L('Web Push understøttes ikke i denne browser.', 'Web Push is not supported in this browser.')
    };
  }

  let perm = window.Notification.permission;
  if (perm === 'default') {
    perm = await window.Notification.requestPermission();
  }
  browserNotificationPermission.value = perm;
  if (perm !== 'granted') {
    return {
      enabled: false,
      subscriptionCount: 0,
      error: L('Notifikationer er blokeret i browseren.', 'Notifications are blocked in the browser.')
    };
  }

  const statusRes = await fetch('/api/push/status', { credentials: 'include' });
  const statusData = await statusRes.json().catch(() => ({}));
  if (!statusRes.ok || !statusData.ok || !statusData.publicKey) {
    return {
      enabled: false,
      subscriptionCount: 0,
      error: statusData.error || L('Kunne ikke hente serverens Web Push nøgle.', 'Could not fetch server Web Push key.')
    };
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(String(statusData.publicKey))
    });
  }

  const subRes = await fetch('/api/push/subscribe', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON() })
  });
  const subData = await subRes.json().catch(() => ({}));
  if (!subRes.ok || !subData.ok) {
    return {
      enabled: false,
      subscriptionCount: webPushSubscriptionCount.value,
      error: subData.error || L('Kunne ikke aktivere Web Push på serveren.', 'Could not activate Web Push on server.')
    };
  }

  mailNotificationsEnabled.value = true;
  saveMailNotificationsPref(true);
  webPushEnabled.value = true;
  webPushSubscriptionCount.value = Number(subData.subscriptionCount || 1);
  return { enabled: true, subscriptionCount: webPushSubscriptionCount.value };
}

export async function disableWebPush(): Promise<void> {
  let endpoint: string | undefined;
  if (webPushSupported.value) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
      }
    } catch {
      // Ignorér
    }
  }
  await fetch('/api/push/unsubscribe', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint })
  }).catch(() => {});

  webPushEnabled.value = false;
  await refreshWebPushStatus();
}

export async function sendWebPushTest(): Promise<{ deliveredCount: number }> {
  const res = await fetch('/api/push/test', {
    method: 'POST',
    credentials: 'include'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || L('Test Web Push fejlede.', 'Test Web Push failed.'));
  }
  return { deliveredCount: Number(data.deliveredCount || 0) };
}
