import crypto from 'node:crypto';
import { assertSafeCalDavUrl, normalizeMailcowUrl } from './davClient.js';

export type AppPasswordProtocol =
  | 'imap_access'
  | 'smtp_access'
  | 'dav_access'
  | 'eas_access'
  | 'pop3_access'
  | 'sieve_access';

export interface AppPasswordDTO {
  id: number;
  name: string;
  mailbox: string;
  domain: string;
  imapAccess: boolean;
  smtpAccess: boolean;
  davAccess: boolean;
  easAccess: boolean;
  pop3Access: boolean;
  sieveAccess: boolean;
  active: boolean;
  created: string;
}

export interface TempAliasDTO {
  address: string;
  goto: string;
  description: string;
  validity: number;
  created: string;
  permanent: boolean;
}

export interface PasswordPolicyDTO {
  minLength: number;
  requireChars: boolean;
  requireLowerUpper: boolean;
  requireNumbers: boolean;
  requireSpecialChars: boolean;
}

export const DEFAULT_PASSWORD_POLICY: PasswordPolicyDTO = {
  minLength: 12,
  requireChars: true,
  requireLowerUpper: true,
  requireNumbers: true,
  requireSpecialChars: true
};

export interface MailcowAdminSessionContext {
  username: string;
  imapHost?: string;
  caldavUrl?: string;
}

const passwordPolicyCache = new Map<string, { policy: PasswordPolicyDTO; expiresAt: number }>();
const mailboxTagsCache = new Map<string, { tags: Set<string>; expiresAt: number }>();

function getMailcowApiKey(): string {
  const raw = process.env.MAILCOW_API_KEY?.trim() || '';
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    return raw.slice(1, -1).trim();
  }
  return raw;
}

export function hasMailcowApiKey(): boolean {
  return Boolean(getMailcowApiKey());
}

function isTruthyFlag(val: string): boolean {
  return /^(1|true|yes|on)$/i.test(val.trim());
}

function isFalsyFlag(val: string): boolean {
  return /^(0|false|no|off)$/i.test(val.trim());
}

export function isPasswordChangeEnabled(): boolean {
  if (!hasMailcowApiKey()) return false;
  const raw = String(process.env.MAILCOW_ALLOW_PASSWORD_CHANGE || '').trim();
  if (raw && isFalsyFlag(raw)) return false;
  return true;
}

export function isAppPasswordsEnabled(): boolean {
  if (!hasMailcowApiKey()) return false;
  const raw = String(process.env.MAILCOW_ALLOW_APP_PASSWORDS || '').trim();
  if (raw && isFalsyFlag(raw)) return false;
  return true;
}

export function isTempAliasesAllowedForUser(username: string): boolean {
  if (!hasMailcowApiKey()) return false;
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser) return false;

  const raw = String(process.env.MAILCOW_ALLOW_TEMP_ALIASES || '').trim();
  if (raw && isFalsyFlag(raw)) return false;
  if (!raw || raw === '*' || isTruthyFlag(raw)) return true;

  const entries = raw
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  for (const entry of entries) {
    if (entry === cleanUser) return true;
    if (entry.startsWith('@') && cleanUser.endsWith(entry)) return true;
  }
  return false;
}

export function resolveMailcowPortalUrl(
  session?: { caldavUrl?: string; imapHost?: string } | null
): string | null {
  const rawPortal = process.env.MAILCOW_PORTAL_URL?.trim();
  if (rawPortal) {
    try {
      const normalized = new URL(normalizeMailcowUrl(rawPortal));
      if (normalized.protocol === 'https:' || normalized.protocol === 'http:') {
        if (!normalized.pathname || normalized.pathname === '/') {
          return `${normalized.origin}/user`;
        }
        return normalized.toString().replace(/\/+$/, '');
      }
    } catch {
      // Ignorér ugyldig MAILCOW_PORTAL_URL
    }
  }

  const candidates = [
    process.env.MAILCOW_API_URL?.trim(),
    process.env.SOGO_URL?.trim(),
    session?.caldavUrl?.trim(),
    session?.imapHost?.trim() ? `https://${session.imapHost.trim()}` : ''
  ];

  for (const cand of candidates) {
    if (!cand) continue;
    try {
      const parsed = new URL(normalizeMailcowUrl(cand));
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return `${parsed.origin}/user`;
      }
    } catch {
      // Prøv næste kandidat
    }
  }
  return null;
}

