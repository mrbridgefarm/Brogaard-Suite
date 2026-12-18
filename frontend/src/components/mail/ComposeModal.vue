<script setup lang="ts">
import { ref, watch, computed, nextTick, onMounted, onUnmounted } from 'vue';
import DOMPurify from 'dompurify';
import {
  Send,
  X,
  Paperclip,
  AtSign,
  Plus,
  Check,
  Save,
  Trash2,
  User,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link,
  Eraser,
  FileCode,
  FileText,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Clock,
  AlertTriangle
} from 'lucide-vue-next';
import { useMailStore, type UndoComposeRestoreSnapshot } from '../../stores/mailStore';
import { useContactsStore } from '../../stores/contactsStore';
import { useI18n } from '../../i18n';
import type { MailTemplate } from '../../types/mail';

const store = useMailStore();
const contactsStore = useContactsStore();
const { dateLocale, L } = useI18n();

const selectedAliasEmail = ref('');
const customAliasMode = ref(false);
const customFromEmail = ref('');
const customFromName = ref('');
const rememberNewAlias = ref(true);

const toInput = ref('');
const ccInput = ref('');
const bccInput = ref('');
const showCcBcc = ref(false);
const subject = ref('');
const activeAutocompleteField = ref<'to' | 'cc' | 'bcc' | null>(null);

const useRichHtml = ref(true);
const richEditorRef = ref<HTMLDivElement | null>(null);
const textBody = ref('');

const inReplyTo = ref<string | undefined>(undefined);
const references = ref<string[]>([]);
const replyFolder = ref<string | undefined>(undefined);
const replyUid = ref<number | undefined>(undefined);
const draftRef = ref<{ folder: string; uid: number } | undefined>(undefined);

interface LocalComposeRecoveryDraft {
  savedAt: string;
  fromEmail: string;
  fromName: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  text: string;
  html: string;
  useRichHtml: boolean;
}

const pendingRecoveryDraft = ref<LocalComposeRecoveryDraft | null>(null);
const showTemplatesMenu = ref(false);
const newTemplateName = ref('');
const mailTemplates = ref<MailTemplate[]>([]);

function getTemplatesStorageKey(): string {
  return `brogaard_mail_templates_v1_${(store.username || 'anon').toLowerCase().trim()}`;
}

function loadMailTemplates(): MailTemplate[] {
  try {
    const raw = localStorage.getItem(getTemplatesStorageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.name && typeof t.body === 'string') : [];
  } catch {
    return [];
  }
}

function persistMailTemplates(list: MailTemplate[]) {
  mailTemplates.value = list;
  try {
    localStorage.setItem(getTemplatesStorageKey(), JSON.stringify(list));
  } catch {
    // Ignorér
  }
}

async function applyMailTemplate(tpl: MailTemplate) {
  showTemplatesMenu.value = false;
  if (!subject.value.trim() && tpl.subject.trim()) {
    subject.value = tpl.subject.trim();
  }
  if (useRichHtml.value && richEditorRef.value) {
    richEditorRef.value.focus();
    const htmlSnippet = plainTextToHtml(tpl.body);
    if (!document.execCommand('insertHTML', false, htmlSnippet)) {
      richEditorRef.value.innerHTML = `${htmlSnippet}<br>${richEditorRef.value.innerHTML}`;
    }
  } else {
    textBody.value = textBody.value ? `${tpl.body}\n\n${textBody.value}` : tpl.body;
  }
  markDirtyAndScheduleAutoSave();
}

function saveCurrentAsTemplate() {
  const cleanName = newTemplateName.value.trim();
  const content = collectEditorContent();
  if (!cleanName || !content.text.trim()) {
    store.notify(
      L('Mangler navn eller tekst', 'Missing name or text'),
      L('Skriv et skabelon-navn og lidt brødtekst først.', 'Enter a template name and some message text first.'),
      'warning'
    );
    return;
  }
  const tpl: MailTemplate = {
    id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    subject: subject.value.trim(),
    body: content.text.trim()
  };
  persistMailTemplates([tpl, ...mailTemplates.value.slice(0, 29)]);
  newTemplateName.value = '';
  store.notify(L('Skabelon gemt', 'Template saved'), `"${tpl.name}"`, 'success');
}

function deleteMailTemplate(id: string) {
  persistMailTemplates(mailTemplates.value.filter((t) => t.id !== id));
}

const autoSaveStatus = ref<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle');
const lastAutoSavedAt = ref('');
const isDirty = ref(false);
let autoSaveTimer: number | null = null;
let localRecoveryTimer: number | null = null;
let activeAutoSavePromise: Promise<boolean> | null = null;
let pendingAutoSaveAgain = false;
let isSuppressingAutoSave = false;
let baselineSnapshot = '';

function getLocalRecoveryStorageKey(): string {
  return `brogaard_suite_compose_recovery_v1_${(store.username || 'anon').toLowerCase().trim()}`;
}

function clearLocalRecoveryTimer() {
  if (localRecoveryTimer !== null) {
    window.clearTimeout(localRecoveryTimer);
    localRecoveryTimer = null;
  }
}

function saveLocalRecoveryBackup() {
  clearLocalRecoveryTimer();
  try {
    const fromEmail = customAliasMode.value
      ? customFromEmail.value.trim()
      : selectedAliasEmail.value.trim();
    const rawHtml = useRichHtml.value && richEditorRef.value ? richEditorRef.value.innerHTML : '';
    const content = collectEditorContent();
    const payload: LocalComposeRecoveryDraft = {
      savedAt: new Date().toISOString(),
      fromEmail,
      fromName: customFromName.value.trim(),
      to: toInput.value,
      cc: ccInput.value,
      bcc: bccInput.value,
      subject: subject.value,
      text: content.text,
      html: rawHtml.length <= 200_000 ? rawHtml : '',
      useRichHtml: useRichHtml.value
    };
    localStorage.setItem(getLocalRecoveryStorageKey(), JSON.stringify(payload));
  } catch {
    // Ignorér hvis localStorage er fuld eller utilgængelig
  }
}

function clearLocalRecoveryBackup() {
  clearLocalRecoveryTimer();
  pendingRecoveryDraft.value = null;
  try {
    localStorage.removeItem(getLocalRecoveryStorageKey());
  } catch {
    // Ignorér
  }
}

function loadLocalRecoveryBackup(): LocalComposeRecoveryDraft | null {
  try {
    const raw = localStorage.getItem(getLocalRecoveryStorageKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalComposeRecoveryDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    const hasContent = Boolean(
      parsed.to?.trim() ||
        parsed.cc?.trim() ||
        parsed.bcc?.trim() ||
        parsed.subject?.trim() ||
        parsed.text?.trim() ||
        parsed.html?.includes('<img')
    );
    if (!hasContent) return null;
    return {
      savedAt: String(parsed.savedAt || ''),
      fromEmail: String(parsed.fromEmail || ''),
      fromName: String(parsed.fromName || ''),
      to: String(parsed.to || ''),
      cc: String(parsed.cc || ''),
      bcc: String(parsed.bcc || ''),
      subject: String(parsed.subject || ''),
      text: String(parsed.text || ''),
      html: String(parsed.html || ''),
      useRichHtml: parsed.useRichHtml !== false
    };
  } catch {
    return null;
  }
}

const attachmentInputRef = ref<HTMLInputElement | null>(null);
const missingAttachmentPrompt = ref<null | { mode: 'send' | 'schedule'; sendAtIso?: string }>(null);
const showSchedulePopover = ref(false);
const customScheduleLocal = ref('');

const attachments = ref<
  Array<{
    filename: string;
    contentType: string;
    contentBase64: string;
    size: number;
  }>
>([]);

const activeAliasObj = computed(() =>
  store.aliases.find(
    (a) => a.email.toLowerCase().trim() === selectedAliasEmail.value.toLowerCase().trim()
  )
);

function getActiveToken(raw: string): string {
  const parts = raw.split(/[,;]/);
  return (parts[parts.length - 1] || '').trim();
}

const autocompleteSuggestions = computed(() => {
  if (!activeAutocompleteField.value) return [];
  const val =
    activeAutocompleteField.value === 'to'
      ? toInput.value
      : activeAutocompleteField.value === 'cc'
        ? ccInput.value
        : bccInput.value;
  const token = getActiveToken(val);
  if (!token) return [];
  return contactsStore.searchContactsForAutocomplete(token, 7);
});

function selectAutocompleteContact(
  field: 'to' | 'cc' | 'bcc',
  item: { name: string; email: string }
) {
  const formatted = item.name ? `${item.name} <${item.email}>` : item.email;
  const current =
    field === 'to' ? toInput.value : field === 'cc' ? ccInput.value : bccInput.value;
  const lastSep = Math.max(current.lastIndexOf(','), current.lastIndexOf(';'));
  const prefix = lastSep >= 0 ? `${current.slice(0, lastSep + 1)} ` : '';
  const updated = `${prefix}${formatted}, `;

  if (field === 'to') toInput.value = updated;
  else if (field === 'cc') ccInput.value = updated;
  else bccInput.value = updated;

  activeAutocompleteField.value = null;
  markDirtyAndScheduleAutoSave();
}

function handleAutocompleteBlur() {
  window.setTimeout(() => {
    activeAutocompleteField.value = null;
  }, 160);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function plainTextToHtml(plain: string): string {
  return escapeHtml(plain).replace(/\n/g, '<br>');
}

function htmlToPlainText(html: string): string {
  const tmp = document.createElement('div');
  tmp.innerHTML = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/li>/gi, '\n');
  return (tmp.textContent || tmp.innerText || '').trim();
}

function extractEditableDraftHtml(rawHtml: string): string {
  const clean = DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form']
  });
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  const firstChild = doc.body.firstElementChild as HTMLElement | null;
  if (
    firstChild &&
    doc.body.children.length === 1 &&
    firstChild.tagName === 'DIV' &&
    firstChild.getAttribute('style')?.includes('font-family:')
  ) {
    return firstChild.innerHTML;
  }
  return doc.body.innerHTML;
}

