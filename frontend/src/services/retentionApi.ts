export interface MailFolderRetentionRule {
  folderPath: string;
  olderThanDays: number;
  enabled: boolean;
}

export interface CalendarRetentionConfig {
  enabled: boolean;
  olderThanDays: number;
  calendarIds: string[];
}

export interface RetentionLastRunSummary {
  ranAt: string;
  source: 'scheduled' | 'manual';
  mailMovedToTrash: number;
  mailPermanentlyDeleted: number;
  calendarDeleted: number;
  errors: string[];
}

export interface UserRetentionConfigDTO {
  mailRules: MailFolderRetentionRule[];
  calendar: CalendarRetentionConfig;
  lastRun?: RetentionLastRunSummary;
  nextScheduledRunAt?: string;
}

export interface OldMailPreviewItemDTO {
  uid: number;
  subject: string;
  from: string;
  date: string;
  size: number;
  seen: boolean;
  flagged: boolean;
}

export interface OldMailScanResultDTO {
  folderPath: string;
  specialUse: 'inbox' | 'sent' | 'drafts' | 'templates' | 'trash' | 'archive' | 'junk' | 'custom';
  action: 'move_to_trash' | 'permanent_delete';
  totalCount: number;
  totalBytes: number;
  uids: number[];
  preview: OldMailPreviewItemDTO[];
  truncated: boolean;
}

export async function apiGetRetentionConfig(): Promise<UserRetentionConfigDTO> {
  const res = await fetch('/api/retention/config', {
    credentials: 'include',
    cache: 'no-store'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false || !data?.config) {
    throw new Error(data?.error || 'Kunne ikke hente oprydningsregler.');
  }
  return data.config as UserRetentionConfigDTO;
}

export async function apiSaveRetentionConfig(input: {
  mailRules: MailFolderRetentionRule[];
  calendar: CalendarRetentionConfig;
}): Promise<UserRetentionConfigDTO> {
  const res = await fetch('/api/retention/config', {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(input)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false || !data?.config) {
    throw new Error(data?.error || 'Kunne ikke gemme oprydningsregler.');
  }
  return data.config as UserRetentionConfigDTO;
}

export async function apiRunRetentionNow(): Promise<{
  summary: RetentionLastRunSummary;
  config: UserRetentionConfigDTO;
}> {
  const res = await fetch('/api/retention/run-now', {
    method: 'POST',
    credentials: 'include'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false || !data?.summary || !data?.config) {
    throw new Error(data?.error || 'Kunne ikke køre automatisk oprydning.');
  }
  return {
    summary: data.summary as RetentionLastRunSummary,
    config: data.config as UserRetentionConfigDTO
  };
}

export async function apiScanOldMails(params: {
  folderPath: string;
  beforeDateIso: string;
}): Promise<OldMailScanResultDTO> {
  const res = await fetch('/api/retention/mail/scan', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || 'Kunne ikke søge efter gamle e-mails.');
  }
  return data as OldMailScanResultDTO;
}

export async function apiExecuteOldMailCleanup(params: {
  folderPath: string;
  uids: number[];
}): Promise<{ affectedCount: number; movedToTrash: boolean; trashFolder?: string }> {
  const res = await fetch('/api/retention/mail/execute', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || 'Kunne ikke rydde op i gamle e-mails.');
  }
  return {
    affectedCount: Number(data.affectedCount || 0),
    movedToTrash: Boolean(data.movedToTrash),
    trashFolder: typeof data.trashFolder === 'string' ? data.trashFolder : undefined
  };
}
