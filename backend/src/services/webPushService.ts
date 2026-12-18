import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getWritableDataDir, getCandidateDataDirs, encryptJson, decryptJson } from './cryptoStore.js';
import { fetchFolderMessages } from './mailClient.js';
import { fetchCalendars, fetchAllEvents, normalizeMailcowUrl } from './davClient.js';
import type { SuiteSessionPayload } from './sessionAuth.js';

export interface WebPushSubscriptionInput {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

interface StoredPushUserState {
  subscriptions: WebPushSubscriptionInput[];
  creds: SuiteSessionPayload;
  lastInboxUid: number;
  notifiedReminderKeys: string[];
  updatedAt: string;
}

interface PersistedWebPushState {
  vapidPublicKey: string;
  vapidPrivateKey: string;
  users: Record<string, StoredPushUserState>;
}

export interface WebPushNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  unreadCount?: number;
  data?: {
    module: 'mail' | 'calendar';
    folder?: string;
    uid?: number;
    messageId?: string;
  };
}

const PUSH_STATE_FILENAME = 'webpush_state.enc';

let cachedState: PersistedWebPushState | null = null;

function base64UrlEncode(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

function generateVapidKeyPair(): { publicKey: string; privateKey: string } {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    publicKey: base64UrlEncode(ecdh.getPublicKey()),
    privateKey: base64UrlEncode(ecdh.getPrivateKey())
  };
}

function loadWebPushState(): PersistedWebPushState {
  if (cachedState) return cachedState;

  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();

  for (const dir of getCandidateDataDirs()) {
    const filePath = path.join(dir, PUSH_STATE_FILENAME);
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8').trim();
        const parsed = decryptJson<PersistedWebPushState>(raw);
        if (parsed && parsed.vapidPublicKey && parsed.vapidPrivateKey && parsed.users) {
          cachedState = {
            vapidPublicKey: envPub || parsed.vapidPublicKey,
            vapidPrivateKey: envPriv || parsed.vapidPrivateKey,
            users: parsed.users
          };
          return cachedState;
        }
      }
    } catch {
      // Prøv næste datamappe eller opret ny state
    }
  }

  const keys = envPub && envPriv ? { publicKey: envPub, privateKey: envPriv } : generateVapidKeyPair();
  cachedState = {
    vapidPublicKey: keys.publicKey,
    vapidPrivateKey: keys.privateKey,
    users: {}
  };
  saveWebPushState(cachedState);
  return cachedState;
}

function saveWebPushState(state: PersistedWebPushState): void {
  cachedState = state;
  try {
    const filePath = path.join(getWritableDataDir(), PUSH_STATE_FILENAME);
    fs.writeFileSync(filePath, encryptJson(state), { mode: 0o600 });
  } catch (err: any) {
    console.warn('Kunne ikke gemme Web Push state på disk:', err?.message || err);
  }
}

function buildVapidAuthorizationHeader(endpoint: string, publicKey: string, privateKey: string): string {
  const origin = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const subject = (process.env.VAPID_SUBJECT || 'mailto:noreply@localhost').trim();

  const headerB64 = base64UrlEncode(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' }), 'utf8'));
  const claimsB64 = base64UrlEncode(
    Buffer.from(JSON.stringify({ aud: origin, exp, sub: subject }), 'utf8')
  );
  const unsigned = `${headerB64}.${claimsB64}`;

  const pubBytes = base64UrlDecode(publicKey);
  const keyObj = crypto.createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: base64UrlEncode(pubBytes.subarray(1, 33)),
      y: base64UrlEncode(pubBytes.subarray(33, 65)),
      d: privateKey
    },
    format: 'jwk'
  });

  const sig = crypto.sign('sha256', Buffer.from(unsigned, 'utf8'), {
    key: keyObj,
    dsaEncoding: 'ieee-p1363'
  });
  const jwt = `${unsigned}.${base64UrlEncode(sig)}`;
  return `vapid t=${jwt}, k=${publicKey}`;
}

