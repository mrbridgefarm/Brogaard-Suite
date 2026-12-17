import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import {
  encryptText,
  decryptText,
  encryptJson,
  decryptJson,
  getWritableDataDir,
  getCandidateDataDirs
} from './cryptoStore.js';

export const TOTP_TRUST_COOKIE_NAME = 'brogaard_suite_2fa_trust';
export const TOTP_TRUST_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const TOTP_PERIOD_SEC = 30;
const SETUP_TTL_MS = 15 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_CHALLENGE_ATTEMPTS = 5;
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BACKUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface TwoFactorStatusDTO {
  enabled: boolean;
  enabledAt: string | null;
  remainingBackupCodes: number;
  trustedDeviceCount: number;
}

interface TrustedDeviceRecord {
  id: string;
  tokenHash: string;
  userAgent: string;
  createdAt: string;
  expiresAt: number;
}

interface StoredTotpRecord {
  enabled: boolean;
  encryptedSecret: string;
  backupSalt: string;
  backupCodeHashes: string[];
  trustedDevices: TrustedDeviceRecord[];
  enabledAt: string | null;
}

type AllTotpRecords = Record<string, StoredTotpRecord>;

export interface Login2faChallengePayload {
  username: string;
  password: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  caldavUrl: string;
}

interface PendingChallengeEntry {
  payload: Login2faChallengePayload;
  failedAttempts: number;
  expiresAt: number;
}

interface TrustedDeviceCookiePayload {
  u: string;
  id: string;
  t: string;
  exp: number;
}

let memoryRecords: AllTotpRecords | null = null;
const pendingSetups = new Map<string, { secret: string; expiresAt: number }>();
const pendingLoginChallenges = new Map<string, PendingChallengeEntry>();

function canonicalUserKey(username: string): string {
  return username.trim().toLowerCase();
}

function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error('Ugyldig Base32 TOTP-hemmelighed.');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function computeHotp(secretBuf: Buffer, counter: number): string {
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', secretBuf).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

function constantTimeEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function verifyTotpCode(secretBase32: string, rawCode: string): boolean {
  const clean = rawCode.replace(/[\s-]+/g, '').trim();
  if (!/^\d{6}$/.test(clean)) return false;

  const secretBuf = decodeBase32(secretBase32);
  const currentCounter = Math.floor(Date.now() / 1000 / TOTP_PERIOD_SEC);

  for (const offset of [-1, 0, 1]) {
    const expected = computeHotp(secretBuf, currentCounter + offset);
    if (constantTimeEquals(clean, expected)) {
      return true;
    }
  }
  return false;
}

function normalizeBackupCodeInput(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
}

function hashWithSalt(salt: string, value: string): string {
  return crypto.createHash('sha256').update(`${salt}:${value}`).digest('hex');
}

function generateBackupCodesSet(): {
  plainCodes: string[];
  salt: string;
  hashes: string[];
} {
  const salt = crypto.randomBytes(12).toString('hex');
  const plainCodes: string[] = [];
  const hashes: string[] = [];

  for (let i = 0; i < 8; i += 1) {
    let raw = '';
    const rand = crypto.randomBytes(8);
    for (let j = 0; j < 8; j += 1) {
      raw += BACKUP_ALPHABET[rand[j] % BACKUP_ALPHABET.length];
    }
    plainCodes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
    hashes.push(hashWithSalt(salt, raw));
  }

  return { plainCodes, salt, hashes };
}

function cloneRecord(rec: StoredTotpRecord): StoredTotpRecord {
  return {
    enabled: Boolean(rec.enabled),
    encryptedSecret: String(rec.encryptedSecret || ''),
    backupSalt: String(rec.backupSalt || ''),
    backupCodeHashes: Array.isArray(rec.backupCodeHashes) ? rec.backupCodeHashes.slice() : [],
    trustedDevices: Array.isArray(rec.trustedDevices)
      ? rec.trustedDevices.map((d) => ({ ...d }))
      : [],
    enabledAt: rec.enabledAt ? String(rec.enabledAt) : null
  };
}

function readAllTotpRecords(): AllTotpRecords {
  if (memoryRecords !== null) {
    const copy: AllTotpRecords = {};
    for (const [k, v] of Object.entries(memoryRecords)) {
      copy[k] = cloneRecord(v);
    }
    return copy;
  }

  for (const dir of getCandidateDataDirs()) {
    const filePath = path.join(dir, 'user_totp.json');
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const normalized: AllTotpRecords = {};
          for (const [k, v] of Object.entries(parsed)) {
            if (k && v && typeof v === 'object') {
              normalized[canonicalUserKey(k)] = cloneRecord(v as StoredTotpRecord);
            }
          }
          memoryRecords = normalized;
          return readAllTotpRecords();
        }
      }
    } catch {
      // Ignorér læsefejl og fortsæt
    }
  }

  memoryRecords = {};
  return {};
}

