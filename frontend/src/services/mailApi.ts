import type {
  MailFolder,
  MailHeader,
  MailDetail,
  MailQuota,
  SenderAlias,
  ScheduledMailItem,
  SieveOverview,
  SieveRule,
  SieveVacation
} from '../types/mail';

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api/mail${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP fejl ${res.status}`);
  }
  return data as T;
}

export async function fetchFoldersApi(): Promise<MailFolder[]> {
  const res = await apiRequest<{ folders: MailFolder[] }>('/folders');
  return res.folders || [];
}

export async function createFolderApi(path: string): Promise<MailFolder[]> {
  const res = await apiRequest<{ folders: MailFolder[] }>('/folders', {
    method: 'POST',
    body: JSON.stringify({ path })
  });
  return res.folders || [];
}

export async function renameFolderApi(oldPath: string, newPath: string): Promise<MailFolder[]> {
  const res = await apiRequest<{ folders: MailFolder[] }>('/folders', {
    method: 'PUT',
    body: JSON.stringify({ oldPath, newPath })
  });
  return res.folders || [];
}

export async function deleteFolderApi(path: string): Promise<MailFolder[]> {
  const res = await apiRequest<{ folders: MailFolder[] }>('/folders', {
    method: 'DELETE',
    body: JSON.stringify({ path })
  });
  return res.folders || [];
}

export async function fetchFolderMessagesApi(params: {
  folder: string;
  limit?: number;
  page?: number;
  offset?: number;
  searchQuery?: string;
  searchAllFolders?: boolean;
  onlyWithAttachments?: boolean;
  minSizeBytes?: number;
  maxSizeBytes?: number;
}): Promise<{ messages: MailHeader[]; total: number; unread: number }> {
  const res = await apiRequest<{
    messages: Omit<MailHeader, 'id'>[];
    total: number;
    unread: number;
  }>('/messages', {
    method: 'POST',
    body: JSON.stringify(params)
  });

  const messages: MailHeader[] = (res.messages || []).map((m) => ({
    ...m,
    id: `${m.folder}::${m.uid}`
  }));

  return {
    messages,
    total: res.total || 0,
    unread: res.unread || 0
  };
}

export async function fetchMessageDetailApi(
  folder: string,
  uid: number,
  markSeen = true
): Promise<MailDetail> {
  const res = await apiRequest<{ message: Omit<MailDetail, 'id'> }>('/message', {
    method: 'POST',
    body: JSON.stringify({ folder, uid, markSeen })
  });
  return {
    ...res.message,
    id: `${res.message.folder}::${res.message.uid}`
  };
}

export function getAttachmentDownloadUrl(folder: string, uid: number, attachmentId: string): string {
  const q = new URLSearchParams({
    folder,
    uid: String(uid),
    id: attachmentId
  });
  return `/api/mail/attachment?${q.toString()}`;
}

export function getAttachmentPreviewUrl(folder: string, uid: number, attachmentId: string): string {
  const q = new URLSearchParams({
    folder,
    uid: String(uid),
    id: attachmentId,
    inline: '1'
  });
  return `/api/mail/attachment?${q.toString()}`;
}

export function getRawEmlDownloadUrl(folder: string, uid: number): string {
  const q = new URLSearchParams({
    folder,
    uid: String(uid)
  });
  return `/api/mail/raw-eml?${q.toString()}`;
}

export async function sendInviteRsvpReplyApi(params: {
  rawIcs: string;
  partstat: 'ACCEPTED' | 'TENTATIVE' | 'DECLINED';
  fromEmail?: string;
  fromName?: string;
}): Promise<{ organizerEmail: string; partstat: string }> {
  return apiRequest('/rsvp-reply', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function updateFlagsApi(params: {
  folder: string;
  uids: number[];
  seen?: boolean;
  flagged?: boolean;
}): Promise<void> {
  await apiRequest('/flags', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function markAllFolderMessagesAsReadApi(
  folder: string
): Promise<{ markedCount: number }> {
  return apiRequest('/folder-mark-all-read', {
    method: 'POST',
    body: JSON.stringify({ folder })
  });
}

export async function emptyFolderApi(folder: string): Promise<{ deletedCount: number }> {
  return apiRequest('/folder-empty', {
    method: 'POST',
    body: JSON.stringify({ folder })
  });
}

export async function transferMessagesApi(params: {
  sourceFolder: string;
  targetFolder: string;
  uids: number[];
  mode: 'MOVE' | 'COPY';
}): Promise<void> {
  await apiRequest('/transfer', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function deleteMessagesApi(params: {
  folder: string;
  uids: number[];
  permanent?: boolean;
}): Promise<{ movedToTrash: boolean; trashFolder?: string }> {
  return apiRequest('/messages', {
    method: 'DELETE',
    body: JSON.stringify(params)
  });
}

export async function reportSpamStatusApi(params: {
  folder: string;
  uids: number[];
  isSpam: boolean;
}): Promise<{ targetFolder: string }> {
  return apiRequest('/spam', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function sendMailApi(params: {
  fromEmail: string;
  fromName?: string;
  saveAlias?: boolean;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  textBody: string;
  htmlBody?: string;
  inReplyTo?: string;
  references?: string[];
  replyFolder?: string;
  replyUid?: number;
  replaceDraft?: { folder: string; uid: number };
  attachments?: Array<{
    filename: string;
    contentType: string;
    contentBase64: string;
  }>;
}): Promise<{ messageId: string; aliases: SenderAlias[] }> {
  return apiRequest('/send', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function fetchScheduledMailsApi(): Promise<ScheduledMailItem[]> {
  const res = await apiRequest<{ items: ScheduledMailItem[] }>('/scheduled');
  return res.items || [];
}

export async function scheduleMailApi(params: {
  sendAt: string;
  fromEmail: string;
  fromName?: string;
  saveAlias?: boolean;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  textBody: string;
  htmlBody?: string;
  inReplyTo?: string;
  references?: string[];
  replyFolder?: string;
  replyUid?: number;
  replaceDraft?: { folder: string; uid: number };
  attachments?: Array<{
    filename: string;
    contentType: string;
    contentBase64: string;
  }>;
}): Promise<ScheduledMailItem> {
  const res = await apiRequest<{ item: ScheduledMailItem }>('/schedule', {
    method: 'POST',
    body: JSON.stringify(params)
  });
  return res.item;
}

export async function cancelScheduledMailApi(id: string): Promise<boolean> {
  const res = await apiRequest<{ deleted: boolean }>(`/scheduled/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
  return Boolean(res.deleted);
}

