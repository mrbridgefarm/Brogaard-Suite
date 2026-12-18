import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getWritableDataDir, getCandidateDataDirs, encryptJson, decryptJson } from './cryptoStore.js';
import {
  sendEmailViaSmtp,
  type MailServerCredentials,
  type SendMailPayload
} from './mailClient.js';
import { upsertAliasForUser } from './aliasStore.js';

export interface ScheduledMailSummaryDTO {
  id: string;
  sendAt: string;
  createdAt: string;
  status: 'pending' | 'sending' | 'failed';
  lastError?: string;
  fromEmail: string;
  fromName?: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  attachmentCount: number;
  textPreview: string;
}

interface ScheduledMailRecord {
  id: string;
  owner: string;
  sendAt: string;
  createdAt: string;
  status: 'pending' | 'sending' | 'failed';
  lastError?: string;
  creds: MailServerCredentials;
  payload: SendMailPayload;
  replyMeta?: { folder: string; uid: number };
  replaceDraft?: { folder: string; uid: number };
  saveAlias?: boolean;
}

interface PersistedScheduledMailState {
  items: ScheduledMailRecord[];
}

const SCHEDULED_MAIL_FILENAME = 'scheduled_mails.enc';
let cachedState: PersistedScheduledMailState | null = null;
let isWorkerRunning = false;

function userKey(username: string): string {
  return username.trim().toLowerCase();
}

function loadState(): PersistedScheduledMailState {
  if (cachedState) return cachedState;

  for (const dir of getCandidateDataDirs()) {
    const filePath = path.join(dir, SCHEDULED_MAIL_FILENAME);
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8').trim();
        const parsed = decryptJson<PersistedScheduledMailState>(raw);
        if (parsed && Array.isArray(parsed.items)) {
          cachedState = {
            items: parsed.items.map((item) => ({
              ...item,
              // Nulstil hængte "sending" jobs efter container-genstart
              status: item.status === 'sending' ? 'pending' : item.status
            }))
          };
          return cachedState;
        }
      }
    } catch {
      // Prøv næste datamappe eller start med tom kø
    }
  }

  cachedState = { items: [] };
  return cachedState;
}

function saveState(state: PersistedScheduledMailState): void {
  cachedState = state;
  try {
    const filePath = path.join(getWritableDataDir(), SCHEDULED_MAIL_FILENAME);
    fs.writeFileSync(filePath, encryptJson(state), { mode: 0o600 });
  } catch (err: any) {
    console.warn('Kunne ikke gemme planlagte mails på disk:', err?.message || err);
  }
}