function writeAllTotpRecords(data: AllTotpRecords): void {
  const copy: AllTotpRecords = {};
  for (const [k, v] of Object.entries(data)) {
    copy[k] = cloneRecord(v);
  }
  memoryRecords = copy;
  try {
    const filePath = path.join(getWritableDataDir(), 'user_totp.json');
    fs.writeFileSync(filePath, JSON.stringify(copy, null, 2), { mode: 0o600, encoding: 'utf8' });
  } catch (err) {
    console.warn('Kunne ikke skrive user_totp.json til disk (bevares i hukommelse):', err);
  }
}

function pruneExpiredTrustedDevices(rec: StoredTotpRecord): boolean {
  const now = Date.now();
  const before = rec.trustedDevices.length;
  rec.trustedDevices = rec.trustedDevices.filter((d) => d.expiresAt > now);
  return rec.trustedDevices.length !== before;
}

export function isUserTotpEnabled(username: string): boolean {
  const key = canonicalUserKey(username);
  if (!key) return false;
  const all = readAllTotpRecords();
  return Boolean(all[key]?.enabled && all[key]?.encryptedSecret);
}

export function getUserTotpStatus(username: string): TwoFactorStatusDTO {
  const key = canonicalUserKey(username);
  if (!key) {
    return {
      enabled: false,
      enabledAt: null,
      remainingBackupCodes: 0,
      trustedDeviceCount: 0
    };
  }
  const all = readAllTotpRecords();
  const rec = all[key];
  if (!rec || !rec.enabled) {
    return {
      enabled: false,
      enabledAt: null,
      remainingBackupCodes: 0,
      trustedDeviceCount: 0
    };
  }
  if (pruneExpiredTrustedDevices(rec)) {
    all[key] = rec;
    writeAllTotpRecords(all);
  }
  return {
    enabled: true,
    enabledAt: rec.enabledAt,
    remainingBackupCodes: rec.backupCodeHashes.length,
    trustedDeviceCount: rec.trustedDevices.length
  };
}

export async function startTotpSetup(username: string): Promise<{
  secret: string;
  otpauthUri: string;
  qrDataUrl: string;
}> {
  const key = canonicalUserKey(username);
  if (!key) {
    throw new Error('Ugyldigt brugernavn.');
  }
  const secret = encodeBase32(crypto.randomBytes(20));
  pendingSetups.set(key, {
    secret,
    expiresAt: Date.now() + SETUP_TTL_MS
  });

  const issuer = 'Brogaard Suite';
  const label = encodeURIComponent(`${issuer}:${username.trim()}`);
  const otpauthUri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
    width: 220,
    margin: 2,
    errorCorrectionLevel: 'M'
  });

  return { secret, otpauthUri, qrDataUrl };
}

export function confirmTotpSetup(
  username: string,
  code: string
): { backupCodes: string[]; status: TwoFactorStatusDTO } {
  const key = canonicalUserKey(username);
  const pending = pendingSetups.get(key);
  if (!pending || pending.expiresAt <= Date.now()) {
    pendingSetups.delete(key);
    throw new Error('2FA-opsætningen er udløbet. Start venligst opsætningen forfra.');
  }

  if (!verifyTotpCode(pending.secret, code)) {
    throw new Error('Den indtastede 6-cifrede kode er forkert. Tjek uret på din telefon og prøv igen.');
  }

  const backup = generateBackupCodesSet();
  const all = readAllTotpRecords();
  all[key] = {
    enabled: true,
    encryptedSecret: encryptText(pending.secret),
    backupSalt: backup.salt,
    backupCodeHashes: backup.hashes,
    trustedDevices: [],
    enabledAt: new Date().toISOString()
  };
  writeAllTotpRecords(all);
  pendingSetups.delete(key);

  return {
    backupCodes: backup.plainCodes,
    status: getUserTotpStatus(username)
  };
}

