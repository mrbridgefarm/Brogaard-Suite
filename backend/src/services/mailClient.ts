import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer, { type SendMailOptions } from 'nodemailer';
import crypto from 'node:crypto';
import net from 'node:net';

export interface MailServerCredentials {
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  username: string;
  password: string;
  clientIp?: string;
}

export interface MailFolderDTO {
  path: string;
  name: string;
  delimiter: string;
  specialUse: 'inbox' | 'sent' | 'drafts' | 'templates' | 'trash' | 'archive' | 'junk' | 'custom';
  totalMessages: number;
  unreadMessages: number;
}

export interface MailAddressDTO {
  name: string;
  address: string;
}

export interface MailAttachmentSummaryDTO {
  name: string;
  size: number;
}

export interface MailAttachmentDTO {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  cid?: string;
  isInline: boolean;
  contentBase64?: string;
}

export interface MailHeaderDTO {
  uid: number;
  folder: string;
  messageId: string;
  inReplyTo?: string;
  subject: string;
  from: MailAddressDTO[];
  to: MailAddressDTO[];
  cc: MailAddressDTO[];
  bcc?: MailAddressDTO[];
  date: string;
  size: number;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  draft: boolean;
  hasAttachments: boolean;
  attachmentNames?: string[];
  attachmentsMeta?: MailAttachmentSummaryDTO[];
  attachmentsSize?: number;
}

export interface MailQuotaDTO {
  supported: boolean;
  source: 'imap' | 'mailcow' | 'none';
  usedBytes: number;
  limitBytes: number | null;
  percent: number | null;
  messagesUsed?: number | null;
  messagesLimit?: number | null;
}

export interface MailDetailDTO extends MailHeaderDTO {
  bcc: MailAddressDTO[];
  replyTo: MailAddressDTO[];
  inReplyTo?: string;
  references: string[];
  textBody: string;
  htmlBody: string;
  attachments: MailAttachmentDTO[];
  calendarInvite?: {
    summary: string;
    start?: string;
    end?: string;
    location?: string;
    organizer?: string;
    uid?: string;
    method?: string;
    rawIcs: string;
  };
  unsubscribe?: {
    url?: string;
    mailto?: string;
    oneClickPost?: boolean;
  };
}

export interface SendMailPayload {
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
  attachments?: Array<{
    filename: string;
    contentType: string;
    contentBase64: string;
  }>;
  saveToSent?: boolean;
}

/**
 * Sikkerhedsvalidering af server-hostname mod SSRF til localhost/metadata-endpoints,
 * medmindre der er tale om den konfigurerede DEFAULT_MAIL_HOST / DEFAULT_IMAP_HOST fra .env.
 */