function resolveMailcowApiBase(session: MailcowAdminSessionContext): string {
  const candidates = [
    process.env.MAILCOW_API_URL?.trim(),
    session.caldavUrl?.trim(),
    process.env.DEFAULT_CALDAV_URL?.trim(),
    session.imapHost?.trim() ? `https://${session.imapHost.trim()}` : '',
    process.env.SOGO_URL?.trim()
  ];

  for (const cand of candidates) {
    if (!cand) continue;
    try {
      const origin = new URL(normalizeMailcowUrl(cand)).origin;
      assertSafeCalDavUrl(origin);
      return origin.replace(/\/+$/, '');
    } catch {
      // Prøv næste kandidat
    }
  }
  throw new Error('Serverens admin-API-adresse kunne ikke bestemmes. Konfigurér MAILCOW_API_URL eller MAILCOW_PORTAL_URL.');
}

function mapMailcowErrorCode(code: string): string {
  const c = code.trim().toLowerCase();
  if (c === 'access_denied') {
    return 'Serverens API afviste adgang (kontrollér API-nøgle med Read-Write tilladelse og serverens IP-tilladelse).';
  }
  if (c === 'password_complexity') {
    return 'Det nye kodeord opfylder ikke serverens krav til adgangskodekompleksitet.';
  }
  if (c === 'password_mismatch') {
    return 'De indtastede kodeord matcher ikke hinanden.';
  }
  if (c === 'domain_invalid') {
    return 'Det valgte domæne er ikke tilladt for denne postkasse.';
  }
  if (c === 'validity_missing') {
    return 'Ugyldig udløbstid for midlertidigt alias (skal være mellem 1 og 87600 timer).';
  }
  if (c === 'is_spam_alias') {
    return 'Adressen er et midlertidigt kaldenavn og kan ikke bruges til denne handling.';
  }
  return code;
}

function parseMailcowError(data: unknown): string | null {
  const entries = Array.isArray(data) ? data : data && typeof data === 'object' ? [data] : [];
  for (const item of entries) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const type = String(rec.type || '').toLowerCase();
    if (type === 'danger' || type === 'error') {
      const rawMsg = rec.msg;
      if (Array.isArray(rawMsg)) {
        const parts = rawMsg.map((m) => mapMailcowErrorCode(String(m || '').trim())).filter(Boolean);
        return parts.join(': ') || 'Serveren returnerede en ukendt fejl.';
      }
      const msgStr = String(rawMsg || '').trim();
      return msgStr ? mapMailcowErrorCode(msgStr) : 'Serveren returnerede en ukendt fejl.';
    }
  }
  return null;
}

