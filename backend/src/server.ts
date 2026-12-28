import express, { type Express } from 'express';
import cors from 'cors';
import http, { type Server } from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authRouter } from './routes/auth.js';
import { mailRouter } from './routes/mail.js';
import { caldavRouter } from './routes/caldav.js';
import { carddavRouter } from './routes/carddav.js';
import { pushRouter } from './routes/push.js';
import { retentionRouter } from './routes/retention.js';
import { startWebPushBackgroundPoller } from './services/webPushService.js';
import { startScheduledMailWorker } from './services/scheduledMailService.js';
import { startRetentionBackgroundWorker } from './services/retentionService.js';
import { getEnabledModules, hasDefaultServerConfigured } from './services/sessionAuth.js';
import { resetDataDirCache } from './services/cryptoStore.js';
import {
  cleanupExpiredManagedTempAliases,
  hasConfiguredExtraTempAliasDomains,
  hasMailcowApiKey
} from './services/mailcowAdmin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface SuiteServerOptions {
  host?: string;
  port?: number;
  publicDir?: string;
  dataDir?: string;
}

export interface SuiteServerHandle {
  app: Express;
  server: Server;
  host: string;
  port: number;
  url: string;
  close: () => Promise<void>;
}

/**
 * Bygger Brogaard Suite Express-applikationen til Docker-containeren.
 */
export function createSuiteApp(options?: { publicDir?: string }): Express {
  if (process.env.ALLOW_INSECURE_TLS === 'true') {
    console.warn('[SIKKERHED] ADVARSEL: ALLOW_INSECURE_TLS=true er aktiveret. TLS-certifikater valideres ikke!');
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  }

  const app = express();

  // Skjul Express server-fingeraftryk og stol på reverse proxy (Pangolin / Traefik / Nginx) for ægte klient-IP
  app.disable('x-powered-by');
  const rawTrustProxy = (process.env.TRUST_PROXY || '').trim().toLowerCase();
  const trustProxySetting: boolean | number =
    rawTrustProxy === 'false' || rawTrustProxy === '0'
      ? false
      : rawTrustProxy === 'true'
        ? true
        : /^\d+$/.test(rawTrustProxy)
          ? Number(rawTrustProxy)
          : 2;
  app.set('trust proxy', trustProxySetting);

  // Sikkerhedsheaders på alle HTTP-svar (OWASP best practices)
  app.use((req, res, next) => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (req.secure || forwardedProto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "font-src 'self' data:",
        "connect-src 'self'",
        "frame-src 'self' blob: data:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'"
      ].join('; ')
    );
    next();
  });

  // Stram CORS: Kun samme origin i produktion (samt localhost/127.0.0.1 i dev-tilstand)
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
          return callback(null, true);
        }
        if (process.env.ALLOWED_ORIGIN && origin === process.env.ALLOWED_ORIGIN) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true
    })
  );

  // Tillad op til 25 MB payload for vedhæftede filer ved afsendelse af e-mails
  app.use(express.json({ limit: '25mb' }));

  // Healthcheck endpoint til Docker (x86_64 & ARM64)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'brogaard-suite',
      arch: process.arch,
      platform: process.platform,
      hasDefaultMailHost: hasDefaultServerConfigured(),
      enabledModules: getEnabledModules(),
      timestamp: new Date().toISOString()
    });
  });

  // Unified Suite API Routes
  app.use('/api/auth', authRouter);
  app.use('/api/mail', mailRouter);
  app.use('/api/caldav', caldavRouter);
  app.use('/api/carddav', carddavRouter);
  app.use('/api/push', pushRouter);
  app.use('/api/retention', retentionRouter);

  // I produktion (Docker) serves den byggede Vue 3 frontend
  const publicDir = options?.publicDir || path.resolve(__dirname, '../public');
  if (fs.existsSync(publicDir)) {
    app.use((req, res, next) => {
      if (
        req.path === '/' ||
        req.path === '/index.html' ||
        req.path === '/sw.js' ||
        req.path === '/push-sw.js' ||
        req.path === '/registerSW.js' ||
        req.path === '/manifest.webmanifest'
      ) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      next();
    });

    app.use(express.static(publicDir));

    // SPA fallback for alle ikke-API GET-ruter (kompatibel med Express 5)
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.sendFile(path.join(publicDir, 'index.html'));
    });
  }

  return app;
}

/**
 * Starter Brogaard Suite HTTP-serveren og returnerer port samt lukke-funktion.
 */
export async function startSuiteServer(options: SuiteServerOptions = {}): Promise<SuiteServerHandle> {
  if (options.dataDir) {
    process.env.DATA_DIR = options.dataDir;
    resetDataDirCache();
  }

  const host = options.host || '0.0.0.0';
  const requestedPort = typeof options.port === 'number' ? options.port : Number(process.env.PORT || 3000);
  const app = createSuiteApp({
    publicDir: options.publicDir
  });
  const server = http.createServer(app);

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(requestedPort, host);
  });

  const addr = server.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
  const connectHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;

  const stopWebPushPoller = startWebPushBackgroundPoller();
  const stopScheduledMailWorker = startScheduledMailWorker();
  const stopRetentionWorker = startRetentionBackgroundWorker();

  let tempAliasCleanupTimer: ReturnType<typeof setTimeout> | null = null;
  let tempAliasCleanupInterval: ReturnType<typeof setInterval> | null = null;
  if (hasMailcowApiKey() && hasConfiguredExtraTempAliasDomains()) {
    tempAliasCleanupTimer = setTimeout(() => {
      void cleanupExpiredManagedTempAliases().catch(() => {});
    }, 60 * 1000);
    tempAliasCleanupTimer.unref?.();

    tempAliasCleanupInterval = setInterval(() => {
      void cleanupExpiredManagedTempAliases().catch(() => {});
    }, 15 * 60 * 1000);
    tempAliasCleanupInterval.unref?.();
  }

  return {
    app,
    server,
    host,
    port: boundPort,
    url: `http://${connectHost}:${boundPort}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        stopWebPushPoller();
        stopScheduledMailWorker();
        stopRetentionWorker();
        if (tempAliasCleanupTimer) {
          clearTimeout(tempAliasCleanupTimer);
          tempAliasCleanupTimer = null;
        }
        if (tempAliasCleanupInterval) {
          clearInterval(tempAliasCleanupInterval);
          tempAliasCleanupInterval = null;
        }
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      })
  };
}