export function normalizeAndValidateHost(rawInput: string, defaultEnvHost?: string): string {
  let clean = rawInput.trim();
  if (!clean && defaultEnvHost) {
    clean = defaultEnvHost.trim();
  }
  if (!clean) {
    throw new Error('Ingen mailserver angivet.');
  }

  // Fjern evt. https:// eller imaps:// præfiks og stier hvis brugeren indtastede en URL
  clean = clean.replace(/^[a-z0-9+.-]+:\/\//i, '').split('/')[0].split(':')[0].trim();

  if (!clean || /[\s/\\@?#]/.test(clean)) {
    throw new Error('Ugyldigt værtsnavn (hostname) for mailserver.');
  }

  // Hvis det er præcis den admin-konfigurerede standardserver fra .env, tillades den altid (f.eks. på internt Docker/Pangolin LAN)
  const allowedDefaults = [
    process.env.DEFAULT_MAIL_HOST,
    process.env.DEFAULT_IMAP_HOST,
    process.env.DEFAULT_SMTP_HOST
  ]
    .filter(Boolean)
    .map((h) => String(h).trim().toLowerCase());

  if (allowedDefaults.includes(clean.toLowerCase())) {
    return clean;
  }

  // Afvis loopback og cloud metadata IP'er for brugerindtastede servere
  const lower = clean.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower === '169.254.169.254' ||
    lower.endsWith('.localhost')
  ) {
    throw new Error('Af sikkerhedshensyn tillades lokale loopback/metadata-adresser ikke som brugerdefineret server.');
  }

  if (net.isIPv4(clean)) {
    if (clean.startsWith('127.') || clean.startsWith('169.254.') || clean.startsWith('0.')) {
      throw new Error('Ugyldig IP-adresse for mailserver.');
    }
  }

  return clean;
}

export function resolveServerConfig(input?: {
  serverHost?: string;
  imapHost?: string;
  imapPort?: number;
  imapSecure?: boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
}): Omit<MailServerCredentials, 'username' | 'password'> {
  const envBaseHost = (process.env.DEFAULT_MAIL_HOST || '').trim();
  const envImapHost = (process.env.DEFAULT_IMAP_HOST || envBaseHost).trim();
  const envSmtpHost = (process.env.DEFAULT_SMTP_HOST || envBaseHost || envImapHost).trim();

  const customBase = (input?.serverHost || '').trim();
  const rawImapHost = (input?.imapHost || customBase || envImapHost).trim();
  const rawSmtpHost = (input?.smtpHost || customBase || envSmtpHost || rawImapHost).trim();

  const imapHost = normalizeAndValidateHost(rawImapHost, envImapHost);
  const smtpHost = normalizeAndValidateHost(rawSmtpHost, envSmtpHost);

  const imapPort = Number(input?.imapPort || process.env.DEFAULT_IMAP_PORT || 993);
  const imapSecure =
    input?.imapSecure !== undefined
      ? Boolean(input.imapSecure)
      : process.env.DEFAULT_IMAP_SECURE !== undefined
        ? process.env.DEFAULT_IMAP_SECURE !== 'false'
        : imapPort === 993;

  const smtpPort = Number(input?.smtpPort || process.env.DEFAULT_SMTP_PORT || 465);
  const smtpSecure =
    input?.smtpSecure !== undefined
      ? Boolean(input.smtpSecure)
      : process.env.DEFAULT_SMTP_SECURE !== undefined
        ? process.env.DEFAULT_SMTP_SECURE !== 'false'
        : smtpPort === 465;

  return {
    imapHost,
    imapPort,
    imapSecure,
    smtpHost,
    smtpPort,
    smtpSecure
  };
}

function createImapClient(creds: MailServerCredentials): ImapFlow {
  const allowInsecure = process.env.ALLOW_INSECURE_TLS === 'true';
  return new ImapFlow({
    host: creds.imapHost,
    port: creds.imapPort,
    secure: creds.imapSecure,
    auth: {
      user: creds.username,
      pass: creds.password
    },
    clientInfo: {
      name: 'Brogaard Suite',
      version: '1.0',
      ...(creds.clientIp && net.isIP(creds.clientIp) !== 0
        ? { 'x-originating-ip': creds.clientIp }
        : {})
    } as any,
    logger: false,
    tls: {
      rejectUnauthorized: !allowInsecure
    },
    connectionTimeout: 15000,
    greetingTimeout: 10000
  });
}

async function withImap<T>(creds: MailServerCredentials, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = createImapClient(creds);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}

function detectSpecialUse(
  pathStr: string,
  nameStr: string,
  specialUseFlag?: string
): MailFolderDTO['specialUse'] {
  const flag = (specialUseFlag || '').toLowerCase();
  const lowerPath = pathStr.toLowerCase();
  const lowerName = nameStr.toLowerCase();

  if (lowerPath === 'inbox' || flag === '\\inbox') return 'inbox';
  if (flag === '\\sent' || /^(sent|sendt|sendte|sent items|sent messages)$/i.test(lowerName)) return 'sent';
  if (flag === '\\drafts' || /^(drafts|kladder|kladde)$/i.test(lowerName)) return 'drafts';
  if (flag === '\\templates' || /^(templates|skabeloner|skabelon)$/i.test(lowerName)) return 'templates';
  if (flag === '\\trash' || /^(trash|papirkurv|deleted|deleted items|slettet)$/i.test(lowerName)) return 'trash';
  if (flag === '\\archive' || /^(archive|archives|arkiv|arkiver)$/i.test(lowerName)) return 'archive';
  if (flag === '\\junk' || /^(junk|spam|uønsket)$/i.test(lowerName)) return 'junk';
  return 'custom';
}

function translateFolderDisplayName(name: string, specialUse: MailFolderDTO['specialUse']): string {
  switch (specialUse) {
    case 'inbox':
      return 'Indbakke';
    case 'sent':
      return 'Sendt';
    case 'drafts':
      return 'Kladder';
    case 'templates':
      return 'Skabeloner';
    case 'trash':
      return 'Papirkurv';
    case 'archive':
      return 'Arkiv';
    case 'junk':
      return 'Spam';
    default:
      return name;
  }
}

/**
 * Henter alle IMAP-mapper inkl. antal ulæste og totale beskeder.
 */
export async function fetchMailFolders(creds: MailServerCredentials): Promise<MailFolderDTO[]> {
  return withImap(creds, async (client) => {
    const list = await client.list({
      statusQuery: {
        messages: true,
        unseen: true
      }
    });

    const folders: MailFolderDTO[] = list
      .filter((box) => !box.flags?.has('\\Noselect'))
      .map((box) => {
        const specialUse = detectSpecialUse(box.path, box.name, box.specialUse);
        return {
          path: box.path,
          name: translateFolderDisplayName(box.name, specialUse),
          delimiter: box.delimiter || '/',
          specialUse,
          totalMessages: Number(box.status?.messages || 0),
          unreadMessages: Number(box.status?.unseen || 0)
        };
      });

    const orderWeight: Record<MailFolderDTO['specialUse'], number> = {
      inbox: 1,
      drafts: 2,
      sent: 3,
      templates: 4,
      archive: 5,
      junk: 6,
      trash: 7,
      custom: 10
    };

    folders.sort((a, b) => {
      const wA = orderWeight[a.specialUse];
      const wB = orderWeight[b.specialUse];
      if (wA !== wB) return wA - wB;
      return a.name.localeCompare(b.name, 'da-DK');
    });

    return folders;
  });
}

function mapEnvelopeAddress(list?: Array<{ name?: string; address?: string }>): MailAddressDTO[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((a) => a && (a.address || a.name))
    .map((a) => ({
      name: (a.name || '').trim(),
      address: (a.address || '').trim()
    }));
}

function bodyStructureHasAttachments(struct: any): boolean {
  if (!struct || typeof struct !== 'object') return false;
  const disp = String(struct.disposition || '').toLowerCase();
  if (disp === 'attachment') return true;
  if (
    disp === 'inline' &&
    struct.dispositionParameters?.filename &&
    !String(struct.type || '').toLowerCase().startsWith('text/')
  ) {
    return true;
  }
  if (
    struct.parameters?.name &&
    !String(struct.type || '').toLowerCase().startsWith('text/') &&
    !String(struct.type || '').toLowerCase().startsWith('multipart/')
  ) {
    return true;
  }
  if (Array.isArray(struct.childNodes)) {
    return struct.childNodes.some((child: any) => bodyStructureHasAttachments(child));
  }
  return false;
}

function extractAttachmentsMeta(struct: any): MailAttachmentSummaryDTO[] {
  const items: MailAttachmentSummaryDTO[] = [];

  function walk(node: any) {
    if (!node || typeof node !== 'object') return;
    const disp = String(node.disposition || '').toLowerCase();
    const type = String(node.type || '').toLowerCase();
    const rawName = String(
      node.dispositionParameters?.filename || node.parameters?.name || ''
    ).trim();

    const isAttachmentNode =
      disp === 'attachment' ||
      (disp === 'inline' && Boolean(node.dispositionParameters?.filename) && !type.startsWith('text/')) ||
      (Boolean(node.parameters?.name) && !type.startsWith('text/') && !type.startsWith('multipart/'));

    if (isAttachmentNode) {
      const rawSize = Number(node.size || 0);
      const enc = String(node.encoding || '').toLowerCase();
      const approxSize = enc === 'base64' ? Math.round(rawSize * 0.75) : rawSize;
      if (rawName || approxSize > 0) {
        items.push({
          name: rawName || 'vedhaeftning',
          size: Math.max(0, approxSize)
        });
      }
    }

    if (Array.isArray(node.childNodes)) {
      for (const child of node.childNodes) {
        walk(child);
      }
    }
  }

  walk(struct);
  return items;
}

function extractAttachmentFilenames(struct: any): string[] {
  return Array.from(new Set(extractAttachmentsMeta(struct).map((a) => a.name)));
}

function matchesAttachmentFilename(filenames: string[], term: string): boolean {
  const q = term.trim().toLowerCase();
  if (!q) return false;
  const cleanExt = q.startsWith('.') ? q : null;
  return filenames.some((name) => {
    const lower = name.toLowerCase();
    if (lower.includes(q)) return true;
    if (cleanExt && lower.endsWith(cleanExt)) return true;
    return false;
  });
}

function parseSizeTokenToBytes(raw: string): number | null {
  const m = String(raw || '')
    .trim()
    .match(/^(\d+(?:[.,]\d+)?)\s*(b|kb|k|mb|m|gb|g)?$/i);
  if (!m) return null;
  const num = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return null;
  const unit = (m[2] || 'b').toLowerCase();
  const mult =
    unit === 'gb' || unit === 'g'
      ? 1024 * 1024 * 1024
      : unit === 'mb' || unit === 'm'
        ? 1024 * 1024
        : unit === 'kb' || unit === 'k'
          ? 1024
          : 1;
  return Math.round(num * mult);
}

function parseSearchQueryOperators(
  rawQuery: string,
  forceOnlyWithAttachments = false
): {
  textQuery: string;
  filenameTerms: string[];
  onlyWithAttachments: boolean;
  minSizeBytes: number;
  maxSizeBytes: number;
} {
  let onlyWithAttachments = forceOnlyWithAttachments;
  const filenameTerms: string[] = [];
  let minSizeBytes = 0;
  let maxSizeBytes = 0;

  let remaining = String(rawQuery || '').trim();

  remaining = remaining.replace(
    /(?:^|\s)(?:fil|file|filename|attachment):(?:"([^"]+)"|(\S+))/gi,
    (_m, quoted, plain) => {
      const term = String(quoted || plain || '').trim();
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

  remaining = remaining.replace(
    /(?:^|\s)(?:size|størrelse|stoerrelse):([<>]=?)?(\d+(?:[.,]\d+)?(?:gb|g|mb|m|kb|k|b)?)(?=\s|$)/gi,
    (_m, op, token) => {
      const bytes = parseSizeTokenToBytes(token);
      if (bytes !== null) {
        if (op && String(op).startsWith('<')) {
          maxSizeBytes = maxSizeBytes > 0 ? Math.min(maxSizeBytes, bytes) : bytes;
        } else {
          minSizeBytes = Math.max(minSizeBytes, bytes);
        }
      }
      return ' ';
    }
  );

  remaining = remaining.replace(
    /(?:^|\s)(?:larger|over|min):(\d+(?:[.,]\d+)?(?:gb|g|mb|m|kb|k|b)?)(?=\s|$)/gi,
    (_m, token) => {
      const bytes = parseSizeTokenToBytes(token);
      if (bytes !== null) minSizeBytes = Math.max(minSizeBytes, bytes);
      return ' ';
    }
  );

  remaining = remaining.replace(
    /(?:^|\s)(?:smaller|under|max):(\d+(?:[.,]\d+)?(?:gb|g|mb|m|kb|k|b)?)(?=\s|$)/gi,
    (_m, token) => {
      const bytes = parseSizeTokenToBytes(token);
      if (bytes !== null) maxSizeBytes = maxSizeBytes > 0 ? Math.min(maxSizeBytes, bytes) : bytes;
      return ' ';
    }
  );

  remaining = remaining.replace(
    /(?:^|\s)>(\d+(?:[.,]\d+)?(?:gb|g|mb|m|kb|k|b))(?=\s|$)/gi,
    (_m, token) => {
      const bytes = parseSizeTokenToBytes(token);
      if (bytes !== null) minSizeBytes = Math.max(minSizeBytes, bytes);
      return ' ';
    }
  );

  remaining = remaining.replace(
    /(?:^|\s)<(\d+(?:[.,]\d+)?(?:gb|g|mb|m|kb|k|b))(?=\s|$)/gi,
    (_m, token) => {
      const bytes = parseSizeTokenToBytes(token);
      if (bytes !== null) maxSizeBytes = maxSizeBytes > 0 ? Math.min(maxSizeBytes, bytes) : bytes;
      return ' ';
    }
  );

  const textQuery = remaining.replace(/\s+/g, ' ').trim();
  return { textQuery, filenameTerms, onlyWithAttachments, minSizeBytes, maxSizeBytes };
}

function parseMessageDate(envDate: unknown, internalDate: unknown): Date {
  for (const raw of [envDate, internalDate]) {
    if (raw instanceof Date && !isNaN(raw.getTime())) {
      return raw;
    }
    if (typeof raw === 'string' && raw.trim()) {
      const parsed = new Date(raw);
      if (!isNaN(parsed.getTime())) {
        return parsed;
      }
    }
  }
  return new Date(0);
}

/**
 * Henter beskedoversigt (headers/envelopes) for en mappe, nyeste først.
 */
export async function fetchFolderMessages(
  creds: MailServerCredentials,
  folderPath: string,
  options?: { limit?: number; page?: number; offset?: number; searchQuery?: string }
): Promise<{ messages: MailHeaderDTO[]; total: number; unread: number }> {
  const limit = Math.min(1000, Math.max(20, Number(options?.limit || 100)));
  const page = Math.max(1, Number(options?.page || 1));
  const searchQuery = (options?.searchQuery || '').trim();
  const startIdx =
    options?.offset !== undefined && !isNaN(Number(options.offset))
      ? Math.max(0, Number(options.offset))
      : (page - 1) * limit;

  return withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(folderPath, { readOnly: true });
    try {
      const mailbox = client.mailbox;
      const total = mailbox ? Number(mailbox.exists || 0) : 0;
      if (total === 0) {
        return { messages: [], total: 0, unread: 0 };
      }

      let rangeOrUids: string | number[] = '';
      let useUidFetch = false;

      if (searchQuery) {
        // Server-side IMAP søgning på tværs af emne, afsender og brødtekst
        const matchedUids = await client.search(
          {
            or: [
              { subject: searchQuery },
              { from: searchQuery },
              { to: searchQuery },
              { body: searchQuery }
            ]
          },
          { uid: true }
        );
        const uidList = Array.isArray(matchedUids) ? matchedUids : [];
        if (uidList.length === 0) {
          return { messages: [], total: 0, unread: 0 };
        }
        if (uidList.length > limit && uidList.length <= 2000) {
          const indexed: Array<{ uid: number; ts: number }> = [];
          for await (const meta of client.fetch(
            uidList,
            { uid: true, envelope: true, internalDate: true },
            { uid: true }
          )) {
            indexed.push({
              uid: meta.uid,
              ts: parseMessageDate(meta.envelope?.date, meta.internalDate).getTime()
            });
          }
          indexed.sort((a, b) => b.ts - a.ts || b.uid - a.uid);
          rangeOrUids = indexed.slice(startIdx, startIdx + limit).map((e) => e.uid);
        } else {
          uidList.sort((a, b) => b - a);
          rangeOrUids = uidList.slice(startIdx, startIdx + limit);
        }
        useUidFetch = true;
      } else {
        if (startIdx >= total) {
          const unseenUids = await client.search({ seen: false }, { uid: true });
          const unread = Array.isArray(unseenUids) ? unseenUids.length : 0;
          return { messages: [], total, unread };
        }
        if (total <= limit && startIdx === 0) {
          rangeOrUids = '1:*';
          useUidFetch = false;
        } else if (total <= 10000) {
          // Byg letvægts dato-indeks så mapper hvor ældre mails har høje sekvensnumre sorteres efter reel Date
          const dateIndex: Array<{ uid: number; ts: number }> = [];
          for await (const meta of client.fetch(
            '1:*',
            { uid: true, envelope: true, internalDate: true },
            { uid: false }
          )) {
            dateIndex.push({
              uid: meta.uid,
              ts: parseMessageDate(meta.envelope?.date, meta.internalDate).getTime()
            });
          }
          dateIndex.sort((a, b) => b.ts - a.ts || b.uid - a.uid);
          rangeOrUids = dateIndex.slice(startIdx, startIdx + limit).map((e) => e.uid);
          useUidFetch = true;
        } else {
          const endSeq = Math.max(1, total - startIdx);
          const startSeq = Math.max(1, endSeq - limit + 1);
          rangeOrUids = `${startSeq}:${endSeq}`;
        }
      }

      if (Array.isArray(rangeOrUids) && rangeOrUids.length === 0) {
        return { messages: [], total, unread: 0 };
      }

      const items: MailHeaderDTO[] = [];
      for await (const msg of client.fetch(
        rangeOrUids,
        {
          uid: true,
          flags: true,
          envelope: true,
          internalDate: true,
          size: true,
          bodyStructure: true
        },
        { uid: useUidFetch }
      )) {
        const env = msg.envelope || {};
        const flags = msg.flags || new Set<string>();
        const isoDate = parseMessageDate(env.date, msg.internalDate).toISOString();
        const attachmentsMeta = extractAttachmentsMeta(msg.bodyStructure);
        const attachmentNames = Array.from(new Set(attachmentsMeta.map((a) => a.name)));
        const attachmentsSize = attachmentsMeta.reduce((sum, a) => sum + a.size, 0);

        items.push({
          uid: msg.uid,
          folder: folderPath,
          messageId: env.messageId || `uid-${folderPath}-${msg.uid}`,
          ...(typeof env.inReplyTo === 'string' && env.inReplyTo.trim()
            ? { inReplyTo: env.inReplyTo.trim() }
            : {}),
          subject: (env.subject || '(Intet emne)').trim(),
          from: mapEnvelopeAddress(env.from),
          to: mapEnvelopeAddress(env.to),
          cc: mapEnvelopeAddress(env.cc),
          bcc: mapEnvelopeAddress(env.bcc),
          date: isoDate,
          size: Number(msg.size || 0),
          seen: flags.has('\\Seen'),
          flagged: flags.has('\\Flagged'),
          answered: flags.has('\\Answered'),
          draft: flags.has('\\Draft'),
          hasAttachments: attachmentsMeta.length > 0 || bodyStructureHasAttachments(msg.bodyStructure),
          ...(attachmentNames.length > 0 ? { attachmentNames } : {}),
          ...(attachmentsMeta.length > 0 ? { attachmentsMeta, attachmentsSize } : {})
        });
      }

      items.sort((a, b) => {
        const diff = new Date(b.date).getTime() - new Date(a.date).getTime();
        return diff !== 0 ? diff : b.uid - a.uid;
      });

      let unreadCount = items.filter((m) => !m.seen).length;
      if (!searchQuery && total > items.length) {
        const unseenUids = await client.search({ seen: false }, { uid: true });
        if (Array.isArray(unseenUids)) {
          unreadCount = unseenUids.length;
        }
      }

      return {
        messages: items,
        total,
        unread: unreadCount
      };
    } finally {
      lock.release();
    }
  });
}

