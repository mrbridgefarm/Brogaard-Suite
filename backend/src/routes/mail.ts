import { Router, type Request, type Response } from 'express';
import {
  type SendMailPayload,
  fetchMailFolders,
  fetchFolderMessages,
  searchAllFoldersMessages,
  fetchMessageDetail,
  downloadMessageAttachment,
  downloadRawMessageEml,
  updateMessageFlags,
  markAllFolderMessagesAsSeen,
  transferMessages,
  deleteMessages,
  emptyImapFolder,
  reportSpamStatus,
  createImapFolder,
  renameImapFolder,
  deleteImapFolder,
  fetchMailQuota,
  sendEmailViaSmtp,
  sendCalendarInviteViaSmtp,
  saveDraftToImap
} from '../services/mailClient.js';
import { buildItipReplyIcs } from '../services/icalMapper.js';
import {
  listScheduledMails,
  scheduleMail,
  cancelScheduledMail,
  sendScheduledMailNow
} from '../services/scheduledMailService.js';
import {
  getAliasesForUser,
  upsertAliasForUser,
  deleteAliasForUser
} from '../services/aliasStore.js';
import { resolveAliasesWithMailcow } from '../services/mailcowAliases.js';
import {
  hasMailcowApiKey,
  fetchMailcowMailboxQuota,
  resolveTempAliasAccessForUser,
  listMailcowTempAliases,
  createMailcowTempAlias,
  extendMailcowTempAlias,
  deleteMailcowTempAlias
} from '../services/mailcowAdmin.js';
import {
  type SieveRuleDTO,
  type SieveVacationDTO,
  fetchSieveOverview,
  fetchSpecificSieveScript,
  saveSieveRulesOrScript
} from '../services/sieveClient.js';
import {
  createRateLimiter,
  getSessionFromCookie,
  requireMailCredentials,
  requireDavCredentials
} from '../services/sessionAuth.js';

export const mailRouter = Router();

const sendMailLimiter = createRateLimiter(
  45,
  60 * 1000,
  'For mange afsendelser på kort tid. Vent venligst et øjeblik.'
);

/**
 * GET /api/mail/folders
 */
mailRouter.get('/folders', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folders = await fetchMailFolders(creds);
    res.json({ ok: true, folders });
  } catch (err: any) {
    res.status(401).json({ ok: false, error: err?.message || 'Kunne ikke hente mapper.' });
  }
});

/**
 * POST /api/mail/folders
 */
mailRouter.post('/folders', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folderPath = String(req.body?.path || '').trim();
    if (!folderPath) {
      res.status(400).json({ ok: false, error: 'Mappenavn mangler.' });
      return;
    }
    await createImapFolder(creds, folderPath);
    const folders = await fetchMailFolders(creds);
    res.json({ ok: true, folders });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke oprette mappen.' });
  }
});

/**
 * PUT /api/mail/folders
 */
mailRouter.put('/folders', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const oldPath = String(req.body?.oldPath || '').trim();
    const newPath = String(req.body?.newPath || '').trim();
    if (!oldPath || !newPath) {
      res.status(400).json({ ok: false, error: 'Nuværende og nyt mappenavn skal angives.' });
      return;
    }
    await renameImapFolder(creds, oldPath, newPath);
    const folders = await fetchMailFolders(creds);
    res.json({ ok: true, folders });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke omdøbe mappen.' });
  }
});

/**
 * DELETE /api/mail/folders
 */
mailRouter.delete('/folders', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folderPath = String(req.body?.path || req.query?.path || '').trim();
    if (!folderPath) {
      res.status(400).json({ ok: false, error: 'Mappesti mangler.' });
      return;
    }
    await deleteImapFolder(creds, folderPath);
    const folders = await fetchMailFolders(creds);
    res.json({ ok: true, folders });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke slette mappen.' });
  }
});

/**
 * POST /api/mail/messages
 */
