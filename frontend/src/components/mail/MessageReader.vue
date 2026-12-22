<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import DOMPurify from 'dompurify';
import {
  Reply,
  ReplyAll,
  Forward,
  Pencil,
  Trash2,
  Archive,
  Star,
  MailOpen,
  Paperclip,
  Download,
  Calendar,
  CalendarPlus,
  Mail,
  Sun,
  Moon,
  Copy,
  Scissors,
  Filter,
  ShieldAlert,
  ShieldCheck,
  Image as ImageIcon,
  FileCode,
  FileText,
  Eye,
  ExternalLink,
  ChevronDown,
  UserPlus,
  CheckCircle2,
  AlertTriangle,
  ChevronLeft,
  X,
  Printer,
  FileDown,
  MailX,
  Check,
  HelpCircle,
  XCircle,
  Send
} from 'lucide-vue-next';
import { useMailStore, type UndoComposeRestoreSnapshot } from '../../stores/mailStore';
import { useSuiteStore } from '../../stores/suiteStore';
import { useCalendarStore } from '../../stores/calendarStore';
import { useContactsStore } from '../../stores/contactsStore';
import { useTheme } from '../../composables/useTheme';
import { useI18n } from '../../i18n';
import {
  getAttachmentDownloadUrl,
  getAttachmentPreviewUrl,
  getRawEmlDownloadUrl,
  sendInviteRsvpReplyApi
} from '../../services/mailApi';
import type { MailAddress, MailAttachment } from '../../types/mail';

const props = defineProps<{
  showMobileBack?: boolean;
}>();

const emit = defineEmits<{
  (e: 'mobile-back'): void;
}>();

const store = useMailStore();
const suiteStore = useSuiteStore();
const calendarStore = useCalendarStore();
const contactsStore = useContactsStore();
const { currentTheme } = useTheme();
const { dateLocale, L } = useI18n();

const preferPlainText = ref(false);
const allowRemoteImages = ref(true);
const inviteCalendarId = ref('');
const isAddingInvite = ref(false);
const addedInviteToCalendar = ref(false);
const rsvpSending = ref<'ACCEPTED' | 'TENTATIVE' | 'DECLINED' | null>(null);
const rsvpAnswered = ref<'ACCEPTED' | 'TENTATIVE' | 'DECLINED' | null>(null);
const quickReplyText = ref('');
const quickReplyAll = ref(false);
const quickReplyMissingAttachment = ref(false);

const msg = computed(() => store.activeMessageDetail);
const hasActiveMessage = computed(() => Boolean(msg.value || store.activeMessageId));
const isLightPaper = computed(() => store.readerThemeMode === 'LIGHT_PAPER');

watch(
  () => msg.value?.id,
  () => {
    preferPlainText.value = false;
    addedInviteToCalendar.value = false;
    rsvpSending.value = null;
    rsvpAnswered.value = null;
    quickReplyText.value = '';
    quickReplyAll.value = false;
    quickReplyMissingAttachment.value = false;
    if (!inviteCalendarId.value && calendarStore.defaultWritableCalendar) {
      inviteCalendarId.value = calendarStore.defaultWritableCalendar.id;
    }
  }
);

watch(
  () => calendarStore.defaultWritableCalendar?.id,
  (calId) => {
    if (calId && !inviteCalendarId.value) {
      inviteCalendarId.value = calId;
    }
  },
  { immediate: true }
);

const primarySender = computed(() => msg.value?.from?.[0] || null);
const senderAlreadyInContacts = computed(() => {
  if (!primarySender.value?.address) return true;
  return contactsStore.hasContactWithEmail(primarySender.value.address);
});

const senderExistingContact = computed(() => {
  if (!primarySender.value?.address) return null;
  return contactsStore.findContactByEmail(primarySender.value.address);
});

const senderNameMatchContact = computed(() => {
  if (senderExistingContact.value || !primarySender.value?.name) return null;
  return contactsStore.findBestWritableNameMatch(primarySender.value.name);
});

const senderEmailImageCandidates = computed<string[]>(() => {
  const atts = msg.value?.attachments || [];
  const results: string[] = [];
  const seen = new Set<string>();
  for (const att of atts) {
    if (!att.contentBase64) continue;
    if (!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(att.contentType || '')) continue;
    // Ignorér 1×1 tracking pixels eller kæmpe råfiler
    if (att.size > 0 && (att.size < 1500 || att.size > 3 * 1024 * 1024)) continue;
    const mime = (att.contentType || 'image/jpeg').split(';')[0].trim().toLowerCase();
    const dataUrl = `data:${mime};base64,${att.contentBase64}`;
    if (seen.has(dataUrl)) continue;
    seen.add(dataUrl);
    results.push(dataUrl);
    if (results.length >= 6) break;
  }
  return results;
});

const inviteConflicts = computed(() => {
  const invite = msg.value?.calendarInvite;
  if (!invite?.start) return [];
  return calendarStore.findConflictingEvents(invite.start, invite.end, {
    onlyOwnedWritableCalendars: true
  });
});