async function mailcowApiRequest<T = unknown>(
  apiBase: string,
  endpointPath: string,
  method: 'GET' | 'POST',
  body?: unknown,
  timeoutMs = 12_000
): Promise<T> {
  const apiKey = getMailcowApiKey();
  if (!apiKey) {
    throw new Error('Serverens admin-API-nøgle er ikke konfigureret.');
  }

  const targetUrl = `${apiBase}${endpointPath.startsWith('/') ? '' : '/'}${endpointPath}`;
  assertSafeCalDavUrl(targetUrl);

  const res = await fetch(targetUrl, {
    method,
    headers: {
      'X-API-Key': apiKey,
      Accept: 'application/json',
      'User-Agent': 'Brogaard-Suite/1.0',
      'Sec-Fetch-Dest': 'empty',
      ...(body !== undefined ? { 'Content-Type': 'application/json; charset=utf-8' } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(timeoutMs)
  });

  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const serverHdr = (res.headers.get('server') || '').trim();
    const cfRay = (res.headers.get('cf-ray') || '').trim();
    const ctHdr = (res.headers.get('content-type') || '').trim();
    const titleMatch = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const plainSnippet = (titleMatch ? titleMatch[1] : text.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    console.warn(
      `[MailcowAdmin] ${method} ${targetUrl} -> HTTP ${res.status} (server=${serverHdr || '-'}, ct=${ctHdr || '-'}): ${plainSnippet || '(tomt svar)'}`
    );

    const apiErr = parseMailcowError(parsed);
    if (apiErr) {
      throw new Error(apiErr);
    }
    if (res.status === 403) {
      const originInfo = [serverHdr, cfRay ? 'Cloudflare' : '', plainSnippet]
        .filter(Boolean)
        .join(' · ');
      throw new Error(
        `Serverens API svarede med HTTP 403${originInfo ? ` (${originInfo})` : ''} — blokeret af reverse proxy, WAF eller web-server.`
      );
    }
    throw new Error(
      `Serverens API svarede med HTTP ${res.status}${plainSnippet ? `: ${plainSnippet}` : '.'}`
    );
  }

  const errMsg = parseMailcowError(parsed);
  if (errMsg) {
    throw new Error(errMsg);
  }

  return parsed as T;
}

function isTruthyMailcow(val: unknown): boolean {
  return val === 1 || val === '1' || val === true;
}

export async function changeMailcowPassword(
  session: MailcowAdminSessionContext,
  newPassword: string
): Promise<void> {
  const apiBase = resolveMailcowApiBase(session);
  const username = session.username.trim();
  await mailcowApiRequest(apiBase, '/api/v1/edit/mailbox', 'POST', {
    items: [username],
    attr: {
      password: newPassword,
      password2: newPassword
    }
  });
}

async function resolveAllowedTempAliasDomains(
  apiBase: string,
  username: string
): Promise<string[]> {
  const fallbackDomain = username.includes('@') ? username.split('@')[1].trim().toLowerCase() : '';
  const domains = new Set<string>();
  if (fallbackDomain) domains.add(fallbackDomain);

  const [mailboxRes, aliasDomainsRes] = await Promise.allSettled([
    mailcowApiRequest<unknown>(
      apiBase,
      `/api/v1/get/mailbox/${encodeURIComponent(username)}`,
      'GET'
    ),
    mailcowApiRequest<unknown>(apiBase, '/api/v1/get/alias-domain/all', 'GET')
  ]);

  let primaryDomain = fallbackDomain;
  if (mailboxRes.status === 'fulfilled' && mailboxRes.value && typeof mailboxRes.value === 'object') {
    const rawMailbox = Array.isArray(mailboxRes.value)
      ? mailboxRes.value[0]
      : mailboxRes.value;
    const dom = String((rawMailbox as any)?.domain || '').trim().toLowerCase();
    if (dom) {
      primaryDomain = dom;
      domains.add(dom);
    }
  }

  if (aliasDomainsRes.status === 'fulfilled' && Array.isArray(aliasDomainsRes.value)) {
    for (const item of aliasDomainsRes.value) {
      if (!item || typeof item !== 'object') continue;
      if (!isTruthyMailcow((item as any).active)) continue;
      const targetDomain = String((item as any).target_domain || '').trim().toLowerCase();
      const aliasDomain = String((item as any).alias_domain || '').trim().toLowerCase();
      if (targetDomain && primaryDomain && targetDomain === primaryDomain && aliasDomain) {
        domains.add(aliasDomain);
      }
    }
  }

  return Array.from(domains);
}

function normalizeTempAliasList(raw: unknown): TempAliasDTO[] {
  if (!Array.isArray(raw)) return [];
  const items: TempAliasDTO[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const address = String(rec.address || '').trim();
    if (!address) continue;
    items.push({
      address,
      goto: String(rec.goto || '').trim(),
      description: String(rec.description || '').trim(),
      validity: Number(rec.validity || 0) || 0,
      created: String(rec.created || '').trim(),
      permanent: isTruthyMailcow(rec.permanent)
    });
  }
  items.sort((a, b) => {
    const ta = Date.parse(a.created.replace(' ', 'T')) || 0;
    const tb = Date.parse(b.created.replace(' ', 'T')) || 0;
    return tb - ta;
  });
  return items;
}

export async function listMailcowTempAliases(session: MailcowAdminSessionContext): Promise<{
  aliases: TempAliasDTO[];
  domains: string[];
}> {
  const apiBase = resolveMailcowApiBase(session);
  const username = session.username.trim();
  const [rawAliases, domains] = await Promise.all([
    mailcowApiRequest<unknown>(
      apiBase,
      `/api/v1/get/time_limited_aliases/${encodeURIComponent(username)}`,
      'GET'
    ),
    resolveAllowedTempAliasDomains(apiBase, username)
  ]);

  return {
    aliases: normalizeTempAliasList(rawAliases),
    domains
  };
}

export async function createMailcowTempAlias(
  session: MailcowAdminSessionContext,
  params: {
    domain?: string;
    validityHours?: number;
    description?: string;
    permanent?: boolean;
  }
): Promise<{
  aliases: TempAliasDTO[];
  domains: string[];
  createdAddress: string | null;
}> {
  const apiBase = resolveMailcowApiBase(session);
  const username = session.username.trim();
  const before = await listMailcowTempAliases(session);
  const beforeSet = new Set(before.aliases.map((a) => a.address.toLowerCase()));

  const requestedDomain = String(params.domain || '').trim().toLowerCase();
  const targetDomain = requestedDomain || before.domains[0] || '';
  if (!targetDomain || !before.domains.includes(targetDomain)) {
    throw new Error('Ugyldigt eller ikke-tilladt domæne til midlertidigt alias.');
  }

  const permanent = Boolean(params.permanent);
  const rawHours = Number(params.validityHours);
  const validityHours =
    Number.isFinite(rawHours) && rawHours >= 1
      ? Math.min(87600, Math.max(1, Math.round(rawHours)))
      : 8760;

  await mailcowApiRequest(apiBase, '/api/v1/add/time_limited_alias', 'POST', {
    username,
    domain: targetDomain,
    validity: permanent ? 8760 : validityHours,
    description: String(params.description || '').trim(),
    ...(permanent ? { permanent: true } : {})
  });

  const after = await listMailcowTempAliases(session);
  const createdItem = after.aliases.find((a) => !beforeSet.has(a.address.toLowerCase()));
  return {
    ...after,
    createdAddress: createdItem ? createdItem.address : null
  };
}

export async function extendMailcowTempAlias(
  session: MailcowAdminSessionContext,
  params: {
    address: string;
    validityHours?: number;
    permanent?: boolean;
  }
): Promise<{ aliases: TempAliasDTO[]; domains: string[] }> {
  const apiBase = resolveMailcowApiBase(session);
  const address = params.address.trim();
  if (!address) {
    throw new Error('Manglende midlertidig alias-adresse.');
  }

  const current = await listMailcowTempAliases(session);
  const owned = current.aliases.find((a) => a.address.toLowerCase() === address.toLowerCase());
  if (!owned) {
    throw new Error('Det valgte midlertidige alias tilhører ikke din konto.');
  }

  const permanent = Boolean(params.permanent);
  const rawHours = Number(params.validityHours);
  const validityHours =
    Number.isFinite(rawHours) && rawHours >= 1
      ? Math.min(87600, Math.max(1, Math.round(rawHours)))
      : 8760;

  await mailcowApiRequest(apiBase, '/api/v1/edit/time_limited_alias', 'POST', {
    items: [owned.address],
    attr: permanent ? { permanent: true } : { validity: validityHours, permanent: false }
  });

  return listMailcowTempAliases(session);
}

export async function deleteMailcowTempAlias(
  session: MailcowAdminSessionContext,
  address: string
): Promise<{ aliases: TempAliasDTO[]; domains: string[] }> {
  const apiBase = resolveMailcowApiBase(session);
  const cleanAddr = address.trim();
  if (!cleanAddr) {
    throw new Error('Manglende midlertidig alias-adresse.');
  }

  const current = await listMailcowTempAliases(session);
  const owned = current.aliases.find((a) => a.address.toLowerCase() === cleanAddr.toLowerCase());
  if (!owned) {
    throw new Error('Det valgte midlertidige alias tilhører ikke din konto.');
  }

  await mailcowApiRequest(apiBase, '/api/v1/delete/time_limited_alias', 'POST', [owned.address]);
  return listMailcowTempAliases(session);
}

export async function fetchMailcowPasswordPolicy(
  session: MailcowAdminSessionContext
): Promise<PasswordPolicyDTO> {
  if (!hasMailcowApiKey()) {
    return { ...DEFAULT_PASSWORD_POLICY };
  }
  let apiBase: string;
  try {
    apiBase = resolveMailcowApiBase(session);
  } catch {
    return { ...DEFAULT_PASSWORD_POLICY };
  }

  const cached = passwordPolicyCache.get(apiBase);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.policy };
  }

  try {
    const raw = await mailcowApiRequest<Record<string, unknown>>(
      apiBase,
      '/api/v1/get/passwordpolicy',
      'GET',
      undefined,
      4000
    );
    if (!raw || typeof raw !== 'object') {
      return { ...DEFAULT_PASSWORD_POLICY };
    }
    const rawLength = Number(raw.length);
    const hasPolicy =
      (Number.isFinite(rawLength) && rawLength >= 3) ||
      isTruthyMailcow(raw.chars) ||
      isTruthyMailcow(raw.lowerupper) ||
      isTruthyMailcow(raw.numbers) ||
      isTruthyMailcow(raw.special_chars);

    if (!hasPolicy) {
      return { ...DEFAULT_PASSWORD_POLICY };
    }

    const policy: PasswordPolicyDTO = {
      minLength:
        Number.isFinite(rawLength) && rawLength >= 3
          ? Math.round(rawLength)
          : DEFAULT_PASSWORD_POLICY.minLength,
      requireChars: isTruthyMailcow(raw.chars),
      requireLowerUpper: isTruthyMailcow(raw.lowerupper),
      requireNumbers: isTruthyMailcow(raw.numbers),
      requireSpecialChars: isTruthyMailcow(raw.special_chars)
    };
    passwordPolicyCache.set(apiBase, {
      policy,
      expiresAt: Date.now() + 2 * 60 * 1000
    });
    return { ...policy };
  } catch {
    return { ...DEFAULT_PASSWORD_POLICY };
  }
}

