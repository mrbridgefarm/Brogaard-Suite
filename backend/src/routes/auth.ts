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
import { refreshRetentionCredentials } from '../services/retentionService.js';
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
  saveUserCustomWallpaper,
  readUserCustomWallpaper,
  deleteUserCustomWallpaper,
  VALID_THEME_PREFS,
  type CustomThemeConfig
} from '../services/userPrefsStore.js';
import {
  isPasswordChangeEnabled,
  isAppPasswordsEnabled,
  resolveTempAliasAccessForUser,
  resolveMailcowPortalUrl,
  changeMailcowPassword,
  fetchMailcowPasswordPolicy,
  validatePasswordAgainstPolicy,
  listMailcowAppPasswords,
  createMailcowAppPassword,
  toggleMailcowAppPassword,
  deleteMailcowAppPassword
} from '../services/mailcowAdmin.js';
import {
  TOTP_TRUST_COOKIE_NAME,
  TOTP_TRUST_TTL_MS,
  isUserTotpEnabled,
  getUserTotpStatus,
  startTotpSetup,
  confirmTotpSetup,
  verifyUserTotpOrBackup,
  disableTotp,
  regenerateBackupCodes,
  createTrustedDeviceToken,
  isTrustedDeviceValid,
  revokeAllTrustedDevices,
  createLogin2faChallenge,
  getLogin2faChallenge,
  recordFailed2faAttempt,
  deleteLogin2faChallenge
} from '../services/totpStore.js';
import {
  createRateLimiter,
  extractClientIp,
  parseCookieHeader,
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
      canManageAppPasswords: isAppPasswordsEnabled(),
      twoFactorEnabled: isUserTotpEnabled(session.username),
      mailcowPortalUrl: resolveMailcowPortalUrl(session)
    }
  });
});

async function completeAuthenticatedLogin(
  req: Request,
  res: Response,
  params: {
    mailCreds: {
      imapHost: string;
      imapPort: number;
      imapSecure: boolean;
      smtpHost: string;
      smtpPort: number;
      smtpSecure: boolean;
      username: string;
      password: string;
      clientIp?: string;
    };
    caldavUrl: string;
    clientIp?: string;
    folders: Awaited<ReturnType<typeof fetchMailFolders>>;
  }
) {
  const { mailCreds, caldavUrl, clientIp, folders } = params;
  const { username, password } = mailCreds;

  // Sæt den fælles krypterede SSO-cookie
  setSessionCookie(req, res, {
    ...mailCreds,
    caldavUrl
  });

  // Opdatér evt. krypterede kodeord på ejerens aktive delingslinks / bruger-delinger
  try {
    refreshPublicShareOwnerPassword(username, password);
    refreshUserShareOwnerPassword(username, password);
    refreshRetentionCredentials(username, { ...mailCreds, caldavUrl });
  } catch {
    // Ignorér ved skrivebeskyttet data-dir
  }

  const davCreds = {
    serverUrl: caldavUrl,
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
    caldavUrl,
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
      canManageAppPasswords: isAppPasswordsEnabled(),
      twoFactorEnabled: isUserTotpEnabled(username),
      mailcowPortalUrl: resolveMailcowPortalUrl({
        caldavUrl,
        imapHost: mailCreds.imapHost
      })
    }
  });
}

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

    if (isUserTotpEnabled(username)) {
      const cookies = parseCookieHeader(req.headers.cookie);
      const trusted = isTrustedDeviceValid(username, cookies[TOTP_TRUST_COOKIE_NAME]);
      if (!trusted) {
        const challengeId = createLogin2faChallenge({
          imapHost: mailCreds.imapHost,
          imapPort: mailCreds.imapPort,
          imapSecure: mailCreds.imapSecure,
          smtpHost: mailCreds.smtpHost,
          smtpPort: mailCreds.smtpPort,
          smtpSecure: mailCreds.smtpSecure,
          username,
          password,
          caldavUrl: serverCfg.caldavUrl
        });
        res.json({
          ok: true,
          requiresTwoFactor: true,
          challengeId,
          username
        });
        return;
      }
    }

    await completeAuthenticatedLogin(req, res, {
      mailCreds,
      caldavUrl: serverCfg.caldavUrl,
      clientIp,
      folders
    });
  } catch (err: any) {
    console.warn(
      `[Auth] Suite login fejl for ${String(req.body?.username || '').trim() || 'ukendt'} fra IP ${clientIp || 'ukendt'}:`,
      err?.message || err
    );
    res.status(401).json({
      ok: false,
      error: err?.message || 'Kunne ikke logge ind på mailserveren. Kontrollér e-mail og adgangskode.'
    });
  }
});