mailRouter.post('/messages', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folder = String(req.body?.folder || 'INBOX').trim();
    const limit = Number(req.body?.limit || 100);
    const page = Number(req.body?.page || 1);
    const offset = req.body?.offset !== undefined ? Number(req.body.offset) : undefined;
    const searchQuery = String(req.body?.searchQuery || '').trim();
    const searchAllFolders = req.body?.searchAllFolders !== false;
    const onlyWithAttachments = req.body?.onlyWithAttachments === true;
    const minSizeBytes = Number(req.body?.minSizeBytes || 0) || 0;
    const maxSizeBytes = Number(req.body?.maxSizeBytes || 0) || 0;

    if ((searchQuery || onlyWithAttachments || minSizeBytes > 0 || maxSizeBytes > 0) && searchAllFolders) {
      const globalData = await searchAllFoldersMessages(creds, searchQuery, {
        onlyWithAttachments,
        minSizeBytes,
        maxSizeBytes
      });
      res.json({
        ok: true,
        folder: 'ALL',
        messages: globalData.messages,
        total: globalData.total,
        unread: globalData.messages.filter((m) => !m.seen).length,
        syncedAt: new Date().toISOString()
      });
      return;
    }

    const data = await fetchFolderMessages(creds, folder, { limit, page, offset, searchQuery });
    res.json({
      ok: true,
      folder,
      messages: data.messages,
      total: data.total,
      unread: data.unread,
      syncedAt: new Date().toISOString()
    });
  } catch (err: any) {
    console.error('Fejl ved hentning af beskeder:', err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke hente e-mails fra mappen.' });
  }
});

/**
 * POST /api/mail/message
 */
mailRouter.post('/message', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folder = String(req.body?.folder || 'INBOX').trim();
    const uid = Number(req.body?.uid);
    const markSeen = req.body?.markSeen !== false;

    if (!uid || isNaN(uid)) {
      res.status(400).json({ ok: false, error: 'Ugyldigt besked-UID.' });
      return;
    }

    const message = await fetchMessageDetail(creds, folder, uid, markSeen);
    res.json({ ok: true, message });
  } catch (err: any) {
    console.error('Fejl ved hentning af beskeddetaljer:', err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke åbne e-mailen.' });
  }
});

/**
 * GET /api/mail/attachment
 */
mailRouter.get('/attachment', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folder = String(req.query?.folder || 'INBOX').trim();
    const uid = Number(req.query?.uid);
    const attachmentId = String(req.query?.id ?? '0');

    if (!uid || isNaN(uid)) {
      res.status(400).json({ ok: false, error: 'Ugyldigt besked-UID.' });
      return;
    }

    const file = await downloadMessageAttachment(creds, folder, uid, attachmentId);
    const safeFilename = encodeURIComponent(file.filename);
    const wantsInline = req.query?.inline === '1' || req.query?.inline === 'true';
    const rawMime = (file.contentType || 'application/octet-stream').toLowerCase().split(';')[0].trim();
    const lowerName = (file.filename || '').toLowerCase();

    let resolvedInlineType: string | null = null;
    if (wantsInline) {
      const hasPdfHeader =
        file.content.length >= 5 && file.content.subarray(0, 5).toString('ascii') === '%PDF-';
      if (rawMime === 'application/pdf' || (lowerName.endsWith('.pdf') && hasPdfHeader)) {
        resolvedInlineType = 'application/pdf';
      } else if (
        ['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp'].includes(
          rawMime
        )
      ) {
        resolvedInlineType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      } else if (
        ['text/plain', 'text/csv', 'application/json'].includes(rawMime) ||
        (rawMime === 'application/octet-stream' && /\.(txt|csv|log|json)$/i.test(lowerName))
      ) {
        resolvedInlineType = 'text/plain; charset=utf-8';
      }
    }

    if (wantsInline && resolvedInlineType) {
      res.setHeader('Content-Type', resolvedInlineType);
      res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${safeFilename}`);
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
      res.setHeader('Cache-Control', 'private, max-age=300');
    } else {
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${safeFilename}`);
      res.setHeader('Cache-Control', 'private, max-age=60');
    }
    res.setHeader('Content-Length', String(file.content.length));
    res.send(file.content);
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke hente vedhæftningen.' });
  }
});

/**
 * GET /api/mail/raw-eml
 * Downloader den komplette rå e-mail som en standard .eml-fil (message/rfc822).
 */
mailRouter.get('/raw-eml', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folder = String(req.query?.folder || 'INBOX').trim();
    const uid = Number(req.query?.uid);

    if (!uid || isNaN(uid)) {
      res.status(400).json({ ok: false, error: 'Ugyldigt besked-UID.' });
      return;
    }

    const file = await downloadRawMessageEml(creds, folder, uid);
    const safeFilename = encodeURIComponent(file.filename);
    res.setHeader('Content-Type', 'message/rfc822; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${safeFilename}`);
    res.setHeader('Content-Length', String(file.content.length));
    res.send(file.content);
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke hente rå .eml-fil.' });
  }
});

