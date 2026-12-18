import type { MailFolder, SenderAlias } from '../types/mail';
import type { CalendarSource } from '../types/calendar';
import type {
  SuiteConfig,
  SuiteModule,
  SuiteAccountCapabilities,
  PasswordPolicy,
  TwoFactorStatus,
  MailcowAppPassword
} from '../types/suite';
import type { DefaultLanguageConfig } from '../i18n';

export interface CustomThemeConfig {
  accentColor: string;
  surfaceColor: string;
  borderColor: string;
  wallpaperVersion?: number;
}

export interface UserSuitePreferences {
  themeId: string;
  animationsEnabled?: boolean;
  glassTransparency?: number;
  sendDelaySeconds?: 0 | 6 | 10;
  customTheme?: CustomThemeConfig;
}

export interface SuiteSessionResponse {
  ok: boolean;
  authenticated: boolean;
  username?: string;
  aliases?: SenderAlias[];
  preferences?: UserSuitePreferences;
  capabilities?: SuiteAccountCapabilities;
  networkError?: boolean;
}

export interface SuiteLoginSuccessResponse {
  ok: boolean;
  requiresTwoFactor?: false;
  username: string;
  folders: MailFolder[];
  aliases: SenderAlias[];
  calendars: Omit<CalendarSource, 'visible'>[];
  nameOverrides?: Record<string, string>;
  dismissedSharedCount?: number;
  caldavReady: boolean;
  preferences?: UserSuitePreferences;
  capabilities?: SuiteAccountCapabilities;
  error?: string;
}

export interface SuiteLoginTwoFactorChallengeResponse {
  ok: boolean;
  requiresTwoFactor: true;
  challengeId: string;
  username: string;
}

export type SuiteLoginResponse =
  | SuiteLoginSuccessResponse
  | SuiteLoginTwoFactorChallengeResponse;

export async function apiGetSuiteConfig(): Promise<SuiteConfig & { networkError?: boolean }> {
  try {
    const res = await fetch('/api/auth/config', { credentials: 'include', cache: 'no-store' });
    if (!res.ok) {
      return {
        hasDefaultServer: true,
        enabledModules: ['mail', 'calendar', 'contacts'],
        sogoUrl: null,
        networkError: true
      };
    }
    const data = await res.json();
    const modules = Array.isArray(data?.enabledModules)
      ? (data.enabledModules as SuiteModule[])
      : (['mail', 'calendar', 'contacts'] as SuiteModule[]);
    const rawLang = typeof data?.defaultLanguage === 'string' ? data.defaultLanguage.toLowerCase() : '';
    const defaultLanguage: DefaultLanguageConfig =
      rawLang === 'en' ? 'en' : rawLang === 'auto' ? 'auto' : 'da';
    return {
      hasDefaultServer: Boolean(data?.hasDefaultServer),
      enabledModules: modules.length > 0 ? modules : ['mail', 'calendar', 'contacts'],
      defaultLanguage,
      sogoUrl: typeof data?.sogoUrl === 'string' && data.sogoUrl ? data.sogoUrl : null
    };
  } catch {
    return {
      hasDefaultServer: true,
      enabledModules: ['mail', 'calendar', 'contacts'],
      sogoUrl: null,
      networkError: true
    };
  }
}

export async function apiGetSuiteSession(): Promise<SuiteSessionResponse> {
  try {
    const res = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' });
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      return { ok: false, authenticated: false, networkError: true };
    }
    const data = await res.json();
    return {
      ok: Boolean(data?.ok),
      authenticated: Boolean(data?.authenticated),
      username: data?.username || '',
      aliases: Array.isArray(data?.aliases) ? data.aliases : [],
      preferences:
        data?.preferences && typeof data.preferences === 'object'
          ? (data.preferences as UserSuitePreferences)
          : undefined,
      capabilities:
        data?.capabilities && typeof data.capabilities === 'object'
          ? (data.capabilities as SuiteAccountCapabilities)
          : undefined
    };
  } catch {
    return { ok: false, authenticated: false, networkError: true };
  }
}