/**
 * Søger på tværs af ALLE IMAP-mapper (inkl. Indbakke, Sendt, Arkiv, Kladder, Spam og Papirkurv/Slettet).
 */
export async function searchAllFoldersMessages(
  creds: MailServerCredentials,
  searchQuery: string,
  options: {
    onlyWithAttachments?: boolean;
    minSizeBytes?: number;
    maxSizeBytes?: number;
    maxPerFolder?: number;
  } = {}
): Promise<{ messages: MailHeaderDTO[]; total: number }> {
  const { textQuery, filenameTerms, onlyWithAttachments, minSizeBytes, maxSizeBytes } =
    parseSearchQueryOperators(searchQuery, Boolean(options.onlyWithAttachments));
  const effectiveMinBytes = Math.max(minSizeBytes, Number(options.minSizeBytes || 0) || 0);
  const optionMaxBytes = Number(options.maxSizeBytes || 0) || 0;
  const effectiveMaxBytes =
    maxSizeBytes > 0 && optionMaxBytes > 0
      ? Math.min(maxSizeBytes, optionMaxBytes)
      : maxSizeBytes || optionMaxBytes;

  if (!textQuery && filenameTerms.length === 0 && !onlyWithAttachments && effectiveMinBytes <= 0 && effectiveMaxBytes <= 0) {
    return { messages: [], total: 0 };
  }

  const imapSizeFilter = {
    ...(effectiveMinBytes > 0 ? { larger: Math.max(0, effectiveMinBytes - 1) } : {})
  };
  const maxPerFolder = options.maxPerFolder ?? 50;

  return withImap(creds, async (client) => {
    const boxes = await client.list({
      statusQuery: { messages: true }
    });
    const selectableBoxes = boxes.filter(
      (box) => !box.flags?.has('\\Noselect') && Number(box.status?.messages || 0) > 0
    );

    const allMatches: MailHeaderDTO[] = [];

    for (const box of selectableBoxes) {
      let lock;
      try {
        lock = await client.getMailboxLock(box.path, { readOnly: true });
      } catch {
        continue;
      }

      try {
        let uidList: number[] = [];
        let usedMultipartFallback = false;

        if (textQuery) {
          const matchedUids = await client.search(
            {
              ...imapSizeFilter,
              or: [
                { subject: textQuery },
                { from: textQuery },
                { to: textQuery },
                { text: textQuery }
              ]
            },
            { uid: true }
          );
          uidList = Array.isArray(matchedUids) ? matchedUids : [];

          if (uidList.length === 0 && (onlyWithAttachments || filenameTerms.length > 0 || textQuery.includes('.'))) {
            const multipartUids = await client.search(
              {
                ...imapSizeFilter,
                or: [
                  { header: { 'content-type': 'multipart/' } },
                  { header: { 'content-disposition': 'attachment' } }
                ]
              },
              { uid: true }
            );
            uidList = Array.isArray(multipartUids) ? multipartUids : [];
            usedMultipartFallback = true;
          }
        } else if (filenameTerms.length > 0) {
          const matchedUids = await client.search(
            {
              ...imapSizeFilter,
              or: filenameTerms.map((t) => ({ text: t }))
            },
            { uid: true }
          );
          uidList = Array.isArray(matchedUids) ? matchedUids : [];

          if (uidList.length === 0) {
            const multipartUids = await client.search(
              {
                ...imapSizeFilter,
                or: [
                  { header: { 'content-type': 'multipart/' } },
                  { header: { 'content-disposition': 'attachment' } }
                ]
              },
              { uid: true }
            );
            uidList = Array.isArray(multipartUids) ? multipartUids : [];
          }
        } else if (onlyWithAttachments) {
          const multipartUids = await client.search(
            {
              ...imapSizeFilter,
              or: [
                { header: { 'content-type': 'multipart/' } },
                { header: { 'content-disposition': 'attachment' } }
              ]
            },
            { uid: true }
          );
          uidList = Array.isArray(multipartUids) ? multipartUids : [];
        } else {
          const sizeUids = await client.search(
            {
              ...imapSizeFilter,
              ...(effectiveMaxBytes > 0 ? { smaller: Math.round(effectiveMaxBytes * 1.4) + 65536 } : {})
            },
            { uid: true }
          );
          uidList = Array.isArray(sizeUids) ? sizeUids : [];
        }

        if (uidList.length === 0) continue;

        uidList.sort((a, b) => b - a);
        const needsBodyStructureFilter =
          onlyWithAttachments ||
          filenameTerms.length > 0 ||
          usedMultipartFallback ||
          effectiveMinBytes > 0 ||
          effectiveMaxBytes > 0;
        const candidateLimit = needsBodyStructureFilter ? Math.max(maxPerFolder * 5, 250) : maxPerFolder;
        const targetUids = uidList.slice(0, candidateLimit);

        const folderMatches: MailHeaderDTO[] = [];
        for await (const msg of client.fetch(
          targetUids,
          {
            uid: true,
            flags: true,
            envelope: true,
            internalDate: true,
            size: true,
            bodyStructure: true
          },
          { uid: true }
        )) {
          const env = msg.envelope || {};
          const flags = msg.flags || new Set<string>();
          const isoDate = parseMessageDate(env.date, msg.internalDate).toISOString();
          const attachmentsMeta = extractAttachmentsMeta(msg.bodyStructure);
          const attachmentNames = Array.from(new Set(attachmentsMeta.map((a) => a.name)));
          const attachmentsSize = attachmentsMeta.reduce((sum, a) => sum + a.size, 0);
          const hasAttachments =
            attachmentsMeta.length > 0 || bodyStructureHasAttachments(msg.bodyStructure);
          const msgSize = Number(msg.size || 0);
          const targetSize = onlyWithAttachments ? attachmentsSize || msgSize : msgSize;

          if (onlyWithAttachments && !hasAttachments) {
            continue;
          }
          if (effectiveMinBytes > 0 && targetSize < effectiveMinBytes) {
            continue;
          }
          if (effectiveMaxBytes > 0 && targetSize > effectiveMaxBytes) {
            continue;
          }
          if (
            filenameTerms.length > 0 &&
            !filenameTerms.every((t) => matchesAttachmentFilename(attachmentNames, t))
          ) {
            continue;
          }
          if (usedMultipartFallback && textQuery && !matchesAttachmentFilename(attachmentNames, textQuery)) {
            continue;
          }

          folderMatches.push({
            uid: msg.uid,
            folder: box.path,
            messageId: env.messageId || `uid-${box.path}-${msg.uid}`,
            ...(typeof env.inReplyTo === 'string' && env.inReplyTo.trim()
              ? { inReplyTo: env.inReplyTo.trim() }
              : {}),
            subject: (env.subject || '(Intet emne)').trim(),
            from: mapEnvelopeAddress(env.from),
            to: mapEnvelopeAddress(env.to),
            cc: mapEnvelopeAddress(env.cc),
            bcc: mapEnvelopeAddress(env.bcc),
            date: isoDate,
            size: Number(msg.size || 0),
            seen: flags.has('\\Seen'),
            flagged: flags.has('\\Flagged'),
            answered: flags.has('\\Answered'),
            draft: flags.has('\\Draft'),
            hasAttachments,
            ...(attachmentNames.length > 0 ? { attachmentNames } : {}),
            ...(attachmentsMeta.length > 0 ? { attachmentsMeta, attachmentsSize } : {})
          });

          if (folderMatches.length >= maxPerFolder) {
            break;
          }
        }

        allMatches.push(...folderMatches);
      } catch {
        // Ignorér fejl på enkelte specialmapper og fortsæt søgningen i de øvrige
      } finally {
        lock.release();
      }
    }

    allMatches.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return {
      messages: allMatches,
      total: allMatches.length
    };
  });
}