/**
 * POST /api/mail/rsvp-reply
 * Sender et RFC 5546 iTIP REPLY-svar (Accepteret / Måske / Afslået) på en kalenderinvitation via SMTP.
 */
mailRouter.post('/rsvp-reply', sendMailLimiter, async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const rawIcs = typeof req.body?.rawIcs === 'string' ? req.body.rawIcs : '';
    const partstat = String(req.body?.partstat || '').toUpperCase().trim();
    const fromEmail = String(req.body?.fromEmail || creds.username).trim();
    const fromName = typeof req.body?.fromName === 'string' ? req.body.fromName.trim() : undefined;

    if (!rawIcs || !rawIcs.includes('BEGIN:VEVENT')) {
      res.status(400).json({ ok: false, error: 'Ugyldig kalenderinvitation (.ics).' });
      return;
    }
    if (partstat !== 'ACCEPTED' && partstat !== 'TENTATIVE' && partstat !== 'DECLINED') {
      res.status(400).json({ ok: false, error: 'Ugyldig RSVP-status.' });
      return;
    }

    const reply = buildItipReplyIcs(
      rawIcs,
      fromEmail,
      partstat as 'ACCEPTED' | 'TENTATIVE' | 'DECLINED',
      fromName
    );

    const statusDa =
      partstat === 'ACCEPTED' ? 'Accepteret' : partstat === 'TENTATIVE' ? 'Måske' : 'Afslået';
    const subject = `${statusDa}: ${reply.summary}`;
    const textBody = `${fromName || fromEmail} har svaret "${statusDa}" på invitationen "${reply.summary}".`;
    const htmlBody = `<p>${textBody}</p>`;

    await sendCalendarInviteViaSmtp(creds, {
      fromEmail,
      fromName,
      to: [{ email: reply.organizerEmail }],
      subject,
      textBody,
      htmlBody,
      icsContent: reply.icsContent,
      method: 'REPLY',
      saveToSent: true
    });

    res.json({
      ok: true,
      organizerEmail: reply.organizerEmail,
      partstat
    });
  } catch (err: any) {
    res.status(500).json({
      ok: false,
      error: err?.message || 'Kunne ikke sende kalendersvar (RSVP).'
    });
  }
});

/**
 * POST /api/mail/flags
 */
mailRouter.post('/flags', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folder = String(req.body?.folder || 'INBOX').trim();
    const uids = Array.isArray(req.body?.uids) ? req.body.uids.map(Number).filter(Boolean) : [];
    const seen = req.body?.seen !== undefined ? Boolean(req.body.seen) : undefined;
    const flagged = req.body?.flagged !== undefined ? Boolean(req.body.flagged) : undefined;

    await updateMessageFlags(creds, folder, uids, { seen, flagged });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke opdatere beskedstatus.' });
  }
});

/**
 * POST /api/mail/folder-mark-all-read
 */
mailRouter.post('/folder-mark-all-read', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folder = String(req.body?.folder || 'INBOX').trim();
    const result = await markAllFolderMessagesAsSeen(creds, folder);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke markere mappen som læst.' });
  }
});

/**
 * POST /api/mail/folder-empty
 */
mailRouter.post('/folder-empty', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folder = String(req.body?.folder || '').trim();
    if (!folder) {
      res.status(400).json({ ok: false, error: 'Mappesti mangler.' });
      return;
    }
    const result = await emptyImapFolder(creds, folder);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke tømme mappen.' });
  }
});

/**
 * POST /api/mail/transfer
 */
mailRouter.post('/transfer', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const sourceFolder = String(req.body?.sourceFolder || '').trim();
    const targetFolder = String(req.body?.targetFolder || '').trim();
    const uids = Array.isArray(req.body?.uids) ? req.body.uids.map(Number).filter(Boolean) : [];
    const mode = req.body?.mode === 'COPY' ? 'COPY' : 'MOVE';

    if (!sourceFolder || !targetFolder || uids.length === 0) {
      res.status(400).json({ ok: false, error: 'Kilde-mappe, mål-mappe og beskeder skal angives.' });
      return;
    }

    await transferMessages(creds, sourceFolder, targetFolder, uids, mode);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke flytte/kopiere e-mails.' });
  }
});

/**
 * DELETE /api/mail/messages
 */