function formatDraftAddresses(list?: Array<{ name: string; address: string }>): string {
  if (!list || list.length === 0) return '';
  return list
    .filter((a) => Boolean(a.address?.trim()))
    .map((a) => {
      const cleanName = (a.name || '').replace(/[,;"]/g, ' ').replace(/\s+/g, ' ').trim();
      const cleanAddr = a.address.trim();
      return cleanName ? `${cleanName} <${cleanAddr}>` : cleanAddr;
    })
    .join(', ');
}

function detectBestAliasForMessage(): string {
  const src = store.composeSourceMessage;
  if (src && store.composeMode !== 'NEW') {
    const recipientEmails = [...(src.to || []), ...(src.cc || [])].map((a) =>
      a.address.toLowerCase().trim()
    );
    const matched = store.aliases.find((alias) =>
      recipientEmails.includes(alias.email.toLowerCase().trim())
    );
    if (matched) return matched.email;
  }
  return store.defaultAlias?.email || store.username || '';
}

watch(
  () =>
    [
      store.isComposeModalOpen,
      store.composeMode,
      store.composeSourceMessage,
      store.composePrefill
    ] as const,
  async ([isOpen]) => {
    if (!isOpen) {
      clearAutoSaveTimer();
      clearLocalRecoveryTimer();
      pendingAutoSaveAgain = false;
      pendingRecoveryDraft.value = null;
      isDirty.value = false;
      return;
    }

    isSuppressingAutoSave = true;
    clearAutoSaveTimer();
    clearLocalRecoveryTimer();
    pendingAutoSaveAgain = false;
    pendingRecoveryDraft.value = null;
    showTemplatesMenu.value = false;
    missingAttachmentPrompt.value = null;
    showSchedulePopover.value = false;
    mailTemplates.value = loadMailTemplates();

    // Hvis brugeren trykkede "Fortryd afsendelse", genskabes hele beskeden straks
    if (store.pendingUndoComposeRestore) {
      const snap = store.pendingUndoComposeRestore;
      store.pendingUndoComposeRestore = null;
      customAliasMode.value = snap.customAliasMode;
      selectedAliasEmail.value = snap.customAliasMode
        ? store.defaultAlias?.email || store.username || ''
        : snap.fromEmail;
      customFromEmail.value = snap.customAliasMode ? snap.fromEmail : '';
      customFromName.value = snap.fromName;
      toInput.value = snap.to;
      ccInput.value = snap.cc;
      bccInput.value = snap.bcc;
      showCcBcc.value = Boolean(snap.cc.length > 0 || snap.bcc.length > 0);
      subject.value = snap.subject;
      useRichHtml.value = snap.useRichHtml;
      textBody.value = snap.textBody;
      attachments.value = snap.attachments.map((a) => ({ ...a }));
      inReplyTo.value = snap.inReplyTo;
      references.value = [...snap.references];
      replyFolder.value = snap.replyFolder;
      replyUid.value = snap.replyUid;
      draftRef.value = snap.draftRef ? { ...snap.draftRef } : undefined;
      await nextTick();
      if (useRichHtml.value && richEditorRef.value) {
        richEditorRef.value.innerHTML =
          snap.htmlBody || plainTextToHtml(snap.textBody);
      }
      autoSaveStatus.value = 'idle';
      lastAutoSavedAt.value = '';
      isDirty.value = true;
      baselineSnapshot = '';
      isSuppressingAutoSave = false;
      return;
    }

    customAliasMode.value = false;
    customFromEmail.value = '';
    attachments.value = [];
    activeAutocompleteField.value = null;
    draftRef.value = undefined;

    const bestEmail = detectBestAliasForMessage();
    selectedAliasEmail.value = bestEmail;
    const aliasObj = store.aliases.find(
      (a) => a.email.toLowerCase().trim() === bestEmail.toLowerCase().trim()
    );
    customFromName.value = aliasObj?.displayName || '';

    const src = store.composeSourceMessage;
    const mode = store.composeMode;
    const prefill = store.composePrefill;
    const sig = aliasObj?.signature ? `\n\n-- \n${aliasObj.signature}` : '';
    let initialRichHtml: string | null = null;

    if (src && mode === 'DRAFT') {
      draftRef.value = { folder: src.folder, uid: src.uid };

      const draftSender = src.from?.[0];
      if (draftSender?.address) {
        const senderLower = draftSender.address.toLowerCase().trim();
        const matchedAlias = store.aliases.find(
          (a) => a.email.toLowerCase().trim() === senderLower
        );
        if (matchedAlias || senderLower === store.username.toLowerCase().trim()) {
          selectedAliasEmail.value = matchedAlias ? matchedAlias.email : draftSender.address.trim();
          customFromName.value = draftSender.name || matchedAlias?.displayName || '';
        } else {
          customAliasMode.value = true;
          customFromEmail.value = draftSender.address.trim();
          customFromName.value = draftSender.name || '';
        }
      }

      toInput.value = formatDraftAddresses(src.to);
      ccInput.value = formatDraftAddresses(src.cc);
      bccInput.value = formatDraftAddresses(src.bcc);
      showCcBcc.value = Boolean(ccInput.value.length > 0 || bccInput.value.length > 0);
      subject.value =
        src.subject === '(Kladde uden emne)' ||
        src.subject === '(Intet emne)' ||
        src.subject === '(Draft without subject)' ||
        src.subject === '(No subject)'
          ? ''
          : src.subject || '';
      textBody.value = src.textBody || '';
      if (src.htmlBody?.trim()) {
        initialRichHtml = extractEditableDraftHtml(src.htmlBody);
        if (!textBody.value.trim()) {
          textBody.value = htmlToPlainText(initialRichHtml);
        }
      }

      inReplyTo.value = src.inReplyTo;
      references.value = src.references || [];
      replyFolder.value = undefined;
      replyUid.value = undefined;

      attachments.value = (src.attachments || [])
        .filter((a) => !a.isInline && Boolean(a.contentBase64))
        .map((a) => ({
          filename: a.filename,
          contentType: a.contentType,
          contentBase64: a.contentBase64 as string,
          size: a.size
        }));
    } else if (!src || mode === 'NEW') {
      toInput.value = prefill?.to?.join(', ') || '';
      ccInput.value = prefill?.cc?.join(', ') || '';
      bccInput.value = prefill?.bcc?.join(', ') || '';
      showCcBcc.value = ccInput.value.length > 0 || bccInput.value.length > 0;
      subject.value = prefill?.subject || '';
      textBody.value = prefill?.textBody
        ? `${prefill.textBody}\n${sig}`
        : sig
          ? `\n${sig}`
          : '';
      inReplyTo.value = undefined;
      references.value = [];
      replyFolder.value = undefined;
      replyUid.value = undefined;

      const hasPrefillContent = Boolean(
        prefill?.to?.length ||
          prefill?.cc?.length ||
          prefill?.bcc?.length ||
          prefill?.subject ||
          prefill?.textBody
      );
      if (!hasPrefillContent) {
        pendingRecoveryDraft.value = loadLocalRecoveryBackup();
      }
    } else {
      const quotedDate = new Date(src.date).toLocaleString(dateLocale.value);
      const quotedSender = src.from[0]
        ? src.from[0].name
          ? `${src.from[0].name} <${src.from[0].address}>`
          : src.from[0].address
        : L('Afsender', 'Sender');
      const quotedText = (src.textBody || '')
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');

      if (mode === 'REPLY' || mode === 'REPLY_ALL') {
        const replyTarget = src.replyTo && src.replyTo.length > 0 ? src.replyTo : src.from;
        toInput.value = replyTarget.map((a) => a.address).join(', ');

        if (mode === 'REPLY_ALL') {
          const myEmails = new Set(store.aliases.map((a) => a.email.toLowerCase().trim()));
          myEmails.add(store.username.toLowerCase().trim());
          const extraCc = [...(src.to || []), ...(src.cc || [])]
            .map((a) => a.address)
            .filter(
              (addr) =>
                addr && !myEmails.has(addr.toLowerCase().trim()) && !toInput.value.includes(addr)
            );
          ccInput.value = Array.from(new Set(extraCc)).join(', ');
          showCcBcc.value = ccInput.value.length > 0;
        } else {
          ccInput.value = '';
          showCcBcc.value = false;
        }

        bccInput.value = '';
        subject.value = /^re:/i.test(src.subject) ? src.subject : `Re: ${src.subject}`;
        const quickPrefix = prefill?.textBody ? `${prefill.textBody.trim()}\n` : '\n';
        textBody.value = `${quickPrefix}${sig}\n\n${L(`Den ${quotedDate} skrev ${quotedSender}:`, `On ${quotedDate}, ${quotedSender} wrote:`)}\n${quotedText}`;
        inReplyTo.value = src.messageId;
        references.value = Array.from(new Set([...(src.references || []), src.messageId]));
        replyFolder.value = src.folder;
        replyUid.value = src.uid;
      } else if (mode === 'FORWARD') {
        toInput.value = '';
        ccInput.value = '';
        bccInput.value = '';
        showCcBcc.value = false;
        subject.value = /^fwd?:/i.test(src.subject) ? src.subject : `Fwd: ${src.subject}`;
        textBody.value = `\n${sig}\n\n${L('---------- Videresendt besked ----------', '---------- Forwarded message ----------')}\n${L('Fra:', 'From:')} ${quotedSender}\n${L('Dato:', 'Date:')} ${quotedDate}\n${L('Emne:', 'Subject:')} ${src.subject}\n${L('Til:', 'To:')} ${(src.to || []).map((a) => a.address).join(', ')}\n\n${src.textBody || ''}`;
        inReplyTo.value = undefined;
        references.value = [];
        replyFolder.value = undefined;
        replyUid.value = undefined;
      }
    }

    await nextTick();
    if (useRichHtml.value && richEditorRef.value) {
      richEditorRef.value.innerHTML =
        initialRichHtml !== null ? initialRichHtml : plainTextToHtml(textBody.value);
    }

    autoSaveStatus.value = 'idle';
    lastAutoSavedAt.value = '';
    isDirty.value = false;
    baselineSnapshot = buildDraftSnapshot();
    isSuppressingAutoSave = false;
  },
  { immediate: true }
);

function execFormat(command: string, value?: string) {
  if (!richEditorRef.value) return;
  richEditorRef.value.focus();
  document.execCommand(command, false, value);
  markDirtyAndScheduleAutoSave();
}

function promptInsertLink() {
  const url = window.prompt(L('Indtast link-URL (f.eks. https://...):', 'Enter link URL (e.g. https://...):'), 'https://');
  if (url && url.trim()) {
    execFormat('createLink', url.trim());
  }
}

async function toggleEditorMode() {
  if (useRichHtml.value && richEditorRef.value) {
    textBody.value = htmlToPlainText(richEditorRef.value.innerHTML);
    useRichHtml.value = false;
  } else {
    useRichHtml.value = true;
    await nextTick();
    if (richEditorRef.value) {
      richEditorRef.value.innerHTML = plainTextToHtml(textBody.value);
    }
  }
}

function onAliasSelectChange() {
  if (selectedAliasEmail.value === '__CUSTOM__') {
    customAliasMode.value = true;
    customFromEmail.value = '';
    return;
  }
  customAliasMode.value = false;
  const found = activeAliasObj.value;
  if (found) {
    customFromName.value = found.displayName || '';
  }
}

async function quickSaveCustomAlias() {
  const email = customFromEmail.value.trim();
  if (!email || !email.includes('@')) return;
  const ok = await store.saveAlias({
    email,
    displayName: customFromName.value.trim()
  });
  if (ok) {
    selectedAliasEmail.value = email;
    customAliasMode.value = false;
  }
}

function parseEmailList(raw: string): string[] {
  return raw
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function handleFileUpload(e: Event) {
  const input = e.target as HTMLInputElement;
  if (!input.files) return;

  for (const file of Array.from(input.files)) {
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const commaIdx = res.indexOf(',');
        resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    attachments.value.push({
      filename: file.name,
      contentType: file.type || 'application/octet-stream',
      contentBase64: base64,
      size: file.size
    });
  }
  input.value = '';
  markDirtyAndScheduleAutoSave();
}

function removeAttachment(idx: number) {
  attachments.value.splice(idx, 1);
  markDirtyAndScheduleAutoSave();
}

function collectEditorContent(): { text: string; html?: string } {
  if (useRichHtml.value && richEditorRef.value) {
    const rawHtml = richEditorRef.value.innerHTML;
    return {
      text: htmlToPlainText(rawHtml),
      html: `<div style="font-family: Inter, system-ui, -apple-system, sans-serif; font-size: 14px; line-height: 1.5;">${rawHtml}</div>`
    };
  }
  return {
    text: textBody.value,
    html: undefined
  };
}

function clearAutoSaveTimer() {
  if (autoSaveTimer !== null) {
    window.clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
}

function buildDraftSnapshot(): string {
  const fromVal = customAliasMode.value
    ? customFromEmail.value.trim()
    : selectedAliasEmail.value.trim();
  const htmlVal = useRichHtml.value && richEditorRef.value ? richEditorRef.value.innerHTML : '';
  return JSON.stringify({
    from: fromVal,
    fromName: customFromName.value.trim(),
    to: toInput.value.trim(),
    cc: ccInput.value.trim(),
    bcc: bccInput.value.trim(),
    subject: subject.value.trim(),
    text: collectEditorContent().text.trim(),
    html: htmlVal,
    attachments: attachments.value.map((a) => `${a.filename}:${a.size}`)
  });
}

function hasMeaningfulDraftContent(): boolean {
  const content = collectEditorContent();
  const hasAnyContent = Boolean(
    toInput.value.trim() ||
      ccInput.value.trim() ||
      bccInput.value.trim() ||
      subject.value.trim() ||
      attachments.value.length > 0 ||
      content.text.trim().length > 0 ||
      content.html?.includes('<img')
  );
  return hasAnyContent && buildDraftSnapshot() !== baselineSnapshot;
}

function markDirtyAndScheduleAutoSave() {
  if (!store.isComposeModalOpen || isSuppressingAutoSave || store.isSendingMail) return;
  if (buildDraftSnapshot() === baselineSnapshot) {
    isDirty.value = false;
    if (!activeAutoSavePromise && autoSaveStatus.value === 'dirty') {
      autoSaveStatus.value = draftRef.value && lastAutoSavedAt.value ? 'saved' : 'idle';
    }
    clearAutoSaveTimer();
    clearLocalRecoveryTimer();
    return;
  }
  isDirty.value = true;
  clearLocalRecoveryTimer();
  localRecoveryTimer = window.setTimeout(() => {
    saveLocalRecoveryBackup();
  }, 800);

  if (activeAutoSavePromise) {
    pendingAutoSaveAgain = true;
    return;
  }
  autoSaveStatus.value = 'dirty';
  clearAutoSaveTimer();
  autoSaveTimer = window.setTimeout(() => {
    void runAutoSave();
  }, 4000);
}

async function applyLocalRecoveryDraft() {
  const backup = pendingRecoveryDraft.value;
  if (!backup) return;
  isSuppressingAutoSave = true;
  clearAutoSaveTimer();
  clearLocalRecoveryTimer();

  if (backup.fromEmail) {
    const matched = store.aliases.find(
      (a) => a.email.toLowerCase().trim() === backup.fromEmail.toLowerCase().trim()
    );
    if (matched || backup.fromEmail.toLowerCase().trim() === store.username.toLowerCase().trim()) {
      customAliasMode.value = false;
      selectedAliasEmail.value = matched ? matched.email : backup.fromEmail;
    } else {
      customAliasMode.value = true;
      customFromEmail.value = backup.fromEmail;
    }
  }
  customFromName.value = backup.fromName;
  toInput.value = backup.to;
  ccInput.value = backup.cc;
  bccInput.value = backup.bcc;
  showCcBcc.value = Boolean(backup.cc.trim() || backup.bcc.trim());
  subject.value = backup.subject;
  textBody.value = backup.text;
  useRichHtml.value = backup.useRichHtml;
  pendingRecoveryDraft.value = null;

  await nextTick();
  if (useRichHtml.value && richEditorRef.value) {
    richEditorRef.value.innerHTML = backup.html || plainTextToHtml(backup.text);
  }
  isSuppressingAutoSave = false;
  markDirtyAndScheduleAutoSave();
}

function dismissLocalRecoveryDraft() {
  clearLocalRecoveryBackup();
}

function formatRecoveryTime(iso: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString(dateLocale.value, { hour: '2-digit', minute: '2-digit' });
}

async function handleEditorPaste(e: ClipboardEvent) {
  const clip = e.clipboardData;
  if (!clip) return;

  const imageFiles: File[] = [];
  if (clip.items && clip.items.length > 0) {
    for (const item of Array.from(clip.items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) imageFiles.push(f);
      }
    }
  } else if (clip.files && clip.files.length > 0) {
    for (const f of Array.from(clip.files)) {
      if (f.type.startsWith('image/')) {
        imageFiles.push(f);
      }
    }
  }

  if (imageFiles.length === 0) return;
  e.preventDefault();

  const maxImageBytes = 10 * 1024 * 1024;
  for (const file of imageFiles) {
    if (file.size > maxImageBytes) {
      store.notify(
        L('Billedet er for stort', 'Image too large'),
        L('Maksimal størrelse for indsatte billeder er 10 MB.', 'Maximum size for pasted images is 10 MB.'),
        'warning'
      );
      continue;
    }

    const mime = (file.type || 'image/png').toLowerCase();
    const ext = mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1] || 'png';
    const rawName = (file.name || '').trim();
    const stamp = new Date()
      .toISOString()
      .replace(/\D/g, '')
      .slice(0, 14);
    const cleanFilename =
      rawName && !/^image\.(png|jpe?g|gif|webp|bmp)$/i.test(rawName)
        ? rawName
        : `skaermbillede-${stamp}.${ext}`;

    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const commaIdx = res.indexOf(',');
        resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    if (useRichHtml.value && richEditorRef.value) {
      const img = document.createElement('img');
      img.src = `data:${mime};base64,${base64}`;
      img.alt = cleanFilename;
      img.style.maxWidth = '100%';
      img.style.height = 'auto';
      img.style.borderRadius = '6px';
      img.style.margin = '6px 0';

      richEditorRef.value.focus();
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && richEditorRef.value.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(img);
        range.setStartAfter(img);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      } else {
        richEditorRef.value.appendChild(img);
      }
      store.notify(L('Billede indsat', 'Image inserted'), cleanFilename, 'info', 2500);
    } else {
      attachments.value.push({
        filename: cleanFilename,
        contentType: mime,
        contentBase64: base64,
        size: file.size
      });
      store.notify(L('Billede vedhæftet', 'Image attached'), cleanFilename, 'info', 2500);
    }
    markDirtyAndScheduleAutoSave();
  }
}

watch(
  [toInput, ccInput, bccInput, subject, textBody, selectedAliasEmail, customFromEmail, customFromName],
  () => {
    markDirtyAndScheduleAutoSave();
  }
);

watch(
  () => attachments.value.length,
  () => {
    markDirtyAndScheduleAutoSave();
  }
);

async function runAutoSave(): Promise<boolean> {
  clearAutoSaveTimer();
  if (activeAutoSavePromise) {
    pendingAutoSaveAgain = true;
    return activeAutoSavePromise;
  }
  if (!isDirty.value || !hasMeaningfulDraftContent() || store.isSendingMail) {
    return false;
  }

  const p = (async (): Promise<boolean> => {
    const fromEmail = customAliasMode.value
      ? customFromEmail.value.trim() || store.username
      : selectedAliasEmail.value.trim() || store.username;
    const savedSnapshot = buildDraftSnapshot();
    autoSaveStatus.value = 'saving';

    const content = collectEditorContent();
    const res = await store.autoSaveDraft({
      fromEmail,
      fromName: customFromName.value.trim() || undefined,
      to: parseEmailList(toInput.value),
      cc: parseEmailList(ccInput.value),
      bcc: parseEmailList(bccInput.value),
      subject: subject.value.trim() || L('(Kladde uden emne)', '(Draft without subject)'),
      textBody: content.text,
      htmlBody: content.html,
      inReplyTo: inReplyTo.value,
      references: references.value,
      replaceDraft: draftRef.value,
      attachments: attachments.value.map((a) => ({
        filename: a.filename,
        contentType: a.contentType,
        contentBase64: a.contentBase64
      }))
    });

    if (res) {
      if (res.folder && res.uid) {
        draftRef.value = { folder: res.folder, uid: res.uid };
      }
      lastAutoSavedAt.value = new Date().toLocaleTimeString(dateLocale.value, {
        hour: '2-digit',
        minute: '2-digit'
      });
      if (buildDraftSnapshot() === savedSnapshot) {
        isDirty.value = false;
        baselineSnapshot = savedSnapshot;
        autoSaveStatus.value = 'saved';
        clearLocalRecoveryBackup();
      } else {
        isDirty.value = true;
        pendingAutoSaveAgain = true;
        autoSaveStatus.value = 'dirty';
      }
      return true;
    }

    autoSaveStatus.value = 'error';
    return false;
  })();

  activeAutoSavePromise = p;
  try {
    return await p;
  } finally {
    activeAutoSavePromise = null;
    if (
      pendingAutoSaveAgain &&
      store.isComposeModalOpen &&
      !isSuppressingAutoSave &&
      !store.isSendingMail
    ) {
      pendingAutoSaveAgain = false;
      clearAutoSaveTimer();
      autoSaveTimer = window.setTimeout(() => {
        void runAutoSave();
      }, 1500);
    }
  }
}

async function handleRequestClose() {
  if (store.isSendingMail) return;
  clearAutoSaveTimer();
  pendingAutoSaveAgain = false;
  isSuppressingAutoSave = true;

  if (activeAutoSavePromise) {
    await activeAutoSavePromise;
  }

  if (isDirty.value && hasMeaningfulDraftContent()) {
    const ok = await runAutoSave();
    store.isComposeModalOpen = false;
    if (ok) {
      clearLocalRecoveryBackup();
      store.notify(
        L('Kladde gemt automatisk', 'Draft auto-saved'),
        L(
          'Din e-mail ligger klar i mappen Kladder, så du kan fortsætte senere.',
          'Your email is saved in Drafts so you can continue later.'
        ),
        'info'
      );
      void store.syncWithServer(true);
    }
    return;
  }

  store.isComposeModalOpen = false;
  if (draftRef.value && autoSaveStatus.value === 'saved') {
    void store.syncWithServer(true);
  }
}

function handleWindowKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && store.isComposeModalOpen) {
    e.preventDefault();
    void handleRequestClose();
  }
}