function extractSimpleIcsInvite(rawIcs: string): MailDetailDTO['calendarInvite'] | undefined {
  if (!rawIcs.includes('BEGIN:VEVENT')) return undefined;
  const unfolded = rawIcs.replace(/\r?\n[ \t]/g, '');
  const getField = (key: string): string | undefined => {
    const regex = new RegExp(`^${key}(?:;[^:]*)?:(.*)$`, 'im');
    const match = unfolded.match(regex);
    return match ? match[1].trim() : undefined;
  };
  const summary = getField('SUMMARY') || 'Mødeinvitation';
  const start = getField('DTSTART');
  const end = getField('DTEND');
  const location = getField('LOCATION');
  const organizer = getField('ORGANIZER')?.replace(/^mailto:/i, '');
  const uid = getField('UID');
  const method = getField('METHOD')?.toUpperCase();

  return {
    summary,
    start,
    end,
    location,
    organizer,
    uid,
    method,
    rawIcs
  };
}

function extractListUnsubscribe(parsed: any): MailDetailDTO['unsubscribe'] | undefined {
  const rawHeader = parsed?.headers?.get?.('list-unsubscribe');
  if (!rawHeader) return undefined;
  const headerStr = Array.isArray(rawHeader)
    ? rawHeader.map(String).join(', ')
    : typeof rawHeader === 'object' && rawHeader.text
      ? String(rawHeader.text)
      : String(rawHeader);
  if (!headerStr.trim()) return undefined;

  let url: string | undefined;
  let mailto: string | undefined;

  const angleMatches = headerStr.match(/<([^>]+)>/g) || [];
  for (const rawItem of angleMatches) {
    const inner = rawItem.slice(1, -1).trim();
    if (!url && /^https?:\/\/\S+$/i.test(inner)) {
      url = inner;
    } else if (!mailto && /^mailto:\S+$/i.test(inner)) {
      mailto = inner.replace(/^mailto:/i, '').trim();
    }
  }

  if (!url && !mailto) return undefined;
  const postRaw = parsed?.headers?.get?.('list-unsubscribe-post');
  const postStr = postRaw ? String(typeof postRaw === 'object' && postRaw.text ? postRaw.text : postRaw) : '';
  const oneClickPost = /List-Unsubscribe\s*=\s*One-Click/i.test(postStr);

  return {
    ...(url ? { url } : {}),
    ...(mailto ? { mailto } : {}),
    ...(oneClickPost ? { oneClickPost: true } : {})
  };
}

/**
 * Henter hele e-mailen (inkl. dekodet UTF-8 / ISO-8859-1 / Windows-1252 tekst, HTML og vedhæftningsliste).
 * Markerer automatisk beskeden som læst (\Seen), hvis markSeen = true.
 */
