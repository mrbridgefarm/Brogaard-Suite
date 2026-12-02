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
  onUpdateStatus: (listener: (state: DesktopUpdateState) => void) => () => void;
}

declare global {
  interface Window {
    brogaardDesktop?: BrogaardDesktopBridge;
  }
}