export async function apiCheckMailcowStatus(): Promise<{
  reachable: boolean;
  serverUnreachable?: boolean;
}> {
  try {
    const res = await fetch('/api/auth/mailcow-status', {
      credentials: 'include',
      cache: 'no-store'
    });
    if (!res.ok) {
      return { reachable: false, serverUnreachable: true };
    }
    const data = await res.json();
    return {
      reachable: Boolean(data?.reachable)
    };
  } catch {
    return { reachable: false, serverUnreachable: true };
  }
}

export async function apiLoginSuite(params: {
  username: string;
  password: string;
  serverHost?: string;
  imapHost?: string;
  imapPort?: number;
  imapSecure?: boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  caldavUrl?: string;
}): Promise<SuiteLoginResponse> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Login mislykkedes. Kontrollér e-mail og adgangskode.');
  }
  return data as SuiteLoginResponse;
}

export async function apiUpdateUserPreferences(patch: {
  themeId?: string;
  animationsEnabled?: boolean;
  glassTransparency?: number;
  sendDelaySeconds?: 0 | 6 | 10;
  customTheme?: Partial<Pick<CustomThemeConfig, 'accentColor' | 'surfaceColor' | 'borderColor'>>;
}): Promise<UserSuitePreferences | null> {
  try {
    const res = await fetch('/api/auth/preferences', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(patch)
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.preferences && typeof data.preferences === 'object'
      ? (data.preferences as UserSuitePreferences)
      : null;
  } catch {
    return null;
  }
}

export async function apiUploadCustomWallpaper(
  dataUrl: string,
  activate = true
): Promise<UserSuitePreferences> {
  const res = await fetch('/api/auth/preferences/custom-wallpaper', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ dataUrl, activate })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false || !data?.preferences) {
    throw new Error(data?.error || 'Kunne ikke uploade baggrundsbillede.');
  }
  return data.preferences as UserSuitePreferences;
}

export async function apiDeleteCustomWallpaper(): Promise<UserSuitePreferences> {
  const res = await fetch('/api/auth/preferences/custom-wallpaper', {
    method: 'DELETE',
    credentials: 'include'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false || !data?.preferences) {
    throw new Error(data?.error || 'Kunne ikke fjerne baggrundsbillede.');
  }
  return data.preferences as UserSuitePreferences;
}

export async function apiGetPasswordPolicy(): Promise<PasswordPolicy> {
  const fallback: PasswordPolicy = {
    minLength: 12,
    requireChars: true,
    requireLowerUpper: true,
    requireNumbers: true,
    requireSpecialChars: true
  };
  try {
    const res = await fetch('/api/auth/password-policy', {
      credentials: 'include',
      cache: 'no-store'
    });
    if (!res.ok) return fallback;
    const data = await res.json().catch(() => null);
    if (!data?.policy || typeof data.policy !== 'object') return fallback;
    return {
      minLength:
        typeof data.policy.minLength === 'number' && data.policy.minLength >= 3
          ? data.policy.minLength
          : fallback.minLength,
      requireChars: Boolean(data.policy.requireChars),
      requireLowerUpper: Boolean(data.policy.requireLowerUpper),
      requireNumbers: Boolean(data.policy.requireNumbers),
      requireSpecialChars: Boolean(data.policy.requireSpecialChars)
    };
  } catch {
    return fallback;
  }
}

export async function apiChangePassword(params: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<void> {
  const res = await fetch('/api/auth/change-password', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Kunne ikke ændre adgangskode.');
  }
}

export async function apiVerifyTwoFactorLogin(params: {
  challengeId: string;
  code: string;
  trustDevice: boolean;
}): Promise<SuiteLoginResponse> {
  const res = await fetch('/api/auth/login/verify-2fa', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Ugyldig 2FA-kode.');
  }
  return data as SuiteLoginResponse;
}

export async function apiGet2faStatus(): Promise<TwoFactorStatus> {
  const res = await fetch('/api/auth/2fa/status', {
    credentials: 'include',
    cache: 'no-store'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Kunne ikke hente 2FA-status.');
  }
  return data.status as TwoFactorStatus;
}

export async function apiStart2faSetup(): Promise<{
  secret: string;
  otpauthUri: string;
  qrDataUrl: string;
}> {
  const res = await fetch('/api/auth/2fa/setup', {
    method: 'POST',
    credentials: 'include'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Kunne ikke starte 2FA-opsætning.');
  }
  return {
    secret: String(data.secret || ''),
    otpauthUri: String(data.otpauthUri || ''),
    qrDataUrl: String(data.qrDataUrl || '')
  };
}

export async function apiEnable2fa(code: string): Promise<{
  backupCodes: string[];
  status: TwoFactorStatus;
}> {
  const res = await fetch('/api/auth/2fa/enable', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ code })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Kunne ikke aktivere 2FA.');
  }
  return {
    backupCodes: Array.isArray(data.backupCodes) ? data.backupCodes : [],
    status: data.status as TwoFactorStatus
  };
}

export async function apiDisable2fa(params: {
  currentPassword: string;
  code: string;
}): Promise<TwoFactorStatus> {
  const res = await fetch('/api/auth/2fa/disable', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Kunne ikke slå 2FA fra.');
  }
  return data.status as TwoFactorStatus;
}

export async function apiRegenerate2faBackupCodes(code: string): Promise<{
  backupCodes: string[];
  status: TwoFactorStatus;
}> {
  const res = await fetch('/api/auth/2fa/backup-codes', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ code })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Kunne ikke oprette nye gendannelseskoder.');
  }
  return {
    backupCodes: Array.isArray(data.backupCodes) ? data.backupCodes : [],
    status: data.status as TwoFactorStatus
  };
}