export function validatePasswordAgainstPolicy(
  password: string,
  policy: PasswordPolicyDTO
): string | null {
  const unmet: string[] = [];
  if (password.length < policy.minLength) {
    unmet.push(`mindst ${policy.minLength} tegn`);
  }
  if (policy.requireLowerUpper && (!/[a-z]/.test(password) || !/[A-Z]/.test(password))) {
    unmet.push('både stort og lille bogstav');
  } else if (policy.requireChars && !/[a-zA-Z]/.test(password)) {
    unmet.push('mindst ét bogstav');
  }
  if (policy.requireNumbers && !/\d/.test(password)) {
    unmet.push('mindst ét tal');
  }
  if (policy.requireSpecialChars && !/[^a-zA-Z0-9\s]/.test(password)) {
    unmet.push('mindst ét specialtegn');
  }

  if (unmet.length === 0) return null;
  return `Adgangskoden skal indeholde: ${unmet.join(', ')}.`;
}

async function fetchMailboxTags(
  apiBase: string,
  username: string
): Promise<Set<string> | null> {
  const cacheKey = `${apiBase}::${username.toLowerCase()}`;
  const cached = mailboxTagsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.tags;
  }

  try {
    const raw = await mailcowApiRequest<unknown>(
      apiBase,
      `/api/v1/get/mailbox/${encodeURIComponent(username)}`,
      'GET',
      undefined,
      4000
    );
    const mb = Array.isArray(raw) ? raw[0] : raw;
    if (!mb || typeof mb !== 'object') return null;

    const rawTags = Array.isArray((mb as any).tags) ? (mb as any).tags : [];
    const tags = new Set<string>(
      rawTags.map((t: unknown) => String(t || '').trim().toLowerCase()).filter(Boolean)
    );
    mailboxTagsCache.set(cacheKey, {
      tags,
      expiresAt: Date.now() + 60 * 1000
    });
    return tags;
  } catch {
    return null;
  }
}