function formatIcsDateLabel(raw?: string): string {
  if (!raw) return '';
  const compact = raw.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  let dt: Date;
  if (compact) {
    const [, y, m, d, hh, mm, ss, z] = compact;
    dt = hh
      ? new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}${z || ''}`)
      : new Date(`${y}-${m}-${d}T00:00:00`);
  } else {
    dt = new Date(raw);
  }
  if (Number.isNaN(dt.getTime())) return raw;
  return dt.toLocaleString(dateLocale.value, {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

async function addInviteToCalendar() {
  const rawIcs = msg.value?.calendarInvite?.rawIcs;
  if (!rawIcs) return;
  const targetCal =
    inviteCalendarId.value || calendarStore.defaultWritableCalendar?.id || '';
  if (!targetCal) {
    suiteStore.notify(
      L('Ingen skrivbar kalender', 'No writable calendar'),
      L('Åbn Kalender og vælg eller opret en skrivbar kalender først.', 'Open Calendar and select or create a writable calendar first.'),
      'warning'
    );
    return;
  }

  isAddingInvite.value = true;
  try {
    await calendarStore.importIcsFile(targetCal, rawIcs);
    addedInviteToCalendar.value = true;
    void calendarStore.syncWithServer(true);
  } catch (err: any) {
    suiteStore.notify(
      L('Kunne ikke tilføje invitation', 'Could not add invitation'),
      err?.message || L('Fejl ved import af .ics til CalDAV.', 'Error importing .ics to CalDAV.'),
      'error'
    );
  } finally {
    isAddingInvite.value = false;
  }
}

function parseCssRgb(colorStr: string): { r: number; g: number; b: number } | null {
  const c = colorStr.trim().toLowerCase();
  if (c === 'black' || c === '#000' || c === '#000000' || c === 'windowtext') {
    return { r: 0, g: 0, b: 0 };
  }
  if (c === 'white' || c === '#fff' || c === '#ffffff') {
    return { r: 255, g: 255, b: 255 };
  }
  const hex6 = c.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (hex6) {
    return {
      r: parseInt(hex6[1], 16),
      g: parseInt(hex6[2], 16),
      b: parseInt(hex6[3], 16)
    };
  }
  const hex3 = c.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  if (hex3) {
    return {
      r: parseInt(hex3[1] + hex3[1], 16),
      g: parseInt(hex3[2] + hex3[2], 16),
      b: parseInt(hex3[3] + hex3[3], 16)
    };
  }
  const rgbMatch = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return {
      r: Number(rgbMatch[1]),
      g: Number(rgbMatch[2]),
      b: Number(rgbMatch[3])
    };
  }
  return null;
}

function getLuminance(rgb: { r: number; g: number; b: number }): number {
  return (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
}

function applySmartDarkModeContrastFix(cleanHtml: string, blockExternalImgs: boolean): string {
  if (typeof DOMParser === 'undefined') return cleanHtml;

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${cleanHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement | null;
  if (!root) return cleanHtml;

  const hasLightAncestorBg = (el: HTMLElement | null): boolean => {
    let curr: HTMLElement | null = el;
    while (curr && curr !== root) {
      const bgStyle = curr.style?.backgroundColor || curr.getAttribute('bgcolor') || '';
      if (bgStyle && bgStyle !== 'transparent' && bgStyle !== 'inherit') {
        const rgb = parseCssRgb(bgStyle);
        if (rgb && getLuminance(rgb) > 0.48) {
          return true;
        }
      }
      curr = curr.parentElement;
    }
    return false;
  };

  const allElements = root.querySelectorAll('*');
  allElements.forEach((node) => {
    const el = node as HTMLElement;

    if (blockExternalImgs && el.tagName === 'IMG') {
      const src = el.getAttribute('src') || '';
      if (/^https?:\/\//i.test(src)) {
        el.removeAttribute('src');
        el.setAttribute('alt', L('[Eksternt billede blokeret]', '[External image blocked]'));
      }
    }

    if (!isLightPaper.value) {
      const inlineColor = el.style?.color || el.getAttribute('color') || '';
      if (inlineColor) {
        const rgb = parseCssRgb(inlineColor);
        if (rgb && getLuminance(rgb) < 0.38 && !hasLightAncestorBg(el)) {
          if (el.style?.color) {
            el.style.color = '#f1f5f9';
          }
          if (el.hasAttribute('color')) {
            el.setAttribute('color', '#f1f5f9');
          }
        }
      }
    }

    if (el.tagName === 'A' && el.getAttribute('href')) {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
  });

  return root.innerHTML;
}

const hasRemoteImages = computed(() => {
  if (!msg.value?.htmlBody) return false;
  return /<img[^>]+src=["']https?:\/\//i.test(msg.value.htmlBody);
});

const processedHtml = computed(() => {
  if (!msg.value?.htmlBody) return '';
  const clean = DOMPurify.sanitize(msg.value.htmlBody, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form']
  });
  return applySmartDarkModeContrastFix(clean, !allowRemoteImages.value);
});

const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp'
]);

const TEXT_PREVIEW_MIMES = new Set(['text/plain', 'text/csv', 'application/json']);

function normalizeMime(contentType?: string): string {
  return (contentType || '').toLowerCase().split(';')[0].trim();
}

function isPdfAttachment(att: MailAttachment): boolean {
  const mime = normalizeMime(att.contentType);
  const name = (att.filename || '').toLowerCase();
  return mime === 'application/pdf' || mime.includes('pdf') || name.endsWith('.pdf');
}

function isSafeImageAttachment(att: MailAttachment): boolean {
  return SAFE_INLINE_IMAGE_MIMES.has(normalizeMime(att.contentType));
}

function isTextAttachment(att: MailAttachment): boolean {
  const mime = normalizeMime(att.contentType);
  const name = (att.filename || '').toLowerCase();
  return (
    TEXT_PREVIEW_MIMES.has(mime) ||
    ((mime === '' || mime === 'application/octet-stream') && /\.(txt|csv|log|json)$/i.test(name))
  );
}

function isPreviewableAttachment(att: MailAttachment): boolean {
  return isPdfAttachment(att) || isSafeImageAttachment(att) || isTextAttachment(att);
}

const downloadableAttachments = computed(() => {
  if (!msg.value?.attachments) return [];
  return msg.value.attachments.filter((a) => !a.isInline);
});

const imageAttachments = computed(() =>
  downloadableAttachments.value.filter(isSafeImageAttachment)
);

const pdfAttachments = computed(() =>
  downloadableAttachments.value.filter(isPdfAttachment)
);

const previewAttachment = ref<MailAttachment | null>(null);
const expandedPdfIds = ref<Record<string, boolean>>({});

watch(
  () => msg.value?.id,
  () => {
    previewAttachment.value = null;
    expandedPdfIds.value = {};
  }
);

function togglePdfExpanded(id: string) {
  expandedPdfIds.value = {
    ...expandedPdfIds.value,
    [id]: !expandedPdfIds.value[id]
  };
}

function openAttachmentPreview(att: MailAttachment) {
  previewAttachment.value = att;
}

function closeAttachmentPreview() {
  previewAttachment.value = null;
}

function handlePreviewKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && previewAttachment.value) {
    e.preventDefault();
    e.stopPropagation();
    closeAttachmentPreview();
  }
}

onMounted(() => {
  window.addEventListener('keydown', handlePreviewKeyDown, true);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handlePreviewKeyDown, true);
});

const canQuickReply = computed(() =>
  Boolean(
    msg.value &&
      !store.isDraftMessage(msg.value) &&
      (msg.value.replyTo?.length || msg.value.from?.length)
  )
);

const quickReplyToList = computed<string[]>(() => {
  if (!msg.value) return [];
  const target = msg.value.replyTo && msg.value.replyTo.length > 0 ? msg.value.replyTo : msg.value.from;
  return (target || []).map((a) => a.address).filter(Boolean);
});

const quickReplyExtraCcList = computed<string[]>(() => {
  if (!msg.value) return [];
  const myEmails = new Set(store.aliases.map((a) => a.email.toLowerCase().trim()));
  myEmails.add(store.username.toLowerCase().trim());
  const toSet = new Set(quickReplyToList.value.map((addr) => addr.toLowerCase().trim()));
  const extras = [...(msg.value.to || []), ...(msg.value.cc || [])]
    .map((a) => a.address)
    .filter((addr) => {
      const clean = addr?.toLowerCase().trim();
      return Boolean(clean && !myEmails.has(clean) && !toSet.has(clean));
    });
  return Array.from(new Set(extras));
});

const quickReplyRecipientSummary = computed(() => {
  if (!msg.value) return '';
  const target = msg.value.replyTo && msg.value.replyTo.length > 0 ? msg.value.replyTo : msg.value.from;
  const first = target?.[0];
  const base = first ? first.name || first.address : '';
  if (quickReplyAll.value && quickReplyExtraCcList.value.length > 0) {
    return `${base} (+${quickReplyExtraCcList.value.length})`;
  }
  return base;
});

function expandQuickReplyToCompose() {
  if (!msg.value) return;
  const draft = quickReplyText.value;
  quickReplyText.value = '';
  quickReplyMissingAttachment.value = false;
  store.openComposeModal(
    quickReplyAll.value && quickReplyExtraCcList.value.length > 0 ? 'REPLY_ALL' : 'REPLY',
    msg.value,
    { textBody: draft }
  );
}

function handleQuickReplySend(bypassAttachmentCheck = false) {
  if (!msg.value) return;
  const typed = quickReplyText.value.trim();
  if (!typed) return;

  if (
    !bypassAttachmentCheck &&
    /\b(vedhæft\w*|vedlagt\w*|bilag\w*|attach\w*|enclosed)\b/i.test(typed)
  ) {
    quickReplyMissingAttachment.value = true;
    return;
  }

  quickReplyMissingAttachment.value = false;
  const aliasObj = store.defaultAlias || store.aliases[0] || null;
  const fromEmail = aliasObj?.email?.trim() || store.username;
  const fromName = aliasObj?.displayName?.trim() || '';
  const sig = aliasObj?.signature?.trim() ? `\n\n-- \n${aliasObj.signature.trim()}` : '';

  const src = msg.value;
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

  const toList = quickReplyToList.value;
  const ccList = quickReplyAll.value ? quickReplyExtraCcList.value : [];
  const replySubject = /^re:/i.test(src.subject) ? src.subject : `Re: ${src.subject}`;
  const fullTextBody = `${typed}${sig}\n\n${L(`Den ${quotedDate} skrev ${quotedSender}:`, `On ${quotedDate}, ${quotedSender} wrote:`)}\n${quotedText}`;
  const escapeHtml = (raw: string) =>
    raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const fullHtmlBody = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; font-size: 14px; line-height: 1.5;">${escapeHtml(fullTextBody).replace(/\n/g, '<br>')}</div>`;
  const refs = Array.from(new Set([...(src.references || []), src.messageId].filter(Boolean)));

  const restoreSnapshot: UndoComposeRestoreSnapshot = {
    fromEmail,
    fromName,
    customAliasMode: false,
    to: toList.join(', '),
    cc: ccList.join(', '),
    bcc: '',
    subject: replySubject,
    textBody: fullTextBody,
    htmlBody: '',
    useRichHtml: true,
    attachments: [],
    inReplyTo: src.messageId,
    references: refs,
    replyFolder: src.folder,
    replyUid: src.uid
  };

  store.queueSendMailWithUndo(
    {
      fromEmail,
      fromName: fromName || undefined,
      saveAlias: true,
      to: toList,
      cc: ccList,
      bcc: [],
      subject: replySubject,
      textBody: fullTextBody,
      htmlBody: fullHtmlBody,
      inReplyTo: src.messageId,
      references: refs,
      replyFolder: src.folder,
      replyUid: src.uid,
      attachments: []
    },
    restoreSnapshot
  );

  quickReplyText.value = '';
}