function toSummaryDto(rec: ScheduledMailRecord): ScheduledMailSummaryDTO {
  const cleanText = String(rec.payload.textBody || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  return {
    id: rec.id,
    sendAt: rec.sendAt,
    createdAt: rec.createdAt,
    status: rec.status,
    ...(rec.lastError ? { lastError: rec.lastError } : {}),
    fromEmail: rec.payload.fromEmail,
    ...(rec.payload.fromName ? { fromName: rec.payload.fromName } : {}),
    to: rec.payload.to || [],
    cc: rec.payload.cc || [],
    bcc: rec.payload.bcc || [],
    subject: rec.payload.subject || '(Intet emne)',
    attachmentCount: rec.payload.attachments?.length || 0,
    textPreview: cleanText
  };
}

export function listScheduledMails(username: string): ScheduledMailSummaryDTO[] {
  const key = userKey(username);
  const state = loadState();
  return state.items
    .filter((item) => item.owner === key)
    .sort((a, b) => new Date(a.sendAt).getTime() - new Date(b.sendAt).getTime())
    .map(toSummaryDto);
}

export function scheduleMail(
  creds: MailServerCredentials,
  sendAtIso: string,
  payload: SendMailPayload,
  opts?: {
    replyMeta?: { folder: string; uid: number };
    replaceDraft?: { folder: string; uid: number };
    saveAlias?: boolean;
  }
): ScheduledMailSummaryDTO {
  const sendDate = new Date(sendAtIso);
  if (Number.isNaN(sendDate.getTime())) {
    throw new Error('Ugyldigt afsendelsestidspunkt.');
  }
  const now = Date.now();
  const sendMs = sendDate.getTime();
  if (sendMs < now + 20_000) {
    throw new Error('Tidspunktet skal ligge mindst 20 sekunder ude i fremtiden.');
  }
  if (sendMs > now + 366 * 86400_000) {
    throw new Error('Mails kan højst planlægges 1 år frem i tiden.');
  }

  const key = userKey(creds.username);
  const state = loadState();
  const userItems = state.items.filter((i) => i.owner === key);
  if (userItems.length >= 50) {
    throw new Error('Du kan højst have 50 planlagte mails i kø ad gangen.');
  }

  const rec: ScheduledMailRecord = {
    id: crypto.randomUUID(),
    owner: key,
    sendAt: sendDate.toISOString(),
    createdAt: new Date(now).toISOString(),
    status: 'pending',
    creds: { ...creds },
    payload,
    replyMeta: opts?.replyMeta,
    replaceDraft: opts?.replaceDraft,
    saveAlias: opts?.saveAlias
  };

  state.items.push(rec);
  saveState(state);
  return toSummaryDto(rec);
}

export function cancelScheduledMail(username: string, id: string): boolean {
  const key = userKey(username);
  const state = loadState();
  const idx = state.items.findIndex((i) => i.owner === key && i.id === id);
  if (idx === -1) return false;
  if (state.items[idx].status === 'sending') {
    throw new Error('Mailen er i gang med at blive sendt og kan ikke annulleres.');
  }
  state.items.splice(idx, 1);
  saveState(state);
  return true;
}

async function deliverRecord(rec: ScheduledMailRecord): Promise<void> {
  await sendEmailViaSmtp(rec.creds, rec.payload, rec.replyMeta, rec.replaceDraft);
  if (rec.saveAlias && rec.payload.fromEmail.includes('@')) {
    try {
      upsertAliasForUser(rec.creds.username, {
        email: rec.payload.fromEmail,
        displayName: rec.payload.fromName || undefined
      });
    } catch {
      // Ignorér alias-fejl efter vellykket afsendelse
    }
  }
}

export async function sendScheduledMailNow(username: string, id: string): Promise<boolean> {
  const key = userKey(username);
  const state = loadState();
  const rec = state.items.find((i) => i.owner === key && i.id === id);
  if (!rec) return false;
  if (rec.status === 'sending') {
    throw new Error('Mailen er allerede ved at blive sendt.');
  }

  rec.status = 'sending';
  delete rec.lastError;
  saveState(state);

  try {
    await deliverRecord(rec);
    const fresh = loadState();
    fresh.items = fresh.items.filter((i) => i.id !== id);
    saveState(fresh);
    return true;
  } catch (err: any) {
    rec.status = 'failed';
    rec.lastError = err?.message || 'SMTP-afsendelse fejlede.';
    saveState(state);
    throw err;
  }
}

async function processDueScheduledMails(): Promise<void> {
  if (isWorkerRunning) return;
  isWorkerRunning = true;

  try {
    const state = loadState();
    const now = Date.now();
    const dueIds = state.items
      .filter((i) => i.status === 'pending' && new Date(i.sendAt).getTime() <= now)
      .map((i) => i.id);

    for (const id of dueIds) {
      const current = loadState();
      const rec = current.items.find((i) => i.id === id);
      if (!rec || rec.status !== 'pending') continue;

      rec.status = 'sending';
      delete rec.lastError;
      saveState(current);

      try {
        await deliverRecord(rec);
        const after = loadState();
        after.items = after.items.filter((i) => i.id !== id);
        saveState(after);
      } catch (err: any) {
        rec.status = 'failed';
        rec.lastError = err?.message || 'SMTP-afsendelse fejlede.';
        saveState(current);
      }
    }
  } finally {
    isWorkerRunning = false;
  }
}

export function startScheduledMailWorker(): () => void {
  const timer = setInterval(() => {
    void processDueScheduledMails();
  }, 30 * 1000);
  timer.unref?.();
  return () => clearInterval(timer);
}
