import fs from 'node:fs';
import path from 'node:path';
import { getWritableDataDir, getCandidateDataDirs, encryptJson, decryptJson } from './cryptoStore.js';
import { cleanupOldFolderMessages } from './mailClient.js';
import { fetchOwnCalendarsFast, fetchAllEvents, deleteCalDavEvent } from './davClient.js';
import type { SuiteSessionPayload } from './sessionAuth.js';

export interface MailFolderRetentionRule {
  folderPath: string;
  olderThanDays: number;
  enabled: boolean;
}

export interface CalendarRetentionConfig {
  enabled: boolean;
  olderThanDays: number;
  calendarIds: string[];
}

export interface RetentionLastRunSummary {
  ranAt: string;
  source: 'scheduled' | 'manual';
  mailMovedToTrash: number;
  mailPermanentlyDeleted: number;
  calendarDeleted: number;
  errors: string[];
}

export interface UserRetentionConfigDTO {
  mailRules: MailFolderRetentionRule[];
  calendar: CalendarRetentionConfig;
  lastRun?: RetentionLastRunSummary;
  nextScheduledRunAt?: string;
}

export type RetentionCredentials = Omit<SuiteSessionPayload, 'exp'> & { exp?: number };

interface StoredUserRetentionRecord {
  mailRules: MailFolderRetentionRule[];
  calendar: CalendarRetentionConfig;
  creds?: RetentionCredentials;
  lastRun?: RetentionLastRunSummary;
  updatedAt: string;
}

interface PersistedRetentionState {
  users: Record<string, StoredUserRetentionRecord>;
}

const RETENTION_STATE_FILENAME = 'retention_state.enc';
const DAY_MS = 24 * 60 * 60 * 1000;
const INITIAL_DELAY_MS = 5 * 60 * 1000;
const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const MAX_MAIL_RULES = 30;

let cachedState: PersistedRetentionState | null = null;
const runningUsers = new Set<string>();

function canonicalUserKey(username: string): string {
  return username.trim().toLowerCase();
}

function clampDays(raw: unknown, min: number, max: number, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function defaultCalendarConfig(): CalendarRetentionConfig {
  return {
    enabled: false,
    olderThanDays: 365,
    calendarIds: []
  };
}

function normalizeMailRules(raw: unknown): MailFolderRetentionRule[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: MailFolderRetentionRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const folderPath = typeof (item as any).folderPath === 'string'
      ? (item as any).folderPath.trim()
      : '';
    if (!folderPath || seen.has(folderPath)) continue;
    seen.add(folderPath);
    result.push({
      folderPath,
      olderThanDays: clampDays((item as any).olderThanDays, 7, 3650, 180),
      enabled: Boolean((item as any).enabled)
    });
    if (result.length >= MAX_MAIL_RULES) break;
  }
  return result;
}

function normalizeCalendarConfig(raw: unknown): CalendarRetentionConfig {
  if (!raw || typeof raw !== 'object') return defaultCalendarConfig();
  const obj = raw as Record<string, unknown>;
  const calendarIds = Array.isArray(obj.calendarIds)
    ? Array.from(
        new Set(
          obj.calendarIds
            .filter((x): x is string => typeof x === 'string')
            .map((x) => x.trim())
            .filter(Boolean)
        )
      ).slice(0, 50)
    : [];
  return {
    enabled: Boolean(obj.enabled),
    olderThanDays: clampDays(obj.olderThanDays, 30, 3650, 365),
    calendarIds
  };
}

function hasActiveRetentionRules(cfg: {
  mailRules: MailFolderRetentionRule[];
  calendar: CalendarRetentionConfig;
}): boolean {
  return cfg.calendar.enabled || cfg.mailRules.some((r) => r.enabled);
}

/**
 * Sikkerhedsregel for kalender-oprydning:
 * Aktive tilbagevendende serier (RRULE uden UNTIL eller med UNTIL >= cutoffMs)
 * må ALDRIG slettes automatisk eller manuelt.
 */
export function isCalendarEventSafelyExpiredBefore(
  ev: { start: string; end?: string; rrule?: string | null },
  cutoffMs: number
): boolean {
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

function loadState(): PersistedRetentionState {
  if (cachedState) return cachedState;

  for (const dir of getCandidateDataDirs()) {
    const filePath = path.join(dir, RETENTION_STATE_FILENAME);
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8').trim();
        const parsed = decryptJson<PersistedRetentionState>(raw);
        if (parsed && parsed.users && typeof parsed.users === 'object') {
          cachedState = { users: parsed.users };
          return cachedState;
        }
      }
    } catch {
      // Prøv næste datamappe eller start tom
    }
  }

  cachedState = { users: {} };
  return cachedState;
}