export async function apiRevoke2faTrustedDevices(): Promise<TwoFactorStatus> {
  const res = await fetch('/api/auth/2fa/revoke-devices', {
    method: 'POST',
    credentials: 'include'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Kunne ikke fjerne betroede enheder.');
  }
  return data.status as TwoFactorStatus;
}

export async function apiFetchAppPasswords(): Promise<{
  appPasswords: MailcowAppPassword[];
  allowedProtocols: string[];
}> {
  const res = await fetch('/api/auth/app-passwords', {
    credentials: 'include',
    cache: 'no-store'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Kunne ikke hente app-kodeord.');
  }
  return {
    appPasswords: Array.isArray(data.appPasswords) ? (data.appPasswords as MailcowAppPassword[]) : [],
    allowedProtocols: Array.isArray(data.allowedProtocols)
      ? data.allowedProtocols.map(String)
      : ['imap_access', 'smtp_access', 'dav_access', 'eas_access', 'sieve_access', 'pop3_access']
  };
}

export async function apiCreateAppPassword(params: {
  name: string;
  protocols: string[];
  customPassword?: string;
}): Promise<{
  appPasswords: MailcowAppPassword[];
  allowedProtocols?: string[];
  createdPassword: string;
  createdName: string;
}> {
  const res = await fetch('/api/auth/app-passwords', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Kunne ikke oprette app-kodeord.');
  }
  return {
    appPasswords: Array.isArray(data.appPasswords) ? (data.appPasswords as MailcowAppPassword[]) : [],
    allowedProtocols: Array.isArray(data.allowedProtocols) ? data.allowedProtocols.map(String) : undefined,
    createdPassword: String(data.createdPassword || ''),
    createdName: String(data.createdName || params.name)
  };
}

export async function apiToggleAppPassword(
  id: number,
  active: boolean
): Promise<MailcowAppPassword[]> {
  const res = await fetch(`/api/auth/app-passwords/${encodeURIComponent(String(id))}`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ active })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Kunne ikke opdatere app-kodeord.');
  }
  return Array.isArray(data.appPasswords) ? (data.appPasswords as MailcowAppPassword[]) : [];
}

export async function apiDeleteAppPassword(id: number): Promise<MailcowAppPassword[]> {
  const res = await fetch(`/api/auth/app-passwords/${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
    credentials: 'include'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Kunne ikke slette app-kodeord.');
  }
  return Array.isArray(data.appPasswords) ? (data.appPasswords as MailcowAppPassword[]) : [];
}

export async function apiLogoutSuite(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include'
  }).catch(() => {});
}
