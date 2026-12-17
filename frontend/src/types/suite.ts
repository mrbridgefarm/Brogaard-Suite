import type { DefaultLanguageConfig } from '../i18n';

export type SuiteModule = 'mail' | 'calendar' | 'contacts';

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
  type: 'info' | 'success' | 'warning' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export interface SuiteAccountCapabilities {
  canChangePassword: boolean;
  canManageTempAliases: boolean;
  canManageAppPasswords: boolean;
  twoFactorEnabled: boolean;
  mailcowPortalUrl: string | null;
}

export interface TwoFactorStatus {
  enabled: boolean;
  enabledAt: string | null;
  remainingBackupCodes: number;
  trustedDeviceCount: number;
}

export interface MailcowAppPassword {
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

export interface PasswordPolicy {
  minLength: number;
  requireChars: boolean;
  requireLowerUpper: boolean;
  requireNumbers: boolean;
  requireSpecialChars: boolean;
}

export interface SuiteConfig {
  hasDefaultServer: boolean;
  enabledModules: SuiteModule[];
  defaultLanguage?: DefaultLanguageConfig;
  sogoUrl: string | null;
}