mailRouter.delete('/messages', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folder = String(req.body?.folder || 'INBOX').trim();
    const uids = Array.isArray(req.body?.uids) ? req.body.uids.map(Number).filter(Boolean) : [];
    const permanent = Boolean(req.body?.permanent);

    const result = await deleteMessages(creds, folder, uids, permanent);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke slette e-mails.' });
  }
});

/**
 * POST /api/mail/spam
 */
mailRouter.post('/spam', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folder = String(req.body?.folder || 'INBOX').trim();
    const uids = Array.isArray(req.body?.uids) ? req.body.uids.map(Number).filter(Boolean) : [];
    const isSpam = req.body?.isSpam !== false;

    const result = await reportSpamStatus(creds, folder, uids, isSpam);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke opdatere spam-status.' });
  }
});

/**
 * POST /api/mail/send
 */
mailRouter.post('/send', sendMailLimiter, async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const to = Array.isArray(req.body?.to)
      ? req.body.to.map((s: any) => String(s).trim()).filter(Boolean)
      : [];
    const cc = Array.isArray(req.body?.cc)
      ? req.body.cc.map((s: any) => String(s).trim()).filter(Boolean)
      : [];
    const bcc = Array.isArray(req.body?.bcc)
      ? req.body.bcc.map((s: any) => String(s).trim()).filter(Boolean)
      : [];

    if (to.length === 0 && cc.length === 0 && bcc.length === 0) {
      res.status(400).json({ ok: false, error: 'Angiv mindst én modtager (Til, CC eller BCC).' });
      return;
    }

    const fromEmail = String(req.body?.fromEmail || creds.username).trim();
    const fromName = String(req.body?.fromName || '').trim();
    const saveAlias = req.body?.saveAlias !== false;

    const payload: SendMailPayload = {
      fromEmail,
      fromName,
      to,
      cc,
      bcc,
      subject: String(req.body?.subject || '').trim(),
      textBody: String(req.body?.textBody || ''),
      htmlBody: req.body?.htmlBody ? String(req.body.htmlBody) : undefined,
      inReplyTo: req.body?.inReplyTo ? String(req.body.inReplyTo) : undefined,
      references: Array.isArray(req.body?.references) ? req.body.references.map(String) : undefined,
      attachments: Array.isArray(req.body?.attachments) ? req.body.attachments : [],
      saveToSent: req.body?.saveToSent !== false
    };

    const replyMeta =
      req.body?.replyFolder && req.body?.replyUid
        ? { folder: String(req.body.replyFolder), uid: Number(req.body.replyUid) }
        : undefined;

    const replaceDraft =
      req.body?.replaceDraft?.folder && Number(req.body?.replaceDraft?.uid) > 0
        ? {
            folder: String(req.body.replaceDraft.folder).trim(),
            uid: Number(req.body.replaceDraft.uid)
          }
        : undefined;

    const sent = await sendEmailViaSmtp(creds, payload, replyMeta, replaceDraft);

    let aliases = getAliasesForUser(creds.username);
    if (saveAlias && fromEmail.includes('@')) {
      try {
        aliases = upsertAliasForUser(creds.username, {
          email: fromEmail,
          displayName: fromName || undefined
        });
      } catch {
        // Ignorér alias-fejl efter vellykket afsendelse
      }
    }

    res.json({
      ok: true,
      messageId: sent.messageId,
      aliases
    });
  } catch (err: any) {
    console.error('SMTP afsendelsesfejl:', err?.message || err);
    res.status(500).json({
      ok: false,
      error: err?.message || 'Kunne ikke sende e-mailen via SMTP-serveren.'
    });
  }
});

/**
 * GET /api/mail/scheduled
 * Returnerer brugerens planlagte e-mails i afsendelseskøen.
 */
mailRouter.get('/scheduled', (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const items = listScheduledMails(creds.username);
    res.json({ ok: true, items });
  } catch (err: any) {
    res.status(401).json({ ok: false, error: err?.message || 'Ikke logget ind.' });
  }
});

/**
 * POST /api/mail/schedule
 * Lægger en e-mail i krypteret baggrundskø til senere automatisk afsendelse.
 */