export async function sendScheduledMailNowApi(id: string): Promise<boolean> {
  const res = await apiRequest<{ sent: boolean }>(`/scheduled/${encodeURIComponent(id)}/send-now`, {
    method: 'POST'
  });
  return Boolean(res.sent);
}

export async function saveDraftApi(params: {
  fromEmail: string;
  fromName?: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  textBody: string;
  htmlBody?: string;
  inReplyTo?: string;
  references?: string[];
  replaceDraft?: { folder: string; uid: number };
  attachments?: Array<{
    filename: string;
    contentType: string;
    contentBase64: string;
  }>;
}): Promise<{ folder: string; uid?: number }> {
  return apiRequest('/drafts', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function fetchAliasesApi(): Promise<SenderAlias[]> {
  const res = await apiRequest<{ aliases: SenderAlias[] }>('/aliases');
  return res.aliases || [];
}

export async function syncMailcowAliasesApi(options?: {
  clearDismissed?: boolean;
}): Promise<{
  aliases: SenderAlias[];
  discoveredCount: number;
  sources: { sogoDav: boolean; mailcowApi: boolean };
}> {
  const res = await apiRequest<{
    aliases: SenderAlias[];
    discoveredCount: number;
    sources: { sogoDav: boolean; mailcowApi: boolean };
  }>('/aliases/sync', {
    method: 'POST',
    body: JSON.stringify({ clearDismissed: options?.clearDismissed ?? true })
  });
  return {
    aliases: res.aliases || [],
    discoveredCount: Number(res.discoveredCount || 0),
    sources: res.sources || { sogoDav: false, mailcowApi: false }
  };
}

export async function upsertAliasApi(params: {
  id?: string;
  email: string;
  displayName?: string;
  signature?: string;
  isDefault?: boolean;
}): Promise<SenderAlias[]> {
  const res = await apiRequest<{ aliases: SenderAlias[] }>('/aliases', {
    method: 'POST',
    body: JSON.stringify(params)
  });
  return res.aliases || [];
}

export async function deleteAliasApi(id: string): Promise<SenderAlias[]> {
  const res = await apiRequest<{ aliases: SenderAlias[] }>(`/aliases/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
  return res.aliases || [];
}

export async function fetchTempAliasesApi(): Promise<{
  aliases: import('../types/mail').TempAlias[];
  domains: string[];
}> {
  const res = await apiRequest<{
    aliases: import('../types/mail').TempAlias[];
    domains: string[];
  }>('/temp-aliases');
  return {
    aliases: res.aliases || [],
    domains: res.domains || []
  };
}

export async function createTempAliasApi(params: {
  domain?: string;
  validityHours?: number;
  description?: string;
  permanent?: boolean;
}): Promise<{
  aliases: import('../types/mail').TempAlias[];
  domains: string[];
  createdAddress: string | null;
}> {
  const res = await apiRequest<{
    aliases: import('../types/mail').TempAlias[];
    domains: string[];
    createdAddress: string | null;
  }>('/temp-aliases', {
    method: 'POST',
    body: JSON.stringify(params)
  });
  return {
    aliases: res.aliases || [],
    domains: res.domains || [],
    createdAddress: res.createdAddress || null
  };
}

export async function extendTempAliasApi(params: {
  address: string;
  validityHours?: number;
  permanent?: boolean;
}): Promise<{
  aliases: import('../types/mail').TempAlias[];
  domains: string[];
}> {
  const res = await apiRequest<{
    aliases: import('../types/mail').TempAlias[];
    domains: string[];
  }>('/temp-aliases', {
    method: 'PUT',
    body: JSON.stringify(params)
  });
  return {
    aliases: res.aliases || [],
    domains: res.domains || []
  };
}

export async function deleteTempAliasApi(address: string): Promise<{
  aliases: import('../types/mail').TempAlias[];
  domains: string[];
}> {
  const res = await apiRequest<{
    aliases: import('../types/mail').TempAlias[];
    domains: string[];
  }>(`/temp-aliases/${encodeURIComponent(address)}`, {
    method: 'DELETE'
  });
  return {
    aliases: res.aliases || [],
    domains: res.domains || []
  };
}

export async function fetchSieveOverviewApi(): Promise<SieveOverview> {
  const res = await apiRequest<{ overview: SieveOverview }>('/sieve');
  return res.overview;
}

export async function fetchSpecificSieveScriptApi(
  scriptName: string
): Promise<{
  scriptName: string;
  rawScript: string;
  rules: SieveRule[];
  vacation?: SieveVacation;
}> {
  return apiRequest(`/sieve?script=${encodeURIComponent(scriptName)}`);
}

export async function saveSieveApi(params: {
  scriptName?: string;
  rules?: SieveRule[];
  vacation?: SieveVacation;
  rawScript?: string;
}): Promise<SieveOverview> {
  const res = await apiRequest<{ overview: SieveOverview }>('/sieve', {
    method: 'POST',
    body: JSON.stringify(params)
  });
  return res.overview;
}

export async function fetchMailQuotaApi(): Promise<MailQuota> {
  const res = await apiRequest<{ quota: MailQuota }>('/quota');
  return res.quota;
}
