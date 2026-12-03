import type { DefaultLanguageConfig } from '../i18n';

export type SuiteModule = 'mail' | 'calendar' | 'contacts';

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

export interface SuiteAccountCapabilities {
  canChangePassword: boolean;
  canManageTempAliases: boolean;
  mailcowPortalUrl: string | null;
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