/**
 * Krypterer Web Push payload efter RFC 8291 + RFC 8188 (Content-Encoding: aes128gcm) med ren Node.js crypto.
 */
function encryptWebPushPayload(
  sub: WebPushSubscriptionInput,
  payloadJson: string
): Buffer {
  const uaPublic = base64UrlDecode(sub.keys.p256dh);
  const authSecret = base64UrlDecode(sub.keys.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Ugyldig p256dh nøgle fra browser.');
  }
  if (authSecret.length < 12) {
    throw new Error('Ugyldig auth secret fra browser.');
  }

  const salt = crypto.randomBytes(16);
  const asEcdh = crypto.createECDH('prime256v1');
  asEcdh.generateKeys();
  const asPublic = asEcdh.getPublicKey();
  const ecdhSecret = asEcdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\x00', 'utf8'),
    uaPublic,
    asPublic
  ]);
  const ikm = Buffer.from(
    crypto.hkdfSync('sha256', ecdhSecret, authSecret, keyInfo, 32)
  );

  const cek = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\x00', 'utf8'), 16)
  );
  const nonce = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\x00', 'utf8'), 12)
  );

  const plaintext = Buffer.concat([Buffer.from(payloadJson, 'utf8'), Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);

  const rsBuf = Buffer.alloc(4);
  rsBuf.writeUInt32BE(4096, 0);
  const idLenBuf = Buffer.from([asPublic.length]);

  return Buffer.concat([salt, rsBuf, idLenBuf, asPublic, encrypted]);
}

async function sendWebPushToSubscription(
  sub: WebPushSubscriptionInput,
  payload: WebPushNotificationPayload,
  publicKey: string,
  privateKey: string
): Promise<'ok' | 'expired' | 'failed'> {
  try {
    const endpointUrl = new URL(sub.endpoint);
    if (endpointUrl.protocol !== 'https:' && endpointUrl.hostname !== 'localhost' && endpointUrl.hostname !== '127.0.0.1') {
      return 'failed';
    }
    const body = encryptWebPushPayload(sub, JSON.stringify(payload));
    const authHeader = buildVapidAuthorizationHeader(sub.endpoint, publicKey, privateKey);

    const res = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '3600',
        Urgency: 'normal'
      },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(10000)
    });

    if (res.status === 404 || res.status === 410) {
      return 'expired';
    }
    return res.ok ? 'ok' : 'failed';
  } catch {
    return 'failed';
  }
}

function userKey(username: string): string {
  return username.trim().toLowerCase();
}

export function getWebPushPublicKey(): string {
  return loadWebPushState().vapidPublicKey;
}

export function getUserPushStatus(username: string): {
  supported: boolean;
  publicKey: string;
  subscriptionCount: number;
  enabled: boolean;
} {
  const state = loadWebPushState();
  const entry = state.users[userKey(username)];
  const count = entry ? entry.subscriptions.length : 0;
  return {
    supported: true,
    publicKey: state.vapidPublicKey,
    subscriptionCount: count,
    enabled: count > 0
  };
}