function saveState(state: PersistedRetentionState): void {
  cachedState = state;
  try {
    const filePath = path.join(getWritableDataDir(), RETENTION_STATE_FILENAME);
    fs.writeFileSync(filePath, encryptJson(state), 'utf8');
  } catch (err) {
    console.warn('[Retention] Kunne ikke gemme retention_state.enc:', err);
  }
}

function toPublicDTO(rec?: StoredUserRetentionRecord): UserRetentionConfigDTO {
  if (!rec) {
    return {
      mailRules: [],
      calendar: defaultCalendarConfig()
    };
  }
  const active = hasActiveRetentionRules(rec);
  const nextScheduledRunAt = active
    ? new Date(
        rec.lastRun?.ranAt
          ? new Date(rec.lastRun.ranAt).getTime() + DAY_MS
          : Date.now() + DAY_MS
      ).toISOString()
    : undefined;
  return {
    mailRules: rec.mailRules.map((r) => ({ ...r })),
    calendar: {
      enabled: rec.calendar.enabled,
      olderThanDays: rec.calendar.olderThanDays,
      calendarIds: [...rec.calendar.calendarIds]
    },
    ...(rec.lastRun ? { lastRun: { ...rec.lastRun, errors: [...rec.lastRun.errors] } } : {}),
    ...(nextScheduledRunAt ? { nextScheduledRunAt } : {})
  };
}

export function getUserRetentionConfig(username: string): UserRetentionConfigDTO {
  const userKey = canonicalUserKey(username);
  if (!userKey) return toPublicDTO();
  const state = loadState();
  return toPublicDTO(state.users[userKey]);
}

export function saveUserRetentionConfig(
  session: RetentionCredentials,
  input: {
    mailRules: MailFolderRetentionRule[];
    calendar: CalendarRetentionConfig;
  }
): UserRetentionConfigDTO {
  const userKey = canonicalUserKey(session.username);
  if (!userKey) {
    throw new Error('Ugyldig brugerkonto.');
  }
  const state = loadState();
  const existing = state.users[userKey];
  const mailRules = normalizeMailRules(input.mailRules);
  const calendar = normalizeCalendarConfig(input.calendar);
  const active = hasActiveRetentionRules({ mailRules, calendar });

  const record: StoredUserRetentionRecord = {
    mailRules,
    calendar,
    ...(active ? { creds: { ...session } } : {}),
    ...(existing?.lastRun ? { lastRun: existing.lastRun } : {}),
    updatedAt: new Date().toISOString()
  };

  state.users[userKey] = record;
  saveState(state);
  return toPublicDTO(record);
}

export function refreshRetentionCredentials(
  username: string,
  sessionOrPassword: RetentionCredentials | string
): void {
  const userKey = canonicalUserKey(username);
  if (!userKey) return;
  const state = loadState();
  const existing = state.users[userKey];
  if (!existing || !hasActiveRetentionRules(existing) || !existing.creds) return;

  if (typeof sessionOrPassword === 'string') {
    existing.creds = { ...existing.creds, password: sessionOrPassword };
  } else {
    existing.creds = { ...sessionOrPassword };
  }
  existing.updatedAt = new Date().toISOString();
  saveState(state);
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      await worker(items[current]);
    }
  });
  await Promise.all(runners);
}