export async function resolveTempAliasAccessForUser(
  session: MailcowAdminSessionContext
): Promise<boolean> {
  if (!hasMailcowApiKey()) return false;
  const cleanUser = session.username.trim().toLowerCase();
  if (!cleanUser) return false;

  const raw = String(process.env.MAILCOW_ALLOW_TEMP_ALIASES || '').trim();
  if (raw && isFalsyFlag(raw)) return false;

  const isTagOptInMode = /^(tag|tags)$/i.test(raw);
  const isAllMode = !raw || raw === '*' || isTruthyFlag(raw);

  if (!isTagOptInMode && !isAllMode) {
    return isTempAliasesAllowedForUser(cleanUser);
  }

  let apiBase: string;
  try {
    apiBase = resolveMailcowApiBase(session);
  } catch {
    return isAllMode;
  }

  const tags = await fetchMailboxTags(apiBase, session.username.trim());
  if (isTagOptInMode) {
    if (!tags) return false;
    return (
      tags.has('temp-alias') ||
      tags.has('spam-alias') ||
      tags.has('midlertidige-aliaser')
    );
  }

  if (tags && (tags.has('no-temp-alias') || tags.has('no-spam-alias'))) {
    return false;
  }
  return true;
}

const ALL_APP_PROTOCOLS: AppPasswordProtocol[] = [
  'imap_access',
  'smtp_access',
  'dav_access',
  'eas_access',
  'sieve_access',
  'pop3_access'
];