export async function subscribeUserPush(
  session: SuiteSessionPayload,
  subscription: WebPushSubscriptionInput
): Promise<{ subscriptionCount: number }> {
  const state = loadWebPushState();
  const key = userKey(session.username);
  const existing = state.users[key];

  let lastInboxUid = existing?.lastInboxUid || 0;
  if (!existing || lastInboxUid === 0) {
    try {
      const inbox = await fetchFolderMessages(session, 'INBOX', { limit: 20 });
      const maxUid = inbox.messages.reduce((m, msg) => Math.max(m, msg.uid || 0), 0);
      lastInboxUid = maxUid;
    } catch {
      // Behold 0 hvis IMAP midlertidigt fejler
    }
  }

  const subs = existing ? [...existing.subscriptions] : [];
  const cleanSub: WebPushSubscriptionInput = {
    endpoint: subscription.endpoint.trim(),
    expirationTime: subscription.expirationTime ?? null,
    keys: {
      p256dh: subscription.keys.p256dh.trim(),
      auth: subscription.keys.auth.trim()
    }
  };
  const idx = subs.findIndex((s) => s.endpoint === cleanSub.endpoint);
  if (idx !== -1) subs[idx] = cleanSub;
  else subs.push(cleanSub);

  state.users[key] = {
    subscriptions: subs.slice(-10),
    creds: { ...session },
    lastInboxUid,
    notifiedReminderKeys: existing?.notifiedReminderKeys || [],
    updatedAt: new Date().toISOString()
  };
  saveWebPushState(state);

  return { subscriptionCount: state.users[key].subscriptions.length };
}

export function unsubscribeUserPush(
  username: string,
  endpoint?: string
): { subscriptionCount: number } {
  const state = loadWebPushState();
  const key = userKey(username);
  const entry = state.users[key];
  if (!entry) return { subscriptionCount: 0 };

  if (endpoint && endpoint.trim()) {
    entry.subscriptions = entry.subscriptions.filter((s) => s.endpoint !== endpoint.trim());
  } else {
    entry.subscriptions = [];
  }

  if (entry.subscriptions.length === 0) {
    delete state.users[key];
  } else {
    entry.updatedAt = new Date().toISOString();
  }
  saveWebPushState(state);
  return { subscriptionCount: state.users[key]?.subscriptions.length || 0 };
}

async function deliverToUser(
  key: string,
  payload: WebPushNotificationPayload
): Promise<number> {
  const state = loadWebPushState();
  const entry = state.users[key];
  if (!entry || entry.subscriptions.length === 0) return 0;

  let delivered = 0;
  const remaining: WebPushSubscriptionInput[] = [];
  let changed = false;

  for (const sub of entry.subscriptions) {
    const status = await sendWebPushToSubscription(
      sub,
      payload,
      state.vapidPublicKey,
      state.vapidPrivateKey
    );
    if (status === 'expired') {
      changed = true;
      continue;
    }
    remaining.push(sub);
    if (status === 'ok') delivered++;
  }

  if (changed) {
    if (remaining.length === 0) {
      delete state.users[key];
    } else {
      entry.subscriptions = remaining;
      entry.updatedAt = new Date().toISOString();
    }
    saveWebPushState(state);
  }
  return delivered;
}

export async function sendTestWebPush(username: string): Promise<number> {
  return deliverToUser(userKey(username), {
    title: 'Brogaard Suite — Web Push aktiv',
    body: 'Du modtager nu beskeder og påmindelser på denne enhed — også når appen er lukket.',
    tag: 'brogaard-webpush-test',
    url: '/mail',
    data: { module: 'mail' }
  });
}

const calendarSnapshotCache = new Map<
  string,
  { fetchedAt: number; events: Array<{ uid: string; title: string; start: string; reminderMinutes?: number | null }> }
>();

let isPollerRunning = false;