function handleBeforeUnload(e: BeforeUnloadEvent) {
  if (store.isComposeModalOpen && (isDirty.value || activeAutoSavePromise)) {
    if (isDirty.value && hasMeaningfulDraftContent()) {
      saveLocalRecoveryBackup();
    }
    e.preventDefault();
    e.returnValue = '';
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleWindowKeyDown);
  window.addEventListener('beforeunload', handleBeforeUnload);
});

onUnmounted(() => {
  clearAutoSaveTimer();
  clearLocalRecoveryTimer();
  window.removeEventListener('keydown', handleWindowKeyDown);
  window.removeEventListener('beforeunload', handleBeforeUnload);
});

function handleComposeKeyDown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    if (!store.isSendingMail) {
      void handleSubmitSend();
    }
  }
}

function hasMissingAttachmentHint(subjectText: string, bodyText: string): boolean {
  const lines = String(bodyText || '').split(/\r?\n/);
  const ownLines: string[] = [];
  for (const line of lines) {
    const t = line.trim();
    if (
      t.startsWith('>') ||
      /^Den .+ skrev .+:$/i.test(t) ||
      /^On .+ wrote:$/i.test(t) ||
      /^-{4,}\s*(Oprindelig besked|Videresendt besked|Original message|Forwarded message)/i.test(t)
    ) {
      break;
    }
    ownLines.push(line);
  }
  const combined = `${subjectText || ''}\n${ownLines.join('\n')}`;
  return /\b(vedhæft\w*|vedlagt\w*|bilag\w*|attach\w*|enclosed)\b/i.test(combined);
}

function formatLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getSchedulePresetIso(preset: 'in1h' | 'tomorrow8' | 'monday8'): string {
  const now = new Date();
  if (preset === 'in1h') {
    return new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  }
  const target = new Date(now);
  target.setHours(8, 0, 0, 0);
  if (preset === 'tomorrow8') {
    target.setDate(target.getDate() + 1);
    return target.toISOString();
  }
  // Næste mandag kl. 08:00
  const day = target.getDay();
  let daysUntilMonday = (1 - day + 7) % 7;
  if (daysUntilMonday === 0 && target.getTime() <= now.getTime()) {
    daysUntilMonday = 7;
  }
  target.setDate(target.getDate() + (daysUntilMonday || 7));
  return target.toISOString();
}

function toggleSchedulePopover() {
  showSchedulePopover.value = !showSchedulePopover.value;
  if (showSchedulePopover.value && !customScheduleLocal.value) {
    customScheduleLocal.value = formatLocalDateTimeInput(new Date(getSchedulePresetIso('tomorrow8')));
  }
}

watch(
  () => attachments.value.length,
  (len) => {
    if (len > 0) {
      missingAttachmentPrompt.value = null;
    }
  }
);

async function handleSubmitSend(bypassAttachmentCheck = false) {
  missingAttachmentPrompt.value = null;
  showSchedulePopover.value = false;
  clearAutoSaveTimer();
  pendingAutoSaveAgain = false;
  isSuppressingAutoSave = true;
  if (activeAutoSavePromise) {
    await activeAutoSavePromise;
  }

  const fromEmail = customAliasMode.value
    ? customFromEmail.value.trim()
    : selectedAliasEmail.value.trim() || store.username;

  if (!fromEmail || !fromEmail.includes('@')) {
    isSuppressingAutoSave = false;
    store.notify(
      L('Mangler afsender', 'Missing sender'),
      L('Vælg eller indtast en gyldig afsenderadresse (alias).', 'Select or enter a valid sender address (alias).'),
      'warning'
    );
    return;
  }

  const toList = parseEmailList(toInput.value);
  const ccList = parseEmailList(ccInput.value);
  const bccList = parseEmailList(bccInput.value);
  if (toList.length === 0 && ccList.length === 0 && bccList.length === 0) {
    isSuppressingAutoSave = false;
    store.notify(
      L('Mangler modtager', 'Missing recipient'),
      L('Angiv mindst én modtager i Til, CC eller BCC.', 'Enter at least one recipient in To, CC, or BCC.'),
      'warning'
    );
    return;
  }

  const content = collectEditorContent();
  if (
    bypassAttachmentCheck !== true &&
    attachments.value.length === 0 &&
    hasMissingAttachmentHint(subject.value, content.text)
  ) {
    isSuppressingAutoSave = false;
    missingAttachmentPrompt.value = { mode: 'send' };
    return;
  }

  const rawHtmlSnapshot =
    useRichHtml.value && richEditorRef.value ? richEditorRef.value.innerHTML : '';

  const restoreSnapshot: UndoComposeRestoreSnapshot = {
    fromEmail,
    fromName: customFromName.value.trim(),
    customAliasMode: customAliasMode.value,
    to: toInput.value,
    cc: ccInput.value,
    bcc: bccInput.value,
    subject: subject.value,
    textBody: content.text,
    htmlBody: rawHtmlSnapshot,
    useRichHtml: useRichHtml.value,
    attachments: attachments.value.map((a) => ({ ...a })),
    inReplyTo: inReplyTo.value,
    references: [...references.value],
    replyFolder: replyFolder.value,
    replyUid: replyUid.value,
    draftRef: draftRef.value ? { ...draftRef.value } : undefined
  };

  store.queueSendMailWithUndo(
    {
      fromEmail,
      fromName: customFromName.value.trim() || undefined,
      saveAlias: customAliasMode.value ? rememberNewAlias.value : true,
      to: toList,
      cc: ccList,
      bcc: bccList,
      subject: subject.value.trim() || L('(Intet emne)', '(No subject)'),
      textBody: content.text,
      htmlBody: content.html,
      inReplyTo: inReplyTo.value,
      references: references.value,
      replyFolder: replyFolder.value,
      replyUid: replyUid.value,
      replaceDraft: draftRef.value,
      attachments: attachments.value.map((a) => ({
        filename: a.filename,
        contentType: a.contentType,
        contentBase64: a.contentBase64
      }))
    },
    restoreSnapshot
  );
  clearLocalRecoveryBackup();
}