export async function fetchMessageDetail(
  creds: MailServerCredentials,
  folderPath: string,
  uid: number,
  markSeen = true
): Promise<MailDetailDTO> {
  return withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(folderPath);
    try {
      const msg = await client.fetchOne(
        String(uid),
        {
          uid: true,
          flags: true,
          envelope: true,
          internalDate: true,
          size: true,
          source: true
        },
        { uid: true }
      );

      if (!msg || !msg.source) {
        throw new Error('Beskeden blev ikke fundet i mappen.');
      }

      const flags = msg.flags || new Set<string>();
      const isDraftMsg =
        flags.has('\\Draft') || detectSpecialUse(folderPath, folderPath, undefined) === 'drafts';
      let isSeen = flags.has('\\Seen');

      if (markSeen && !isSeen) {
        try {
          await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
          isSeen = true;
        } catch {
          // Ignorér hvis mappen er read-only
        }
      }

      const parsed = await simpleParser(msg.source);

      // Udtræk inline cid-billeder som data-URL'er så de vises direkte i den isolerede mailvisning
      let htmlBody = typeof parsed.html === 'string' ? parsed.html : '';
      const attachments: MailAttachmentDTO[] = [];
      let calendarInvite: MailDetailDTO['calendarInvite'] | undefined;

      for (let i = 0; i < (parsed.attachments || []).length; i++) {
        const att = parsed.attachments[i];
        const contentType = (att.contentType || 'application/octet-stream').toLowerCase();
        const filename = att.filename || `vedhaeftning-${i + 1}`;
        const isInline = att.contentDisposition === 'inline' && Boolean(att.cid);

        if (
          !calendarInvite &&
          (contentType.includes('text/calendar') || filename.toLowerCase().endsWith('.ics')) &&
          att.content
        ) {
          calendarInvite = extractSimpleIcsInvite(att.content.toString('utf8'));
        }

        if (isInline && att.cid && htmlBody && contentType.startsWith('image/') && att.content.length < 5 * 1024 * 1024) {
          const dataUrl = `data:${contentType};base64,${att.content.toString('base64')}`;
          const escapedCid = att.cid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          htmlBody = htmlBody.replace(new RegExp(`cid:${escapedCid}`, 'gi'), dataUrl);
        }

        attachments.push({
          id: String(i),
          filename,
          contentType: att.contentType || 'application/octet-stream',
          size: Number(att.size || att.content?.length || 0),
          cid: att.cid,
          isInline,
          ...(isDraftMsg && !isInline && att.content && att.content.length <= 15 * 1024 * 1024
            ? { contentBase64: att.content.toString('base64') }
            : {})
        });
      }

      const extractParsedAddresses = (addrObj: any): MailAddressDTO[] => {
        if (!addrObj) return [];
        const vals = Array.isArray(addrObj)
          ? addrObj.flatMap((a) => a.value || [])
          : Array.isArray(addrObj.value)
            ? addrObj.value
            : [];
        return vals
          .filter((v: any) => v && (v.address || v.name))
          .map((v: any) => ({
            name: (v.name || '').trim(),
            address: (v.address || '').trim()
          }));
      };

      const env = msg.envelope || {};
      const dateObj = parsed.date || env.date || msg.internalDate || new Date();
      const isoDate =
        dateObj instanceof Date && !isNaN(dateObj.getTime())
          ? dateObj.toISOString()
          : new Date().toISOString();

      const refsRaw = parsed.references;
      const references = Array.isArray(refsRaw)
        ? refsRaw
        : typeof refsRaw === 'string'
          ? [refsRaw]
          : [];

      const unsubscribe = extractListUnsubscribe(parsed);

      return {
        uid: msg.uid,
        folder: folderPath,
        messageId: parsed.messageId || env.messageId || `uid-${folderPath}-${msg.uid}`,
        subject: (parsed.subject || env.subject || '(Intet emne)').trim(),
        from: extractParsedAddresses(parsed.from).length
          ? extractParsedAddresses(parsed.from)
          : mapEnvelopeAddress(env.from),
        to: extractParsedAddresses(parsed.to).length
          ? extractParsedAddresses(parsed.to)
          : mapEnvelopeAddress(env.to),
        cc: extractParsedAddresses(parsed.cc).length
          ? extractParsedAddresses(parsed.cc)
          : mapEnvelopeAddress(env.cc),
        bcc: extractParsedAddresses(parsed.bcc).length
          ? extractParsedAddresses(parsed.bcc)
          : mapEnvelopeAddress(env.bcc),
        replyTo: extractParsedAddresses(parsed.replyTo),
        inReplyTo: typeof parsed.inReplyTo === 'string' ? parsed.inReplyTo : undefined,
        references,
        date: isoDate,
        size: Number(msg.size || 0),
        seen: isSeen,
        flagged: flags.has('\\Flagged'),
        answered: flags.has('\\Answered'),
        draft: flags.has('\\Draft'),
        hasAttachments: attachments.filter((a) => !a.isInline).length > 0,
        textBody: parsed.text || '',
        htmlBody,
        attachments,
        calendarInvite,
        ...(unsubscribe ? { unsubscribe } : {})
      };
    } finally {
      lock.release();
    }
  });
}

export async function downloadRawMessageEml(
  creds: MailServerCredentials,
  folderPath: string,
  uid: number
): Promise<{ filename: string; content: Buffer }> {
  return withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(folderPath, { readOnly: true });
    try {
      const msg = await client.fetchOne(
        String(uid),
        { uid: true, envelope: true, source: true },
        { uid: true }
      );
      if (!msg || !msg.source) {
        throw new Error('Beskeden blev ikke fundet.');
      }
      const rawSubject = String(msg.envelope?.subject || '')
        .replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 72);
      const filename = `${rawSubject || `email-${uid}`}.eml`;
      return {
        filename,
        content: Buffer.isBuffer(msg.source) ? msg.source : Buffer.from(msg.source)
      };
    } finally {
      lock.release();
    }
  });
}

/**
 * Henter en specifik vedhæftning som binær Buffer til download.
 */
export async function downloadMessageAttachment(
  creds: MailServerCredentials,
  folderPath: string,
  uid: number,
  attachmentId: string
): Promise<{ filename: string; contentType: string; content: Buffer }> {
  return withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(folderPath, { readOnly: true });
    try {
      const msg = await client.fetchOne(
        String(uid),
        { uid: true, source: true },
        { uid: true }
      );
      if (!msg || !msg.source) {
        throw new Error('Beskeden blev ikke fundet.');
      }
      const parsed = await simpleParser(msg.source);
      const idx = Number(attachmentId);
      const att = (parsed.attachments || [])[idx];
      if (!att || !att.content) {
        throw new Error('Vedhæftningen blev ikke fundet.');
      }
      return {
        filename: att.filename || `vedhaeftning-${idx + 1}`,
        contentType: att.contentType || 'application/octet-stream',
        content: att.content
      };
    } finally {
      lock.release();
    }
  });
}

/**
 * Opdaterer IMAP-flag (\Seen, \Flagged, \Answered) på én eller flere beskeder.
 */
export async function updateMessageFlags(
  creds: MailServerCredentials,
  folderPath: string,
  uids: number[],
  flags: { seen?: boolean; flagged?: boolean; answered?: boolean }
): Promise<void> {
  if (uids.length === 0) return;
  const uidRange = uids.join(',');

  await withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(folderPath);
    try {
      const toAdd: string[] = [];
      const toRemove: string[] = [];

      if (flags.seen === true) toAdd.push('\\Seen');
      if (flags.seen === false) toRemove.push('\\Seen');
      if (flags.flagged === true) toAdd.push('\\Flagged');
      if (flags.flagged === false) toRemove.push('\\Flagged');
      if (flags.answered === true) toAdd.push('\\Answered');
      if (flags.answered === false) toRemove.push('\\Answered');

      if (toAdd.length > 0) {
        await client.messageFlagsAdd(uidRange, toAdd, { uid: true });
      }
      if (toRemove.length > 0) {
        await client.messageFlagsRemove(uidRange, toRemove, { uid: true });
      }
    } finally {
      lock.release();
    }
  });
}

/**
 * Markerer ALLE ulæste beskeder i en given IMAP-mappe som læst (\Seen).
 */
export async function markAllFolderMessagesAsSeen(
  creds: MailServerCredentials,
  folderPath: string
): Promise<{ markedCount: number }> {
  return withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(folderPath);
    try {
      const unseenUids = await client.search({ seen: false }, { uid: true });
      const uidList = Array.isArray(unseenUids) ? unseenUids : [];
      if (uidList.length === 0) {
        return { markedCount: 0 };
      }
      await client.messageFlagsAdd(uidList, ['\\Seen'], { uid: true });
      return { markedCount: uidList.length };
    } finally {
      lock.release();
    }
  });
}

/**
 * Flytter eller kopierer én eller flere beskeder mellem IMAP-mapper.
 */
export async function transferMessages(
  creds: MailServerCredentials,
  sourceFolder: string,
  targetFolder: string,
  uids: number[],
  mode: 'MOVE' | 'COPY'
): Promise<void> {
  if (uids.length === 0 || sourceFolder === targetFolder) return;
  const uidRange = uids.join(',');

  await withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(sourceFolder);
    try {
      if (mode === 'MOVE') {
        await client.messageMove(uidRange, targetFolder, { uid: true });
      } else {
        await client.messageCopy(uidRange, targetFolder, { uid: true });
      }
    } finally {
      lock.release();
    }
  });
}

/**
 * Sletter beskeder: Hvis de ikke allerede ligger i Papirkurv (Trash), flyttes de til Trash.
 * Hvis de allerede ligger i Trash (eller permanent = true), slettes de permanent.
 */
export async function deleteMessages(
  creds: MailServerCredentials,
  folderPath: string,
  uids: number[],
  permanent = false
): Promise<{ movedToTrash: boolean; trashFolder?: string }> {
  if (uids.length === 0) return { movedToTrash: false };
  const uidRange = uids.join(',');

  return withImap(creds, async (client) => {
    const trashBox = permanent
      ? undefined
      : (await client.list()).find(
          (b) => detectSpecialUse(b.path, b.name, b.specialUse) === 'trash'
        );

    const lock = await client.getMailboxLock(folderPath);
    try {
      if (!permanent && trashBox && trashBox.path !== folderPath) {
        await client.messageMove(uidRange, trashBox.path, { uid: true });
        return { movedToTrash: true, trashFolder: trashBox.path };
      } else {
        await client.messageDelete(uidRange, { uid: true });
        return { movedToTrash: false };
      }
    } finally {
      lock.release();
    }
  });
}

/**
 * Tømmer hele Papirkurv eller Spam-mappen permanent.
 */
export async function emptyImapFolder(
  creds: MailServerCredentials,
  folderPath: string
): Promise<{ deletedCount: number }> {
  return withImap(creds, async (client) => {
    const list = await client.list();
    const box = list.find((b) => b.path === folderPath);
    if (!box) {
      throw new Error('Mappen blev ikke fundet på IMAP-serveren.');
    }
    const special = detectSpecialUse(box.path, box.name, box.specialUse);
    if (special !== 'trash' && special !== 'junk') {
      throw new Error('Kun Papirkurv og Spam kan tømmes helt.');
    }

    const lock = await client.getMailboxLock(folderPath);
    try {
      const total = client.mailbox ? Number(client.mailbox.exists || 0) : 0;
      if (total === 0) {
        return { deletedCount: 0 };
      }
      await client.messageDelete('1:*', { uid: false });
      return { deletedCount: total };
    } finally {
      lock.release();
    }
  });
}