async function pollSubscribedUsersForPush(): Promise<void> {
  if (isPollerRunning) return;
  isPollerRunning = true;

  try {
    const state = loadWebPushState();
    const entries = Object.entries(state.users);
    if (entries.length === 0) return;

    for (const [key, entry] of entries) {
      if (!entry.subscriptions.length || !entry.creds?.username || !entry.creds?.password) continue;

      let dirty = false;

      // 1. Tjek for nye ulæste mails i INBOX
      try {
        const inbox = await fetchFolderMessages(entry.creds, 'INBOX', { limit: 20 });
        const maxSeenUid = inbox.messages.reduce((m, msg) => Math.max(m, msg.uid || 0), entry.lastInboxUid);
        const newArrivals = inbox.messages
          .filter((m) => !m.seen && m.uid > entry.lastInboxUid)
          .sort((a, b) => b.uid - a.uid);

        if (maxSeenUid > entry.lastInboxUid) {
          entry.lastInboxUid = maxSeenUid;
          dirty = true;
        }

        if (newArrivals.length > 0) {
          const newest = newArrivals[0];
          const sender = newest.from?.[0]?.name || newest.from?.[0]?.address || 'Ukendt afsender';
          const title =
            newArrivals.length === 1
              ? `Ny mail fra ${sender}`
              : `${newArrivals.length} nye mails`;
          const body =
            newArrivals.length === 1
              ? newest.subject || '(Intet emne)'
              : `${sender}: ${newest.subject || '(Intet emne)'} (+${newArrivals.length - 1})`;

          await deliverToUser(key, {
            title,
            body,
            tag: `brogaard-mail-${newest.folder}-${newest.uid}`,
            url: '/mail',
            unreadCount: inbox.unread,
            data: {
              module: 'mail',
              folder: newest.folder,
              uid: newest.uid,
              messageId: newest.messageId
            }
          });
        }
      } catch {
        // Ignorér midlertidige IMAP-fejl i baggrunds-poll
      }

      // 2. Tjek kommende CalDAV kalenderpåmindelser (cachet i 5 min for at skåne serveren)
      try {
        const calSnapshot = calendarSnapshotCache.get(key);
        let events = calSnapshot && Date.now() - calSnapshot.fetchedAt < 5 * 60 * 1000
          ? calSnapshot.events
          : null;

        if (!events) {
          const calUrl =
            entry.creds.caldavUrl ||
            normalizeMailcowUrl(
              process.env.DEFAULT_CALDAV_URL || `https://${entry.creds.imapHost}/SOGo/dav/`
            );
          const davCreds = {
            serverUrl: calUrl,
            username: entry.creds.username,
            password: entry.creds.password
          };
          const cals = await fetchCalendars(davCreds);
          const rawEvents = await fetchAllEvents(davCreds, cals);
          events = rawEvents.map((e) => ({
            uid: e.uid,
            title: e.title,
            start: e.start,
            reminderMinutes: e.reminderMinutes
          }));
          calendarSnapshotCache.set(key, { fetchedAt: Date.now(), events });
        }

        const nowMs = Date.now();
        const seenReminders = new Set(entry.notifiedReminderKeys || []);
        for (const ev of events) {
          if (typeof ev.reminderMinutes !== 'number' || ev.reminderMinutes < 0) continue;
          const startMs = new Date(ev.start).getTime();
          if (Number.isNaN(startMs)) continue;
          const triggerMs = startMs - ev.reminderMinutes * 60 * 1000;
          const diffMs = nowMs - triggerMs;
          if (diffMs >= 0 && diffMs <= 3 * 60 * 1000) {
            const rKey = `${ev.uid}::${triggerMs}`;
            if (seenReminders.has(rKey)) continue;
            seenReminders.add(rKey);
            dirty = true;
            await deliverToUser(key, {
              title: `Påmindelse: ${ev.title}`,
              body: ev.reminderMinutes === 0 ? 'Starter nu' : `Starter om ${ev.reminderMinutes} min.`,
              tag: `brogaard-cal-${ev.uid}`,
              url: '/calendar',
              data: { module: 'calendar' }
            });
          }
        }
        if (dirty) {
          entry.notifiedReminderKeys = Array.from(seenReminders).slice(-200);
        }
      } catch {
        // Ignorér midlertidige CalDAV-fejl
      }

      if (dirty) {
        entry.updatedAt = new Date().toISOString();
        saveWebPushState(state);
      }
    }
  } finally {
    isPollerRunning = false;
  }
}

export function startWebPushBackgroundPoller(): () => void {
  const timer = setInterval(() => {
    void pollSubscribedUsersForPush();
  }, 2 * 60 * 1000);
  timer.unref?.();
  return () => clearInterval(timer);
}