async function handleScheduleSend(sendAtIso: string, bypassAttachmentCheck = false) {
  missingAttachmentPrompt.value = null;
  const parsedDate = new Date(sendAtIso);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() < Date.now() + 20_000) {
    store.notify(
      L('Ugyldigt tidspunkt', 'Invalid time'),
      L('Vælg et tidspunkt i fremtiden for planlagt afsendelse.', 'Choose a future time for scheduled delivery.'),
      'warning'
    );
    return;
  }

  clearAutoSaveTimer();
  pendingAutoSaveAgain = false;
  isSuppressingAutoSave = true;
  if (activeAutoSavePromise) {
    await activeAutoSavePromise;
  }

  const fromEmail = customAliasMode.value
    ? customFromEmail.value.trim()
    : selectedAliasEmail.value.trim() || store.username;

  if (!fromEmail || !fromEmail.includes('@')) {
    isSuppressingAutoSave = false;
    store.notify(
      L('Mangler afsender', 'Missing sender'),
      L('Vælg eller indtast en gyldig afsenderadresse (alias).', 'Select or enter a valid sender address (alias).'),
      'warning'
    );
    return;
  }

  const toList = parseEmailList(toInput.value);
  const ccList = parseEmailList(ccInput.value);
  const bccList = parseEmailList(bccInput.value);
  if (toList.length === 0 && ccList.length === 0 && bccList.length === 0) {
    isSuppressingAutoSave = false;
    store.notify(
      L('Mangler modtager', 'Missing recipient'),
      L('Angiv mindst én modtager i Til, CC eller BCC.', 'Enter at least one recipient in To, CC, or BCC.'),
      'warning'
    );
    return;
  }

  const content = collectEditorContent();
  if (
    bypassAttachmentCheck !== true &&
    attachments.value.length === 0 &&
    hasMissingAttachmentHint(subject.value, content.text)
  ) {
    isSuppressingAutoSave = false;
    missingAttachmentPrompt.value = { mode: 'schedule', sendAtIso: parsedDate.toISOString() };
    return;
  }

  showSchedulePopover.value = false;
  const ok = await store.scheduleMail(
    {
      fromEmail,
      fromName: customFromName.value.trim() || undefined,
      saveAlias: customAliasMode.value ? rememberNewAlias.value : true,
      to: toList,
      cc: ccList,
      bcc: bccList,
      subject: subject.value.trim() || L('(Intet emne)', '(No subject)'),
      textBody: content.text,
      htmlBody: content.html,
      inReplyTo: inReplyTo.value,
      references: references.value,
      replyFolder: replyFolder.value,
      replyUid: replyUid.value,
      replaceDraft: draftRef.value,
      attachments: attachments.value.map((a) => ({
        filename: a.filename,
        contentType: a.contentType,
        contentBase64: a.contentBase64
      }))
    },
    parsedDate.toISOString()
  );
  if (ok) {
    clearLocalRecoveryBackup();
  } else {
    isSuppressingAutoSave = false;
  }
}

function submitCustomSchedule() {
  if (!customScheduleLocal.value) return;
  const dt = new Date(customScheduleLocal.value);
  if (Number.isNaN(dt.getTime())) return;
  void handleScheduleSend(dt.toISOString());
}