mailRouter.post('/schedule', sendMailLimiter, (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const to = Array.isArray(req.body?.to)
      ? req.body.to.map((s: any) => String(s).trim()).filter(Boolean)
      : [];
    const cc = Array.isArray(req.body?.cc)
      ? req.body.cc.map((s: any) => String(s).trim()).filter(Boolean)
      : [];
    const bcc = Array.isArray(req.body?.bcc)
      ? req.body.bcc.map((s: any) => String(s).trim()).filter(Boolean)
      : [];

    if (to.length === 0 && cc.length === 0 && bcc.length === 0) {
      res.status(400).json({ ok: false, error: 'Angiv mindst én modtager (Til, CC eller BCC).' });
      return;
    }

    const sendAt = String(req.body?.sendAt || '').trim();
    if (!sendAt) {
      res.status(400).json({ ok: false, error: 'Vælg et afsendelsestidspunkt.' });
      return;
    }

    const fromEmail = String(req.body?.fromEmail || creds.username).trim();
    const fromName = String(req.body?.fromName || '').trim();
    const saveAlias = req.body?.saveAlias !== false;

    const payload: SendMailPayload = {
      fromEmail,
      fromName,
      to,
      cc,
      bcc,
      subject: String(req.body?.subject || '').trim(),
      textBody: String(req.body?.textBody || ''),
      htmlBody: req.body?.htmlBody ? String(req.body.htmlBody) : undefined,
      inReplyTo: req.body?.inReplyTo ? String(req.body.inReplyTo) : undefined,
      references: Array.isArray(req.body?.references) ? req.body.references.map(String) : undefined,
      attachments: Array.isArray(req.body?.attachments) ? req.body.attachments : [],
      saveToSent: req.body?.saveToSent !== false
    };

    const replyMeta =
      req.body?.replyFolder && req.body?.replyUid
        ? { folder: String(req.body.replyFolder), uid: Number(req.body.replyUid) }
        : undefined;

    const replaceDraft =
      req.body?.replaceDraft?.folder && Number(req.body?.replaceDraft?.uid) > 0
        ? {
            folder: String(req.body.replaceDraft.folder).trim(),
            uid: Number(req.body.replaceDraft.uid)
          }
        : undefined;

    const item = scheduleMail(creds, sendAt, payload, {
      replyMeta,
      replaceDraft,
      saveAlias
    });
    res.json({ ok: true, item });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke planlægge e-mailen.'
    });
  }
});

/**
 * DELETE /api/mail/scheduled/:id
 * Annullerer og fjerner en planlagt e-mail fra køen.
 */
mailRouter.delete('/scheduled/:id', (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const id = String(req.params.id || '').trim();
    const deleted = cancelScheduledMail(creds.username, id);
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'Planlagt e-mail blev ikke fundet.' });
      return;
    }
    res.json({ ok: true, deleted: true });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke annullere den planlagte e-mail.'
    });
  }
});

/**
 * POST /api/mail/scheduled/:id/send-now
 * Afsend en planlagt e-mail med det samme.
 */
mailRouter.post('/scheduled/:id/send-now', sendMailLimiter, async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const id = String(req.params.id || '').trim();
    const sent = await sendScheduledMailNow(creds.username, id);
    if (!sent) {
      res.status(404).json({ ok: false, error: 'Planlagt e-mail blev ikke fundet.' });
      return;
    }
    res.json({ ok: true, sent: true });
  } catch (err: any) {
    res.status(500).json({
      ok: false,
      error: err?.message || 'Kunne ikke sende den planlagte e-mail.'
    });
  }
});

/**
 * POST /api/mail/drafts
 */
mailRouter.post('/drafts', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const payload: SendMailPayload = {
      fromEmail: String(req.body?.fromEmail || creds.username).trim(),
      fromName: String(req.body?.fromName || '').trim(),
      to: Array.isArray(req.body?.to) ? req.body.to.map(String).filter(Boolean) : [],
      cc: Array.isArray(req.body?.cc) ? req.body.cc.map(String).filter(Boolean) : [],
      bcc: Array.isArray(req.body?.bcc) ? req.body.bcc.map(String).filter(Boolean) : [],
      subject: String(req.body?.subject || '(Kladde uden emne)').trim(),
      textBody: String(req.body?.textBody || ''),
      htmlBody: req.body?.htmlBody ? String(req.body.htmlBody) : undefined,
      inReplyTo: req.body?.inReplyTo ? String(req.body.inReplyTo) : undefined,
      references: Array.isArray(req.body?.references) ? req.body.references.map(String) : undefined,
      attachments: Array.isArray(req.body?.attachments) ? req.body.attachments : []
    };

    const replaceDraft =
      req.body?.replaceDraft?.folder && Number(req.body?.replaceDraft?.uid) > 0
        ? {
            folder: String(req.body.replaceDraft.folder).trim(),
            uid: Number(req.body.replaceDraft.uid)
          }
        : undefined;

    const saved = await saveDraftToImap(creds, payload, replaceDraft);
    res.json({ ok: true, folder: saved.folder, uid: saved.uid });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Kunne ikke gemme kladden på IMAP-serveren.' });
  }
});

