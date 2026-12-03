import { Router, type Request, type Response } from 'express';
import net from 'node:net';
import { fetchMailFolders } from '../services/mailClient.js';
import {
  fetchCalendars,
  verifyAndFetchSharedCalendar,
  canonicalSogoCalendarSignature,
  normalizeMailcowUrl,
  type CalendarInfoDTO
} from '../services/davClient.js';
import { getAliasesForUser } from '../services/aliasStore.js';
import { resolveAliasesWithMailcow } from '../services/mailcowAliases.js';
import { refreshPublicShareOwnerPassword } from '../services/shareStore.js';
import {
  refreshUserShareOwnerPassword,
  resolveIncomingSharesForRecipient,
  resolveIncomingSogoHintsForRecipient,
  removeUserCalendarShareByTarget
} from '../services/userShareStore.js';
import {
  getCalendarNameOverrides,
  resolveCalendarNameOverride,
  isSharedCalendarDismissed
} from '../services/calendarPrefsStore.js';
import {
  getUserSuitePrefs,
  updateUserSuitePrefs,
  VALID_THEME_PREFS
} from '../services/userPrefsStore.js';
import {
  isPasswordChangeEnabled,
  resolveTempAliasAccessForUser,
  resolveMailcowPortalUrl,
  changeMailcowPassword,
  fetchMailcowPasswordPolicy,
  validatePasswordAgainstPolicy
} from '../services/mailcowAdmin.js';
import {
  createRateLimiter,
  extractClientIp,
  getSessionFromCookie,
  setSessionCookie,
  clearSessionCookie,
  hasDefaultServerConfigured,
  getEnabledModules,
  getDefaultLanguage,
  getConfiguredSogoUrl,
  resolveSuiteServerConfig
} from '../services/sessionAuth.js';

export const authRouter = Router();

const loginLimiter = createRateLimiter(
  15,
  15 * 60 * 1000,
  'For mange loginforsøg. Vent venligst et par minutter og prøv igen.'
);

const passwordChangeLimiter = createRateLimiter(
  8,
  15 * 60 * 1000,
  'For mange forsøg på kodeordsskift. Vent venligst et par minutter og prøv igen.'
);

function checkTcpReachable(host: string, port: number, timeoutMs = 2500): Promise<boolean> {
  return new Promise((resolve) => {
    const cleanHost = host.trim();
    if (!cleanHost) {
      resolve(false);
      return;
    }
    const socket = net.createConnection({ host: cleanHost, port });
    let settled = false;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

/**
 * GET /api/auth/config
 * Returnerer ikke-følsom konfiguration (afslører ALDRIG DEFAULT_MAIL_HOST / serveradresser).
 */
authRouter.get('/config', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    hasDefaultServer: hasDefaultServerConfigured(),
    enabledModules: getEnabledModules(),
    defaultLanguage: getDefaultLanguage(),
    sogoUrl: getConfiguredSogoUrl()
  });
});

/**
 * GET /api/auth/mailcow-status
 * Hurtigt TCP-tjek mod Mailcow IMAP-porten for at se, om mailserveren faktisk svarer.
 */
authRouter.get('/mailcow-status', async (req: Request, res: Response) => {
  try {
    const session = getSessionFromCookie(req);
    let host = session?.imapHost || '';
    let port = session?.imapPort || 993;

    if (!host && hasDefaultServerConfigured()) {
      try {
        const cfg = resolveSuiteServerConfig({});
        host = cfg.imapHost;
        port = cfg.imapPort || 993;
      } catch {
        host = '';
      }
    }

    if (!host) {
      res.json({
        ok: true,
        reachable: true,
        checkedAt: new Date().toISOString()
      });
      return;
    }

    const reachable = await checkTcpReachable(host, port, 2500);
    res.json({
      ok: true,
      reachable,
      checkedAt: new Date().toISOString()
    });
  } catch {
    res.json({
      ok: true,
      reachable: false,
      checkedAt: new Date().toISOString()
    });
  }
});

/**
 * GET /api/auth/session
 * Tjekker den krypterede HttpOnly SSO session-cookie.
 */
