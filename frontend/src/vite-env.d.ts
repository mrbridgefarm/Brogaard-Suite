/// <reference types="vite/client" />

export type DesktopUpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface DesktopUpdateState {
  status: DesktopUpdateStatus;
  currentVersion: string;
  latestVersion: string | null;
  releaseNotes: string | null;
  releaseUrl: string;
  progress: number;
  error: string | null;
  lastCheckedAt: string | null;
  canAutoInstall: boolean;
}

export interface DesktopAppInfo {
  version: string;
  platform: string;
  arch: string;
  mode: 'standalone' | 'remote';
  remoteUrl: string;
  minimizeToTray: boolean;
  autoCheckUpdates: boolean;
  update: DesktopUpdateState;
}

export interface DesktopNotificationClickData {
  module: 'mail' | 'calendar';
  folder?: string;
  uid?: number;
  messageId?: string;
}

export interface DesktopNotificationPayload {
  title: string;
  body?: string;
  silent?: boolean;
  data?: DesktopNotificationClickData;
}

export interface DesktopNotificationResult {
  shown: boolean;
  method: 'native' | 'balloon' | 'unsupported';
}

export interface BrogaardDesktopBridge {
  isDesktop: boolean;
  platform: string;
  getInfo: () => Promise<DesktopAppInfo>;
  checkForUpdates: () => Promise<DesktopUpdateState>;
  downloadUpdate: () => Promise<DesktopUpdateState>;
  installUpdate: () => Promise<boolean>;
  openReleasesPage: () => Promise<boolean>;
  setServerMode: (payload: {
    mode: 'standalone' | 'remote';
    remoteUrl?: string;
  }) => Promise<{ mode: 'standalone' | 'remote'; remoteUrl: string }>;
  setPreferences: (patch: {
    minimizeToTray?: boolean;
    autoCheckUpdates?: boolean;
  }) => Promise<{ minimizeToTray: boolean; autoCheckUpdates: boolean }>;
  showNotification?: (payload: DesktopNotificationPayload) => Promise<DesktopNotificationResult>;
  onUpdateStatus: (listener: (state: DesktopUpdateState) => void) => () => void;
  onNotificationClick?: (listener: (data: DesktopNotificationClickData) => void) => () => void;
}

declare global {
  interface Window {
    brogaardDesktop?: BrogaardDesktopBridge;
  }
}