/**
 * GET /api/mail/aliases
 */
mailRouter.get('/aliases', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    let aliases = getAliasesForUser(creds.username);
    try {
      const davCreds = requireDavCredentials(req);
      const resolved = await resolveAliasesWithMailcow(davCreds, false);
      aliases = resolved.aliases;
    } catch {
      // Fallback til lokale aliaser hvis DAV ikke svarer
    }
    res.json({ ok: true, aliases });
  } catch (err: any) {
    res.status(401).json({ ok: false, error: err?.message || 'Ikke logget ind.' });
  }
});

/**
 * POST /api/mail/aliases/sync
 */
mailRouter.post('/aliases/sync', async (req: Request, res: Response) => {
  try {
    const davCreds = requireDavCredentials(req);
    const clearDismissed = req.body?.clearDismissed !== false;
    const resolved = await resolveAliasesWithMailcow(davCreds, true, clearDismissed);
    res.json({
      ok: true,
      aliases: resolved.aliases,
      discoveredCount: resolved.discoveredCount,
      sources: resolved.sources
    });
  } catch (err: any) {
    res.status(401).json({
      ok: false,
      error: err?.message || 'Kunne ikke synkronisere aliaser fra serveren.'
    });
  }
});

/**
 * POST /api/mail/aliases
 */
mailRouter.post('/aliases', (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const aliases = upsertAliasForUser(creds.username, {
      id: req.body?.id ? String(req.body.id) : undefined,
      email: String(req.body?.email || ''),
      displayName: req.body?.displayName !== undefined ? String(req.body.displayName) : undefined,
      signature: req.body?.signature !== undefined ? String(req.body.signature) : undefined,
      isDefault: Boolean(req.body?.isDefault)
    });
    res.json({ ok: true, aliases });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err?.message || 'Kunne ikke gemme afsender-alias.' });
  }
});

/**
 * DELETE /api/mail/aliases/:id
 */
mailRouter.delete('/aliases/:id', (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const rawId = req.params.id;
    const aliasId = String(Array.isArray(rawId) ? rawId[0] : rawId || '').trim();
    const aliases = deleteAliasForUser(creds.username, aliasId);
    res.json({ ok: true, aliases });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err?.message || 'Kunne ikke slette afsender-alias.' });
  }
});

/**
 * GET /api/mail/sieve
 */
mailRouter.get('/sieve', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const scriptName = req.query?.script ? String(req.query.script).trim() : '';

    if (scriptName) {
      const specific = await fetchSpecificSieveScript(creds, scriptName);
      res.json({ ok: true, ...specific });
      return;
    }

    const overview = await fetchSieveOverview(creds);
    res.json({ ok: true, overview });
  } catch (err: any) {
    console.error('ManageSieve fejl:', err?.message || err);
    res.status(500).json({
      ok: false,
      error: err?.message || 'Kunne ikke forbinde til ManageSieve (port 4190) på mailserveren.'
    });
  }
});

/**
 * POST /api/mail/sieve
 */
mailRouter.post('/sieve', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const scriptName = req.body?.scriptName ? String(req.body.scriptName).trim() : undefined;
    const rawScript = typeof req.body?.rawScript === 'string' ? req.body.rawScript : undefined;
    const rules = Array.isArray(req.body?.rules) ? (req.body.rules as SieveRuleDTO[]) : undefined;
    const vacation =
      req.body?.vacation && typeof req.body.vacation === 'object'
        ? (req.body.vacation as SieveVacationDTO)
        : undefined;

    const overview = await saveSieveRulesOrScript(creds, {
      scriptName,
      rules,
      vacation,
      rawScript
    });

    res.json({ ok: true, overview });
  } catch (err: any) {
    console.error('ManageSieve gem-fejl:', err?.message || err);
    res.status(500).json({
      ok: false,
      error: err?.message || 'Kunne ikke gemme Sieve-regler på serveren.'
    });
  }
});