authRouter.get('/session', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.json({ ok: true, authenticated: false });
    return;
  }

  let aliases = getAliasesForUser(session.username);
  try {
    const davUrl =
      session.caldavUrl ||
      normalizeMailcowUrl(process.env.DEFAULT_CALDAV_URL || `https://${session.imapHost}/SOGo/dav/`);
    const resolved = await resolveAliasesWithMailcow(
      {
        serverUrl: davUrl,
        username: session.username,
        password: session.password,
        clientIp: extractClientIp(req)
      },
      false
    );
    aliases = resolved.aliases;
  } catch (aliasErr: any) {
    console.warn('Alias-tjek ved session fejlede:', aliasErr?.message || aliasErr);
  }

  const canManageTempAliases = await resolveTempAliasAccessForUser(session);

  res.json({
    ok: true,
    authenticated: true,
    username: session.username,
    aliases,
    preferences: getUserSuitePrefs(session.username),
    capabilities: {
      canChangePassword: isPasswordChangeEnabled(),
      canManageTempAliases,
      mailcowPortalUrl: resolveMailcowPortalUrl(session)
    }
  });
});

/**
 * POST /api/auth/login
 * Validerer brugerens login mod Mailcow (IMAP + ikke-blokerende CalDAV & alias-opdagelse)
 * og sætter én samlet AES-256-GCM HttpOnly SSO-cookie på /api.
 */