/**
 * POST /api/auth/login/verify-2fa
 * Færdiggør login efter verificeret 6-cifret 2FA-kode eller engangs-gendannelseskode.
 */
authRouter.post('/login/verify-2fa', loginLimiter, async (req: Request, res: Response) => {
  const clientIp = extractClientIp(req);
  const challengeId = String(req.body?.challengeId || '').trim();
  const code = String(req.body?.code || '').trim();
  const trustDevice = Boolean(req.body?.trustDevice);

  if (!challengeId || !code) {
    res.status(400).json({ ok: false, error: 'Indtast venligst din 2FA-kode.' });
    return;
  }

  const challenge = getLogin2faChallenge(challengeId);
  if (!challenge) {
    res.status(401).json({
      ok: false,
      error: '2FA-sessionen er udløbet. Log venligst ind igen med dit kodeord.'
    });
    return;
  }

  const verifyRes = verifyUserTotpOrBackup(challenge.username, code);
  if (!verifyRes.ok) {
    const exhausted = recordFailed2faAttempt(challengeId);
    res.status(401).json({
      ok: false,
      error: exhausted
        ? 'For mange forkerte 2FA-koder. Log venligst ind igen forfra.'
        : 'Ugyldig 2FA-kode eller gendannelseskode.'
    });
    return;
  }

  deleteLogin2faChallenge(challengeId);

  if (trustDevice) {
    try {
      const trustToken = createTrustedDeviceToken(
        challenge.username,
        typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : 'Browser'
      );
      const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
      res.cookie(TOTP_TRUST_COOKIE_NAME, trustToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isHttps,
        maxAge: TOTP_TRUST_TTL_MS,
        path: '/api'
      });
    } catch {
      // Ignorér hvis trust cookie ikke kan gemmes
    }
  }

  try {
    const mailCreds = {
      imapHost: challenge.imapHost,
      imapPort: challenge.imapPort,
      imapSecure: challenge.imapSecure,
      smtpHost: challenge.smtpHost,
      smtpPort: challenge.smtpPort,
      smtpSecure: challenge.smtpSecure,
      username: challenge.username,
      password: challenge.password,
      clientIp
    };
    const folders = await fetchMailFolders(mailCreds);
    await completeAuthenticatedLogin(req, res, {
      mailCreds,
      caldavUrl: challenge.caldavUrl,
      clientIp,
      folders
    });
  } catch (err: any) {
    res.status(401).json({
      ok: false,
      error: err?.message || 'Kunne ikke fuldføre login efter 2FA-verifikation.'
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

  const patch: {
    themeId?: string;
    animationsEnabled?: boolean;
    glassTransparency?: number;
    sendDelaySeconds?: 0 | 6 | 10;
    customTheme?: Partial<Pick<CustomThemeConfig, 'accentColor' | 'surfaceColor' | 'borderColor'>>;
  } = {};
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
  if (req.body?.sendDelaySeconds !== undefined) {
    const d = req.body.sendDelaySeconds;
    if (d !== 0 && d !== 6 && d !== 10) {
      res.status(400).json({ ok: false, error: 'Ugyldig afsendelsesforsinkelse.' });
      return;
    }
    patch.sendDelaySeconds = d;
  }
  if (req.body?.customTheme !== undefined) {
    const rawCustom = req.body.customTheme;
    if (!rawCustom || typeof rawCustom !== 'object' || Array.isArray(rawCustom)) {
      res.status(400).json({ ok: false, error: 'Ugyldigt brugerdefineret tema.' });
      return;
    }
    const customPatch: Partial<Pick<CustomThemeConfig, 'accentColor' | 'surfaceColor' | 'borderColor'>> = {};
    for (const field of ['accentColor', 'surfaceColor', 'borderColor'] as const) {
      if (rawCustom[field] !== undefined) {
        if (typeof rawCustom[field] !== 'string' || !/^#[0-9a-f]{6}$/i.test(rawCustom[field].trim())) {
          res.status(400).json({ ok: false, error: `Ugyldig farvekode for ${field}.` });
          return;
        }
        customPatch[field] = rawCustom[field].trim().toLowerCase();
      }
    }
    patch.customTheme = customPatch;
  }

  const preferences = updateUserSuitePrefs(session.username, patch);
  res.json({ ok: true, preferences });
});

/**
 * GET /api/auth/preferences/custom-wallpaper
 * Serverer brugerens eget uploadede baggrundsbillede.
 */
authRouter.get('/preferences/custom-wallpaper', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  const found = readUserCustomWallpaper(session.username);
  if (!found) {
    res.status(404).json({ ok: false, error: 'Intet brugerdefineret baggrundsbillede fundet.' });
    return;
  }
  res.setHeader('Content-Type', found.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Cache-Control',
    req.query.v ? 'private, max-age=31536000, immutable' : 'private, no-cache'
  );
  res.send(found.buffer);
});

/**
 * POST /api/auth/preferences/custom-wallpaper
 * Gemmer et personligt baggrundsbillede (JPG/PNG/WebP) på brugerens konto.
 */
authRouter.post('/preferences/custom-wallpaper', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
  const activate = req.body?.activate !== false;
  try {
    const preferences = saveUserCustomWallpaper(session.username, dataUrl, activate);
    res.json({ ok: true, preferences });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke gemme baggrundsbillede.'
    });
  }
});