function toggleReaderTheme() {
  store.setReaderThemeMode(isLightPaper.value ? 'SMART_DARK' : 'LIGHT_PAPER');
}

function formatAddressList(list?: MailAddress[]): string {
  if (!list || list.length === 0) return '';
  return list
    .map((a) => (a.name ? `${a.name} <${a.address}>` : a.address))
    .join(', ');
}

function formatFullDateTime(iso: string): string {
  const dt = new Date(iso);
  return dt.toLocaleString(dateLocale.value, {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function downloadIcsInvite() {
  if (!msg.value?.calendarInvite?.rawIcs) return;
  const blob = new Blob([msg.value.calendarInvite.rawIcs], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(msg.value.calendarInvite.summary || 'invitation').replace(/[^a-z0-9-_]/gi, '_')}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadRawEml() {
  if (!msg.value) return;
  window.open(getRawEmlDownloadUrl(msg.value.folder, msg.value.uid), '_blank', 'noopener');
}

function escapePrintHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printActiveMessage() {
  if (!msg.value || typeof document === 'undefined') return;
  const cur = msg.value;
  const bodyHtml = cur.htmlBody && !preferPlainText.value
    ? DOMPurify.sanitize(cur.htmlBody, {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form']
      })
    : `<pre style="white-space:pre-wrap;font-family:inherit;margin:0;">${escapePrintHtml(cur.textBody || '')}</pre>`;

  const docHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapePrintHtml(cur.subject)}</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #111827; background: #fff; margin: 24px; line-height: 1.5; }
  .hdr { border-bottom: 1px solid #cbd5e1; padding-bottom: 12px; margin-bottom: 16px; }
  .hdr h1 { font-size: 18px; margin: 0 0 8px 0; }
  .meta { font-size: 12px; color: #475569; margin: 2px 0; }
  img { max-width: 100%; height: auto; }
</style>
</head>
<body>
  <div class="hdr">
    <h1>${escapePrintHtml(cur.subject)}</h1>
    <div class="meta"><strong>${escapePrintHtml(L('Fra:', 'From:'))}</strong> ${escapePrintHtml(formatAddressList(cur.from))}</div>
    <div class="meta"><strong>${escapePrintHtml(L('Til:', 'To:'))}</strong> ${escapePrintHtml(formatAddressList(cur.to))}</div>
    ${cur.cc && cur.cc.length > 0 ? `<div class="meta"><strong>${escapePrintHtml(L('Kopi:', 'Cc:'))}</strong> ${escapePrintHtml(formatAddressList(cur.cc))}</div>` : ''}
    <div class="meta"><strong>${escapePrintHtml(L('Dato:', 'Date:'))}</strong> ${escapePrintHtml(formatFullDateTime(cur.date))}</div>
  </div>
  <div>${bodyHtml}</div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = iframe.contentDocument || win?.document;
  if (!doc || !win) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(docHtml);
  doc.close();
  window.setTimeout(() => {
    win.focus();
    win.print();
    window.setTimeout(() => iframe.remove(), 1500);
  }, 150);
}

function handleUnsubscribe() {
  const unsub = msg.value?.unsubscribe;
  if (!unsub) return;
  if (unsub.url) {
    window.open(unsub.url, '_blank', 'noopener,noreferrer');
    suiteStore.notify(
      L('Afmeldelink åbnet', 'Unsubscribe link opened'),
      L('Afmeldesiden blev åbnet i en ny fane.', 'The unsubscribe page was opened in a new tab.'),
      'info'
    );
    return;
  }
  if (unsub.mailto) {
    const qIdx = unsub.mailto.indexOf('?');
    const addr = qIdx === -1 ? unsub.mailto : unsub.mailto.slice(0, qIdx);
    let subj = 'Unsubscribe';
    if (qIdx !== -1) {
      const qs = new URLSearchParams(unsub.mailto.slice(qIdx + 1));
      if (qs.get('subject')) subj = qs.get('subject')!;
    }
    store.openComposeModal('NEW', null, {
      to: [addr],
      subject: subj,
      textBody: 'Unsubscribe'
    });
  }
}

async function handleInviteRsvp(partstat: 'ACCEPTED' | 'TENTATIVE' | 'DECLINED') {
  const invite = msg.value?.calendarInvite;
  if (!invite?.rawIcs || rsvpSending.value) return;
  rsvpSending.value = partstat;

  try {
    if (
      (partstat === 'ACCEPTED' || partstat === 'TENTATIVE') &&
      suiteStore.isAnyModuleEnabled('calendar') &&
      calendarStore.writableCalendars.length > 0 &&
      !addedInviteToCalendar.value
    ) {
      const targetCal = inviteCalendarId.value || calendarStore.defaultWritableCalendar?.id || '';
      if (targetCal) {
        await calendarStore.importIcsFile(targetCal, invite.rawIcs);
        addedInviteToCalendar.value = true;
        void calendarStore.syncWithServer(true);
      }
    }

    if (invite.organizer) {
      const recipientAddrs = [...(msg.value?.to || []), ...(msg.value?.cc || [])].map((a) =>
        a.address.toLowerCase().trim()
      );
      const matchedAlias = store.aliases.find((a) =>
        recipientAddrs.includes(a.email.toLowerCase().trim())
      );
      const fromAlias = matchedAlias || store.defaultAlias;

      await sendInviteRsvpReplyApi({
        rawIcs: invite.rawIcs,
        partstat,
        fromEmail: fromAlias?.email || store.username,
        fromName: fromAlias?.displayName || undefined
      });
    }

    rsvpAnswered.value = partstat;
    const statusLabel =
      partstat === 'ACCEPTED'
        ? L('Accepteret', 'Accepted')
        : partstat === 'TENTATIVE'
          ? L('Måske', 'Tentative')
          : L('Afslået', 'Declined');

    suiteStore.notify(
      L(`Svar sendt: ${statusLabel}`, `Reply sent: ${statusLabel}`),
      invite.organizer
        ? L(`Svar sendt til ${invite.organizer}.`, `Reply sent to ${invite.organizer}.`)
        : L('Begivenheden er opdateret.', 'Event updated.'),
      'success'
    );
  } catch (err: any) {
    suiteStore.notify(
      L('Kunne ikke sende kalendersvar', 'Could not send calendar reply'),
      err?.message || L('Fejl ved afsendelse af RSVP.', 'Error sending RSVP.'),
      'error'
    );
  } finally {
    rsvpSending.value = null;
  }
}
</script>

<template>
  <main
    class="flex-1 flex flex-col min-w-0 h-full overflow-hidden transition-all duration-300"
    :class="
      currentTheme.wallpaper
        ? hasActiveMessage
          ? 'rounded-2xl border backdrop-blur-lg shadow-xl'
          : 'bg-transparent'
        : 'bg-slate-950'
    "
    :style="
      currentTheme.wallpaper && hasActiveMessage
        ? { backgroundColor: currentTheme.gridBg, borderColor: currentTheme.border }
        : undefined
    "
  >
    <!-- Når ingen e-mail er åbnet (viser ren baggrund ved tema med baggrundsbillede) -->
    <div
      v-if="!msg"
      class="flex-1 flex flex-col items-center justify-center p-8 text-center select-none"
    >
      <div
        v-if="store.isLoadingMessage && store.activeMessageId"
        class="px-4 py-2 rounded-xl bg-black/35 border border-white/10 text-xs text-slate-300 backdrop-blur-md"
      >
        {{ L('Indlæser e-mail...', 'Loading email...') }}
      </div>
      <template v-else-if="!currentTheme.wallpaper">
        <div class="w-14 h-14 rounded-2xl bg-slate-900/80 border border-white/10 flex items-center justify-center text-slate-500 mb-3">
          <Mail class="w-7 h-7" />
        </div>
        <h3 class="text-sm font-bold text-slate-200">{{ L('Vælg en e-mail for at læse den', 'Select an email to read it') }}</h3>
        <p class="text-xs text-slate-400 mt-1 max-w-sm">
          {{ L('Brug piletasterne', 'Use arrow keys') }} <kbd class="px-1.5 py-0.5 bg-black/40 border border-white/15 rounded text-slate-200">↑</kbd> / <kbd class="px-1.5 py-0.5 bg-black/40 border border-white/15 rounded text-slate-200">↓</kbd> {{ L('til at bladre, eller tryk', 'to browse, or press') }} <kbd class="px-1.5 py-0.5 bg-black/40 border border-white/15 rounded text-slate-200">Alt+N</kbd> {{ L('for at skrive en ny e-mail.', 'to compose a new email.') }}
        </p>
      </template>
    </div>

    <!-- Når en e-mail er valgt -->
    <template v-else>
      <div
        class="h-11 px-2.5 sm:px-4 border-b flex items-center justify-between gap-2 shrink-0 select-none overflow-x-auto"
        :class="currentTheme.wallpaper ? 'bg-black/25 border-white/10' : 'bg-slate-900/80 border-slate-800'"
      >
        <div class="flex items-center gap-1.5">
          <button
            v-if="props.showMobileBack"
            type="button"
            class="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold shrink-0 transition"
            @click="emit('mobile-back')"
          >
            <ChevronLeft class="w-4 h-4" />
            <span>{{ L('Tilbage', 'Back') }}</span>
          </button>

          <button
            v-if="store.isDraftMessage(msg)"
            type="button"
            class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shadow transition"
            :title="L('Fortsæt med at skrive på denne kladde', 'Continue editing this draft')"
            @click="store.editDraftMessage(msg)"
          >
            <Pencil class="w-3.5 h-3.5" />
            <span>{{ L('Redigér kladde', 'Edit draft') }}</span>
          </button>

          <button
            type="button"
            class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition"
            :class="
              store.isDraftMessage(msg)
                ? 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium'
                : 'dav-theme-btn'
            "
            :title="L('Besvar', 'Reply')"
            @click="store.openComposeModal('REPLY', msg)"
          >
            <Reply class="w-3.5 h-3.5" />
            <span>{{ L('Besvar', 'Reply') }}</span>
          </button>

          <button
            type="button"
            class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition"
            :title="L('Besvar alle', 'Reply all')"
            @click="store.openComposeModal('REPLY_ALL', msg)"
          >
            <ReplyAll class="w-3.5 h-3.5 text-blue-400" />
            <span class="hidden sm:inline">{{ L('Besvar alle', 'Reply all') }}</span>
          </button>

          <button
            type="button"
            class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition"
            :title="L('Videresend', 'Forward')"
            @click="store.openComposeModal('FORWARD', msg)"
          >
            <Forward class="w-3.5 h-3.5 text-emerald-400" />
            <span class="hidden sm:inline">{{ L('Videresend', 'Forward') }}</span>
          </button>

          <div class="h-4 w-px bg-slate-800 mx-0.5 hidden md:block"></div>

          <!-- Opret kalenderaftale direkte fra e-mail -->
          <button
            v-if="suiteStore.isAnyModuleEnabled('calendar')"
            type="button"
            class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition"
            :title="L('Opret en kalenderaftale ud fra denne e-mail', 'Create a calendar event from this email')"
            @click="suiteStore.createEventFromMail(msg)"
          >
            <CalendarPlus class="w-3.5 h-3.5 text-sky-400" />
            <span class="hidden xl:inline">{{ L('Opret aftale', 'Create event') }}</span>
          </button>

          <button
            type="button"
            class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition"
            :title="L('Opret Sieve-filterregel på mailserveren ud fra denne afsender', 'Create Sieve filter rule on the mail server from this sender')"
            @click="store.openSieveModal(msg)"
          >
            <Filter class="w-3.5 h-3.5 text-purple-400" />
            <span class="hidden lg:inline">{{ L('Opret filter', 'Create filter') }}</span>
          </button>
        </div>

        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition"
            :class="isLightPaper
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'"
            :title="isLightPaper ? L('Aktiv: Lys papir-baggrund (Klik for Smart Dark Mode)', 'Active: Light paper background (Click for Smart Dark Mode)') : L('Aktiv: Smart Dark Mode med auto-kontrast (Klik for Lys papir-baggrund)', 'Active: Smart Dark Mode with auto-contrast (Click for Light paper background)')"
            @click="toggleReaderTheme"
          >
            <Sun v-if="isLightPaper" class="w-3.5 h-3.5 text-amber-300" />
            <Moon v-else class="w-3.5 h-3.5 text-blue-400" />
            <span class="hidden xl:inline">{{ isLightPaper ? L('Lys baggrund', 'Light paper') : 'Smart Dark' }}</span>
          </button>

          <button
            v-if="msg.htmlBody"
            type="button"
            class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition"
            :title="preferPlainText ? L('Vis formateret HTML', 'Show formatted HTML') : L('Vis kun rå tekst', 'Show plain text only')"
            @click="preferPlainText = !preferPlainText"
          >
            <FileCode class="w-3.5 h-3.5" :class="preferPlainText ? 'text-amber-400' : 'text-slate-400'" />
          </button>

          <button
            type="button"
            class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition"
            :title="L('Udskriv e-mail', 'Print email')"
            @click="printActiveMessage"
          >
            <Printer class="w-3.5 h-3.5 text-slate-300" />
          </button>

          <button
            type="button"
            class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition"
            :title="L('Download original e-mail (.eml)', 'Download raw email (.eml)')"
            @click="downloadRawEml"
          >
            <FileDown class="w-3.5 h-3.5 text-sky-400" />
          </button>

          <button
            type="button"
            class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition"
            :title="L('Kopiér til udklipsholder (Ctrl+C)', 'Copy to clipboard (Ctrl+C)')"
            @click="store.copyOrCutSelection('COPY', [msg])"
          >
            <Copy class="w-3.5 h-3.5 text-emerald-400" />
          </button>
          <button
            type="button"
            class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition"
            :title="L('Klip til udklipsholder (Ctrl+X)', 'Cut to clipboard (Ctrl+X)')"
            @click="store.copyOrCutSelection('CUT', [msg])"
          >
            <Scissors class="w-3.5 h-3.5 text-amber-400" />
          </button>
          <button
            type="button"
            class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition"
            :title="msg.seen ? L('Markér som ulæst', 'Mark as unread') : L('Markér som læst', 'Mark as read')"
            @click="store.toggleSeenForMessages([msg])"
          >
            <MailOpen class="w-3.5 h-3.5 text-blue-400" />
          </button>
          <button
            type="button"
            class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition"
            :title="L('Stjernemarkér', 'Star message')"
            @click="store.toggleFlaggedForMessages([msg])"
          >
            <Star
              class="w-3.5 h-3.5"
              :class="msg.flagged ? 'fill-amber-400 text-amber-400' : ''"
            />
          </button>
          <button
            v-if="store.activeFolder?.specialUse !== 'archive' && msg.folder !== store.archiveFolder?.path"
            type="button"
            class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-teal-500/20 border border-slate-700 hover:border-teal-500/40 text-slate-200 hover:text-teal-300 text-xs font-medium transition"
            :title="L('Arkivér e-mail (Alt+E)', 'Archive email (Alt+E)')"
            @click="store.archiveMessages([msg])"
          >
            <Archive class="w-3.5 h-3.5 text-teal-400" />
            <span class="hidden lg:inline">{{ L('Arkivér', 'Archive') }}</span>
          </button>
          <button
            type="button"
            class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition"
            :class="store.activeFolder?.specialUse === 'junk'
              ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-300'
              : 'bg-slate-800 hover:bg-orange-500/20 border-slate-700 hover:border-orange-500/40 text-slate-200 hover:text-orange-300'"
            :title="store.activeFolder?.specialUse === 'junk'
              ? L('Markér som Ikke-spam (flyt til Indbakke og træn spamfilteret)', 'Mark as Not spam (move to Inbox and train spam filter)')
              : L('Markér som Spam (flyt til Spam-mappen så spamfilteret lærer af det)', 'Mark as Spam (move to Spam folder to train spam filter)')"
            @click="store.markMessagesAsSpam([msg])"
          >
            <ShieldCheck v-if="store.activeFolder?.specialUse === 'junk'" class="w-3.5 h-3.5 text-emerald-400" />
            <ShieldAlert v-else class="w-3.5 h-3.5 text-orange-400" />
            <span class="hidden lg:inline">
              {{ store.activeFolder?.specialUse === 'junk' ? L('Ikke spam', 'Not spam') : 'Spam' }}
            </span>
          </button>

          <button
            type="button"
            class="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 transition"
            :title="L('Flyt til papirkurv (Del) • Hold Shift for permanent sletning (Shift+Del)', 'Move to Trash (Del) • Hold Shift to delete permanently (Shift+Del)')"
            @click="store.deleteSelectedMessages([msg], $event.shiftKey)"
          >
            <Trash2 class="w-3.5 h-3.5" />
          </button>

          <button
            v-if="!props.showMobileBack"
            type="button"
            class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition"
            :title="L('Luk læserude (Esc)', 'Close reading pane (Esc)')"
            @click="store.clearActiveMessage()"
          >
            <X class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <!-- Besked-hoved -->
      <div class="px-5 py-3.5 bg-slate-900/40 border-b border-slate-800 space-y-2 shrink-0">
        <div class="flex items-start justify-between gap-4">
          <h1 class="text-base sm:text-lg font-bold text-slate-100 leading-snug break-words">
            {{ msg.subject }}
          </h1>
          <span class="text-xs text-slate-400 whitespace-nowrap shrink-0">
            {{ formatFullDateTime(msg.date) }}
          </span>
        </div>

        <div class="space-y-1 text-xs">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-slate-500 font-medium w-10 shrink-0">{{ L('Fra:', 'From:') }}</span>
            <span class="text-slate-100 font-semibold break-all">
              {{ formatAddressList(msg.from) }}
            </span>
            <template v-if="primarySender?.address && suiteStore.isAnyModuleEnabled('contacts') && !senderAlreadyInContacts">
              <button
                v-if="senderNameMatchContact"
                type="button"
                class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/20 hover:bg-blue-500/30 border border-blue-400/45 text-blue-200 text-[10.5px] font-semibold transition"
                :title="L(`Tilføj e-mailen og evt. foto til eksisterende kontakt '${senderNameMatchContact.fullName}'`, `Add email and optional photo to existing contact '${senderNameMatchContact.fullName}'`)"
                @click="
                  suiteStore.mergeSenderIntoContact(
                    senderNameMatchContact,
                    primarySender.name,
                    primarySender.address,
                    senderEmailImageCandidates
                  )
                "
              >
                <UserPlus class="w-3 h-3" />
                <span>{{ L('Flet med', 'Merge with') }} {{ senderNameMatchContact.fullName }}</span>
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[10.5px] font-semibold transition"
                :title="
                  senderNameMatchContact
                    ? L('Opret som ny kontakt eller vælg en anden kontakt at flette med', 'Create as a new contact or choose another contact to merge with')
                    : L('Gem som ny kontakt eller tilføj til eksisterende kontakt i CardDAV', 'Save as new contact or merge into an existing CardDAV contact')
                "
                @click="
                  suiteStore.saveSenderAsContact(
                    primarySender.name,
                    primarySender.address,
                    senderEmailImageCandidates
                  )
                "
              >
                <UserPlus class="w-3 h-3" />
                <span>{{ senderNameMatchContact ? L('Ny / anden kontakt', 'New / other contact') : L('Gem / Flet i kontakter', 'Save / Merge contact') }}</span>
              </button>
            </template>

            <button
              v-if="msg.unsubscribe?.url || msg.unsubscribe?.mailto"
              type="button"
              class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-400/45 text-slate-300 hover:text-rose-200 text-[10.5px] font-semibold transition"
              :title="L('Afmeld dette nyhedsbrev via List-Unsubscribe', 'Unsubscribe from this newsletter via List-Unsubscribe')"
              @click="handleUnsubscribe"
            >
              <MailX class="w-3 h-3 text-rose-400" />
              <span>{{ L('Afmeld nyhedsbrev', 'Unsubscribe') }}</span>
            </button>
          </div>
          <div
            v-if="(msg.to && msg.to.length > 0) || !msg.cc || msg.cc.length === 0"
            class="flex items-baseline gap-2"
          >
            <span class="text-slate-500 font-medium w-10 shrink-0">{{ L('Til:', 'To:') }}</span>
            <span class="text-slate-300 break-all">
              {{
                msg.to && msg.to.length > 0
                  ? formatAddressList(msg.to)
                  : L('(Skjulte modtagere)', '(Undisclosed recipients)')
              }}
            </span>
          </div>
          <div v-if="msg.cc && msg.cc.length > 0" class="flex items-baseline gap-2">
            <span class="text-slate-500 font-medium w-10 shrink-0">{{ L('Kopi:', 'Cc:') }}</span>
            <span class="text-slate-400 break-all">
              {{ formatAddressList(msg.cc) }}
            </span>
          </div>
          <div v-if="msg.bcc && msg.bcc.length > 0" class="flex items-baseline gap-2">
            <span class="text-slate-500 font-medium w-10 shrink-0">Bcc:</span>
            <span class="text-slate-400 break-all">
              {{ formatAddressList(msg.bcc) }}
            </span>
          </div>
        </div>

        <!-- Kladde-handlingsbjælke -->
        <div
          v-if="store.isDraftMessage(msg)"
          class="px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-400/35 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span class="flex items-center gap-2 text-amber-200 font-medium">
            <Pencil class="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>{{ L('Dette er en gemt kladde — du kan fortsætte med at redigere og sende den.', 'This is a saved draft — you can continue editing and sending it.') }}</span>
          </span>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] transition"
              @click="store.editDraftMessage(msg)"
            >
              {{ L('Fortsæt redigering', 'Continue editing') }}
            </button>
            <button
              type="button"
              class="px-2.5 py-1 rounded-lg bg-black/25 hover:bg-rose-500/25 border border-white/15 hover:border-rose-400/40 text-slate-200 hover:text-rose-200 font-medium text-[11px] transition"
              @click="store.deleteSelectedMessages([msg], $event.shiftKey)"
            >
              {{ L('Kassér', 'Discard') }}
            </button>
          </div>
        </div>

        <!-- Eksterne billeder kontrolbjælke -->
        <div
          v-if="hasRemoteImages && !preferPlainText"
          class="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-2 text-[11px]"
        >
          <span class="flex items-center gap-1.5 text-slate-400">
            <ShieldAlert class="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>{{ allowRemoteImages ? L('Eksterne billeder vises i denne e-mail', 'External images are shown in this email') : L('Eksterne billeder er skjult mod tracking', 'External images are hidden for tracking protection') }}</span>
          </span>
          <button
            type="button"
            class="text-blue-400 hover:text-blue-300 font-semibold"
            @click="allowRemoteImages = !allowRemoteImages"
          >
            {{ allowRemoteImages ? L('Skjul eksterne billeder', 'Hide external images') : L('Vis eksterne billeder', 'Show external images') }}
          </button>
        </div>

        <!-- Kalender-invitation (.ics) med direkte CalDAV konflikt-tjek & 1-kliks import -->
        <div
          v-if="msg.calendarInvite"
          class="p-3 rounded-xl bg-blue-600/15 border border-blue-500/40 flex flex-wrap items-center justify-between gap-3"
        >
          <div class="flex items-start gap-2.5 min-w-0 flex-1">
            <div class="w-8 h-8 rounded-lg bg-blue-600/30 flex items-center justify-center text-blue-300 shrink-0 mt-0.5">
              <Calendar class="w-4 h-4" />
            </div>
            <div class="min-w-0 space-y-0.5">
              <div class="text-xs font-bold text-slate-100 truncate">
                📅 {{ L('Kalenderinvitation:', 'Calendar invitation:') }} {{ msg.calendarInvite.summary }}
              </div>
              <div class="text-[11px] text-blue-200 truncate">
                <span v-if="msg.calendarInvite.start">{{ formatIcsDateLabel(msg.calendarInvite.start) }} • </span>
                <span v-if="msg.calendarInvite.location">{{ msg.calendarInvite.location }} • </span>
                <span v-if="msg.calendarInvite.organizer">{{ L('Arrangør:', 'Organizer:') }} {{ msg.calendarInvite.organizer }}</span>
              </div>
              <div
                v-if="suiteStore.isAnyModuleEnabled('calendar') && msg.calendarInvite.start"
                class="pt-0.5"
              >
                <span
                  v-if="inviteConflicts.length > 0"
                  class="inline-flex items-center gap-1 text-[10.5px] font-semibold text-amber-300"
                >
                  <AlertTriangle class="w-3 h-3 shrink-0" />
                  {{ L(`Konflikt med ${inviteConflicts.length} aftale(r): "${inviteConflicts[0].title}"`, `Conflicts with ${inviteConflicts.length} event(s): "${inviteConflicts[0].title}"`) }}
                </span>
                <span
                  v-else
                  class="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-300"
                >
                  <CheckCircle2 class="w-3 h-3 shrink-0" />
                  {{ L('Tidspunktet er ledigt i din kalender', 'Time slot is free in your calendar') }}
                </span>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <template v-if="suiteStore.isAnyModuleEnabled('calendar') && calendarStore.writableCalendars.length > 0">
              <select
                v-if="calendarStore.writableCalendars.length > 1 && !addedInviteToCalendar"
                v-model="inviteCalendarId"
                class="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-slate-200 focus:outline-none"
              >
                <option
                  v-for="cal in calendarStore.writableCalendars"
                  :key="cal.id"
                  :value="cal.id"
                >
                  {{ cal.name }}
                </option>
              </select>

              <button
                v-if="!addedInviteToCalendar"
                type="button"
                :disabled="isAddingInvite"
                class="px-3 py-1.5 rounded-lg dav-theme-btn text-xs font-semibold flex items-center gap-1.5 shadow transition disabled:opacity-50"
                @click="addInviteToCalendar"
              >
                <CalendarPlus class="w-3.5 h-3.5" />
                <span>{{ isAddingInvite ? L('Tilføjer...', 'Adding...') : L('Tilføj til kalender', 'Add to calendar') }}</span>
              </button>

              <button
                v-else
                type="button"
                class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow transition"
                @click="suiteStore.setActiveModule('calendar')"
              >
                <Calendar class="w-3.5 h-3.5" />
                <span>{{ L('Åbn i Kalender', 'Open in Calendar') }}</span>
              </button>
            </template>

            <div
              v-if="msg.calendarInvite.organizer && msg.calendarInvite.method !== 'CANCEL'"
              class="inline-flex items-center gap-1 bg-slate-900/90 p-0.5 rounded-lg border border-slate-700/80"
            >
              <button
                type="button"
                :disabled="rsvpSending !== null"
                class="px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition disabled:opacity-50"
                :class="rsvpAnswered === 'ACCEPTED' ? 'bg-emerald-600 text-white' : 'text-emerald-300 hover:bg-emerald-500/20'"
                @click="handleInviteRsvp('ACCEPTED')"
              >
                <Check class="w-3 h-3" />
                <span>{{ L('Acceptér', 'Accept') }}</span>
              </button>
              <button
                type="button"
                :disabled="rsvpSending !== null"
                class="px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition disabled:opacity-50"
                :class="rsvpAnswered === 'TENTATIVE' ? 'bg-amber-600 text-white' : 'text-amber-300 hover:bg-amber-500/20'"
                @click="handleInviteRsvp('TENTATIVE')"
              >
                <HelpCircle class="w-3 h-3" />
                <span>{{ L('Måske', 'Maybe') }}</span>
              </button>
              <button
                type="button"
                :disabled="rsvpSending !== null"
                class="px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition disabled:opacity-50"
                :class="rsvpAnswered === 'DECLINED' ? 'bg-rose-600 text-white' : 'text-rose-300 hover:bg-rose-500/20'"
                @click="handleInviteRsvp('DECLINED')"
              >
                <XCircle class="w-3 h-3" />
                <span>{{ L('Afslå', 'Decline') }}</span>
              </button>
            </div>

            <button
              type="button"
              class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition"
              :title="L('Download .ics fil', 'Download .ics file')"
              @click="downloadIcsInvite"
            >
              <Download class="w-3.5 h-3.5 text-blue-400" />
              <span>.ics</span>
            </button>
          </div>
        </div>

        <!-- Vedhæftede filer -->
        <div
          v-if="downloadableAttachments.length > 0"
          class="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-2"
        >
          <span class="flex items-center gap-1 text-[11px] text-slate-400 font-medium">
            <Paperclip class="w-3.5 h-3.5 text-blue-400" />
            {{ L('Vedhæftninger', 'Attachments') }} ({{ downloadableAttachments.length }}):
          </span>
          <template v-for="att in downloadableAttachments" :key="att.id">
            <div
              v-if="isPreviewableAttachment(att)"
              class="inline-flex items-center rounded-lg bg-slate-800 border border-slate-700 overflow-hidden text-xs text-slate-200"
            >
              <button
                type="button"
                class="inline-flex items-center gap-1.5 px-2.5 py-1 hover:bg-slate-700/80 transition cursor-pointer"
                :title="L('Forhåndsvis vedhæftning', 'Preview attachment')"
                @click="openAttachmentPreview(att)"
              >
                <FileText v-if="isPdfAttachment(att)" class="w-3 h-3 text-red-400 shrink-0" />
                <ImageIcon v-else-if="isSafeImageAttachment(att)" class="w-3 h-3 text-blue-400 shrink-0" />
                <Eye v-else class="w-3 h-3 text-emerald-400 shrink-0" />
                <span class="truncate max-w-[180px]">{{ att.filename }}</span>
                <span class="text-[10px] text-slate-400">({{ formatBytes(att.size) }})</span>
              </button>
              <a
                :href="getAttachmentDownloadUrl(msg.folder, msg.uid, att.id)"
                target="_blank"
                rel="noopener noreferrer"
                class="px-2 py-1 border-l border-slate-700 hover:bg-slate-700/80 text-slate-300 hover:text-white transition"
                :title="L('Download', 'Download')"
              >
                <Download class="w-3 h-3 text-blue-400" />
              </a>
            </div>
            <a
              v-else
              :href="getAttachmentDownloadUrl(msg.folder, msg.uid, att.id)"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 transition"
            >
              <Download class="w-3 h-3 text-blue-400" />
              <span class="truncate max-w-[180px]">{{ att.filename }}</span>
              <span class="text-[10px] text-slate-400">({{ formatBytes(att.size) }})</span>
            </a>
          </template>
        </div>
      </div>

      <!-- Brødtekst -->
      <div class="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
        <div
          v-if="store.isLoadingMessage"
          class="text-xs text-slate-400 animate-pulse"
        >
          {{ L('Henter fuld besked fra IMAP-serveren...', 'Fetching full message from IMAP server...') }}
        </div>

        <div
          v-if="msg.htmlBody && !preferPlainText"
          class="mail-html-body rounded-xl p-5 text-sm leading-relaxed overflow-x-auto transition-colors"
          :class="isLightPaper
            ? 'bg-white text-slate-900 shadow-inner border border-slate-200'
            : 'bg-slate-900/65 text-slate-100 border border-slate-800/90'"
          v-html="processedHtml"
        ></div>

        <pre
          v-else
          class="whitespace-pre-wrap font-sans text-sm leading-relaxed rounded-xl p-5 transition-colors"
          :class="isLightPaper
            ? 'bg-white text-slate-900 shadow-inner border border-slate-200'
            : 'bg-slate-900/50 text-slate-100 border border-slate-800/80'"
        >{{ msg.textBody || L('(Tom besked)', '(Empty message)') }}</pre>

        <div v-if="pdfAttachments.length > 0" class="pt-3 border-t border-slate-800 space-y-2">
          <div
            v-for="pdfAtt in pdfAttachments"
            :key="pdfAtt.id"
            class="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden"
          >
            <div
              class="px-3 py-2 bg-slate-900/95 flex flex-wrap items-center justify-between gap-2"
              :class="expandedPdfIds[pdfAtt.id] ? 'border-b border-slate-800' : 'hover:bg-slate-800/70 transition'"
            >
              <button
                type="button"
                class="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                :title="expandedPdfIds[pdfAtt.id] ? L('Skjul PDF', 'Hide PDF') : L('Vis PDF i mailen', 'Show PDF in email')"
                @click="togglePdfExpanded(pdfAtt.id)"
              >
                <FileText class="w-4 h-4 text-red-400 shrink-0" />
                <span class="text-xs font-medium text-slate-200 truncate">{{ pdfAtt.filename }}</span>
                <span class="text-[11px] text-slate-400 shrink-0">({{ formatBytes(pdfAtt.size) }})</span>
              </button>
              <div class="flex items-center gap-1.5 shrink-0">
                <template v-if="expandedPdfIds[pdfAtt.id]">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 transition"
                    @click="openAttachmentPreview(pdfAtt)"
                  >
                    <Eye class="w-3 h-3 text-blue-400" />
                    <span>{{ L('Fuld visning', 'Full view') }}</span>
                  </button>
                  <a
                    :href="getAttachmentPreviewUrl(msg.folder, msg.uid, pdfAtt.id)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 transition"
                    :title="L('Åbn i ny fane', 'Open in new tab')"
                  >
                    <ExternalLink class="w-3 h-3 text-slate-300" />
                    <span class="hidden sm:inline">{{ L('Ny fane', 'New tab') }}</span>
                  </a>
                  <a
                    :href="getAttachmentDownloadUrl(msg.folder, msg.uid, pdfAtt.id)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 transition"
                    :title="L('Download PDF', 'Download PDF')"
                  >
                    <Download class="w-3 h-3 text-blue-400" />
                    <span class="hidden sm:inline">Download</span>
                  </a>
                </template>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-300 transition"
                  :title="expandedPdfIds[pdfAtt.id] ? L('Skjul PDF', 'Hide PDF') : L('Vis PDF i mailen', 'Show PDF in email')"
                  @click="togglePdfExpanded(pdfAtt.id)"
                >
                  <ChevronDown
                    class="w-3.5 h-3.5 transition-transform"
                    :class="expandedPdfIds[pdfAtt.id] ? 'rotate-180' : ''"
                  />
                  <span>{{ expandedPdfIds[pdfAtt.id] ? L('Skjul', 'Hide') : L('Vis i mailen', 'Show in email') }}</span>
                </button>
              </div>
            </div>
            <iframe
              v-if="expandedPdfIds[pdfAtt.id]"
              :src="getAttachmentPreviewUrl(msg.folder, msg.uid, pdfAtt.id)"
              :title="pdfAtt.filename"
              loading="lazy"
              class="w-full h-[520px] sm:h-[680px] bg-white border-0 block"
            />
          </div>
        </div>

        <div v-if="imageAttachments.length > 0" class="pt-3 border-t border-slate-800 space-y-2">
          <div class="flex items-center gap-1.5 text-xs font-semibold text-slate-400">
            <ImageIcon class="w-3.5 h-3.5 text-blue-400" />
            <span>{{ L('Forhåndsvisning af vedhæftede billeder', 'Attached image previews') }}</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              v-for="imgAtt in imageAttachments"
              :key="imgAtt.id"
              class="p-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 space-y-1.5 cursor-pointer transition"
              :title="L('Klik for at forstørre', 'Click to enlarge')"
              @click="openAttachmentPreview(imgAtt)"
            >
              <img
                :src="getAttachmentPreviewUrl(msg.folder, msg.uid, imgAtt.id)"
                :alt="imgAtt.filename"
                class="rounded-lg max-h-64 w-auto mx-auto object-contain"
              />
              <div class="text-[11px] text-slate-400 text-center truncate">
                {{ imgAtt.filename }}
              </div>
            </div>
          </div>
        </div>

        <!-- Hurtigsvar i bunden af mailen -->
        <div
          v-if="canQuickReply"
          class="pt-3 border-t border-slate-800/90"
        >
          <div
            class="rounded-xl border p-3 space-y-2.5 transition"
            :class="
              currentTheme.wallpaper
                ? 'bg-black/35 border-white/15 backdrop-blur-md'
                : 'bg-slate-900/90 border-slate-800'
            "
          >
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="flex items-center gap-2 min-w-0">
                <Reply class="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span class="text-slate-300 font-medium truncate">
                  {{ L('Hurtigsvar til', 'Quick reply to') }} {{ quickReplyRecipientSummary }}
                </span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  v-if="quickReplyExtraCcList.length > 0"
                  type="button"
                  class="px-2 py-0.5 rounded-md border text-[11px] transition"
                  :class="
                    quickReplyAll
                      ? 'bg-blue-500/20 border-blue-400/40 text-blue-200 font-semibold'
                      : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                  "
                  @click="quickReplyAll = !quickReplyAll"
                >
                  {{ quickReplyAll ? L('Svar alle', 'Reply all') : L('Kun afsender', 'Sender only') }}
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-300 transition"
                  :title="L('Åbn i fuldt skrivevindue (vedhæft filer, CC/BCC, formatering)', 'Open in full compose window (attachments, CC/BCC, formatting)')"
                  @click="expandQuickReplyToCompose"
                >
                  <ExternalLink class="w-3 h-3" />
                  <span>{{ L('Udvid', 'Expand') }}</span>
                </button>
              </div>
            </div>

            <textarea
              v-model="quickReplyText"
              rows="2"
              :placeholder="L('Skriv et hurtigt svar... (Ctrl+Enter for at sende)', 'Write a quick reply... (Ctrl+Enter to send)')"
              class="w-full px-3 py-2 rounded-lg bg-slate-950/90 border border-slate-800 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500 resize-y"
              @input="quickReplyMissingAttachment = false"
              @keydown.ctrl.enter.prevent="handleQuickReplySend()"
              @keydown.meta.enter.prevent="handleQuickReplySend()"
            ></textarea>

            <div
              v-if="quickReplyMissingAttachment"
              class="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100"
            >
              <span class="flex items-center gap-1.5">
                <AlertTriangle class="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{{ L('Du nævner en vedhæftning, men har ingen fil vedhæftet.', 'You mention an attachment, but no file is attached.') }}</span>
              </span>
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100"
                  @click="expandQuickReplyToCompose"
                >
                  {{ L('Åbn for at vedhæfte', 'Open to attach') }}
                </button>
                <button
                  type="button"
                  class="px-2 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold"
                  @click="handleQuickReplySend(true)"
                >
                  {{ L('Send alligevel', 'Send anyway') }}
                </button>
              </div>
            </div>

            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] text-slate-500 hidden sm:inline">
                {{
                  store.sendDelaySeconds > 0
                    ? L(`Med ${store.sendDelaySeconds} sek. fortrydelsesvindue`, `Includes ${store.sendDelaySeconds}s undo window`)
                    : L('Sendes straks (ingen forsinkelse)', 'Sends immediately (no delay)')
                }}
              </span>
              <button
                type="button"
                :disabled="!quickReplyText.trim() || store.isSendingMail"
                class="ml-auto px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-1.5 transition"
                @click="handleQuickReplySend()"
              >
                <Send class="w-3.5 h-3.5" />
                <span>{{ L('Send svar', 'Send reply') }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </template>
  </main>

  <Teleport to="body">
    <div
      v-if="previewAttachment && msg"
      class="fixed inset-0 z-[120] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5"
      @click.self="closeAttachmentPreview"
    >
      <div
        class="w-full max-w-6xl h-[90vh] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col overflow-hidden"
      >
        <div class="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div class="flex items-center gap-2 min-w-0">
            <FileText v-if="isPdfAttachment(previewAttachment)" class="w-4 h-4 text-red-400 shrink-0" />
            <ImageIcon v-else-if="isSafeImageAttachment(previewAttachment)" class="w-4 h-4 text-blue-400 shrink-0" />
            <Eye v-else class="w-4 h-4 text-emerald-400 shrink-0" />
            <span class="text-sm font-medium text-slate-100 truncate">{{ previewAttachment.filename }}</span>
            <span class="text-xs text-slate-400 shrink-0">({{ formatBytes(previewAttachment.size) }})</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <a
              :href="getAttachmentPreviewUrl(msg.folder, msg.uid, previewAttachment.id)"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 transition"
            >
              <ExternalLink class="w-3.5 h-3.5" />
              <span class="hidden sm:inline">{{ L('Åbn i ny fane', 'Open in new tab') }}</span>
            </a>
            <a
              :href="getAttachmentDownloadUrl(msg.folder, msg.uid, previewAttachment.id)"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 transition"
            >
              <Download class="w-3.5 h-3.5 text-blue-400" />
              <span class="hidden sm:inline">Download</span>
            </a>
            <button
              type="button"
              class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition"
              :title="L('Luk forhåndsvisning', 'Close preview')"
              @click="closeAttachmentPreview"
            >
              <X class="w-4 h-4" />
            </button>
          </div>
        </div>

        <div class="flex-1 min-h-0 overflow-auto bg-slate-950/60">
          <div
            v-if="isSafeImageAttachment(previewAttachment)"
            class="w-full h-full flex items-center justify-center p-4"
          >
            <img
              :src="getAttachmentPreviewUrl(msg.folder, msg.uid, previewAttachment.id)"
              :alt="previewAttachment.filename"
              class="max-h-full max-w-full object-contain rounded-lg"
            />
          </div>
          <iframe
            v-else
            :src="getAttachmentPreviewUrl(msg.folder, msg.uid, previewAttachment.id)"
            :title="previewAttachment.filename"
            class="w-full h-full bg-white border-0 block"
          />
        </div>
      </div>
    </div>
  </Teleport>
</template>