authRouter.post('/login', loginLimiter, async (req: Request, res: Response) => {
  const clientIp = extractClientIp(req);
  try {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (!username || !password) {
      res.status(400).json({ ok: false, error: 'Manglende e-mail eller adgangskode.' });
      return;
    }

    const serverCfg = resolveSuiteServerConfig({
      serverHost: req.body?.serverHost,
      imapHost: req.body?.imapHost,
      imapPort: req.body?.imapPort,
      imapSecure: req.body?.imapSecure,
      smtpHost: req.body?.smtpHost,
      smtpPort: req.body?.smtpPort,
      smtpSecure: req.body?.smtpSecure,
      caldavUrl: req.body?.caldavUrl
    });

    const mailCreds = {
      imapHost: serverCfg.imapHost,
      imapPort: serverCfg.imapPort,
      imapSecure: serverCfg.imapSecure,
      smtpHost: serverCfg.smtpHost,
      smtpPort: serverCfg.smtpPort,
      smtpSecure: serverCfg.smtpSecure,
      username,
      password,
      clientIp
    };

    // Primær autentificering mod IMAP
    const folders = await fetchMailFolders(mailCreds);

    const rawXff = req.headers['x-forwarded-for'];
    console.log(
      `[Auth] Suite login OK for ${username} – klient-IP: ${clientIp || 'ukendt'} ` +
        `(socket: ${req.socket?.remoteAddress || '?'}, x-forwarded-for: ${
          (Array.isArray(rawXff) ? rawXff.join(',') : rawXff) || '-'
        })`
    );

    // Sæt den fælles krypterede SSO-cookie
    setSessionCookie(req, res, {
      ...mailCreds,
      caldavUrl: serverCfg.caldavUrl
    });

    // Opdatér evt. krypterede kodeord på ejerens aktive delingslinks / bruger-delinger
    try {
      refreshPublicShareOwnerPassword(username, password);
      refreshUserShareOwnerPassword(username, password);
    } catch {
      // Ignorér ved skrivebeskyttet data-dir
    }

    const davCreds = {
      serverUrl: serverCfg.caldavUrl,
      username,
      password,
      clientIp
    };

    let aliases = getAliasesForUser(username);
    let calendars: CalendarInfoDTO[] = [];
    let caldavReady = false;

    await Promise.all([
      resolveAliasesWithMailcow(davCreds, true)
        .then((resAliases) => {
          aliases = resAliases.aliases;
        })
        .catch((aliasErr: any) => {
          console.warn('Mailcow alias-opdagelse ved login fejlede:', aliasErr?.message || aliasErr);
        }),
      fetchCalendars(davCreds)
        .then((fetched) => {
          calendars = fetched;
          caldavReady = true;
        })
        .catch((davErr: any) => {
          console.warn('CalDAV forhåndstjek ved login fejlede:', davErr?.message || davErr);
        })
    ]);

    const activeIncomingNorms = new Set<string>();
    const identityEmails = Array.from(
      new Set([username, ...aliases.map((a) => a.email)].map((e) => e.toLowerCase().trim()).filter(Boolean))
    );

    try {
      const incoming = resolveIncomingSharesForRecipient(identityEmails);
      const existingNorms = new Set(
        calendars.map((c) => decodeURIComponent(c.url || '').toLowerCase().replace(/\/+$/, ''))
      );
      for (const { share } of incoming) {
        const norm = decodeURIComponent(share.calendarUrl).toLowerCase().replace(/\/+$/, '');
        activeIncomingNorms.add(norm);
        if (existingNorms.has(norm)) {
          const match = calendars.find(
            (c) => decodeURIComponent(c.url || '').toLowerCase().replace(/\/+$/, '') === norm
          );
          if (match) {
            match.userShareId = share.id;
            if (share.permission === 'write') {
              match.readOnly = false;
              match.isShared = true;
              match.owner = share.ownerUsername;
              match.sharePermission = 'write';
            }
          }
        } else {
          calendars.push({
            id: share.calendarUrl,
            url: share.calendarUrl,
            name: share.calendarName,
            color: share.calendarColor,
            serverColor: share.calendarColor,
            readOnly: share.permission !== 'write',
            isShared: true,
            sharePermission: share.permission,
            userShareId: share.id,
            owner: share.ownerUsername
          });
        }
      }
    } catch {
      // Ignorér hvis incoming share opslag fejler ved login
    }

    let dismissedSharedCount = 0;
    try {
      calendars = calendars.filter((c) => {
        if (!c.isShared) return true;
        const normUrl = decodeURIComponent(c.url || '').toLowerCase().replace(/\/+$/, '');
        if (activeIncomingNorms.has(normUrl)) return true;
        if (/\/calendar\/(?:[^/]*_)?brogaard-birthdays\/?$/i.test(normUrl)) {
          return false;
        }
        if (isSharedCalendarDismissed(username, c.id, c.url)) {
          dismissedSharedCount += 1;
          return false;
        }
        return true;
      });
    } catch {
      // Ignorér filtreringsfejl
    }

    try {
      const sogoHints = resolveIncomingSogoHintsForRecipient(identityEmails);
      if (sogoHints.length > 0) {
        const presentNorms = new Set(
          calendars.map((c) => decodeURIComponent(c.url || '').toLowerCase().replace(/\/+$/, ''))
        );
        const presentSigs = new Set(
          calendars
            .map((c) => canonicalSogoCalendarSignature(c.url, c.owner))
            .filter((s): s is string => Boolean(s))
        );
        const hintsToVerify = sogoHints.filter((hint) => {
          const normHint = decodeURIComponent(hint.calendarUrl).toLowerCase().replace(/\/+$/, '');
          const sigHint = canonicalSogoCalendarSignature(hint.calendarUrl, hint.ownerUsername);
          if (presentNorms.has(normHint) || (sigHint && presentSigs.has(sigHint))) {
            return false;
          }
          if (isSharedCalendarDismissed(username, hint.calendarUrl, hint.calendarUrl)) {
            dismissedSharedCount += 1;
            return false;
          }
          return true;
        });

        if (hintsToVerify.length > 0) {
          const verified = await Promise.allSettled(
            hintsToVerify.map(async (hint) => {
              try {
                return await verifyAndFetchSharedCalendar(
                  davCreds,
                  hint.calendarUrl,
                  hint.calendarName,
                  hint.calendarColor
                );
              } catch (err: any) {
                if (/HTTP (?:401|403|404)\b/.test(String(err?.message || err))) {
                  removeUserCalendarShareByTarget(
                    hint.ownerUsername,
                    hint.calendarUrl,
                    hint.recipientEmail
                  );
                }
                return null;
              }
            })
          );
          for (const vr of verified) {
            if (vr.status === 'fulfilled' && vr.value) {
              calendars.push(vr.value);
            }
          }
        }
      }
    } catch {
      // Ignorér hvis SOGo-hint opslag fejler ved login
    }

    let nameOverrides: Record<string, string> = {};
    try {
      const savedNameOverrides = getCalendarNameOverrides(username);
      nameOverrides = { ...savedNameOverrides };
      for (const cal of calendars) {
        const origName = cal.serverName || cal.name;
        cal.serverName = origName;
        const alias = resolveCalendarNameOverride(savedNameOverrides, cal.id, cal.url);
        if (alias) {
          cal.name = alias;
          cal.localNameOverride = alias;
          nameOverrides[cal.id] = alias;
        } else {
          cal.localNameOverride = null;
        }
      }
    } catch {
      // Ignorér hvis kalender-præferencer fejler ved login
    }

    const canManageTempAliases = await resolveTempAliasAccessForUser({
      username,
      caldavUrl: serverCfg.caldavUrl,
      imapHost: mailCreds.imapHost
    });

    res.json({
      ok: true,
      username,
      folders,
      aliases,
      calendars,
      nameOverrides,
      dismissedSharedCount,
      caldavReady,
      preferences: getUserSuitePrefs(username),
      capabilities: {
        canChangePassword: isPasswordChangeEnabled(),
        canManageTempAliases,
        mailcowPortalUrl: resolveMailcowPortalUrl({
          caldavUrl: serverCfg.caldavUrl,
          imapHost: mailCreds.imapHost
        })
      }
    });
  } catch (err: any) {
    console.warn(
      `[Auth] Suite login fejl for ${String(req.body?.username || '').trim() || 'ukendt'} fra IP ${clientIp || 'ukendt'}:`,
      err?.message || err
    );
    res.status(401).json({
      ok: false,
      error: err?.message || 'Kunne ikke logge ind på Mailcow. Kontrollér e-mail og adgangskode.'
    });
  }
});