/**
 * DELETE /api/auth/preferences/custom-wallpaper
 * Fjerner brugerens eget baggrundsbillede (beholder brugerdefinerede farver).
 */
authRouter.delete('/preferences/custom-wallpaper', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  const preferences = deleteUserCustomWallpaper(session.username);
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
      refreshRetentionCredentials(session.username, newPassword);
    } catch {
      // Ignorér hvis delingsbutik ikke er initialiseret
    }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Serveren afviste ændringen af adgangskode.'
    });
  }
});

/**
 * GET /api/auth/2fa/status
 * Henter brugerens lokale TOTP 2FA-status i Brogaard Suite.
 */
authRouter.get('/2fa/status', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  res.json({ ok: true, status: getUserTotpStatus(session.username) });
});

/**
 * POST /api/auth/2fa/setup
 * Genererer en ny hemmelighed og QR-kode til Authenticator-appen (endnu ikke aktiveret).
 */
authRouter.post('/2fa/setup', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  try {
    const setup = await startTotpSetup(session.username);
    res.json({ ok: true, ...setup });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke starte 2FA-opsætning.'
    });
  }
});

/**
 * POST /api/auth/2fa/enable
 * Bekræfter opsætningen med en 6-cifret kode og udleverer 8 engangs-gendannelseskoder.
 */
authRouter.post('/2fa/enable', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  const code = String(req.body?.code || '').trim();
  if (!code) {
    res.status(400).json({ ok: false, error: 'Indtast venligst den 6-cifrede kode fra din app.' });
    return;
  }
  try {
    const result = confirmTotpSetup(session.username, code);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke aktivere 2FA.'
    });
  }
});

/**
 * POST /api/auth/2fa/disable
 * Slår 2FA fra efter bekræftelse af både Mailcow-kodeord og en aktiv 2FA-/gendannelseskode.
 */