export async function runRetentionForUser(
  username: string,
  source: 'scheduled' | 'manual',
  liveSession?: RetentionCredentials
): Promise<{ summary: RetentionLastRunSummary; config: UserRetentionConfigDTO }> {
  const userKey = canonicalUserKey(username);
  if (!userKey) {
    throw new Error('Ugyldig brugerkonto.');
  }
  if (runningUsers.has(userKey)) {
    throw new Error('Oprydning kører allerede for denne konto. Prøv igen om et øjeblik.');
  }

  const state = loadState();
  const record = state.users[userKey];
  if (!record || !hasActiveRetentionRules(record)) {
    const emptySummary: RetentionLastRunSummary = {
      ranAt: new Date().toISOString(),
      source,
      mailMovedToTrash: 0,
      mailPermanentlyDeleted: 0,
      calendarDeleted: 0,
      errors: []
    };
    return { summary: emptySummary, config: toPublicDTO(record) };
  }

  const creds = liveSession || record.creds;
  if (!creds) {
    throw new Error('Ingen gemte loginoplysninger til automatisk oprydning. Gem dine regler igen.');
  }
  if (liveSession && hasActiveRetentionRules(record)) {
    record.creds = { ...liveSession };
  }

  runningUsers.add(userKey);
  const summary: RetentionLastRunSummary = {
    ranAt: new Date().toISOString(),
    source,
    mailMovedToTrash: 0,
    mailPermanentlyDeleted: 0,
    calendarDeleted: 0,
    errors: []
  };

  try {
    // 1. Mail auto-oprydning pr. mappe
    for (const rule of record.mailRules) {
      if (!rule.enabled) continue;
      try {
        const cutoffIso = new Date(Date.now() - rule.olderThanDays * DAY_MS).toISOString();
        const res = await cleanupOldFolderMessages(creds, {
          folderPath: rule.folderPath,
          beforeDateIso: cutoffIso
        });
        if (res.movedToTrash) {
          summary.mailMovedToTrash += res.affectedCount;
        } else {
          summary.mailPermanentlyDeleted += res.affectedCount;
        }
      } catch (err: any) {
        summary.errors.push(`Mail (${rule.folderPath}): ${err?.message || 'Fejl ved oprydning'}`);
      }
    }

    // 2. Kalender auto-oprydning (kun egne redigérbare kalendere og afsluttede aftaler)
    if (record.calendar.enabled) {
      try {
        if (!creds.caldavUrl) {
          throw new Error('Ingen CalDAV-adresse konfigureret.');
        }
        const davCreds = {
          serverUrl: creds.caldavUrl,
          username: creds.username,
          password: creds.password,
          clientIp: creds.clientIp
        };
        const ownCals = await fetchOwnCalendarsFast(davCreds);
        const allowSet =
          record.calendar.calendarIds.length > 0
            ? new Set(record.calendar.calendarIds)
            : null;
        const targetCals = ownCals.filter(
          (c) => !c.readOnly && !c.isShared && (!allowSet || allowSet.has(c.id))
        );
        if (targetCals.length > 0) {
          const events = await fetchAllEvents(davCreds, targetCals);
          const cutoffMs = Date.now() - record.calendar.olderThanDays * DAY_MS;
          const toDelete = events.filter(
            (ev) => Boolean(ev.caldavUrl) && isCalendarEventSafelyExpiredBefore(ev, cutoffMs)
          );
          await runWithConcurrency(toDelete, 4, async (ev) => {
            try {
              await deleteCalDavEvent(davCreds, ev.caldavUrl as string, ev.etag);
              summary.calendarDeleted += 1;
            } catch (err: any) {
              summary.errors.push(
                `Kalender (${ev.title || 'Aftale'}): ${err?.message || 'Kunne ikke slettes'}`
              );
            }
          });
        }
      } catch (err: any) {
        summary.errors.push(`Kalender: ${err?.message || 'Fejl ved oprydning'}`);
      }
    }

    record.lastRun = summary;
    record.updatedAt = new Date().toISOString();
    state.users[userKey] = record;
    saveState(state);

    return { summary, config: toPublicDTO(record) };
  } finally {
    runningUsers.delete(userKey);
  }
}

async function runScheduledTick(): Promise<void> {
  const state = loadState();
  const entries = Object.entries(state.users);
  for (const [userKey, rec] of entries) {
    if (!hasActiveRetentionRules(rec) || !rec.creds) continue;
    const lastMs = rec.lastRun?.ranAt ? Date.parse(rec.lastRun.ranAt) : 0;
    if (lastMs && !Number.isNaN(lastMs) && Date.now() - lastMs < DAY_MS) {
      continue;
    }
    try {
      await runRetentionForUser(userKey, 'scheduled');
    } catch (err: any) {
      console.warn(`[Retention] Planlagt kørsel fejlede for ${userKey}:`, err?.message || err);
    }
  }
}

export function startRetentionBackgroundWorker(): () => void {
  const initialTimer = setTimeout(() => {
    void runScheduledTick().catch(() => {});
  }, INITIAL_DELAY_MS);
  initialTimer.unref?.();

  const intervalTimer = setInterval(() => {
    void runScheduledTick().catch(() => {});
  }, CHECK_INTERVAL_MS);
  intervalTimer.unref?.();

  return () => {
    clearTimeout(initialTimer);
    clearInterval(intervalTimer);
  };
}
