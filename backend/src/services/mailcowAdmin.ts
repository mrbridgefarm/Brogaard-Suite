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

const BS_TEMP_ALIAS_PREFIX = 'bs-temp:v1';
const BS_TEMP_ALIAS_REGEX = /^bs-temp:v1\|exp=(\d+)\|perm=([01])(?:\|dom=([a-z0-9.-]+\.[a-z]{2,}))?$/i;
const DOMAIN_NAME_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function parseExtraTempAliasDomainRules(): Array<{ matcher: string; domains: string[] }> {
  let raw = String(process.env.MAILCOW_TEMP_ALIAS_EXTRA_DOMAINS || '').trim();
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    raw = raw.slice(1, -1).trim();
  }
  if (!raw) return [];

  const rules: Array<{ matcher: string; domains: string[] }> = [];
  for (const segment of raw.split(/[;\r\n]+/)) {
    const cleanSeg = segment.trim();
    if (!cleanSeg) continue;
    const eqIdx = cleanSeg.indexOf('=');
    if (eqIdx <= 0) continue;

    const matcher = cleanSeg.slice(0, eqIdx).trim().toLowerCase();
    const right = cleanSeg.slice(eqIdx + 1).trim();
    const domains = right
      .split(/[\s,]+/)
      .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
      .filter((d) => DOMAIN_NAME_REGEX.test(d));

    if (matcher && domains.length > 0) {
      rules.push({ matcher, domains });
    }
  }
  return rules;
}

export function hasConfiguredExtraTempAliasDomains(): boolean {
  return parseExtraTempAliasDomainRules().length > 0;
}

export function getConfiguredExtraTempAliasDomains(username: string): string[] {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser) return [];

  const domains = new Set<string>();
  for (const rule of parseExtraTempAliasDomainRules()) {
    const matched =
      rule.matcher === '*' ||
      rule.matcher === cleanUser ||
      (rule.matcher.startsWith('@') && cleanUser.endsWith(rule.matcher));
    if (matched) {
      for (const dom of rule.domains) {
        domains.add(dom);
      }
    }
  }
  return Array.from(domains);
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
  if (c === 'is_alias_domain') {
    return 'Det valgte domæne er et alias-domæne i Mailcow.';
  }
  if (c === 'alias_exists') {
    return 'Det genererede kaldenavn eksisterer allerede — prøv igen.';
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

interface AllowedTempAliasDomainInfo {
  domains: string[];
  nativeDomains: Set<string>;
  extraDomainTargets: Map<string, string>;
}

interface OwnedTempAliasRecord extends TempAliasDTO {
  kind: 'native' | 'managed-alias';
  aliasId?: string;
  storageAddress?: string;
}

async function resolveAllowedTempAliasDomains(
  apiBase: string,
  username: string
): Promise<AllowedTempAliasDomainInfo> {
  const fallbackDomain = username.includes('@') ? username.split('@')[1].trim().toLowerCase() : '';
  const domains = new Set<string>();
  const nativeDomains = new Set<string>();
  const extraDomainTargets = new Map<string, string>();
  const aliasDomainToTarget = new Map<string, string>();

  if (fallbackDomain) {
    domains.add(fallbackDomain);
    nativeDomains.add(fallbackDomain);
  }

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
      nativeDomains.add(dom);
    }
  }

  if (aliasDomainsRes.status === 'fulfilled' && Array.isArray(aliasDomainsRes.value)) {
    for (const item of aliasDomainsRes.value) {
      if (!item || typeof item !== 'object') continue;
      if (!isTruthyMailcow((item as any).active)) continue;
      const targetDomain = String((item as any).target_domain || '').trim().toLowerCase();
      const aliasDomain = String((item as any).alias_domain || '').trim().toLowerCase();
      if (targetDomain && aliasDomain) {
        aliasDomainToTarget.set(aliasDomain, targetDomain);
        if (primaryDomain && targetDomain === primaryDomain) {
          domains.add(aliasDomain);
          nativeDomains.add(aliasDomain);
        }
      }
    }
  }

  for (const extraDom of getConfiguredExtraTempAliasDomains(username)) {
    if (nativeDomains.has(extraDom)) {
      domains.add(extraDom);
    } else {
      const storageDomain = aliasDomainToTarget.get(extraDom) || extraDom;
      extraDomainTargets.set(extraDom, storageDomain);
      domains.add(extraDom);
    }
  }

  return {
    domains: Array.from(domains),
    nativeDomains,
    extraDomainTargets
  };
}

function generateReadableWord(syllables: number): string {
  const consonants = 'bcdfghjklmnprstvwxz';
  const vowels = 'aeiou';
  let out = '';
  for (let i = 0; i < syllables; i += 1) {
    out += consonants[crypto.randomInt(consonants.length)];
    out += vowels[crypto.randomInt(vowels.length)];
  }
  return out;
}