/**
 * Markerer e-mails som Spam (flytter til Junk/Spam-mappen og sætter $Junk flag så Rspamd på Mailcow/Dovecot lærer SPAM),
 * eller som "Ikke spam" (flytter fra Junk tilbage til INBOX og sætter $NotJunk så Rspamd lærer HAM).
 */
export async function reportSpamStatus(
  creds: MailServerCredentials,
  sourceFolder: string,
  uids: number[],
  isSpam: boolean
): Promise<{ targetFolder: string }> {
  if (uids.length === 0) {
    throw new Error('Ingen beskeder valgt.');
  }
  const uidRange = uids.join(',');

  return withImap(creds, async (client) => {
    const list = await client.list();
    let targetFolder = 'INBOX';

    if (isSpam) {
      let junkBox = list.find(
        (b) => detectSpecialUse(b.path, b.name, b.specialUse) === 'junk'
      );
      if (!junkBox) {
        targetFolder = 'Junk';
        try {
          await client.mailboxCreate(targetFolder);
        } catch {
          // Ignorér hvis den allerede eksisterer
        }
      } else {
        targetFolder = junkBox.path;
      }
    } else {
      const inboxBox = list.find(
        (b) => detectSpecialUse(b.path, b.name, b.specialUse) === 'inbox'
      );
      targetFolder = inboxBox ? inboxBox.path : 'INBOX';
    }

    const lock = await client.getMailboxLock(sourceFolder);
    try {
      try {
        if (isSpam) {
          await client.messageFlagsAdd(uidRange, ['$Junk', 'Junk'], { uid: true });
          await client.messageFlagsRemove(uidRange, ['$NotJunk', 'NotJunk', 'NonJunk'], { uid: true });
        } else {
          await client.messageFlagsAdd(uidRange, ['$NotJunk', 'NotJunk', 'NonJunk'], { uid: true });
          await client.messageFlagsRemove(uidRange, ['$Junk', 'Junk'], { uid: true });
        }
      } catch {
        // Visse IMAP-servere tillader ikke custom keywords; selve MOVE til/fra Junk trigger stadig Dovecot imap_sieve / Rspamd
      }

      if (sourceFolder !== targetFolder) {
        await client.messageMove(uidRange, targetFolder, { uid: true });
      }
    } finally {
      lock.release();
    }

    return { targetFolder };
  });
}

/**
 * Opretter, omdøber eller sletter en brugerdefineret IMAP-mappe.
 */
export async function createImapFolder(creds: MailServerCredentials, folderPath: string): Promise<void> {
  await withImap(creds, async (client) => {
    await client.mailboxCreate(folderPath);
  });
}

export async function renameImapFolder(
  creds: MailServerCredentials,
  oldPath: string,
  newPath: string
): Promise<void> {
  await withImap(creds, async (client) => {
    await client.mailboxRename(oldPath, newPath);
  });
}

export async function deleteImapFolder(creds: MailServerCredentials, folderPath: string): Promise<void> {
  await withImap(creds, async (client) => {
    await client.mailboxDelete(folderPath);
  });
}

function buildMailOptions(payload: SendMailPayload): SendMailOptions {
  const fromFormatted = payload.fromName?.trim()
    ? `"${payload.fromName.trim().replace(/"/g, '\\"')}" <${payload.fromEmail.trim()}>`
    : payload.fromEmail.trim();

  const regularAttachments: NonNullable<SendMailOptions['attachments']> = (
    payload.attachments || []
  ).map((a) => ({
    filename: a.filename,
    contentType: a.contentType || 'application/octet-stream',
    content: Buffer.from(a.contentBase64, 'base64')
  }));

  let processedHtml = payload.htmlBody;
  const inlineAttachments: NonNullable<SendMailOptions['attachments']> = [];
  if (processedHtml) {
    let inlineIdx = 0;
    processedHtml = processedHtml.replace(
      /(<img\b[^>]*?\bsrc=)(["'])(data:(image\/(?:png|jpeg|jpg|gif|webp|bmp));base64,([A-Za-z0-9+/=\s]+))\2/gi,
      (
        full,
        prefix: string,
        quote: string,
        _dataUri: string,
        mimeRaw: string,
        b64Raw: string
      ) => {
        const mime = mimeRaw.toLowerCase();
        const cleanB64 = b64Raw.replace(/\s+/g, '');
        if (!cleanB64) return full;
        inlineIdx += 1;
        const ext = mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1] || 'png';
        const cid = `inline-${inlineIdx}-${crypto.randomUUID().slice(0, 8)}@brogaard.local`;
        inlineAttachments.push({
          filename: `inline-image-${inlineIdx}.${ext}`,
          contentType: mime,
          content: Buffer.from(cleanB64, 'base64'),
          cid,
          contentDisposition: 'inline' as const
        });
        return `${prefix}${quote}cid:${cid}${quote}`;
      }
    );
  }

  return {
    from: fromFormatted,
    to: payload.to.length > 0 ? payload.to.join(', ') : undefined,
    cc: payload.cc && payload.cc.length > 0 ? payload.cc.join(', ') : undefined,
    bcc: payload.bcc && payload.bcc.length > 0 ? payload.bcc.join(', ') : undefined,
    subject: payload.subject || '(Intet emne)',
    text: payload.textBody || '',
    html: processedHtml || undefined,
    inReplyTo: payload.inReplyTo || undefined,
    references: payload.references && payload.references.length > 0 ? payload.references : undefined,
    attachments: [...inlineAttachments, ...regularAttachments]
  };
}

function formatBccAddressForHeader(raw: string): string {
  const cleaned = raw.replace(/[\r\n]+/g, ' ').trim();
  if (!cleaned) return '';
  if (!/[^\x20-\x7e]/.test(cleaned)) {
    return cleaned;
  }
  const match = cleaned.match(/^(.+?)\s*<([^<>]+)>$/);
  if (match) {
    const rawName = match[1].replace(/^"(.*)"$/, '$1').trim();
    const addr = match[2].trim();
    const encodedName = rawName
      ? `=?UTF-8?B?${Buffer.from(rawName, 'utf8').toString('base64')}?=`
      : '';
    return encodedName ? `${encodedName} <${addr}>` : `<${addr}>`;
  }
  return cleaned;
}

/**
 * Nodemailer strips Bcc from compiled MIME buffers (even with streamTransport).
 * Re-injects the Bcc header into the IMAP Sent/Drafts copy so recipients stay visible to the sender.
 */
function appendBccHeaderForImapCopy(rawBuffer: Buffer, bccList?: string[]): Buffer {
  const cleaned = (bccList || [])
    .map((item) => formatBccAddressForHeader(String(item || '')))
    .filter(Boolean);
  if (cleaned.length === 0) {
    return rawBuffer;
  }

  let eol = '\r\n';
  let sepIdx = rawBuffer.indexOf('\r\n\r\n');
  if (sepIdx === -1) {
    eol = '\n';
    sepIdx = rawBuffer.indexOf('\n\n');
  }
  if (sepIdx === -1) {
    return rawBuffer;
  }

  const headerText = rawBuffer.subarray(0, sepIdx).toString('utf8');
  if (/^bcc:/im.test(headerText)) {
    return rawBuffer;
  }

  const insertPos = sepIdx + eol.length;
  const bccLine = Buffer.from(`Bcc: ${cleaned.join(', ')}${eol}`, 'utf8');
  return Buffer.concat([rawBuffer.subarray(0, insertPos), bccLine, rawBuffer.subarray(insertPos)]);
}

/**
 * Kompilerer en komplet RFC 5322 rå MIME-besked via Nodemailers indbyggede buffer-streamTransport
 * (undgår direkte dybe imports i nodemailer/lib/*, så det virker på tværs af alle Nodemailer-versioner).
 */
async function buildRawMimeBuffer(options: SendMailOptions): Promise<Buffer> {
  const rawTransporter = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    newline: 'windows'
  });
  const compiled = await rawTransporter.sendMail(options);
  return Buffer.isBuffer(compiled.message)
    ? compiled.message
    : Buffer.from(String(compiled.message || ''), 'utf8');
}

/**
 * Sender en e-mail via SMTP med det valgte afsender-alias og gemmer en kopi i IMAP "Sendt"-mappen.
 */