async function handleSaveDraft() {
  clearAutoSaveTimer();
  clearLocalRecoveryTimer();
  pendingAutoSaveAgain = false;
  isSuppressingAutoSave = true;
  if (activeAutoSavePromise) {
    await activeAutoSavePromise;
  }

  const fromEmail = customAliasMode.value
    ? customFromEmail.value.trim() || store.username
    : selectedAliasEmail.value.trim() || store.username;

  const content = collectEditorContent();

  const ok = await store.saveDraft({
    fromEmail,
    fromName: customFromName.value.trim() || undefined,
    to: parseEmailList(toInput.value),
    cc: parseEmailList(ccInput.value),
    bcc: parseEmailList(bccInput.value),
    subject: subject.value.trim() || L('(Kladde uden emne)', '(Draft without subject)'),
    textBody: content.text,
    htmlBody: content.html,
    inReplyTo: inReplyTo.value,
    references: references.value,
    replaceDraft: draftRef.value,
    attachments: attachments.value.map((a) => ({
      filename: a.filename,
      contentType: a.contentType,
      contentBase64: a.contentBase64
    }))
  });
  if (ok) {
    clearLocalRecoveryBackup();
  } else {
    isSuppressingAutoSave = false;
  }
}

async function handleDiscardDraft() {
  clearAutoSaveTimer();
  clearLocalRecoveryBackup();
  pendingAutoSaveAgain = false;
  isSuppressingAutoSave = true;
  if (activeAutoSavePromise) {
    await activeAutoSavePromise;
  }

  const activeDraftRef = draftRef.value;
  store.isComposeModalOpen = false;
  if (activeDraftRef) {
    await store.discardDraftByRef(activeDraftRef);
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="store.isComposeModalOpen"
      class="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-0 sm:p-5"
    >
      <div class="w-full max-w-3xl bg-slate-900 border border-slate-700 rounded-none sm:rounded-2xl shadow-2xl flex flex-col h-[100dvh] sm:h-auto sm:max-h-[92vh] overflow-hidden">
        <!-- Header -->
        <div class="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
              <Send class="w-4 h-4" />
            </div>
            <div>
              <h3 class="text-sm font-bold text-slate-100">
                {{
                  store.composeMode === 'DRAFT'
                    ? L('Redigér kladde', 'Edit draft')
                    : store.composeMode === 'REPLY'
                      ? L('Besvar e-mail', 'Reply to email')
                      : store.composeMode === 'REPLY_ALL'
                        ? L('Besvar alle', 'Reply all')
                        : store.composeMode === 'FORWARD'
                          ? L('Videresend e-mail', 'Forward email')
                          : L('Skriv ny e-mail', 'Compose new email')
                }}
              </h3>
              <p class="text-[11px] text-slate-400">
                {{ L('Vælg afsender-alias og søg direkte blandt dine kontakter', 'Choose sender alias and autocomplete directly from your contacts') }}
              </p>
            </div>
          </div>

          <button
            type="button"
            class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200"
            @click="handleRequestClose"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <form
          class="flex-1 overflow-y-auto p-5 space-y-3.5 text-xs"
          @submit.prevent="handleSubmitSend(false)"
          @keydown="handleComposeKeyDown"
        >
          <!-- Lokal nød-backup banner -->
          <div
            v-if="pendingRecoveryDraft"
            class="p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 flex flex-wrap items-center justify-between gap-2 text-amber-100"
          >
            <div class="flex items-center gap-2 min-w-0">
              <AlertCircle class="w-4 h-4 text-amber-300 shrink-0" />
              <span class="text-[11px]">
                {{
                  L(
                    `Der blev fundet en ikke-gemt kladde${formatRecoveryTime(pendingRecoveryDraft.savedAt) ? ` fra kl. ${formatRecoveryTime(pendingRecoveryDraft.savedAt)}` : ''}.`,
                    `Found an unsaved draft${formatRecoveryTime(pendingRecoveryDraft.savedAt) ? ` from ${formatRecoveryTime(pendingRecoveryDraft.savedAt)}` : ''}.`
                  )
                }}
              </span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                class="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] transition"
                @click="applyLocalRecoveryDraft"
              >
                {{ L('Gendan kladde', 'Restore draft') }}
              </button>
              <button
                type="button"
                class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium text-[11px] transition"
                @click="dismissLocalRecoveryDraft"
              >
                {{ L('Kassér', 'Dismiss') }}
              </button>
            </div>
          </div>

          <!-- Afsender-Alias -->
          <div class="p-3 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="flex items-center gap-1.5 text-slate-300 font-semibold">
                <AtSign class="w-3.5 h-3.5 text-blue-400" />
                {{ L('Fra (Afsender-alias):', 'From (Sender alias):') }}
              </label>
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="text-[11px] text-blue-400 hover:text-blue-300 font-medium flex items-center gap-1"
                  @click="customAliasMode = !customAliasMode"
                >
                  <Plus class="w-3 h-3" />
                  {{ customAliasMode ? L('Vælg fra gemte aliaser', 'Choose from saved aliases') : L('Indtast nyt alias', 'Enter new alias') }}
                </button>
                <span class="text-slate-700">•</span>
                <button
                  type="button"
                  class="text-[11px] text-slate-400 hover:text-slate-200"
                  @click="store.isAliasModalOpen = true"
                >
                  {{ L(`Administrér alle (${store.aliases.length})`, `Manage all (${store.aliases.length})`) }}
                </button>
              </div>
            </div>

            <div v-if="!customAliasMode" class="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div class="sm:col-span-7">
                <select
                  v-model="selectedAliasEmail"
                  class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                  @change="onAliasSelectChange"
                >
                  <option
                    v-for="alias in store.aliases"
                    :key="alias.id"
                    :value="alias.email"
                  >
                    {{ alias.displayName ? `${alias.displayName} <${alias.email}>` : alias.email }}
                    {{ alias.isDefault ? L(' (Standard)', ' (Default)') : '' }}
                  </option>
                  <option value="__CUSTOM__">{{ L('+ Indtast et nyt afsender-alias...', '+ Enter a new sender alias...') }}</option>
                </select>
              </div>
              <div class="sm:col-span-5 relative flex items-center">
                <User class="w-3.5 h-3.5 text-slate-500 absolute left-3 pointer-events-none" />
                <input
                  v-model="customFromName"
                  type="text"
                  :placeholder="L('Visningsnavn (valgfrit)', 'Display name (optional)')"
                  class="w-full pl-8 pr-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div v-else class="space-y-2">
              <div class="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div class="sm:col-span-6">
                  <input
                    v-model="customFromEmail"
                    type="email"
                    required
                    :placeholder="L('nyt-alias@ditdomæne.dk', 'new-alias@example.com')"
                    class="w-full px-3 py-2 bg-slate-900 border border-blue-500/60 rounded-xl text-slate-100 focus:outline-none focus:border-blue-400"
                  />
                </div>
                <div class="sm:col-span-4">
                  <input
                    v-model="customFromName"
                    type="text"
                    :placeholder="L('Visningsnavn (valgfrit)', 'Display name (optional)')"
                    class="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div class="sm:col-span-2">
                  <button
                    type="button"
                    class="w-full h-full py-2 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1 transition"
                    :title="L('Gem dette alias nu', 'Save this alias now')"
                    @click="quickSaveCustomAlias"
                  >
                    <Check class="w-3.5 h-3.5" />
                    <span>{{ L('Gem', 'Save') }}</span>
                  </button>
                </div>
              </div>
              <label class="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                <input
                  v-model="rememberNewAlias"
                  type="checkbox"
                  class="rounded border-slate-600 bg-slate-900 text-blue-600 focus:ring-0"
                />
                <span>{{ L('Gem automatisk dette alias på min liste til fremtidige e-mails', 'Automatically save this alias to my list for future emails') }}</span>
              </label>
            </div>
          </div>

          <!-- Til + Kontakt Auto-complete -->
          <div class="relative">
            <div class="flex items-center justify-between mb-1">
              <label class="text-slate-300 font-medium">{{ L('Til (skriv navn eller e-mail, adskil med komma)', 'To (type name or email, separate with commas)') }}</label>
              <button
                type="button"
                class="text-[11px] text-blue-400 hover:text-blue-300"
                @click="showCcBcc = !showCcBcc"
              >
                {{ showCcBcc ? L('Skjul CC / BCC', 'Hide CC / BCC') : L('+ Tilføj CC / BCC', '+ Add CC / BCC') }}
              </button>
            </div>
            <input
              v-model="toInput"
              type="text"
              :placeholder="L('modtager@example.com eller søg i kontakter...', 'recipient@example.com or search contacts...')"
              class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              @focus="activeAutocompleteField = 'to'"
              @input="activeAutocompleteField = 'to'"
              @blur="handleAutocompleteBlur"
            />
            <div
              v-if="activeAutocompleteField === 'to' && autocompleteSuggestions.length > 0"
              class="absolute left-0 right-0 mt-1 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl max-h-48 overflow-y-auto z-50 divide-y divide-slate-800"
            >
              <button
                v-for="item in autocompleteSuggestions"
                :key="item.email"
                type="button"
                class="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center justify-between gap-2 transition"
                @mousedown.prevent="selectAutocompleteContact('to', item)"
              >
                <div class="truncate">
                  <span class="font-semibold text-slate-100">{{ item.name }}</span>
                  <span class="text-slate-400 ml-1.5">&lt;{{ item.email }}&gt;</span>
                </div>
                <span v-if="item.organization" class="text-[10px] text-slate-400 shrink-0">
                  {{ item.organization }}
                </span>
              </button>
            </div>
          </div>

          <!-- CC / BCC + Kontakt Auto-complete -->
          <div v-if="showCcBcc" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="relative">
              <label class="block text-slate-400 font-medium mb-1">{{ L('CC (Kopi)', 'CC') }}</label>
              <input
                v-model="ccInput"
                type="text"
                placeholder="cc@example.com"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                @focus="activeAutocompleteField = 'cc'"
                @input="activeAutocompleteField = 'cc'"
                @blur="handleAutocompleteBlur"
              />
              <div
                v-if="activeAutocompleteField === 'cc' && autocompleteSuggestions.length > 0"
                class="absolute left-0 right-0 mt-1 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl max-h-44 overflow-y-auto z-50 divide-y divide-slate-800"
              >
                <button
                  v-for="item in autocompleteSuggestions"
                  :key="item.email"
                  type="button"
                  class="w-full px-3 py-2 text-left hover:bg-slate-800 truncate transition"
                  @mousedown.prevent="selectAutocompleteContact('cc', item)"
                >
                  <span class="font-semibold text-slate-100">{{ item.name }}</span>
                  <span class="text-slate-400 ml-1">&lt;{{ item.email }}&gt;</span>
                </button>
              </div>
            </div>
            <div class="relative">
              <label class="block text-slate-400 font-medium mb-1">{{ L('BCC (Blind kopi)', 'BCC') }}</label>
              <input
                v-model="bccInput"
                type="text"
                placeholder="bcc@example.com"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
                @focus="activeAutocompleteField = 'bcc'"
                @input="activeAutocompleteField = 'bcc'"
                @blur="handleAutocompleteBlur"
              />
              <div
                v-if="activeAutocompleteField === 'bcc' && autocompleteSuggestions.length > 0"
                class="absolute left-0 right-0 mt-1 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl max-h-44 overflow-y-auto z-50 divide-y divide-slate-800"
              >
                <button
                  v-for="item in autocompleteSuggestions"
                  :key="item.email"
                  type="button"
                  class="w-full px-3 py-2 text-left hover:bg-slate-800 truncate transition"
                  @mousedown.prevent="selectAutocompleteContact('bcc', item)"
                >
                  <span class="font-semibold text-slate-100">{{ item.name }}</span>
                  <span class="text-slate-400 ml-1">&lt;{{ item.email }}&gt;</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Emne -->
          <div>
            <label class="block text-slate-300 font-medium mb-1">{{ L('Emne', 'Subject') }}</label>
            <input
              v-model="subject"
              type="text"
              required
              :placeholder="L('Indtast emne...', 'Enter subject...')"
              class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>

          <!-- Rich-Text Editor -->
          <div class="rounded-xl border border-slate-700 bg-slate-950 overflow-hidden">
            <div class="px-2.5 py-1.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div v-if="useRichHtml" class="flex items-center gap-1">
                <button
                  type="button"
                  class="p-1.5 rounded hover:bg-slate-800 text-slate-300"
                  :title="L('Fed (Ctrl+B)', 'Bold (Ctrl+B)')"
                  @click="execFormat('bold')"
                >
                  <Bold class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  class="p-1.5 rounded hover:bg-slate-800 text-slate-300"
                  :title="L('Kursiv (Ctrl+I)', 'Italic (Ctrl+I)')"
                  @click="execFormat('italic')"
                >
                  <Italic class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  class="p-1.5 rounded hover:bg-slate-800 text-slate-300"
                  :title="L('Understreget (Ctrl+U)', 'Underline (Ctrl+U)')"
                  @click="execFormat('underline')"
                >
                  <Underline class="w-3.5 h-3.5" />
                </button>
                <div class="h-4 w-px bg-slate-800 mx-1"></div>
                <button
                  type="button"
                  class="p-1.5 rounded hover:bg-slate-800 text-slate-300"
                  :title="L('Punktopstilling', 'Bulleted list')"
                  @click="execFormat('insertUnorderedList')"
                >
                  <List class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  class="p-1.5 rounded hover:bg-slate-800 text-slate-300"
                  :title="L('Nummereret liste', 'Numbered list')"
                  @click="execFormat('insertOrderedList')"
                >
                  <ListOrdered class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  class="p-1.5 rounded hover:bg-slate-800 text-slate-300"
                  :title="L('Indsæt link', 'Insert link')"
                  @click="promptInsertLink"
                >
                  <Link class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  class="p-1.5 rounded hover:bg-slate-800 text-slate-300"
                  :title="L('Fjern formatering', 'Clear formatting')"
                  @click="execFormat('removeFormat')"
                >
                  <Eraser class="w-3.5 h-3.5" />
                </button>
              </div>
              <div v-else class="text-[11px] text-slate-400 px-1">
                {{ L('Ren tekst-tilstand (Plain text)', 'Plain text mode') }}
              </div>

              <div class="flex items-center gap-1.5 relative">
                <button
                  type="button"
                  class="flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] transition"
                  :class="showTemplatesMenu ? 'bg-blue-600/25 border-blue-500/45 text-blue-200' : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'"
                  @click="showTemplatesMenu = !showTemplatesMenu"
                >
                  <FileText class="w-3 h-3 text-emerald-400" />
                  <span>{{ L('Skabeloner', 'Templates') }} ({{ mailTemplates.length }})</span>
                </button>

                <button
                  type="button"
                  class="flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 transition"
                  @click="toggleEditorMode"
                >
                  <FileCode class="w-3 h-3 text-blue-400" />
                  <span>{{ useRichHtml ? L('Skift til ren tekst', 'Switch to plain text') : L('Skift til HTML-editor', 'Switch to HTML editor') }}</span>
                </button>
              </div>
            </div>

            <div
              v-if="showTemplatesMenu"
              class="p-2.5 bg-slate-900/95 border-b border-slate-800 space-y-2 text-[11px]"
            >
              <div class="flex flex-wrap items-center gap-1.5">
                <input
                  v-model="newTemplateName"
                  type="text"
                  :placeholder="L('Navn på ny skabelon ud fra nuværende mail...', 'Name for new template from current draft...')"
                  class="flex-1 min-w-[180px] px-2.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-blue-500"
                  @keydown.enter.prevent="saveCurrentAsTemplate"
                />
                <button
                  type="button"
                  class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1 transition"
                  @click="saveCurrentAsTemplate"
                >
                  <Plus class="w-3 h-3" />
                  <span>{{ L('Gem skabelon', 'Save template') }}</span>
                </button>
              </div>

              <div v-if="mailTemplates.length === 0" class="text-slate-500 italic px-1">
                {{ L('Ingen gemte hurtigskabeloner endnu.', 'No saved quick templates yet.') }}
              </div>
              <div v-else class="flex flex-wrap gap-1.5">
                <div
                  v-for="tpl in mailTemplates"
                  :key="tpl.id"
                  class="inline-flex items-center gap-1 pl-2 pr-1 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200"
                >
                  <button
                    type="button"
                    class="hover:text-blue-300 font-medium truncate max-w-[180px]"
                    :title="tpl.body.slice(0, 120)"
                    @click="applyMailTemplate(tpl)"
                  >
                    {{ tpl.name }}
                  </button>
                  <button
                    type="button"
                    class="p-0.5 text-slate-400 hover:text-rose-400"
                    :title="L('Slet skabelon', 'Delete template')"
                    @click="deleteMailTemplate(tpl.id)"
                  >
                    <Trash2 class="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            <div
              v-if="useRichHtml"
              ref="richEditorRef"
              contenteditable="true"
              class="min-h-[220px] max-h-[340px] overflow-y-auto p-3.5 text-sm text-slate-100 leading-relaxed focus:outline-none"
              @input="markDirtyAndScheduleAutoSave"
              @paste="handleEditorPaste"
            ></div>

            <textarea
              v-else
              v-model="textBody"
              rows="10"
              :placeholder="L('Skriv din besked her...', 'Write your message here...')"
              class="w-full p-3.5 bg-slate-950 text-slate-100 text-sm leading-relaxed focus:outline-none resize-y"
              @paste="handleEditorPaste"
            ></textarea>
          </div>

          <!-- Vedhæftede filer -->
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer transition">
                <Paperclip class="w-3.5 h-3.5 text-blue-400" />
                <span>{{ L('Vedhæft filer', 'Attach files') }}</span>
                <input
                  ref="attachmentInputRef"
                  type="file"
                  multiple
                  class="hidden"
                  @change="handleFileUpload"
                />
              </label>
              <span v-if="attachments.length > 0" class="text-[11px] text-slate-400">
                {{ L(`${attachments.length} fil(er) vedhæftet`, `${attachments.length} file(s) attached`) }}
              </span>
            </div>

            <div v-if="attachments.length > 0" class="flex flex-wrap gap-2">
              <div
                v-for="(att, idx) in attachments"
                :key="idx"
                class="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-200"
              >
                <Paperclip class="w-3 h-3 text-blue-400" />
                <span class="truncate max-w-[180px]">{{ att.filename }}</span>
                <button
                  type="button"
                  class="text-slate-500 hover:text-rose-400"
                  @click="removeAttachment(idx)"
                >
                  <Trash2 class="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          <!-- Glemt vedhæftning-advarsel -->
          <div
            v-if="missingAttachmentPrompt"
            class="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100"
          >
            <div class="flex items-center gap-2 min-w-0">
              <AlertTriangle class="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                {{
                  L(
                    'Du nævner en vedhæftning i beskeden, men har ikke vedhæftet nogen fil.',
                    'You mention an attachment in your message, but no file is attached.'
                  )
                }}
              </span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-medium flex items-center gap-1 transition"
                @click="attachmentInputRef?.click()"
              >
                <Paperclip class="w-3 h-3 text-blue-400" />
                <span>{{ L('Vedhæft fil', 'Attach file') }}</span>
              </button>
              <button
                type="button"
                class="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition"
                @click="
                  missingAttachmentPrompt.mode === 'schedule' && missingAttachmentPrompt.sendAtIso
                    ? handleScheduleSend(missingAttachmentPrompt.sendAtIso, true)
                    : handleSubmitSend(true)
                "
              >
                {{
                  missingAttachmentPrompt.mode === 'schedule'
                    ? L('Planlæg alligevel', 'Schedule anyway')
                    : L('Send alligevel', 'Send anyway')
                }}
              </button>
              <button
                type="button"
                class="p-1 rounded-lg text-amber-300 hover:text-white"
                @click="missingAttachmentPrompt = null"
              >
                <X class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <!-- Bundknapper -->
          <div class="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <button
                type="button"
                :disabled="store.isSendingMail"
                class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium flex items-center gap-1.5 transition"
                @click="handleSaveDraft"
              >
                <Save class="w-3.5 h-3.5 text-amber-400" />
                <span>{{ draftRef ? L('Opdatér kladde', 'Update draft') : L('Gem som kladde', 'Save as draft') }}</span>
              </button>

              <button
                v-if="draftRef"
                type="button"
                :disabled="store.isSendingMail"
                class="px-3 py-2 rounded-xl bg-slate-900 hover:bg-rose-500/20 border border-slate-800 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 font-medium flex items-center gap-1.5 transition"
                :title="L('Flyt kladden til papirkurven', 'Move draft to Trash')"
                @click="handleDiscardDraft"
              >
                <Trash2 class="w-3.5 h-3.5" />
                <span>{{ L('Kassér kladde', 'Discard draft') }}</span>
              </button>

              <span
                v-if="autoSaveStatus !== 'idle'"
                class="inline-flex items-center gap-1.5 text-[11px] text-slate-400 ml-1"
              >
                <Loader2 v-if="autoSaveStatus === 'saving'" class="w-3 h-3 animate-spin text-sky-400" />
                <CheckCircle2 v-else-if="autoSaveStatus === 'saved'" class="w-3 h-3 text-emerald-400" />
                <AlertCircle v-else-if="autoSaveStatus === 'error'" class="w-3 h-3 text-rose-400" />
                <span v-else class="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block"></span>
                <span>
                  {{
                    autoSaveStatus === 'saving'
                      ? L('Gemmer kladde...', 'Saving draft...')
                      : autoSaveStatus === 'saved'
                        ? L(`Auto-gemt kl. ${lastAutoSavedAt}`, `Auto-saved at ${lastAutoSavedAt}`)
                        : autoSaveStatus === 'error'
                          ? L('Auto-gem fejlede', 'Auto-save failed')
                          : L('Gemmer om et øjeblik...', 'Saving shortly...')
                  }}
                </span>
              </span>
            </div>

            <div class="relative flex items-center gap-2">
              <button
                type="button"
                class="px-3 py-2 rounded-xl text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition"
                @click="handleRequestClose"
              >
                {{ L('Annullér', 'Cancel') }}
              </button>
              <button
                type="button"
                :disabled="store.isSendingMail"
                class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium flex items-center gap-1.5 transition"
                :title="L('Planlæg afsendelse til senere (sendes automatisk af serveren)', 'Schedule send for later (sent automatically by the server)')"
                @click="toggleSchedulePopover"
              >
                <Clock class="w-3.5 h-3.5 text-sky-400" />
                <span class="hidden sm:inline">{{ L('Send senere', 'Send later') }}</span>
              </button>

              <div
                v-if="showSchedulePopover"
                class="absolute bottom-12 right-0 w-72 p-3 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl z-30 space-y-2.5 text-xs"
              >
                <div class="flex items-center justify-between">
                  <span class="font-semibold text-slate-100 flex items-center gap-1.5">
                    <Clock class="w-3.5 h-3.5 text-sky-400" />
                    {{ L('Planlæg afsendelse', 'Schedule send') }}
                  </span>
                  <button
                    type="button"
                    class="p-1 rounded text-slate-400 hover:text-slate-200"
                    @click="showSchedulePopover = false"
                  >
                    <X class="w-3.5 h-3.5" />
                  </button>
                </div>
                <div class="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-left text-slate-200 transition"
                    @click="handleScheduleSend(getSchedulePresetIso('in1h'))"
                  >
                    {{ L('Om 1 time', 'In 1 hour') }}
                  </button>
                  <button
                    type="button"
                    class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-left text-slate-200 transition"
                    @click="handleScheduleSend(getSchedulePresetIso('tomorrow8'))"
                  >
                    {{ L('I morgen kl. 08:00', 'Tomorrow at 08:00') }}
                  </button>
                  <button
                    type="button"
                    class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-left text-slate-200 transition"
                    @click="handleScheduleSend(getSchedulePresetIso('monday8'))"
                  >
                    {{ L('Næste mandag kl. 08:00', 'Next Monday at 08:00') }}
                  </button>
                </div>
                <div class="pt-2 border-t border-slate-800 space-y-1.5">
                  <label class="block text-[11px] text-slate-400">
                    {{ L('Eller vælg dato & tid:', 'Or choose date & time:') }}
                  </label>
                  <input
                    v-model="customScheduleLocal"
                    type="datetime-local"
                    class="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    :disabled="!customScheduleLocal || store.isSendingMail"
                    class="w-full py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold transition"
                    @click="submitCustomSchedule"
                  >
                    {{ L('Planlæg afsendelse', 'Schedule delivery') }}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                :disabled="store.isSendingMail"
                :title="L('Send e-mail (Ctrl+Enter)', 'Send email (Ctrl+Enter)')"
                class="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 shadow transition"
              >
                <Send class="w-3.5 h-3.5" />
                <span>{{ store.isSendingMail ? L('Sender...', 'Sending...') : L('Send e-mail', 'Send email') }}</span>
                <kbd class="hidden sm:inline-block ml-1 px-1.5 py-0.5 rounded bg-blue-700/80 text-blue-100 text-[10px] font-normal">
                  Ctrl+Enter
                </kbd>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
