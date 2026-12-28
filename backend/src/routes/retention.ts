import { Router, type Request, type Response } from 'express';
import { getSessionFromCookie, requireMailCredentials } from '../services/sessionAuth.js';
import { findOldFolderMessages, cleanupOldFolderMessages } from '../services/mailClient.js';
import {
  getUserRetentionConfig,
  saveUserRetentionConfig,
  runRetentionForUser
} from '../services/retentionService.js';

export const retentionRouter = Router();

/**
 * GET /api/retention/config
 */
retentionRouter.get('/config', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  const config = getUserRetentionConfig(session.username);
  res.json({ ok: true, config });
});

/**
 * PUT /api/retention/config
 */
retentionRouter.put('/config', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  try {
    const mailRules = Array.isArray(req.body?.mailRules) ? req.body.mailRules : [];
    const calendar =
      req.body?.calendar && typeof req.body.calendar === 'object'
        ? req.body.calendar
        : { enabled: false, olderThanDays: 365, calendarIds: [] };
    const config = saveUserRetentionConfig(session, { mailRules, calendar });
    res.json({ ok: true, config });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke gemme oprydningsregler.'
    });
  }
});

/**
 * POST /api/retention/run-now
 */
retentionRouter.post('/run-now', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  try {
    const result = await runRetentionForUser(session.username, 'manual', session);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke køre automatisk oprydning.'
    });
  }
});

/**
 * POST /api/retention/mail/scan
 */
retentionRouter.post('/mail/scan', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folderPath = typeof req.body?.folderPath === 'string' ? req.body.folderPath.trim() : '';
    const beforeDateIso =
      typeof req.body?.beforeDateIso === 'string' ? req.body.beforeDateIso.trim() : '';
    if (!folderPath || !beforeDateIso) {
      res.status(400).json({ ok: false, error: 'Mappe og dato skal angives.' });
      return;
    }
    const result = await findOldFolderMessages(creds, {
      folderPath,
      beforeDateIso,
      previewLimit: 80
    });
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke søge efter gamle e-mails.'
    });
  }
});

/**
 * POST /api/retention/mail/execute
 */
retentionRouter.post('/mail/execute', async (req: Request, res: Response) => {
  try {
    const creds = requireMailCredentials(req);
    const folderPath = typeof req.body?.folderPath === 'string' ? req.body.folderPath.trim() : '';
    const uids = Array.isArray(req.body?.uids)
      ? req.body.uids
          .map((u: unknown) => Number(u))
          .filter((u: number) => Number.isInteger(u) && u > 0)
          .slice(0, 2000)
      : [];
    if (!folderPath || uids.length === 0) {
      res.status(400).json({ ok: false, error: 'Ingen e-mails valgt til oprydning.' });
      return;
    }
    const result = await cleanupOldFolderMessages(creds, { folderPath, uids });
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke rydde op i gamle e-mails.'
    });
  }
});