function generateReadableTempLocalPart(): string {
  // Matcher Mailcows egen readable_random_string()-logik til midlertidige aliases (f.eks. kafeno.le, soreda.mi)
  const firstSyllables = crypto.randomInt(2, 5); // 2-4 stavelser (4-8 tegn)
  const minSecond = firstSyllables <= 2 ? 2 : 1; // samlet mindst 4 stavelser (8+ tegn)
  const secondSyllables = crypto.randomInt(minSecond, 4); // 1-3 stavelser (2-6 tegn)
  return `${generateReadableWord(firstSyllables)}.${generateReadableWord(secondSyllables)}`;
}

function buildManagedTempPrivateComment(
  expUnixSec: number,
  permanent: boolean,
  displayDomain?: string
): string {
  const expVal = permanent ? 0 : Math.max(0, Math.floor(expUnixSec));
  const permVal = permanent ? 1 : 0;
  const domSuffix = displayDomain ? `|dom=${displayDomain}` : '';
  return `${BS_TEMP_ALIAS_PREFIX}|exp=${expVal}|perm=${permVal}${domSuffix}`.slice(0, 160);
}

function parseManagedTempPrivateComment(
  raw: unknown
): { exp: number; permanent: boolean; displayDomain?: string } | null {
  const str = String(raw || '').trim();
  const match = str.match(BS_TEMP_ALIAS_REGEX);
  if (!match) return null;
  return {
    exp: Number(match[1]) || 0,
    permanent: match[2] === '1',
    displayDomain: match[3] ? match[3].trim().toLowerCase() : undefined
  };
}

function compareTempAliasCreatedDesc(a: TempAliasDTO, b: TempAliasDTO): number {
  const ta = Date.parse(a.created.replace(' ', 'T')) || 0;
  const tb = Date.parse(b.created.replace(' ', 'T')) || 0;
  return tb - ta;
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
  items.sort(compareTempAliasCreatedDesc);
  return items;
}