export function verifyUserTotpOrBackup(
  username: string,
  rawCode: string
): { ok: boolean; usedBackupCode: boolean; remainingBackupCodes: number } {
  const key = canonicalUserKey(username);
  const all = readAllTotpRecords();
  const rec = all[key];
  if (!rec || !rec.enabled || !rec.encryptedSecret) {
    return { ok: false, usedBackupCode: false, remainingBackupCodes: 0 };
  }

  let secret = '';
  try {
    secret = decryptText(rec.encryptedSecret);
  } catch {
    return { ok: false, usedBackupCode: false, remainingBackupCodes: rec.backupCodeHashes.length };
  }

  if (verifyTotpCode(secret, rawCode)) {
    return {
      ok: true,
      usedBackupCode: false,
      remainingBackupCodes: rec.backupCodeHashes.length
    };
  }

  const normalizedBackup = normalizeBackupCodeInput(rawCode);
  if (normalizedBackup.length >= 8 && rec.backupSalt && rec.backupCodeHashes.length > 0) {
    const candHash = hashWithSalt(rec.backupSalt, normalizedBackup);
    const matchIdx = rec.backupCodeHashes.findIndex((h) => constantTimeEquals(h, candHash));
    if (matchIdx >= 0) {
      rec.backupCodeHashes.splice(matchIdx, 1);
      all[key] = rec;
      writeAllTotpRecords(all);
      return {
        ok: true,
        usedBackupCode: true,
        remainingBackupCodes: rec.backupCodeHashes.length
      };
    }
  }

  return {
    ok: false,
    usedBackupCode: false,
    remainingBackupCodes: rec.backupCodeHashes.length
  };
}

export function disableTotp(username: string, rawCode: string): TwoFactorStatusDTO {
  const key = canonicalUserKey(username);
  if (!isUserTotpEnabled(key)) {
    throw new Error('To-trins-godkendelse er ikke aktiveret for denne konto.');
  }
  const verifyRes = verifyUserTotpOrBackup(key, rawCode);
  if (!verifyRes.ok) {
    throw new Error('Ugyldig 2FA-kode eller gendannelseskode.');
  }

  const all = readAllTotpRecords();
  delete all[key];
  writeAllTotpRecords(all);
  pendingSetups.delete(key);
  return getUserTotpStatus(username);
}

export function regenerateBackupCodes(
  username: string,
  rawCode: string
): { backupCodes: string[]; status: TwoFactorStatusDTO } {
  const key = canonicalUserKey(username);
  if (!isUserTotpEnabled(key)) {
    throw new Error('To-trins-godkendelse er ikke aktiveret for denne konto.');
  }

  const all = readAllTotpRecords();
  const rec = all[key];
  let secret = '';
  try {
    secret = decryptText(rec.encryptedSecret);
  } catch {
    throw new Error('Kunne ikke dekryptere 2FA-hemmelighed.');
  }

  if (!verifyTotpCode(secret, rawCode)) {
    throw new Error('Indtast en gyldig 6-cifret kode fra din Authenticator-app for at oprette nye gendannelseskoder.');
  }

  const backup = generateBackupCodesSet();
  rec.backupSalt = backup.salt;
  rec.backupCodeHashes = backup.hashes;
  all[key] = rec;
  writeAllTotpRecords(all);

  return {
    backupCodes: backup.plainCodes,
    status: getUserTotpStatus(username)
  };
}

export function createTrustedDeviceToken(username: string, userAgent?: string): string {
  const key = canonicalUserKey(username);
  const all = readAllTotpRecords();
  const rec = all[key];
  if (!rec || !rec.enabled) {
    throw new Error('2FA er ikke aktiv for denne konto.');
  }

  pruneExpiredTrustedDevices(rec);

  const id = crypto.randomBytes(12).toString('hex');
  const rawToken = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + TOTP_TRUST_TTL_MS;

  rec.trustedDevices.push({
    id,
    tokenHash: hashWithSalt(id, rawToken),
    userAgent: String(userAgent || 'Browser').slice(0, 140),
    createdAt: new Date().toISOString(),
    expiresAt
  });
  if (rec.trustedDevices.length > 15) {
    rec.trustedDevices = rec.trustedDevices.slice(-15);
  }

  all[key] = rec;
  writeAllTotpRecords(all);

  const cookiePayload: TrustedDeviceCookiePayload = {
    u: key,
    id,
    t: rawToken,
    exp: expiresAt
  };
  return encryptJson(cookiePayload);
}