export async function sendEmailViaSmtp(
  creds: MailServerCredentials,
  payload: SendMailPayload,
  replyMeta?: { folder: string; uid: number },
  replaceDraft?: { folder: string; uid: number }
): Promise<{ messageId: string }> {
  const allowInsecure = process.env.ALLOW_INSECURE_TLS === 'true';

  const transporter = nodemailer.createTransport({
    host: creds.smtpHost,
    port: creds.smtpPort,
    secure: creds.smtpSecure,
    auth: {
      user: creds.username,
      pass: creds.password
    },
    tls: {
      rejectUnauthorized: !allowInsecure
    }
  });

  const mailOptions = buildMailOptions(payload);
  const isBccOnly = payload.to.length === 0 && (!payload.cc || payload.cc.length === 0);
  const smtpMailOptions: SendMailOptions = isBccOnly
    ? { ...mailOptions, headers: { To: 'undisclosed-recipients:;' } }
    : mailOptions;
  const info = await transporter.sendMail(smtpMailOptions);

  // Gem en kopi i IMAP "Sendt"-mappen, sæt evt. \Answered flag og fjern evt. afsendt kladde fra "Kladder"
  if (payload.saveToSent !== false || (replaceDraft?.folder && replaceDraft?.uid)) {
    try {
      const rawBuffer =
        payload.saveToSent !== false
          ? appendBccHeaderForImapCopy(
              await buildRawMimeBuffer({
                ...mailOptions,
                messageId: info.messageId,
                date: new Date()
              }),
              payload.bcc
            )
          : null;

      await withImap(creds, async (client) => {
        if (rawBuffer) {
          const list = await client.list();
          const sentBox = list.find(
            (b) => detectSpecialUse(b.path, b.name, b.specialUse) === 'sent'
          );
          if (sentBox) {
            await client.append(sentBox.path, rawBuffer, ['\\Seen']);
          }
        }
        if (replyMeta?.folder && replyMeta?.uid) {
          const lock = await client.getMailboxLock(replyMeta.folder);
          try {
            await client.messageFlagsAdd(String(replyMeta.uid), ['\\Answered'], { uid: true });
          } finally {
            lock.release();
          }
        }
        if (replaceDraft?.folder && replaceDraft?.uid) {
          try {
            const draftLock = await client.getMailboxLock(replaceDraft.folder);
            try {
              await client.messageDelete(String(replaceDraft.uid), { uid: true });
            } finally {
              draftLock.release();
            }
          } catch {
            // Ignorér hvis kladden allerede var slettet
          }
        }
      });
    } catch (err) {
      // Mails på visse servere (f.eks. Gmail/Exchange) gemmer selv i Sendt automatisk, så vi fejler ikke hvis APPEND afvises
      console.warn('Kunne ikke opdatere IMAP efter afsendelse:', (err as any)?.message || err);
    }
  }

  return { messageId: info.messageId || '' };
}

/**
 * Gemmer en kladde i IMAP "Kladder"-mappen (Drafts) og erstatter evt. den tidligere kladde-version.
 */
export async function saveDraftToImap(
  creds: MailServerCredentials,
  payload: SendMailPayload,
  replaceDraft?: { folder: string; uid: number }
): Promise<{ folder: string; uid?: number }> {
  const domainPart =
    (payload.fromEmail.split('@')[1] || 'local').replace(/[^a-z0-9.-]/gi, '') || 'local';
  const draftMessageId = `<draft-${crypto.randomUUID()}@${domainPart}>`;
  const mailOptions = buildMailOptions(payload);
  const rawBuffer = appendBccHeaderForImapCopy(
    await buildRawMimeBuffer({
      ...mailOptions,
      messageId: draftMessageId,
      date: new Date()
    }),
    payload.bcc
  );

  return withImap(creds, async (client) => {
    const list = await client.list();
    let draftsBox = list.find(
      (b) => detectSpecialUse(b.path, b.name, b.specialUse) === 'drafts'
    );
    const targetPath = draftsBox ? draftsBox.path : 'Drafts';
    if (!draftsBox) {
      try {
        await client.mailboxCreate(targetPath);
      } catch {
        // Ignorér hvis den allerede eksisterer
      }
    }
    const appendRes = await client.append(targetPath, rawBuffer, ['\\Seen', '\\Draft']);
    let savedUid: number | undefined =
      typeof appendRes === 'object' &&
      appendRes &&
      'uid' in appendRes &&
      Number((appendRes as any).uid) > 0
        ? Number((appendRes as any).uid)
        : undefined;

    if (!savedUid) {
      try {
        const searchLock = await client.getMailboxLock(targetPath, { readOnly: true });
        try {
          const found = await client.search(
            { header: { 'message-id': draftMessageId } },
            { uid: true }
          );
          if (Array.isArray(found) && found.length > 0) {
            const maxUid = Math.max(...found.map(Number).filter((n) => Number.isFinite(n) && n > 0));
            if (maxUid > 0) {
              savedUid = maxUid;
            }
          }
        } finally {
          searchLock.release();
        }
      } catch {
        // Ignorér søgefejl — kladden er allerede gemt
      }
    }

    if (
      replaceDraft?.folder &&
      replaceDraft?.uid &&
      !(replaceDraft.folder === targetPath && savedUid && replaceDraft.uid === savedUid)
    ) {
      try {
        const lock = await client.getMailboxLock(replaceDraft.folder);
        try {
          await client.messageDelete(String(replaceDraft.uid), { uid: true });
        } finally {
          lock.release();
        }
      } catch {
        // Ignorér hvis den gamle kladde allerede er slettet
      }
    }

    return { folder: targetPath, uid: savedUid };
  });
}

/**
 * Henter mailbox lagerplads (IMAP QUOTA RFC 9208 / RFC 2087) for brugeren.
 */
export async function fetchMailQuota(creds: MailServerCredentials): Promise<MailQuotaDTO> {
  return withImap(creds, async (client) => {
    try {
      const quota = await client.getQuota('INBOX');
      if (quota && typeof quota === 'object') {
        const storage = (quota as any).storage;
        const message = (quota as any).message;
        if (storage && (storage.usage !== undefined || storage.limit !== undefined)) {
          const usedBytes = Math.max(0, Number(storage.usage || 0));
          const rawLimit = storage.limit !== undefined ? Number(storage.limit) : null;
          const limitBytes = rawLimit && Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : null;
          const percent = limitBytes
            ? Math.min(100, Math.round((usedBytes / limitBytes) * 1000) / 10)
            : null;
          const messagesUsed =
            message?.usage !== undefined && Number.isFinite(Number(message.usage))
              ? Number(message.usage)
              : null;
          const messagesLimit =
            message?.limit !== undefined && Number.isFinite(Number(message.limit)) && Number(message.limit) > 0
              ? Number(message.limit)
              : null;

          return {
            supported: true,
            source: 'imap',
            usedBytes,
            limitBytes,
            percent,
            messagesUsed,
            messagesLimit
          };
        }
      }
    } catch {
      // Server understøtter muligvis ikke QUOTA-udvidelsen
    }

    return {
      supported: false,
      source: 'none',
      usedBytes: 0,
      limitBytes: null,
      percent: null
    };
  });
}

/**
 * Sender en iTIP kalenderinvitation / aflysning (.ics) via SMTP og gemmer en kopi i Sendt-mappen.
 */