authRouter.post('/2fa/disable', passwordChangeLimiter, async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }

  const currentPassword = String(req.body?.currentPassword || '');
  const code = String(req.body?.code || '').trim();
  if (!currentPassword || !code) {
    res.status(400).json({ ok: false, error: 'Indtast både din adgangskode og en 2FA-kode.' });
    return;
  }
  if (currentPassword !== session.password) {
    res.status(401).json({ ok: false, error: 'Adgangskoden er forkert.' });
    return;
  }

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
      clientIp: extractClientIp(req)
    });
  } catch {
    res.status(401).json({ ok: false, error: 'Adgangskoden kunne ikke bekræftes.' });
    return;
  }

  try {
    const status = disableTotp(session.username, code);
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.clearCookie(TOTP_TRUST_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      path: '/api'
    });
    res.json({ ok: true, status });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke slå 2FA fra.'
    });
  }
});

/**
 * POST /api/auth/2fa/backup-codes
 * Genererer 8 nye engangs-gendannelseskoder (invaliderer de tidligere).
 */
authRouter.post('/2fa/backup-codes', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  const code = String(req.body?.code || '').trim();
  if (!code) {
    res.status(400).json({ ok: false, error: 'Indtast en aktiv 6-cifret 2FA-kode.' });
    return;
  }
  try {
    const result = regenerateBackupCodes(session.username, code);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke oprette nye gendannelseskoder.'
    });
  }
});

/**
 * POST /api/auth/2fa/revoke-devices
 * Nulstiller alle betroede 30-dages enheder for brugeren.
 */
authRouter.post('/2fa/revoke-devices', (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.clearCookie(TOTP_TRUST_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/api'
  });
  const status = revokeAllTrustedDevices(session.username);
  res.json({ ok: true, status });
});

/**
 * GET /api/auth/app-passwords
 * Henter brugerens Mailcow App-kodeord.
 */
authRouter.get('/app-passwords', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  if (!isAppPasswordsEnabled()) {
    res.status(403).json({ ok: false, error: 'App-kodeord er ikke aktiveret på denne server.' });
    return;
  }
  try {
    const result = await listMailcowAppPasswords(session);
    res.json({
      ok: true,
      appPasswords: result.appPasswords,
      allowedProtocols: result.allowedProtocols
    });
  } catch (err: any) {
    res.status(500).json({
      ok: false,
      error: err?.message || 'Kunne ikke hente app-kodeord fra serveren.'
    });
  }
});

/**
 * POST /api/auth/app-passwords
 * Opretter et nyt Mailcow App-kodeord til tredjeparts mail/kalender-klienter.
 */
authRouter.post('/app-passwords', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  if (!isAppPasswordsEnabled()) {
    res.status(403).json({ ok: false, error: 'App-kodeord er ikke aktiveret på denne server.' });
    return;
  }
  try {
    const result = await createMailcowAppPassword(session, {
      name: String(req.body?.name || ''),
      protocols: Array.isArray(req.body?.protocols) ? req.body.protocols.map(String) : undefined,
      customPassword:
        typeof req.body?.customPassword === 'string' ? req.body.customPassword : undefined
    });
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke oprette app-kodeord på serveren.'
    });
  }
});

/**
 * PUT /api/auth/app-passwords/:id
 * Aktiverer eller sætter et Mailcow App-kodeord på pause.
 */
authRouter.put('/app-passwords/:id', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  if (!isAppPasswordsEnabled()) {
    res.status(403).json({ ok: false, error: 'App-kodeord er ikke aktiveret på denne server.' });
    return;
  }
  try {
    const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const id = Number(rawId);
    const active = Boolean(req.body?.active);
    const appPasswords = await toggleMailcowAppPassword(session, id, active);
    res.json({ ok: true, appPasswords });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke opdatere app-kodeord på serveren.'
    });
  }
});

/**
 * DELETE /api/auth/app-passwords/:id
 * Sletter et Mailcow App-kodeord permanent.
 */
authRouter.delete('/app-passwords/:id', async (req: Request, res: Response) => {
  const session = getSessionFromCookie(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Kræver aktivt login.' });
    return;
  }
  if (!isAppPasswordsEnabled()) {
    res.status(403).json({ ok: false, error: 'App-kodeord er ikke aktiveret på denne server.' });
    return;
  }
  try {
    const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const id = Number(rawId);
    const appPasswords = await deleteMailcowAppPassword(session, id);
    res.json({ ok: true, appPasswords });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Kunne ikke slette app-kodeord på serveren.'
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