export function isTrustedDeviceValid(username: string, cookieVal?: string): boolean {
  if (!cookieVal) return false;
  const key = canonicalUserKey(username);
  const parsed = decryptJson<TrustedDeviceCookiePayload>(cookieVal);
  if (!parsed || parsed.u !== key || !parsed.id || !parsed.t || parsed.exp <= Date.now()) {
    return false;
  }

  const all = readAllTotpRecords();
  const rec = all[key];
  if (!rec || !rec.enabled) return false;

  const didPrune = pruneExpiredTrustedDevices(rec);
  const device = rec.trustedDevices.find((d) => d.id === parsed.id && d.expiresAt > Date.now());
  if (didPrune) {
    all[key] = rec;
    writeAllTotpRecords(all);
  }
  if (!device) return false;

  const expectedHash = hashWithSalt(device.id, parsed.t);
  return constantTimeEquals(expectedHash, device.tokenHash);
}

export function revokeAllTrustedDevices(username: string): TwoFactorStatusDTO {
  const key = canonicalUserKey(username);
  const all = readAllTotpRecords();
  const rec = all[key];
  if (rec) {
    rec.trustedDevices = [];
    all[key] = rec;
    writeAllTotpRecords(all);
  }
  return getUserTotpStatus(username);
}

export function createLogin2faChallenge(payload: Login2faChallengePayload): string {
  const now = Date.now();
  for (const [k, v] of pendingLoginChallenges.entries()) {
    if (v.expiresAt <= now) {
      pendingLoginChallenges.delete(k);
    }
  }
  const challengeId = crypto.randomBytes(24).toString('hex');
  pendingLoginChallenges.set(challengeId, {
    payload,
    failedAttempts: 0,
    expiresAt: now + CHALLENGE_TTL_MS
  });
  return challengeId;
}

export function getLogin2faChallenge(challengeId: string): Login2faChallengePayload | null {
  const entry = pendingLoginChallenges.get(challengeId);
  if (!entry || entry.expiresAt <= Date.now()) {
    pendingLoginChallenges.delete(challengeId);
    return null;
  }
  return entry.payload;
}

export function recordFailed2faAttempt(challengeId: string): boolean {
  const entry = pendingLoginChallenges.get(challengeId);
  if (!entry || entry.expiresAt <= Date.now()) {
    pendingLoginChallenges.delete(challengeId);
    return true;
  }
  entry.failedAttempts += 1;
  if (entry.failedAttempts >= MAX_CHALLENGE_ATTEMPTS) {
    pendingLoginChallenges.delete(challengeId);
    return true;
  }
  return false;
}

export function deleteLogin2faChallenge(challengeId: string): void {
  pendingLoginChallenges.delete(challengeId);
}

export function listEnabledTotpUsers(): Array<{
  username: string;
  enabledAt: string | null;
  remainingBackupCodes: number;
  trustedDeviceCount: number;
}> {
  const all = readAllTotpRecords();
  const result: Array<{
    username: string;
    enabledAt: string | null;
    remainingBackupCodes: number;
    trustedDeviceCount: number;
  }> = [];

  const now = Date.now();
  for (const [username, rec] of Object.entries(all)) {
    if (!rec?.enabled) continue;
    const validDevices = Array.isArray(rec.trustedDevices)
      ? rec.trustedDevices.filter((d) => d.expiresAt > now).length
      : 0;
    result.push({
      username,
      enabledAt: rec.enabledAt || null,
      remainingBackupCodes: Array.isArray(rec.backupCodeHashes) ? rec.backupCodeHashes.length : 0,
      trustedDeviceCount: validDevices
    });
  }

  result.sort((a, b) => a.username.localeCompare(b.username));
  return result;
}

export function adminForceDisableTotp(username: string): boolean {
  const key = canonicalUserKey(username);
  if (!key) return false;

  pendingSetups.delete(key);
  for (const [cid, entry] of pendingLoginChallenges.entries()) {
    if (canonicalUserKey(entry.payload.username) === key) {
      pendingLoginChallenges.delete(cid);
    }
  }

  const all = readAllTotpRecords();
  const existed = Boolean(all[key]);
  if (!existed) {
    return false;
  }

  delete all[key];
  writeAllTotpRecords(all);
  return true;
}