const ALLOWED_APP_PROTOCOLS = new Set<AppPasswordProtocol>(ALL_APP_PROTOCOLS);

async function fetchAllowedAppPasswordProtocols(
  apiBase: string,
  username: string
): Promise<AppPasswordProtocol[]> {
  try {
    const raw = await mailcowApiRequest<unknown>(
      apiBase,
      `/api/v1/get/mailbox/${encodeURIComponent(username)}`,
      'GET',
      undefined,
      5000
    );
    const mb = Array.isArray(raw) ? raw[0] : raw;
    const attrs = mb && typeof mb === 'object' ? (mb as any).attributes : null;
    if (!attrs || typeof attrs !== 'object') {
      return [...ALL_APP_PROTOCOLS];
    }
    return ALL_APP_PROTOCOLS.filter(
      (proto) => !(proto in attrs) || isTruthyMailcow((attrs as Record<string, unknown>)[proto])
    );
  } catch {
    return [...ALL_APP_PROTOCOLS];
  }
}

function generateStrongAppPassword(policy: PasswordPolicyDTO): string {
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const symbols = '!@#$%&*+-=?';
  const all = `${lower}${upper}${digits}${symbols}`;

  const targetLen = Math.max(20, policy.minLength + 4);
  const chars: string[] = [
    lower[crypto.randomInt(lower.length)],
    upper[crypto.randomInt(upper.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)]
  ];
  while (chars.length < targetLen) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

function normalizeAppPasswordList(raw: unknown, username: string): AppPasswordDTO[] {
  if (!Array.isArray(raw)) return [];
  const targetUser = username.trim().toLowerCase();
  const list: AppPasswordDTO[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = Number(rec.id);
    if (!Number.isFinite(id) || id <= 0) continue;
    const mailbox = String(rec.mailbox || '').trim();
    if (mailbox && mailbox.toLowerCase() !== targetUser) continue;

    list.push({
      id,
      name: String(rec.name || '').trim() || `App #${id}`,
      mailbox: mailbox || username.trim(),
      domain: String(rec.domain || '').trim(),
      imapAccess: isTruthyMailcow(rec.imap_access),
      smtpAccess: isTruthyMailcow(rec.smtp_access),
      davAccess: isTruthyMailcow(rec.dav_access),
      easAccess: isTruthyMailcow(rec.eas_access),
      pop3Access: isTruthyMailcow(rec.pop3_access),
      sieveAccess: isTruthyMailcow(rec.sieve_access),
      active: isTruthyMailcow(rec.active),
      created: String(rec.created || '').trim()
    });
  }

  list.sort((a, b) => b.id - a.id);
  return list;
}

export async function listMailcowAppPasswords(
  session: MailcowAdminSessionContext
): Promise<{ appPasswords: AppPasswordDTO[]; allowedProtocols: AppPasswordProtocol[] }> {
  const apiBase = resolveMailcowApiBase(session);
  const username = session.username.trim();
  const [raw, allowedProtocols] = await Promise.all([
    mailcowApiRequest<unknown>(
      apiBase,
      `/api/v1/get/app-passwd/all/${encodeURIComponent(username)}`,
      'GET'
    ),
    fetchAllowedAppPasswordProtocols(apiBase, username)
  ]);
  return {
    appPasswords: normalizeAppPasswordList(raw, username),
    allowedProtocols
  };
}

export async function createMailcowAppPassword(
  session: MailcowAdminSessionContext,
  params: {
    name: string;
    protocols?: string[];
    customPassword?: string;
  }
): Promise<{
  appPasswords: AppPasswordDTO[];
  allowedProtocols: AppPasswordProtocol[];
  createdPassword: string;
  createdName: string;
}> {
  const apiBase = resolveMailcowApiBase(session);
  const username = session.username.trim();
  const cleanName = String(params.name || '').trim().slice(0, 80);
  if (!cleanName) {
    throw new Error('Angiv venligst et navn til app-kodeordet (f.eks. iPhone Mail eller Thunderbird).');
  }

  const allowedProtocols = await fetchAllowedAppPasswordProtocols(apiBase, username);
  if (allowedProtocols.length === 0) {
    throw new Error('Din konto har ingen tilladte protokoller til app-kodeord.');
  }
  const allowedSet = new Set<AppPasswordProtocol>(allowedProtocols);

  const requestedRaw = Array.isArray(params.protocols)
    ? params.protocols.map((p) => String(p).trim()).filter(Boolean)
    : [];
  for (const p of requestedRaw) {
    if (!ALLOWED_APP_PROTOCOLS.has(p as AppPasswordProtocol) || !allowedSet.has(p as AppPasswordProtocol)) {
      throw new Error('En eller flere valgte protokoller er ikke tilladt på din konto.');
    }
  }
  const requestedProtocols = requestedRaw as AppPasswordProtocol[];

  const defaultProtocols = (['imap_access', 'smtp_access', 'dav_access'] as AppPasswordProtocol[]).filter(
    (p) => allowedSet.has(p)
  );
  const protocols: AppPasswordProtocol[] =
    requestedProtocols.length > 0
      ? Array.from(new Set(requestedProtocols))
      : defaultProtocols.length > 0
        ? defaultProtocols
        : [allowedProtocols[0]];

  const policy = await fetchMailcowPasswordPolicy(session);
  let password = '';
  const customRaw = typeof params.customPassword === 'string' ? params.customPassword.trim() : '';
  if (customRaw) {
    const policyErr = validatePasswordAgainstPolicy(customRaw, policy);
    if (policyErr) {
      throw new Error(policyErr);
    }
    password = customRaw;
  } else {
    password = generateStrongAppPassword(policy);
  }

  await mailcowApiRequest(apiBase, '/api/v1/add/app-passwd', 'POST', {
    username,
    app_name: cleanName,
    app_passwd: password,
    app_passwd2: password,
    protocols,
    active: 1
  });

  const listed = await listMailcowAppPasswords(session);
  return {
    appPasswords: listed.appPasswords,
    allowedProtocols: listed.allowedProtocols,
    createdPassword: password,
    createdName: cleanName
  };
}

export async function toggleMailcowAppPassword(
  session: MailcowAdminSessionContext,
  id: number,
  active: boolean
): Promise<AppPasswordDTO[]> {
  const apiBase = resolveMailcowApiBase(session);
  const username = session.username.trim();
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('Ugyldigt app-kodeord ID.');
  }

  const current = await listMailcowAppPasswords(session);
  const owned = current.appPasswords.find((item) => item.id === id);
  if (!owned) {
    throw new Error('Det valgte app-kodeord tilhører ikke din konto.');
  }

  const protocols: AppPasswordProtocol[] = [];
  if (owned.imapAccess) protocols.push('imap_access');
  if (owned.smtpAccess) protocols.push('smtp_access');
  if (owned.davAccess) protocols.push('dav_access');
  if (owned.easAccess) protocols.push('eas_access');
  if (owned.pop3Access) protocols.push('pop3_access');
  if (owned.sieveAccess) protocols.push('sieve_access');

  await mailcowApiRequest(apiBase, '/api/v1/edit/app-passwd', 'POST', {
    items: [owned.id],
    attr: {
      username,
      app_name: owned.name,
      protocols,
      active: active ? 1 : 0
    }
  });

  return (await listMailcowAppPasswords(session)).appPasswords;
}

export async function deleteMailcowAppPassword(
  session: MailcowAdminSessionContext,
  id: number
): Promise<AppPasswordDTO[]> {
  const apiBase = resolveMailcowApiBase(session);
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('Ugyldigt app-kodeord ID.');
  }

  const current = await listMailcowAppPasswords(session);
  const owned = current.appPasswords.find((item) => item.id === id);
  if (!owned) {
    throw new Error('Det valgte app-kodeord tilhører ikke din konto.');
  }

  await mailcowApiRequest(apiBase, '/api/v1/delete/app-passwd', 'POST', [owned.id]);
  return (await listMailcowAppPasswords(session)).appPasswords;
}