export async function sendCalendarInviteViaSmtp(
  creds: MailServerCredentials,
  params: {
    fromEmail: string;
    fromName?: string;
    to: Array<{ email: string; name?: string }>;
    subject: string;
    textBody: string;
    htmlBody: string;
    icsContent: string;
    method: 'REQUEST' | 'CANCEL' | 'REPLY';
    saveToSent?: boolean;
  }
): Promise<{ messageId: string; recipientCount: number }> {
  if (!params.to || params.to.length === 0) {
    return { messageId: '', recipientCount: 0 };
  }

  const allowInsecure = process.env.ALLOW_INSECURE_TLS === 'true';
  const transporter = nodemailer.createTransport({
    host: creds.smtpHost,
    port: creds.smtpPort,
    secure: creds.smtpSecure,
    auth: {
      user: creds.username,
      pass: creds.password
    },
    tls: {
      rejectUnauthorized: !allowInsecure
    }
  });

  const cleanFromName = params.fromName ? params.fromName.replace(/[\r\n"]/g, '').trim() : '';
  const fromFormatted = cleanFromName ? `"${cleanFromName}" <${params.fromEmail}>` : params.fromEmail;
  const formattedRecipients = params.to.map((r) => {
    const cleanName = r.name ? r.name.replace(/[\r\n"]/g, '').trim() : '';
    return cleanName ? `"${cleanName}" <${r.email}>` : r.email;
  });

  const mailOptions: SendMailOptions = {
    from: fromFormatted,
    to: formattedRecipients.join(', '),
    subject: params.subject,
    text: params.textBody,
    html: params.htmlBody,
    icalEvent: {
      filename: 'invite.ics',
      method: params.method,
      content: params.icsContent
    }
  };

  const info = await transporter.sendMail(mailOptions);

  if (params.saveToSent !== false) {
    try {
      const rawBuffer = await buildRawMimeBuffer({
        ...mailOptions,
        messageId: info.messageId,
        date: new Date()
      });
      await withImap(creds, async (client) => {
        const list = await client.list();
        const sentBox = list.find(
          (b) => detectSpecialUse(b.path, b.name, b.specialUse) === 'sent'
        );
        if (sentBox) {
          await client.append(sentBox.path, rawBuffer, ['\\Seen']);
        }
      });
    } catch (err) {
      console.warn('Kunne ikke gemme kalenderinvitation i Sendt:', (err as any)?.message || err);
    }
  }

  return {
    messageId: info.messageId || '',
    recipientCount: params.to.length
  };
}

export interface OldMailPreviewItemDTO {
  uid: number;
  subject: string;
  from: string;
  date: string;
  size: number;
  seen: boolean;
  flagged: boolean;
}

export interface OldMailScanResultDTO {
  folderPath: string;
  specialUse: MailFolderDTO['specialUse'];
  action: 'move_to_trash' | 'permanent_delete';
  totalCount: number;
  totalBytes: number;
  uids: number[];
  preview: OldMailPreviewItemDTO[];
  truncated: boolean;
}

const MAX_OLD_MAIL_SCAN_UIDS = 2000;
const OLD_MAIL_CHUNK_SIZE = 250;

function formatSenderSummary(fromList: MailAddressDTO[]): string {
  if (!Array.isArray(fromList) || fromList.length === 0) return '(Ukendt afsender)';
  const first = fromList[0];
  return (first.name || first.address || '(Ukendt afsender)').trim();
}

/**
 * Finder gamle e-mails i én konkret IMAP-mappe før en given dato.
 * Stjernemarkerede (\Flagged) mails ekskluderes ALTID.
 * På almindelige mapper ekskluderes ulæste (\Seen = false) mails ALTID.
 */
export async function findOldFolderMessages(
  creds: MailServerCredentials,
  params: {
    folderPath: string;
    beforeDateIso: string;
    previewLimit?: number;
  }
): Promise<OldMailScanResultDTO> {
  const cutoffDate = new Date(params.beforeDateIso);
  if (Number.isNaN(cutoffDate.getTime())) {
    throw new Error('Ugyldig skæringsdato.');
  }
  const previewLimit = Math.min(200, Math.max(10, Math.round(params.previewLimit ?? 80)));

  return withImap(creds, async (client) => {
    const list = await client.list();
    const box = list.find((b) => b.path === params.folderPath);
    if (!box) {
      throw new Error('Mappen blev ikke fundet på mailserveren.');
    }
    const specialUse = detectSpecialUse(box.path, box.name, box.specialUse);
    const isTrashOrJunk = specialUse === 'trash' || specialUse === 'junk';
    const action: OldMailScanResultDTO['action'] = isTrashOrJunk
      ? 'permanent_delete'
      : 'move_to_trash';

    const lock = await client.getMailboxLock(params.folderPath);
    try {
      const searchRes = await client.search(
        {
          before: cutoffDate,
          flagged: false,
          ...(isTrashOrJunk ? {} : { seen: true })
        },
        { uid: true }
      );
      const rawUids = Array.isArray(searchRes) ? [...searchRes].sort((a, b) => a - b) : [];
      if (rawUids.length === 0) {
        return {
          folderPath: params.folderPath,
          specialUse,
          action,
          totalCount: 0,
          totalBytes: 0,
          uids: [],
          preview: [],
          truncated: false
        };
      }

      const truncated = rawUids.length > MAX_OLD_MAIL_SCAN_UIDS;
      const candidateUids = truncated ? rawUids.slice(0, MAX_OLD_MAIL_SCAN_UIDS) : rawUids;

      const verifiedUids: number[] = [];
      const previewItems: OldMailPreviewItemDTO[] = [];
      let totalBytes = 0;

      for (let i = 0; i < candidateUids.length; i += OLD_MAIL_CHUNK_SIZE) {
        const chunk = candidateUids.slice(i, i + OLD_MAIL_CHUNK_SIZE);
        for await (const msg of client.fetch(
          chunk,
          {
            uid: true,
            size: true,
            flags: true,
            envelope: true,
            internalDate: true
          },
          { uid: true }
        )) {
          const flags = msg.flags || new Set<string>();
          const flagged = flags.has('\\Flagged');
          const seen = flags.has('\\Seen');
          // Sikkerhedstjek i JS ud over IMAP SEARCH
          if (flagged) continue;
          if (!isTrashOrJunk && !seen) continue;

          const size = Number(msg.size || 0);
          totalBytes += size;
          verifiedUids.push(msg.uid);

          const env = msg.envelope || {};
          const isoDate = parseMessageDate(env.date, msg.internalDate).toISOString();
          previewItems.push({
            uid: msg.uid,
            subject: (env.subject || '(Intet emne)').trim(),
            from: formatSenderSummary(mapEnvelopeAddress(env.from)),
            date: isoDate,
            size,
            seen,
            flagged
          });
        }
      }

      previewItems.sort((a, b) => {
        const diff = new Date(b.date).getTime() - new Date(a.date).getTime();
        return diff !== 0 ? diff : b.uid - a.uid;
      });

      return {
        folderPath: params.folderPath,
        specialUse,
        action,
        totalCount: verifiedUids.length,
        totalBytes,
        uids: verifiedUids,
        preview: previewItems.slice(0, previewLimit),
        truncated
      };
    } finally {
      lock.release();
    }
  });
}

/**
 * Rydder op i gamle e-mails i én konkret IMAP-mappe.
 * Almindelige mapper flyttes ALTID til Papirkurv (aldrig permanent sletning).
 * Kun Papirkurv og Spam slettes permanent.
 * Stjernemarkerede (\Flagged) — og ulæste på almindelige mapper — springes ALTID over.
 */
export async function cleanupOldFolderMessages(
  creds: MailServerCredentials,
  params: {
    folderPath: string;
    uids?: number[];
    beforeDateIso?: string;
  }
): Promise<{ affectedCount: number; movedToTrash: boolean; trashFolder?: string }> {
  return withImap(creds, async (client) => {
    const list = await client.list();
    const box = list.find((b) => b.path === params.folderPath);
    if (!box) {
      throw new Error('Mappen blev ikke fundet på mailserveren.');
    }
    const specialUse = detectSpecialUse(box.path, box.name, box.specialUse);
    const isTrashOrJunk = specialUse === 'trash' || specialUse === 'junk';
    const trashBox = list.find(
      (b) => detectSpecialUse(b.path, b.name, b.specialUse) === 'trash'
    );

    if (!isTrashOrJunk && (!trashBox || trashBox.path === params.folderPath)) {
      throw new Error('Papirkurv-mappen blev ikke fundet på mailserveren.');
    }

    const lock = await client.getMailboxLock(params.folderPath);
    try {
      let candidateUids: number[] = [];
      if (Array.isArray(params.uids) && params.uids.length > 0) {
        candidateUids = Array.from(
          new Set(
            params.uids
              .map((u) => Number(u))
              .filter((u) => Number.isInteger(u) && u > 0)
          )
        ).slice(0, MAX_OLD_MAIL_SCAN_UIDS);
      } else if (params.beforeDateIso) {
        const cutoffDate = new Date(params.beforeDateIso);
        if (Number.isNaN(cutoffDate.getTime())) {
          throw new Error('Ugyldig skæringsdato.');
        }
        const searchRes = await client.search(
          {
            before: cutoffDate,
            flagged: false,
            ...(isTrashOrJunk ? {} : { seen: true })
          },
          { uid: true }
        );
        candidateUids = Array.isArray(searchRes)
          ? searchRes.slice(0, MAX_OLD_MAIL_SCAN_UIDS)
          : [];
      }

      if (candidateUids.length === 0) {
        return {
          affectedCount: 0,
          movedToTrash: !isTrashOrJunk,
          trashFolder: !isTrashOrJunk ? trashBox?.path : undefined
        };
      }

      // Gen-verificér flags lige før flytning/sletning så stjerner/ulæste aldrig slettes
      const safeUids: number[] = [];
      for (let i = 0; i < candidateUids.length; i += OLD_MAIL_CHUNK_SIZE) {
        const chunk = candidateUids.slice(i, i + OLD_MAIL_CHUNK_SIZE);
        for await (const msg of client.fetch(
          chunk,
          { uid: true, flags: true },
          { uid: true }
        )) {
          const flags = msg.flags || new Set<string>();
          if (flags.has('\\Flagged')) continue;
          if (!isTrashOrJunk && !flags.has('\\Seen')) continue;
          safeUids.push(msg.uid);
        }
      }

      if (safeUids.length === 0) {
        return {
          affectedCount: 0,
          movedToTrash: !isTrashOrJunk,
          trashFolder: !isTrashOrJunk ? trashBox?.path : undefined
        };
      }

      for (let i = 0; i < safeUids.length; i += OLD_MAIL_CHUNK_SIZE) {
        const chunk = safeUids.slice(i, i + OLD_MAIL_CHUNK_SIZE);
        const uidRange = chunk.join(',');
        if (!isTrashOrJunk && trashBox) {
          await client.messageMove(uidRange, trashBox.path, { uid: true });
        } else {
          await client.messageDelete(uidRange, { uid: true });
        }
      }

      return {
        affectedCount: safeUids.length,
        movedToTrash: !isTrashOrJunk,
        trashFolder: !isTrashOrJunk ? trashBox?.path : undefined
      };
    } finally {
      lock.release();
    }
  });
}
