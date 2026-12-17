import { Router, type Request, type Response } from 'express';
import { getSessionFromCookie } from '../services/sessionAuth.js';
import {
  getUserPushStatus,
  subscribeUserPush,
  unsubscribeUserPush,
  sendTestWebPush,
  type WebPushSubscriptionInput
} from '../services/webPushService.js';

export const pushRouter = Router();

/**
 * GET /api/push/status
 * Returnerer serverens offentlige VAPID-nøgle og brugerens aktive push-abonnementer.
 */
pushRouter.get('/status', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Ikke logget ind.' });
    return;
  }
  const status = getUserPushStatus(session.username);
  res.json({ ok: true, ...status });
});

/**
 * POST /api/push/subscribe
 * Registrerer en browsers PushSubscription til baggrundsnotifikationer.
 */
pushRouter.post('/subscribe', async (req: Request, res: Response) => {
  try {
    const session = getSessionFromCookie(req);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Ikke logget ind.' });
      return;
    }

    const sub = req.body?.subscription as WebPushSubscriptionInput | undefined;
    if (
      !sub ||
      typeof sub.endpoint !== 'string' ||
      !sub.endpoint.trim() ||
      !sub.keys ||
      typeof sub.keys.p256dh !== 'string' ||
      typeof sub.keys.auth !== 'string'
    ) {
      res.status(400).json({ ok: false, error: 'Ugyldig Web Push subscription.' });
      return;
    }

    const result = await subscribeUserPush(session, sub);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({
      ok: false,
      error: err?.message || 'Kunne ikke registrere Web Push notifikationer.'
    });
  }
});

/**
 * POST /api/push/unsubscribe
 * Fjerner browserens PushSubscription fra baggrundstjenesten.
 */
pushRouter.post('/unsubscribe', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Ikke logget ind.' });
    return;
  }
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : undefined;
  const result = unsubscribeUserPush(session.username, endpoint);
  res.json({ ok: true, ...result });
});

/**
 * POST /api/push/test
 * Sender en rigtig server-initieret Web Push notifikation til brugerens tilmeldte enheder.
 */
pushRouter.post('/test', async (req: Request, res: Response) => {
  try {
    const session = getSessionFromCookie(req);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Ikke logget ind.' });
      return;
    }
    const deliveredCount = await sendTestWebPush(session.username);
    res.json({ ok: true, deliveredCount });
  } catch (err: any) {
    res.status(500).json({
      ok: false,
      error: err?.message || 'Kunne ikke sende test Web Push.'
    });
  }
});