/**
 * PUT /api/auth/preferences
 * Gemmer brugerens personlige temavalg & animationspræference på serveren på tværs af enheder.
 */
authRouter.put('/preferences', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }

  const patch: { themeId?: string; animationsEnabled?: boolean; glassTransparency?: number } = {};
  if (req.body?.themeId !== undefined) {
    if (typeof req.body.themeId !== 'string' || !VALID_THEME_PREFS.has(req.body.themeId.trim())) {
      res.status(400).json({ ok: false, error: 'Ugyldigt temavalg.' });
      return;
    }
    patch.themeId = req.body.themeId.trim();
  }
  if (req.body?.animationsEnabled !== undefined) {
    patch.animationsEnabled = Boolean(req.body.animationsEnabled);
  }
  if (req.body?.glassTransparency !== undefined) {
    if (
      typeof req.body.glassTransparency !== 'number' ||
      !Number.isFinite(req.body.glassTransparency)
    ) {
      res.status(400).json({ ok: false, error: 'Ugyldig glas-gennemsigtighed.' });
      return;
    }
    patch.glassTransparency = Math.min(100, Math.max(0, Math.round(req.body.glassTransparency)));
  }

  const preferences = updateUserSuitePrefs(session.username, patch);
  res.json({ ok: true, preferences });
});

/**
 * GET /api/auth/password-policy
 * Henter Mailcows aktive adgangskodepolitik for den indloggede bruger.
 */
authRouter.get('/password-policy', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  const policy = await fetchMailcowPasswordPolicy(session);
  res.json({ ok: true, policy });
});

/**
 * POST /api/auth/change-password
 * Opdaterer brugerens kodeord direkte i Mailcow/SOGo (kræver Read-Write MAILCOW_API_KEY).
 */
authRouter.post('/change-password', passwordChangeLimiter, async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }

  if (!isPasswordChangeEnabled()) {
    res.status(403).json({
      ok: false,
      error: 'Indbygget kodeordsskift er ikke aktiveret på denne server.'
    });
    return;
  }

  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  const confirmPassword = String(req.body?.confirmPassword || '');

  if (!currentPassword || !newPassword || !confirmPassword) {
    res.status(400).json({ ok: false, error: 'Udfyld venligst alle adgangskodefelter.' });
    return;
  }
  if (newPassword !== confirmPassword) {
    res.status(400).json({ ok: false, error: 'Det nye kodeord og bekræftelsen matcher ikke.' });
    return;
  }
  if (newPassword === currentPassword) {
    res.status(400).json({ ok: false, error: 'Det nye kodeord skal være forskelligt fra det nuværende.' });
    return;
  }

  const policy = await fetchMailcowPasswordPolicy(session);
  const policyErr = validatePasswordAgainstPolicy(newPassword, policy);
  if (policyErr) {
    res.status(400).json({ ok: false, error: policyErr });
    return;
  }

  if (currentPassword !== session.password) {
    res.status(401).json({ ok: false, error: 'Det nuværende kodeord er forkert.' });
    return;
  }

  const clientIp = extractClientIp(req);
  try {
    await fetchMailFolders({
      imapHost: session.imapHost,
      imapPort: session.imapPort,
      imapSecure: session.imapSecure,
      smtpHost: session.smtpHost,
      smtpPort: session.smtpPort,
      smtpSecure: session.smtpSecure,
      username: session.username,
      password: currentPassword,
      clientIp
    });
  } catch {
    res.status(401).json({
      ok: false,
      error: 'Det nuværende kodeord kunne ikke bekræftes mod mailserveren.'
    });
    return;
  }

  try {
    await changeMailcowPassword(session, newPassword);
    setSessionCookie(req, res, {
      ...session,
      password: newPassword
    });
    try {
      refreshPublicShareOwnerPassword(session.username, newPassword);
      refreshUserShareOwnerPassword(session.username, newPassword);
    } catch {
      // Ignorér hvis delingsbutik ikke er initialiseret
    }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Mailcow afviste ændringen af adgangskode.'
    });
  }
});

/**
 * POST /api/auth/logout
 * Sletter den fælles krypterede HttpOnly session-cookie.
 */
authRouter.post('/logout', (req: Request, res: Response) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});