/**
 * GET /api/mail/temp-aliases
 * Henter brugerens midlertidige e-mail kaldenavne (spam aliases) fra Mailcow.
 */
mailRouter.get('/temp-aliases', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Ikke logget ind.' });
    return;
  }
  if (!(await resolveTempAliasAccessForUser(session))) {
    res.status(403).json({
      ok: false,
      error: 'Midlertidige e-mail kaldenavne er ikke aktiveret for denne konto.'
    });
    return;
  }

  try {
    const result = await listMailcowTempAliases(session);
    res.json({ ok: true, aliases: result.aliases, domains: result.domains });
  } catch (err: any) {
    res.status(500).json({
      ok: false,
      error: err?.message || 'Kunne ikke hente midlertidige kaldenavne fra serveren.'
    });
  }
});

/**
 * POST /api/mail/temp-aliases
 * Opretter et nyt tilfældigt midlertidigt e-mail kaldenavn i Mailcow.
 */
mailRouter.post('/temp-aliases', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Ikke logget ind.' });
    return;
  }
  if (!(await resolveTempAliasAccessForUser(session))) {
    res.status(403).json({
      ok: false,
      error: 'Midlertidige e-mail kaldenavne er ikke aktiveret for denne konto.'
    });
    return;
  }

  try {
    const result = await createMailcowTempAlias(session, {
      domain: req.body?.domain !== undefined ? String(req.body.domain) : undefined,
      validityHours:
        req.body?.validityHours !== undefined ? Number(req.body.validityHours) : undefined,
      description: req.body?.description !== undefined ? String(req.body.description) : '',
      permanent: Boolean(req.body?.permanent)
    });
    res.json({
      ok: true,
      aliases: result.aliases,
      domains: result.domains,
      createdAddress: result.createdAddress
    });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke oprette midlertidigt kaldenavn.'
    });
  }
});

/**
 * PUT /api/mail/temp-aliases
 * Forlænger udløbstid på et midlertidigt kaldenavn eller gør det permanent.
 */
mailRouter.put('/temp-aliases', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Ikke logget ind.' });
    return;
  }
  if (!(await resolveTempAliasAccessForUser(session))) {
    res.status(403).json({
      ok: false,
      error: 'Midlertidige e-mail kaldenavne er ikke aktiveret for denne konto.'
    });
    return;
  }

  try {
    const result = await extendMailcowTempAlias(session, {
      address: String(req.body?.address || ''),
      validityHours:
        req.body?.validityHours !== undefined ? Number(req.body.validityHours) : 8760,
      permanent: Boolean(req.body?.permanent)
    });
    res.json({ ok: true, aliases: result.aliases, domains: result.domains });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke forlænge midlertidigt kaldenavn.'
    });
  }
});

/**
 * DELETE /api/mail/temp-aliases/:address
 * Lukker/sletter et midlertidigt kaldenavn i Mailcow.
 */
mailRouter.delete('/temp-aliases/:address', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Ikke logget ind.' });
    return;
  }
  if (!(await resolveTempAliasAccessForUser(session))) {
    res.status(403).json({
      ok: false,
      error: 'Midlertidige e-mail kaldenavne er ikke aktiveret for denne konto.'
    });
    return;
  }

  try {
    const rawAddr = req.params.address;
    const address = String(Array.isArray(rawAddr) ? rawAddr[0] : rawAddr || '').trim();
    const result = await deleteMailcowTempAlias(session, address);
    res.json({ ok: true, aliases: result.aliases, domains: result.domains });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke slette midlertidigt kaldenavn.'
    });
  }
});

/**
 * GET /api/mail/quota
 * Returnerer mailserverens lagerkvote (IMAP QUOTA med Mailcow-API fallback).
 */
mailRouter.get('/quota', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    let quota: any = await fetchMailQuota(creds);
    if (!quota.supported && hasMailcowApiKey()) {
      const mailcowQuota = await fetchMailcowMailboxQuota({
        username: creds.username,
        imapHost: creds.imapHost,
        caldavUrl: getSessionFromCookie(req)?.caldavUrl
      });
      if (mailcowQuota) {
        quota = mailcowQuota;
      }
    }
    res.json({ ok: true, quota });
  } catch (err: any) {
    res.status(500).json({
      ok: false,
      error: err?.message || 'Kunne ikke hente lagerplads fra mailserveren.'
    });
  }
});