async function cleanupAndListManagedTempAliases(
  apiBase: string,
  filterUsername?: string
): Promise<{ aliases: OwnedTempAliasRecord[]; deletedCount: number }> {
  const raw = await mailcowApiRequest<unknown>(apiBase, '/api/v1/get/alias/all', 'GET');
  if (!Array.isArray(raw)) {
    return { aliases: [], deletedCount: 0 };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const filterLower = filterUsername ? filterUsername.trim().toLowerCase() : '';
  const expiredIds: string[] = [];
  const aliases: OwnedTempAliasRecord[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const meta = parseManagedTempPrivateComment(rec.private_comment);
    if (!meta) continue;

    const aliasId = String(rec.id ?? '').trim();
    const storageAddress = String(rec.address || '').trim();
    if (!isTruthyMailcow(rec.active) || !storageAddress) continue;

    if (!meta.permanent && meta.exp > 0 && meta.exp <= nowSec) {
      if (aliasId) expiredIds.push(aliasId);
      continue;
    }

    if (filterLower) {
      const gotoTargets = String(rec.goto || '')
        .split(/[\s,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (gotoTargets.length !== 1 || gotoTargets[0] !== filterLower) {
        continue;
      }

      const displayAddress =
        meta.displayDomain && storageAddress.includes('@')
          ? `${storageAddress.split('@')[0]}@${meta.displayDomain}`
          : storageAddress;

      aliases.push({
        kind: 'managed-alias',
        aliasId: aliasId || undefined,
        storageAddress,
        address: displayAddress,
        goto: filterUsername!.trim(),
        description: String(rec.public_comment || '').trim(),
        validity: meta.permanent ? 0 : meta.exp,
        created: String(rec.created || '').trim(),
        permanent: meta.permanent
      });
    }
  }

  if (expiredIds.length > 0) {
    try {
      await mailcowApiRequest(apiBase, '/api/v1/delete/alias', 'POST', expiredIds);
    } catch {
      // Ignorér oprydningsfejl — udløbne aliaser filtreres stadig fra
    }
  }

  return { aliases, deletedCount: expiredIds.length };
}

export async function cleanupExpiredManagedTempAliases(): Promise<number> {
  if (!hasMailcowApiKey() || !hasConfiguredExtraTempAliasDomains()) return 0;
  let apiBase: string;
  try {
    apiBase = resolveMailcowApiBase({
      username: '',
      imapHost: process.env.DEFAULT_MAIL_HOST || process.env.DEFAULT_IMAP_HOST || undefined,
      caldavUrl: process.env.DEFAULT_CALDAV_URL || undefined
    });
  } catch {
    return 0;
  }

  const res = await cleanupAndListManagedTempAliases(apiBase);
  return res.deletedCount;
}

function stripTempAliasRecord(rec: OwnedTempAliasRecord): TempAliasDTO {
  return {
    address: rec.address,
    goto: rec.goto,
    description: rec.description,
    validity: rec.validity,
    created: rec.created,
    permanent: rec.permanent
  };
}

async function fetchOwnedTempAliases(session: MailcowAdminSessionContext): Promise<{
  apiBase: string;
  username: string;
  domainInfo: AllowedTempAliasDomainInfo;
  records: OwnedTempAliasRecord[];
}> {
  const apiBase = resolveMailcowApiBase(session);
  const username = session.username.trim();
  const [rawNativeAliases, domainInfo] = await Promise.all([
    mailcowApiRequest<unknown>(
      apiBase,
      `/api/v1/get/time_limited_aliases/${encodeURIComponent(username)}`,
      'GET'
    ),
    resolveAllowedTempAliasDomains(apiBase, username)
  ]);

  const records: OwnedTempAliasRecord[] = normalizeTempAliasList(rawNativeAliases).map((a) => ({
    ...a,
    kind: 'native' as const
  }));

  if (domainInfo.extraDomainTargets.size > 0 || hasConfiguredExtraTempAliasDomains()) {
    try {
      const managed = await cleanupAndListManagedTempAliases(apiBase, username);
      records.push(...managed.aliases);
    } catch {
      // Bevar indbyggede midlertidige kaldenavne selv hvis /api/v1/get/alias/all fejler
    }
  }

  records.sort(compareTempAliasCreatedDesc);
  return { apiBase, username, domainInfo, records };
}

export async function listMailcowTempAliases(session: MailcowAdminSessionContext): Promise<{
  aliases: TempAliasDTO[];
  domains: string[];
}> {
  const { domainInfo, records } = await fetchOwnedTempAliases(session);
  return {
    aliases: records.map(stripTempAliasRecord),
    domains: domainInfo.domains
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
  const { apiBase, username, domainInfo, records } = await fetchOwnedTempAliases(session);
  const beforeSet = new Set(records.map((a) => a.address.toLowerCase()));

  const requestedDomain = String(params.domain || '').trim().toLowerCase();
  const targetDomain = requestedDomain || domainInfo.domains[0] || '';
  if (!targetDomain || !domainInfo.domains.includes(targetDomain)) {
    throw new Error('Ugyldigt eller ikke-tilladt domæne til midlertidigt alias.');
  }

  const permanent = Boolean(params.permanent);
  const rawHours = Number(params.validityHours);
  const validityHours =
    Number.isFinite(rawHours) && rawHours >= 1
      ? Math.min(87600, Math.max(1, Math.round(rawHours)))
      : 8760;
  const description = String(params.description || '').trim();

  if (domainInfo.nativeDomains.has(targetDomain)) {
    await mailcowApiRequest(apiBase, '/api/v1/add/time_limited_alias', 'POST', {
      username,
      domain: targetDomain,
      validity: permanent ? 8760 : validityHours,
      description,
      ...(permanent ? { permanent: true } : {})
    });

    const after = await listMailcowTempAliases(session);
    const createdItem = after.aliases.find((a) => !beforeSet.has(a.address.toLowerCase()));
    return {
      ...after,
      createdAddress: createdItem ? createdItem.address : null
    };
  }

  const storageDomain = domainInfo.extraDomainTargets.get(targetDomain);
  if (!storageDomain) {
    throw new Error('Ugyldigt eller ikke-tilladt domæne til midlertidigt alias.');
  }

  let localPart = generateReadableTempLocalPart();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidateDisplay = `${localPart}@${targetDomain}`.toLowerCase();
    const candidateStorage = `${localPart}@${storageDomain}`.toLowerCase();
    if (!beforeSet.has(candidateDisplay) && !beforeSet.has(candidateStorage)) {
      break;
    }
    localPart = generateReadableTempLocalPart();
  }
  const storageAddress = `${localPart}@${storageDomain}`;
  const displayAddress = `${localPart}@${targetDomain}`;
  const expUnixSec = permanent ? 0 : Math.floor(Date.now() / 1000) + validityHours * 3600;
  const displayDomainTag = storageDomain !== targetDomain ? targetDomain : undefined;

  await mailcowApiRequest(apiBase, '/api/v1/add/alias', 'POST', {
    address: storageAddress,
    goto: username,
    active: '1',
    sogo_visible: '0',
    private_comment: buildManagedTempPrivateComment(expUnixSec, permanent, displayDomainTag),
    public_comment: description.slice(0, 160)
  });

  const after = await listMailcowTempAliases(session);
  const createdItem = after.aliases.find((a) => a.address.toLowerCase() === displayAddress.toLowerCase());
  return {
    ...after,
    createdAddress: createdItem ? createdItem.address : displayAddress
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
  const address = params.address.trim();
  if (!address) {
    throw new Error('Manglende midlertidig alias-adresse.');
  }

  const { apiBase, username, records } = await fetchOwnedTempAliases(session);
  const needle = address.toLowerCase();
  const owned = records.find(
    (a) =>
      a.address.toLowerCase() === needle ||
      (a.storageAddress && a.storageAddress.toLowerCase() === needle)
  );
  if (!owned) {
    throw new Error('Det valgte midlertidige alias tilhører ikke din konto.');
  }

  const permanent = Boolean(params.permanent);
  const rawHours = Number(params.validityHours);
  const validityHours =
    Number.isFinite(rawHours) && rawHours >= 1
      ? Math.min(87600, Math.max(1, Math.round(rawHours)))
      : 8760;

  if (owned.kind === 'native') {
    await mailcowApiRequest(apiBase, '/api/v1/edit/time_limited_alias', 'POST', {
      items: [owned.address],
      attr: permanent ? { permanent: true } : { validity: validityHours, permanent: false }
    });
  } else {
    if (!owned.aliasId) {
      throw new Error('Midlertidigt alias mangler Mailcow-id og kan ikke forlænges.');
    }
    const expUnixSec = permanent ? 0 : Math.floor(Date.now() / 1000) + validityHours * 3600;
    const storageAddr = owned.storageAddress || owned.address;
    const storageDom = storageAddr.includes('@') ? storageAddr.split('@')[1].toLowerCase() : '';
    const displayDom = owned.address.includes('@') ? owned.address.split('@')[1].toLowerCase() : '';
    const displayDomainTag = displayDom && storageDom && displayDom !== storageDom ? displayDom : undefined;

    await mailcowApiRequest(apiBase, '/api/v1/edit/alias', 'POST', {
      items: [owned.aliasId],
      attr: {
        address: storageAddr,
        goto: username,
        active: '1',
        sogo_visible: '0',
        private_comment: buildManagedTempPrivateComment(expUnixSec, permanent, displayDomainTag),
        public_comment: (owned.description || '').slice(0, 160)
      }
    });
  }

  return listMailcowTempAliases(session);
}

export async function deleteMailcowTempAlias(
  session: MailcowAdminSessionContext,
  address: string
): Promise<{ aliases: TempAliasDTO[]; domains: string[] }> {
  const cleanAddr = address.trim();
  if (!cleanAddr) {
    throw new Error('Manglende midlertidig alias-adresse.');
  }

  const { apiBase, records } = await fetchOwnedTempAliases(session);
  const needle = cleanAddr.toLowerCase();
  const owned = records.find(
    (a) =>
      a.address.toLowerCase() === needle ||
      (a.storageAddress && a.storageAddress.toLowerCase() === needle)
  );
  if (!owned) {
    throw new Error('Det valgte midlertidige alias tilhører ikke din konto.');
  }

  if (owned.kind === 'native') {
    await mailcowApiRequest(apiBase, '/api/v1/delete/time_limited_alias', 'POST', [owned.address]);
  } else {
    if (!owned.aliasId) {
      throw new Error('Midlertidigt alias mangler Mailcow-id og kan ikke slettes.');
    }
    await mailcowApiRequest(apiBase, '/api/v1/delete/alias', 'POST', [owned.aliasId]);
  }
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

export interface MailcowMailboxQuotaDTO {
  supported: true;
  source: 'mailcow';
  usedBytes: number;
  limitBytes: number | null;
  percent: number | null;
  messagesUsed: number | null;
  messagesLimit: null;
}

export async function fetchMailcowMailboxQuota(
  session: MailcowAdminSessionContext
): Promise<MailcowMailboxQuotaDTO | null> {
  if (!hasMailcowApiKey()) return null;
  const username = session.username.trim().toLowerCase();
  if (!username) return null;

  try {
    const apiBase = resolveMailcowApiBase(session);
    const raw = await mailcowApiRequest<unknown>(
      apiBase,
      `/api/v1/get/mailbox/${encodeURIComponent(username)}`,
      'GET'
    );
    const entry = Array.isArray(raw) ? raw[0] : raw;
    if (!entry || typeof entry !== 'object') return null;

    const usedBytes = Math.max(0, Number((entry as any).quota_used || 0));
    const rawLimit = Number((entry as any).quota || 0);
    const limitBytes = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : null;
    const percent = limitBytes
      ? Math.min(100, Math.round((usedBytes / limitBytes) * 1000) / 10)
      : null;
    const rawMsgs = Number((entry as any).messages);
    const messagesUsed = Number.isFinite(rawMsgs) ? rawMsgs : null;

    return {
      supported: true,
      source: 'mailcow',
      usedBytes,
      limitBytes,
      percent,
      messagesUsed,
      messagesLimit: null
    };
  } catch {
    return null;
  }
}
