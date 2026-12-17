<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue';
import {
  Users,
  Star,
  Camera,
  Mail,
  Phone,
  Building2,
  Cake,
  Heart,
  MapPin,
  Globe,
  FileText,
  Tag,
  Pencil,
  Trash2,
  Lock,
  ExternalLink,
  BookUser,
  Plus,
  CheckSquare,
  Square,
  X,
  Download,
  RefreshCw,
  ChevronLeft,
  Smartphone,
  Search,
  QrCode,
  Sparkles,
  Check,
  Printer
} from 'lucide-vue-next';
import ContactsTopBar from './ContactsTopBar.vue';
import { useContactsStore } from '../../stores/contactsStore';
import { useSuiteStore } from '../../stores/suiteStore';
import { useTheme } from '../../composables/useTheme';
import { useViewport } from '../../composables/useViewport';
import { L, dateLocale } from '../../i18n';
import { apiGenerateContactQr } from '../../services/carddavApi';
import { processContactPhotoFile } from '../../utils/contactPhoto';
import { resolveContactAvatarSrc, markGravatarFailed } from '../../utils/gravatar';
import type { Contact } from '../../types/contacts';

const SIDEBAR_WIDTH_KEY = 'brogaard_contacts_sidebar_width_v1';
const LIST_WIDTH_KEY = 'brogaard_contacts_list_width_v1';
const SIDEBAR_COLLAPSED_KEY = 'brogaard_contacts_sidebar_collapsed_v1';

const store = useContactsStore();
const suiteStore = useSuiteStore();
const { currentTheme } = useTheme();
const { isMobile, isStandalonePwa, displayModeLabel } = useViewport();

const mobileDrawerOpen = ref(false);
const mobilePane = ref<'list' | 'detail'>('list');

const sidebarCollapsed = ref<boolean>(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true');
const sidebarWidth = ref<number>(
  Math.min(360, Math.max(180, Number(localStorage.getItem(SIDEBAR_WIDTH_KEY)) || 240))
);
const listWidth = ref<number>(
  Math.min(520, Math.max(260, Number(localStorage.getItem(LIST_WIDTH_KEY)) || 340))
);
const isResizing = ref(false);
const listScrollRef = ref<HTMLElement | null>(null);

const bulkTagInput = ref('');
const stagedTagsToAdd = ref<string[]>([]);
const bulkOrgInput = ref('');
const mergePrimaryId = ref('');

// Automatisk dublet-finder
interface DuplicateGroup {
  key: string;
  contacts: Contact[];
  reasons: string[];
}

const isDuplicatesModalOpen = ref(false);
const duplicatePrimaryByGroup = ref<Record<string, string>>({});

const duplicateGroups = computed<DuplicateGroup[]>(() => {
  const writable = store.contacts.filter((c) => !store.isAddressBookReadOnly(c.addressBookId));
  if (writable.length < 2) return [];

  const parent = writable.map((_, idx) => idx);
  const reasonsByEdge = new Map<string, Set<string>>();

  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number, reason: string) => {
    const ra = find(a);
    const rb = find(b);
    const pairKey = ra < rb ? `${ra}-${rb}` : `${rb}-${ra}`;
    let set = reasonsByEdge.get(pairKey);
    if (!set) {
      set = new Set<string>();
      reasonsByEdge.set(pairKey, set);
    }
    set.add(reason);
    if (ra !== rb) {
      parent[rb] = ra;
    }
  };

  const byEmail = new Map<string, number>();
  const byPhone = new Map<string, number>();
  const byName = new Map<string, number>();

  writable.forEach((c, idx) => {
    for (const em of c.emails || []) {
      const key = em.value?.trim().toLowerCase();
      if (!key) continue;
      const prev = byEmail.get(key);
      if (prev !== undefined) union(prev, idx, L('Samme e-mail', 'Same email'));
      else byEmail.set(key, idx);
    }
    for (const ph of c.phones || []) {
      const digits = (ph.value || '').replace(/\D/g, '');
      const key = digits.length >= 8 ? digits.slice(-8) : digits;
      if (key.length < 6) continue;
      const prev = byPhone.get(key);
      if (prev !== undefined) union(prev, idx, L('Samme telefon', 'Same phone'));
      else byPhone.set(key, idx);
    }
    const cleanName = (c.fullName || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    if (cleanName.length >= 4 && !cleanName.includes('unavngivet')) {
      const prev = byName.get(cleanName);
      if (prev !== undefined) union(prev, idx, L('Samme navn', 'Same name'));
      else byName.set(cleanName, idx);
    }
  });

  const grouped = new Map<number, number[]>();
  for (let i = 0; i < writable.length; i++) {
    const r = find(i);
    const arr = grouped.get(r);
    if (arr) arr.push(i);
    else grouped.set(r, [i]);
  }

  const results: DuplicateGroup[] = [];
  for (const [, indices] of grouped.entries()) {
    if (indices.length < 2) continue;
    const reasonSet = new Set<string>();
    for (let i = 0; i < indices.length; i++) {
      for (let j = i + 1; j < indices.length; j++) {
        const pairKey1 = `${indices[i]}-${indices[j]}`;
        const pairKey2 = `${indices[j]}-${indices[i]}`;
        reasonsByEdge.get(pairKey1)?.forEach((r) => reasonSet.add(r));
        reasonsByEdge.get(pairKey2)?.forEach((r) => reasonSet.add(r));
      }
    }
    const list = indices
      .map((i) => writable[i])
      .sort((a, b) => a.fullName.localeCompare(b.fullName, dateLocale.value));
    results.push({
      key: list.map((c) => c.id).join('|'),
      contacts: list,
      reasons: reasonSet.size > 0 ? Array.from(reasonSet) : [L('Mulig dublet', 'Possible duplicate')]
    });
  }
  return results;
});

function getDuplicatePrimaryId(group: DuplicateGroup): string {
  const chosen = duplicatePrimaryByGroup.value[group.key];
  if (chosen && group.contacts.some((c) => c.id === chosen)) return chosen;
  const preferred =
    group.contacts.find((c) => Boolean(c.photoDataUrl)) ||
    group.contacts
      .slice()
      .sort((a, b) => b.emails.length + b.phones.length - (a.emails.length + a.phones.length))[0] ||
    group.contacts[0];
  return preferred.id;
}

async function mergeDuplicateGroup(group: DuplicateGroup) {
  const primaryId = getDuplicatePrimaryId(group);
  const primary = group.contacts.find((c) => c.id === primaryId) || group.contacts[0];
  const secondaries = group.contacts.filter((c) => c.id !== primary.id);
  if (secondaries.length === 0) return;
  await store.mergeContacts(primary, secondaries);
}

// Kontakt QR-kode
const qrModalContact = ref<Contact | null>(null);
const qrDataUrl = ref('');
const isLoadingQr = ref(false);

async function openContactQrModal(contact: Contact) {
  qrModalContact.value = contact;
  qrDataUrl.value = '';
  isLoadingQr.value = true;
  try {
    const res = await apiGenerateContactQr(contact);
    qrDataUrl.value = res.qrDataUrl;
  } catch (err: any) {
    qrModalContact.value = null;
    suiteStore.notify(
      L('QR-fejl', 'QR error'),
      err?.message || L('Kunne ikke danne QR-kode for kontakten.', 'Could not generate contact QR code.'),
      'error'
    );
  } finally {
    isLoadingQr.value = false;
  }
}

function downloadContactQrPng() {
  if (!qrDataUrl.value || !qrModalContact.value) return;
  const a = document.createElement('a');
  a.href = qrDataUrl.value;
  a.download = `${(qrModalContact.value.fullName || 'kontakt').replace(/[^a-z0-9-_]/gi, '_')}-qr.png`;
  a.click();
}

const allVisibleSelected = computed<boolean>(
  () =>
    store.filteredContacts.length > 0 &&
    store.filteredContacts.every((c) => store.isContactSelected(c.id))
);

const selectedEmailRecipients = computed<Array<{ email: string; name?: string }>>(() => {
  const list: Array<{ email: string; name?: string }> = [];
  for (const c of store.selectedContacts) {
    const primary = (c.emails || []).find((e) => e.value?.trim());
    if (primary) {
      list.push({ email: primary.value.trim(), name: c.fullName });
    }
  }
  return list;
});

const selectedContactsTagSummary = computed<Array<{ name: string; count: number }>>(() => {
  const counts = new Map<string, { name: string; count: number }>();
  for (const c of store.writableSelectedContacts) {
    const seenInContact = new Set<string>();
    for (const rawCat of c.categories || []) {
      const clean = rawCat.trim();
      const lower = clean.toLowerCase();
      if (!clean || seenInContact.has(lower)) continue;
      seenInContact.add(lower);
      const existing = counts.get(lower);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(lower, { name: clean, count: 1 });
      }
    }
  }
  return Array.from(counts.values()).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, dateLocale.value)
  );
});

const parsedTagsToAdd = computed<string[]>(() => {
  const result: string[] = [];
  const seen = new Set<string>();
  const pushTag = (raw: string) => {
    const clean = raw.trim();
    const lower = clean.toLowerCase();
    if (!clean || seen.has(lower)) return;
    seen.add(lower);
    result.push(clean);
  };
  for (const tag of stagedTagsToAdd.value) pushTag(tag);
  for (const part of bulkTagInput.value.split(',')) pushTag(part);
  return result;
});

watch(
  () => suiteStore.pendingContactOpenId,
  (contactId) => {
    if (!contactId) return;
    const found = store.contacts.find((c) => c.id === contactId);
    if (found) {
      store.selectContact(found);
      if (isMobile.value) {
        mobilePane.value = 'detail';
      }
    }
    suiteStore.pendingContactOpenId = null;
  },
  { immediate: true }
);

watch(
  () => store.selectionFocusId || store.selectedContactId,
  async (contactId) => {
    if (!contactId || !listScrollRef.value) return;
    await nextTick();
    const rows = listScrollRef.value.querySelectorAll<HTMLElement>('[data-contact-row-id]');
    for (const row of rows) {
      if (row.dataset.contactRowId === contactId) {
        row.scrollIntoView({ block: 'nearest' });
        break;
      }
    }
  }
);

watch(
  () => store.selectedContactIds.length,
  (len) => {
    if (len === 0) {
      bulkTagInput.value = '';
      stagedTagsToAdd.value = [];
      bulkOrgInput.value = '';
      mergePrimaryId.value = '';
    }
  }
);

watch(
  () => store.writableSelectedContacts,
  (list) => {
    if (list.length === 0) {
      mergePrimaryId.value = '';
      return;
    }
    if (!list.some((c) => c.id === mergePrimaryId.value)) {
      const preferred =
        list.find((c) => Boolean(c.photoDataUrl)) ||
        list
          .slice()
          .sort(
            (a, b) =>
              b.emails.length + b.phones.length - (a.emails.length + a.phones.length)
          )[0] ||
        list[0];
      mergePrimaryId.value = preferred.id;
    }
  },
  { immediate: true }
);

function toggleSidebar() {
  if (isMobile.value) {
    mobileDrawerOpen.value = !mobileDrawerOpen.value;
    return;
  }
  sidebarCollapsed.value = !sidebarCollapsed.value;
  localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(sidebarCollapsed.value));
}

function selectBookFilter(bookId: string) {
  store.selectedAddressBookId = bookId;
  if (isMobile.value) {
    mobileDrawerOpen.value = false;
    mobilePane.value = 'list';
  }
}

function selectTagFilter(catName: string) {
  store.selectedCategory = store.selectedCategory === catName ? 'ALL' : catName;
  if (isMobile.value) {
    mobileDrawerOpen.value = false;
    mobilePane.value = 'list';
  }
}

function startResizeSidebar(e: MouseEvent) {
  e.preventDefault();
  isResizing.value = true;
  const startX = e.clientX;
  const startWidth = sidebarWidth.value;

  const onMouseMove = (moveEvent: MouseEvent) => {
    const delta = moveEvent.clientX - startX;
    sidebarWidth.value = Math.min(360, Math.max(180, startWidth + delta));
  };

  const onMouseUp = () => {
    isResizing.value = false;
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth.value));
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
  };

  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
}

function resetSidebarWidth() {
  sidebarWidth.value = 240;
  localStorage.setItem(SIDEBAR_WIDTH_KEY, '240');
}

function startResizeList(e: MouseEvent) {
  e.preventDefault();
  isResizing.value = true;
  const startX = e.clientX;
  const startWidth = listWidth.value;

  const onMouseMove = (moveEvent: MouseEvent) => {
    const delta = moveEvent.clientX - startX;
    listWidth.value = Math.min(520, Math.max(260, startWidth + delta));
  };

  const onMouseUp = () => {
    isResizing.value = false;
    localStorage.setItem(LIST_WIDTH_KEY, String(listWidth.value));
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
  };

  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
}

function resetListWidth() {
  listWidth.value = 340;
  localStorage.setItem(LIST_WIDTH_KEY, '340');
}

const AVATAR_PALETTE = [
  '#2563eb',
  '#059669',
  '#7c3aed',
  '#db2777',
  '#d97706',
  '#0891b2',
  '#4f46e5',
  '#e11d48'
];

function getAvatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

function getInitials(contact: Contact): string {
  const parts = contact.fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return (contact.fullName.trim().slice(0, 2) || '?').toUpperCase();
}

function formatBirthdayLabel(bday: string): string {
  const match = bday.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return bday;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(year, month - 1, day);
  const formatted = dt.toLocaleDateString(dateLocale.value, {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  const now = new Date();
  let age = now.getFullYear() - year;
  if (
    now.getMonth() + 1 < month ||
    (now.getMonth() + 1 === month && now.getDate() < day)
  ) {
    age--;
  }
  return year >= 1900 && age >= 0 && age <= 130 ? `${formatted} (${age} ${L('år', 'yrs')})` : formatted;
}

function formatSingleAddress(addr?: Contact['address']): string {
  if (!addr) return '';
  const hasCore = Boolean(
    addr.street?.trim() || addr.postalCode?.trim() || addr.city?.trim() || addr.country?.trim()
  );
  if (!hasCore) return '';
  return [
    addr.street,
    [addr.postalCode, addr.city].filter(Boolean).join(' '),
    addr.country
  ]
    .filter(Boolean)
    .join(', ');
}

function getContactAddressesList(contact: Contact): NonNullable<Contact['addresses']> {
  const raw =
    contact.addresses && contact.addresses.length > 0
      ? contact.addresses
      : contact.address
        ? [contact.address]
        : [];
  return raw.filter((a) => Boolean(formatSingleAddress(a)));
}

function addressTypeLabel(type?: string): string {
  if (type === 'work') return L('Arbejde', 'Work');
  if (type === 'other') return L('Anden', 'Other');
  return L('Privat', 'Home');
}

function getMapsUrlForAddress(addr: NonNullable<Contact['address']>): string {
  const q = formatSingleAddress(addr);
  return q ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(q)}` : '';
}

function escapePrintText(val?: string | null): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printContacts(list: Contact[], heading?: string) {
  if (typeof document === 'undefined' || list.length === 0) return;
  const titleText = heading || L('Kontakter — Brogaard Suite', 'Contacts — Brogaard Suite');

  const cardsHtml = list
    .map((c) => {
      const addrs = getContactAddressesList(c)
        .map((a) => `${escapePrintText(addressTypeLabel(a.type))}: ${escapePrintText(formatSingleAddress(a))}`)
        .join('<br>');
      const emails = (c.emails || []).map((e) => escapePrintText(e.value)).join(', ');
      const phones = (c.phones || []).map((p) => escapePrintText(p.value)).join(', ');
      const org = [c.title, c.organization].filter(Boolean).map(escapePrintText).join(' · ');
      return `<div class="card">
        <h2>${escapePrintText(c.fullName)}</h2>
        ${org ? `<div class="sub">${org}</div>` : ''}
        ${emails ? `<div><strong>${escapePrintText(L('E-mail:', 'Email:'))}</strong> ${emails}</div>` : ''}
        ${phones ? `<div><strong>${escapePrintText(L('Telefon:', 'Phone:'))}</strong> ${phones}</div>` : ''}
        ${addrs ? `<div><strong>${escapePrintText(L('Adresse:', 'Address:'))}</strong><br>${addrs}</div>` : ''}
        ${c.birthday ? `<div><strong>${escapePrintText(L('Fødselsdag:', 'Birthday:'))}</strong> ${escapePrintText(formatBirthdayLabel(c.birthday))}</div>` : ''}
        ${c.notes ? `<div class="notes">${escapePrintText(c.notes)}</div>` : ''}
      </div>`;
    })
    .join('');

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapePrintText(titleText)}</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #111827; background: #fff; margin: 20px; font-size: 13px; }
  h1 { font-size: 18px; margin: 0 0 14px 0; border-bottom: 1px solid #cbd5e1; padding-bottom: 8px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
  .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; break-inside: avoid; line-height: 1.45; }
  .card h2 { font-size: 15px; margin: 0 0 4px 0; }
  .sub { color: #475569; font-size: 12px; margin-bottom: 6px; }
  .notes { margin-top: 6px; color: #334155; font-size: 12px; white-space: pre-wrap; }
</style>
</head>
<body>
  <h1>${escapePrintText(titleText)} (${list.length})</h1>
  <div class="grid">${cardsHtml}</div>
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
  doc.write(html);
  doc.close();
  window.setTimeout(() => {
    win.focus();
    win.print();
    window.setTimeout(() => iframe.remove(), 1500);
  }, 150);
}

function getSafeWebsite(url?: string): string {
  if (!url) return '';
  return /^https?:\/\//i.test(url.trim()) ? url.trim() : '';
}

function emailTypeLabel(type: string): string {
  if (type === 'work') return L('Arbejde', 'Work');
  if (type === 'home') return L('Privat', 'Personal');
  return L('Anden', 'Other');
}

function phoneTypeLabel(type: string): string {
  if (type === 'mobile') return L('Mobil', 'Mobile');
  if (type === 'work') return L('Arbejde', 'Work');
  if (type === 'home') return L('Privat', 'Home');
  return L('Anden', 'Other');
}

function confirmDelete(contact: Contact) {
  const ok = window.confirm(
    L(
      `Er du sikker på, at du vil slette kontakten "${contact.fullName}" fra serveren?`,
      `Are you sure you want to delete contact "${contact.fullName}" from the server?`
    )
  );
  if (ok) {
    void store.deleteContact(contact);
  }
}

function handleContactRowClick(contact: Contact, e: MouseEvent) {
  if (e.shiftKey) {
    store.selectContact(contact, { range: true });
    return;
  }
  if (e.ctrlKey || e.metaKey) {
    store.selectContact(contact, { toggle: true });
    return;
  }
  store.selectContact(contact);
  if (isMobile.value) {
    mobilePane.value = 'detail';
  }
}

function isStagedTag(tagName: string): boolean {
  const lower = tagName.trim().toLowerCase();
  return stagedTagsToAdd.value.some((t) => t.trim().toLowerCase() === lower);
}

function toggleStagedTag(tagName: string) {
  const clean = tagName.trim();
  const lower = clean.toLowerCase();
  if (!clean) return;
  if (isStagedTag(clean)) {
    stagedTagsToAdd.value = stagedTagsToAdd.value.filter(
      (t) => t.trim().toLowerCase() !== lower
    );
  } else {
    stagedTagsToAdd.value = [...stagedTagsToAdd.value, clean];
  }
}

async function handleBulkAddTags() {
  if (store.isBulkUpdating || parsedTagsToAdd.value.length === 0) return;
  await store.bulkModifyTags(parsedTagsToAdd.value, []);
  bulkTagInput.value = '';
  stagedTagsToAdd.value = [];
}

async function handleBulkRemoveTag(tagName: string) {
  if (store.isBulkUpdating) return;
  await store.bulkModifyTags([], [tagName]);
}

async function handleBulkSetOrganization(clear = false) {
  if (store.isBulkUpdating) return;
  if (clear) {
    await store.bulkUpdateFields({ clearOrganization: true });
    bulkOrgInput.value = '';
    return;
  }
  const cleanOrg = bulkOrgInput.value.trim();
  if (!cleanOrg) return;
  const updated = await store.bulkUpdateFields({ organization: cleanOrg });
  if (updated > 0) {
    bulkOrgInput.value = '';
  }
}

function handleBulkSendEmail(field: 'bcc' | 'to' = 'bcc') {
  suiteStore.composeMailToMany(selectedEmailRecipients.value, field);
}

function confirmBulkDelete() {
  const writableCount = store.writableSelectedContacts.length;
  if (writableCount === 0) return;
  const readOnlyNote =
    store.readOnlySelectedCount > 0
      ? L(
          `\n\n(${store.readOnlySelectedCount} skrivebeskyttet(e) kontakt(er) springes over.)`,
          `\n\n(${store.readOnlySelectedCount} read-only contact(s) will be skipped.)`
        )
      : '';
  const ok = window.confirm(
    L(
      `Er du sikker på, at du vil slette ${writableCount} valgt(e) kontakt(er) fra serveren?${readOnlyNote}`,
      `Are you sure you want to delete ${writableCount} selected contact(s) from the server?${readOnlyNote}`
    )
  );
  if (ok) {
    void store.bulkDeleteContacts();
  }
}

async function confirmMergeSelected() {
  const list = store.writableSelectedContacts;
  if (list.length < 2) return;
  const primary = list.find((c) => c.id === mergePrimaryId.value) || list[0];
  const secondaries = list.filter((c) => c.id !== primary.id);
  const ok = window.confirm(
    L(
      `Flet ${list.length} valgte kontakter sammen til "${primary.fullName}"?\n\nAlle e-mailadresser, telefonnumre, tags, noter og evt. manglende profilbillede samles på hovedkontakten, og de ${secondaries.length} øvrige dublet(ter) slettes.`,
      `Merge ${list.length} selected contacts into "${primary.fullName}"?\n\nAll email addresses, phone numbers, tags, notes, and any missing profile photo will be combined into the primary contact, and the ${secondaries.length} other duplicate(s) will be deleted.`
    )
  );
  if (ok) {
    await store.mergeContacts(primary, secondaries);
  }
}

function countContactsInBook(bookId: string): number {
  return store.contacts.filter((c) => c.addressBookId === bookId).length;
}

async function handleQuickPhotoChange(e: Event, contact: Contact) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  try {
    const dataUrl = await processContactPhotoFile(file);
    await store.updateContactPhotoQuick(contact, dataUrl);
  } catch (err: any) {
    suiteStore.notify(
      L('Kunne ikke indlæse billede', 'Could not load image'),
      err?.message || L('Vælg venligst et gyldigt billede.', 'Please choose a valid image.'),
      'error'
    );
  }
}
</script>

<template>
  <div
    class="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
    :class="{ 'select-none': isResizing }"
  >
    <ContactsTopBar
      :sidebar-collapsed="isMobile ? !mobileDrawerOpen : sidebarCollapsed"
      @toggle-sidebar="toggleSidebar"
    />

    <!-- Backdrop for mobil slide-over skuffe -->
    <div
      v-if="isMobile && mobileDrawerOpen"
      class="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm"
      @click="mobileDrawerOpen = false"
    ></div>

    <div
      class="flex-1 flex min-h-0 overflow-hidden relative"
      :class="[
        currentTheme.wallpaper ? 'px-2 sm:px-2.5 pb-2 sm:pb-2.5 pt-2' : '',
        isMobile && mobileDrawerOpen ? 'z-50' : 'z-10'
      ]"
    >
      <!-- Venstre sidepanel: Adressebøger & Grupper (Desktop fast / Mobil slide-over skuffe) -->
      <template v-if="isMobile ? mobileDrawerOpen : !sidebarCollapsed">
        <aside
          class="flex flex-col justify-between p-3 select-none overflow-y-auto shrink-0 transition-all duration-300"
          :class="[
            isMobile
              ? 'fixed left-2 top-2 bottom-2 z-50 rounded-2xl border backdrop-blur-xl shadow-2xl'
              : 'h-full',
            !isMobile &&
              (currentTheme.wallpaper
                ? 'rounded-2xl border backdrop-blur-xl shadow-lg'
                : 'bg-slate-900/90 border-r border-slate-800'),
            isMobile && !currentTheme.wallpaper ? 'bg-slate-900/95 border-slate-700' : ''
          ]"
          :style="{
            width: isMobile ? 'min(285px, 85vw)' : `${sidebarWidth}px`,
            ...(currentTheme.wallpaper
              ? { backgroundColor: currentTheme.surface, borderColor: currentTheme.border }
              : {})
          }"
        >
          <div class="space-y-5">
            <!-- Adressebøger -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between px-1">
                <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {{ L('Adressebøger', 'Address Books') }}
                </span>
                <div class="flex items-center gap-1.5">
                  <span class="text-[10px] text-slate-500">
                    {{ store.addressBooks.length }}
                  </span>
                  <button
                    v-if="isMobile"
                    type="button"
                    class="p-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                    :title="L('Luk sidepanel', 'Close sidebar')"
                    @click="mobileDrawerOpen = false"
                  >
                    <X class="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <button
                type="button"
                class="w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-xs transition"
                :class="
                  store.selectedAddressBookId === 'ALL'
                    ? 'dav-theme-btn font-semibold shadow-sm'
                    : 'text-slate-200 hover:bg-white/10'
                "
                @click="selectBookFilter('ALL')"
              >
                <span class="flex items-center gap-2 truncate">
                  <Users class="w-3.5 h-3.5 shrink-0" />
                  <span class="truncate">{{ L('Alle kontakter', 'All contacts') }}</span>
                </span>
                <span class="text-[10.5px] opacity-80 shrink-0">{{ store.contacts.length }}</span>
              </button>

              <!-- Separat Favoritter-knap (Starred) -->
              <button
                type="button"
                class="w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-xs transition"
                :class="
                  store.selectedAddressBookId === 'FAVORITES'
                    ? 'dav-theme-btn font-semibold shadow-sm'
                    : 'text-slate-200 hover:bg-white/10'
                "
                @click="
                  selectBookFilter(
                    store.selectedAddressBookId === 'FAVORITES' ? 'ALL' : 'FAVORITES'
                  )
                "
              >
                <span class="flex items-center gap-2 truncate">
                  <Star
                    class="w-3.5 h-3.5 shrink-0"
                    :class="
                      store.selectedAddressBookId === 'FAVORITES'
                        ? 'fill-current text-amber-200'
                        : 'fill-amber-400 text-amber-400'
                    "
                  />
                  <span class="truncate">{{ L('Favoritter', 'Favorites') }}</span>
                </span>
                <span class="text-[10.5px] opacity-80 shrink-0">{{ store.favoritesCount }}</span>
              </button>

              <!-- Kommende fødselsdage & mærkedage (næste 30 dage) -->
              <button
                type="button"
                class="w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-xs transition"
                :class="
                  store.selectedAddressBookId === 'UPCOMING'
                    ? 'dav-theme-btn font-semibold shadow-sm'
                    : 'text-slate-200 hover:bg-white/10'
                "
                @click="
                  selectBookFilter(
                    store.selectedAddressBookId === 'UPCOMING' ? 'ALL' : 'UPCOMING'
                  )
                "
              >
                <span class="flex items-center gap-2 truncate">
                  <Cake
                    class="w-3.5 h-3.5 shrink-0"
                    :class="store.selectedAddressBookId === 'UPCOMING' ? 'text-pink-200' : 'text-pink-400'"
                  />
                  <span class="truncate">{{ L('Kommende (30 dage)', 'Upcoming (30 days)') }}</span>
                </span>
                <span class="text-[10.5px] opacity-80 shrink-0">{{ store.upcomingSpecialDatesCount }}</span>
              </button>

              <!-- Automatisk dublet-finder -->
              <button
                type="button"
                class="w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-xs transition text-slate-200 hover:bg-white/10"
                @click="isDuplicatesModalOpen = true"
              >
                <span class="flex items-center gap-2 truncate">
                  <Sparkles class="w-3.5 h-3.5 shrink-0 text-amber-400" />
                  <span class="truncate">{{ L('Find dubletter', 'Find duplicates') }}</span>
                </span>
                <span
                  class="px-1.5 py-0.2 rounded-full text-[10px] font-semibold shrink-0"
                  :class="duplicateGroups.length > 0 ? 'bg-amber-500/25 text-amber-200 border border-amber-400/40' : 'text-slate-400'"
                >
                  {{ duplicateGroups.length }}
                </span>
              </button>

              <button
                v-for="book in store.addressBooks"
                :key="book.id"
                type="button"
                class="w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-xs transition"
                :class="
                  store.selectedAddressBookId === book.id
                    ? 'dav-theme-btn font-semibold shadow-sm'
                    : 'text-slate-200 hover:bg-white/10'
                "
                @click="selectBookFilter(book.id)"
              >
                <span class="flex items-center gap-2 min-w-0">
                  <BookUser class="w-3.5 h-3.5 shrink-0" />
                  <span class="truncate">{{ book.name }}</span>
                  <Lock v-if="book.readOnly" class="w-3 h-3 text-amber-300 shrink-0" :title="L('Skrivebeskyttet', 'Read-only')" />
                </span>
                <span class="text-[10.5px] opacity-80 shrink-0">{{ countContactsInBook(book.id) }}</span>
              </button>
            </div>

            <!-- Grupper / Kategorier -->
            <div v-if="store.allCategories.length > 0" class="space-y-1.5">
              <div class="flex items-center justify-between px-1">
                <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {{ L('Grupper & Tags', 'Groups & Tags') }}
                </span>
                <button
                  v-if="store.selectedCategory !== 'ALL'"
                  type="button"
                  class="text-[10px] text-blue-400 hover:underline"
                  @click="store.selectedCategory = 'ALL'; if (isMobile) mobileDrawerOpen = false"
                >
                  {{ L('Nulstil', 'Reset') }}
                </button>
              </div>

              <div class="flex flex-wrap gap-1.5 px-1">
                <button
                  v-for="cat in store.allCategories"
                  :key="cat.name"
                  type="button"
                  class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border transition"
                  :class="
                    store.selectedCategory === cat.name
                      ? 'dav-theme-btn border-transparent font-semibold'
                      : 'bg-slate-800/70 border-slate-700/70 text-slate-300 hover:bg-slate-800'
                  "
                  @click="selectTagFilter(cat.name)"
                >
                  <Tag class="w-3 h-3" />
                  <span>{{ cat.name }}</span>
                  <span class="opacity-70 text-[10px]">({{ cat.count }})</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Bund: Fødselsdage & Mærkedage-status + visningstilstand -->
          <div class="pt-3 border-t border-white/10 space-y-2">
            <button
              v-if="store.contactsWithSpecialDatesCount > 0"
              type="button"
              class="w-full text-left p-2.5 rounded-xl bg-pink-500/10 hover:bg-pink-500/20 border border-pink-500/25 text-[11px] text-pink-200 flex items-start gap-2 transition"
              @click="selectBookFilter('UPCOMING')"
            >
              <Cake class="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
              <span>
                <template v-if="L('da', 'en') === 'da'">
                  <strong>{{ store.contactsWithSpecialDatesCount }}</strong> kontakt(er) med fødselsdag/mærkedag — se kommende (30 dage).
                </template>
                <template v-else>
                  <strong>{{ store.contactsWithSpecialDatesCount }}</strong> contact(s) with birthday/anniversary — view upcoming (30 days).
                </template>
              </span>
            </button>

            <div
              v-if="isMobile"
              class="px-2.5 py-1.5 rounded-xl bg-black/25 border border-white/10 flex items-center justify-between text-[11px] text-slate-400"
            >
              <span class="flex items-center gap-1.5">
                <Smartphone class="w-3.5 h-3.5 text-blue-400" />
                <span>{{ L('Visningstilstand', 'Display mode') }}</span>
              </span>
              <span
                class="font-semibold"
                :class="isStandalonePwa ? 'text-emerald-300' : 'text-slate-200'"
              >
                {{ displayModeLabel }}
              </span>
            </div>
          </div>
        </aside>

        <div
          v-if="!isMobile"
          class="cursor-col-resize transition-colors shrink-0 relative"
          :class="currentTheme.wallpaper ? 'w-2 bg-transparent hover:bg-white/15 active:bg-white/25 rounded-full my-2' : 'w-1.5 bg-slate-800/80 hover:bg-blue-500 active:bg-blue-400'"
          :title="L('Træk for at tilpasse sidepanelets bredde (dobbeltklik for standardbredde)', 'Drag to resize sidebar (double-click to reset)')"
          @mousedown="startResizeSidebar"
          @dblclick="resetSidebarWidth"
        >
          <div class="absolute inset-y-0 -left-1 -right-1"></div>
        </div>
      </template>

      <!-- Midterste kolonne: Kontaktliste (A-Å) -->
      <section
        v-if="!isMobile || mobilePane === 'list'"
        class="flex flex-col min-h-0 overflow-hidden transition-all duration-300"
        :class="[
          isMobile ? 'w-full flex-1' : 'shrink-0',
          currentTheme.wallpaper
            ? 'rounded-2xl border backdrop-blur-lg shadow-xl'
            : 'bg-slate-900/60 border-r border-slate-800'
        ]"
        :style="{
          ...(!isMobile ? { width: `${listWidth}px` } : {}),
          ...(currentTheme.wallpaper
            ? { backgroundColor: currentTheme.gridBg, borderColor: currentTheme.border }
            : {})
        }"
      >
        <div
          class="h-11 px-3.5 border-b flex items-center justify-between gap-2 text-xs shrink-0"
          :class="currentTheme.wallpaper ? 'bg-black/25 border-white/10' : 'bg-slate-900/80 border-slate-800'"
        >
          <div class="flex items-center gap-2 min-w-0">
            <button
              v-if="store.filteredContacts.length > 0"
              type="button"
              class="p-0.5 rounded transition shrink-0"
              :class="allVisibleSelected ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'"
              :title="allVisibleSelected ? L('Fravælg alle viste', 'Deselect all visible') : L('Markér alle viste (Ctrl+A)', 'Select all visible (Ctrl+A)')"
              @click="store.selectAllInCurrentList()"
            >
              <CheckSquare v-if="allVisibleSelected" class="w-4 h-4" />
              <Square v-else class="w-4 h-4" />
            </button>
            <span class="font-semibold text-slate-200 truncate">
              {{
                store.selectedAddressBookId === 'FAVORITES'
                  ? L('Favoritter', 'Favorites')
                  : store.selectedAddressBookId === 'UPCOMING'
                    ? L('Kommende (30 dage)', 'Upcoming (30 days)')
                    : L('Kontakter', 'Contacts')
              }} ({{ store.filteredContacts.length }})
            </span>
            <span
              v-if="store.selectedContactIds.length > 0"
              class="px-1.5 py-0.5 rounded-full bg-blue-500/20 border border-blue-400/35 text-blue-300 text-[10.5px] font-semibold shrink-0"
            >
              {{ store.selectedContactIds.length }} {{ L('valgt', 'selected') }}
            </span>
            <button
              v-if="store.selectedContactIds.length > 0"
              type="button"
              class="text-[10.5px] text-slate-400 hover:text-white underline shrink-0"
              :title="L('Ryd markering (Esc)', 'Clear selection (Esc)')"
              @click="store.clearSelection()"
            >
              {{ L('Ryd', 'Clear') }}
            </button>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span v-if="store.selectedCategory !== 'ALL'" class="text-[11px] text-blue-400 truncate max-w-[110px]">
              {{ L('Tag:', 'Tag:') }} {{ store.selectedCategory }}
            </span>
            <button
              v-if="store.filteredContacts.length > 0"
              type="button"
              class="p-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white transition"
              :title="L('Udskriv viste kontakter', 'Print visible contacts')"
              @click="printContacts(store.filteredContacts, L('Kontakter', 'Contacts'))"
            >
              <Printer class="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition"
              :class="
                store.selectedAddressBookId === 'FAVORITES'
                  ? 'bg-amber-500/20 border-amber-400/45 text-amber-200'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
              "
              :title="
                store.selectedAddressBookId === 'FAVORITES'
                  ? L('Vis alle kontakter', 'Show all contacts')
                  : L('Vis kun favorit-kontakter', 'Show favorites only')
              "
              @click="
                store.selectedAddressBookId =
                  store.selectedAddressBookId === 'FAVORITES' ? 'ALL' : 'FAVORITES'
              "
            >
              <Star
                class="w-3 h-3"
                :class="
                  store.selectedAddressBookId === 'FAVORITES' || store.favoritesCount > 0
                    ? 'fill-amber-400 text-amber-400'
                    : 'text-slate-400'
                "
              />
              <span>{{ L('Favoritter', 'Favorites') }}</span>
            </button>
          </div>
        </div>

        <!-- Mobil Bulk-handlingsbjælke når kontakter er afkrydset -->
        <div
          v-if="isMobile && store.selectedContactIds.length > 0"
          class="px-3.5 py-2 border-b border-blue-400/25 bg-blue-500/15 flex items-center justify-between gap-2 text-xs shrink-0"
        >
          <span class="font-semibold text-blue-200">
            {{ store.selectedContactIds.length }} {{ L('kontakt(er) markeret', 'contact(s) selected') }}
          </span>
          <button
            type="button"
            class="px-3 py-1 rounded-lg dav-theme-btn text-xs font-semibold shadow-sm"
            @click="mobilePane = 'detail'"
          >
            {{ L('Bulk-redigér →', 'Bulk edit →') }}
          </button>
        </div>

        <div v-if="store.filteredContacts.length === 0" class="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-slate-400 space-y-3">
          <Star v-if="store.selectedAddressBookId === 'FAVORITES'" class="w-8 h-8 text-amber-400/60" />
          <Users v-else class="w-8 h-8 text-slate-600" />
          <p v-if="store.searchQuery">{{ L(`Ingen kontakter matcher "${store.searchQuery}".`, `No contacts match "${store.searchQuery}".`) }}</p>
          <p v-else-if="store.selectedAddressBookId === 'FAVORITES'">
            {{ L('Du har ingen favoritter endnu. Klik på stjernen ud for en kontakt for at føje den til Favoritter.', 'You have no favorites yet. Click the star next to a contact to add it to Favorites.') }}
          </p>
          <p v-else>{{ L('Ingen kontakter fundet i denne adressebog.', 'No contacts found in this address book.') }}</p>
          <button
            v-if="store.selectedAddressBookId !== 'FAVORITES'"
            type="button"
            class="px-3 py-1.5 rounded-lg dav-theme-btn text-xs font-semibold flex items-center gap-1.5"
            @click="store.openCreateContactModal()"
          >
            <Plus class="w-3.5 h-3.5" /> {{ L('Opret ny kontakt', 'Create new contact') }}
          </button>
        </div>

        <div v-else ref="listScrollRef" class="flex-1 overflow-y-auto divide-y divide-white/5">
          <div
            v-for="contact in store.filteredContacts"
            :key="contact.id"
            :data-contact-row-id="contact.id"
            role="button"
            tabindex="0"
            class="group w-full px-3 py-2.5 text-left flex items-center gap-2.5 transition cursor-pointer focus:outline-none select-none"
            :class="
              store.isContactSelected(contact.id)
                ? 'bg-blue-500/20 border-l-2 border-l-blue-400'
                : store.selectedContactId === contact.id
                  ? 'bg-blue-600/15 border-l-2 border-l-blue-500/70'
                  : 'hover:bg-white/5 border-l-2 border-l-transparent'
            "
            @click="handleContactRowClick(contact, $event)"
            @keydown.enter.prevent="store.selectContact(contact)"
          >
            <button
              type="button"
              class="p-0.5 rounded transition shrink-0"
              :class="
                store.isContactSelected(contact.id)
                  ? 'text-blue-400 opacity-100'
                  : store.selectedContactIds.length > 0
                    ? 'text-slate-500 opacity-100 hover:text-slate-200'
                    : 'text-slate-500 opacity-35 group-hover:opacity-100 focus:opacity-100 hover:text-slate-200'
              "
              :title="store.isContactSelected(contact.id) ? L('Fravælg kontakt', 'Deselect contact') : L('Markér kontakt (Shift+Klik for område)', 'Select contact (Shift+Click for range)')"
              @click.stop="store.toggleContactCheckbox(contact, $event.shiftKey)"
            >
              <CheckSquare v-if="store.isContactSelected(contact.id)" class="w-4 h-4" />
              <Square v-else class="w-4 h-4" />
            </button>

            <div
              class="w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-xs font-bold text-white overflow-hidden shadow-sm border border-white/15"
              :style="!resolveContactAvatarSrc(contact, 80) ? { backgroundColor: getAvatarColor(contact.fullName) } : undefined"
            >
              <img
                v-if="resolveContactAvatarSrc(contact, 80)"
                :src="resolveContactAvatarSrc(contact, 80) || undefined"
                :alt="contact.fullName"
                referrerpolicy="no-referrer"
                loading="lazy"
                class="w-full h-full object-cover"
                @error="markGravatarFailed(resolveContactAvatarSrc(contact, 80))"
              />
              <span v-else>{{ getInitials(contact) }}</span>
            </div>

            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-semibold text-slate-100 truncate">
                  {{ contact.fullName }}
                </span>
                <div class="flex items-center gap-1.5 shrink-0">
                  <span
                    v-if="store.getUpcomingSpecialDateInfo(contact, 30)"
                    class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-pink-500/20 border border-pink-400/35 text-pink-200 text-[9.5px] font-semibold shrink-0"
                    :title="`${store.getUpcomingSpecialDateInfo(contact, 30)!.label} (${store.getUpcomingSpecialDateInfo(contact, 30)!.dateStr})`"
                  >
                    <Cake class="w-2.5 h-2.5 text-pink-300" />
                    <span>
                      {{
                        store.getUpcomingSpecialDateInfo(contact, 30)!.daysUntil === 0
                          ? L('I dag!', 'Today!')
                          : store.getUpcomingSpecialDateInfo(contact, 30)!.daysUntil === 1
                            ? L('I morgen', 'Tomorrow')
                            : L(`Om ${store.getUpcomingSpecialDateInfo(contact, 30)!.daysUntil} d`, `In ${store.getUpcomingSpecialDateInfo(contact, 30)!.daysUntil}d`)
                      }}
                    </span>
                  </span>
                  <Cake
                    v-else-if="contact.birthday"
                    class="w-3 h-3 text-pink-400 shrink-0"
                    :title="`${L('Fødselsdag:', 'Birthday:')} ${contact.birthday}`"
                  />
                  <Heart
                    v-if="contact.anniversary"
                    class="w-3 h-3 text-rose-400 shrink-0"
                    :title="`${contact.anniversaryLabel || L('Bryllupsdag', 'Anniversary')}: ${contact.anniversary}`"
                  />
                  <button
                    type="button"
                    class="p-0.5 rounded-md transition"
                    :class="
                      contact.starred
                        ? 'text-amber-400 opacity-100'
                        : 'text-slate-500 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-amber-300'
                    "
                    :title="contact.starred ? L('Fjern fra favoritter', 'Remove from favorites') : L('Markér som favorit', 'Mark as favorite')"
                    :aria-label="contact.starred ? L('Fjern fra favoritter', 'Remove from favorites') : L('Markér som favorit', 'Mark as favorite')"
                    @click.stop="store.toggleFavorite(contact)"
                  >
                    <Star
                      class="w-3.5 h-3.5"
                      :class="contact.starred ? 'fill-amber-400 text-amber-400' : ''"
                    />
                  </button>
                </div>
              </div>
              <div class="text-[11px] text-slate-400 truncate">
                {{
                  contact.organization ||
                  contact.emails[0]?.value ||
                  contact.phones[0]?.value ||
                  L('Ingen detaljer', 'No details')
                }}
              </div>
              <div v-if="contact.categories.length > 0" class="flex items-center gap-1 mt-1 overflow-hidden">
                <span
                  v-for="cat in contact.categories.slice(0, 2)"
                  :key="cat"
                  class="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-blue-500/15 border border-blue-500/25 text-blue-300 text-[9.5px] truncate max-w-[90px]"
                >
                  {{ cat }}
                </span>
                <span
                  v-if="contact.categories.length > 2"
                  class="text-[9.5px] text-slate-400 shrink-0"
                >
                  +{{ contact.categories.length - 2 }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div
        v-if="!isMobile"
        class="cursor-col-resize transition-colors shrink-0 relative"
        :class="currentTheme.wallpaper ? 'w-2 bg-transparent hover:bg-white/15 active:bg-white/25 rounded-full my-2' : 'w-1.5 bg-slate-800/80 hover:bg-blue-500 active:bg-blue-400'"
        :title="L('Træk for at tilpasse kontaktlistens bredde (dobbeltklik for standardbredde)', 'Drag to resize contact list (double-click to reset)')"
        @mousedown="startResizeList"
        @dblclick="resetListWidth"
      >
        <div class="absolute inset-y-0 -left-1 -right-1"></div>
      </div>

      <!-- Højre kolonne: Kontaktkort -->
      <main
        v-if="!isMobile || mobilePane === 'detail'"
        class="flex-1 flex flex-col min-w-0 h-full overflow-y-auto transition-all duration-300"
        :class="
          currentTheme.wallpaper
            ? 'rounded-2xl border backdrop-blur-lg shadow-xl'
            : 'bg-slate-950'
        "
        :style="
          currentTheme.wallpaper
            ? { backgroundColor: currentTheme.gridBg, borderColor: currentTheme.border }
            : undefined
        "
      >
        <div
          v-if="isMobile"
          class="h-11 px-3 border-b flex items-center justify-between gap-2 shrink-0 sticky top-0 z-20 backdrop-blur-md"
          :class="currentTheme.wallpaper ? 'bg-black/35 border-white/10' : 'bg-slate-900/90 border-slate-800'"
        >
          <button
            type="button"
            class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold transition"
            @click="mobilePane = 'list'"
          >
            <ChevronLeft class="w-4 h-4" />
            <span>{{ L('Tilbage til kontakter', 'Back to contacts') }}</span>
          </button>
          <span
            v-if="store.selectedContactIds.length > 0"
            class="text-[11px] font-semibold text-blue-300"
          >
            {{ store.selectedContactIds.length }} {{ L('valgt', 'selected') }}
          </span>
        </div>

        <!-- Bulk-redigering når kontakter er afkrydset -->
        <div v-if="store.selectedContactIds.length > 0" class="p-6 max-w-2xl w-full mx-auto space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
            <div class="flex items-center gap-3">
              <div class="w-11 h-11 rounded-2xl bg-blue-500/20 border border-blue-400/35 flex items-center justify-center text-blue-300 shrink-0">
                <Users class="w-5 h-5" />
              </div>
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  <h2 class="text-lg font-bold text-slate-100">{{ L('Bulk-redigering', 'Bulk editing') }}</h2>
                  <span class="px-2 py-0.5 rounded-full bg-blue-500/20 border border-blue-400/35 text-blue-300 text-xs font-semibold">
                    {{ store.selectedContacts.length }} {{ L('valgt', 'selected') }}
                  </span>
                </div>
                <p class="text-xs text-slate-400 mt-0.5">
                  {{ L('Redigér tags, firma, favoritter eller eksportér flere kontakter på én gang.', 'Edit tags, company, favorites, or export multiple contacts at once.') }}
                </p>
              </div>
            </div>

            <div class="flex items-center gap-2 flex-wrap">
              <button
                v-if="!allVisibleSelected && store.filteredContacts.length > 0"
                type="button"
                class="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition"
                @click="store.selectAllInCurrentList()"
              >
                {{ L('Markér alle', 'Select all') }} ({{ store.filteredContacts.length }})
              </button>
              <button
                v-if="store.selectedContacts.length === 1"
                type="button"
                class="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition"
                @click="store.clearSelection()"
              >
                {{ L('Vis kontaktkort', 'Show contact card') }}
              </button>
              <button
                type="button"
                class="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-xs font-medium flex items-center gap-1 transition"
                :title="L('Ryd markering (Esc)', 'Clear selection (Esc)')"
                @click="store.clearSelection()"
              >
                <X class="w-3.5 h-3.5" />
                <span>{{ L('Ryd markering', 'Clear selection') }}</span>
              </button>
            </div>
          </div>

          <div
            v-if="store.readOnlySelectedCount > 0"
            class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center gap-2"
          >
            <Lock class="w-4 h-4 text-amber-300 shrink-0" />
            <span>
              <template v-if="L('da', 'en') === 'da'">
                <strong>{{ store.readOnlySelectedCount }}</strong> af de valgte kontakter ligger i en skrivebeskyttet adressebog. Tags, firma og sletning anvendes kun på de {{ store.writableSelectedContacts.length }} skrivbare kontakter.
              </template>
              <template v-else>
                <strong>{{ store.readOnlySelectedCount }}</strong> selected contact(s) belong to a read-only address book. Tags, company, and delete apply only to the {{ store.writableSelectedContacts.length }} writable contact(s).
              </template>
            </span>
          </div>

          <!-- Valgte kontakter preview-chips -->
          <div class="flex flex-wrap gap-1.5">
            <span
              v-for="c in store.selectedContacts.slice(0, 24)"
              :key="c.id"
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-800/90 border border-white/10 text-[11px] text-slate-200"
            >
              <span class="truncate max-w-[160px]">{{ c.fullName }}</span>
              <Lock
                v-if="store.isAddressBookReadOnly(c.addressBookId)"
                class="w-2.5 h-2.5 text-amber-300 shrink-0"
                :title="L('Skrivebeskyttet', 'Read-only')"
              />
              <button
                type="button"
                class="text-slate-400 hover:text-white"
                :title="L('Fjern fra markering', 'Remove from selection')"
                @click="store.toggleContactCheckbox(c)"
              >
                <X class="w-3 h-3" />
              </button>
            </span>
            <span
              v-if="store.selectedContacts.length > 24"
              class="inline-flex items-center px-2.5 py-1 rounded-full bg-slate-900 border border-white/10 text-[11px] text-slate-400"
            >
              +{{ store.selectedContacts.length - 24 }} {{ L('flere', 'more') }}
            </span>
          </div>

          <!-- Sektion 1: Tilføj & fjern tags / grupper -->
          <div class="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-3.5 text-xs">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Tag class="w-3.5 h-3.5 text-blue-400" /> {{ L('Tilføj & fjern tags / grupper', 'Add & remove tags / groups') }}
            </div>

            <div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input
                v-model="bulkTagInput"
                type="text"
                :placeholder="L('Skriv ét eller flere tags (kommasepareret, f.eks. Familie, Julekort)...', 'Enter one or more tags (comma-separated, e.g. Family, Holiday)...')"
                class="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-slate-950/90 border border-slate-700/80 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                @keydown.enter.prevent="handleBulkAddTags"
              />
              <button
                type="button"
                class="px-3.5 py-2 rounded-xl dav-theme-btn text-xs font-semibold flex items-center gap-1.5 shadow transition disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                :disabled="
                  store.isBulkUpdating ||
                  parsedTagsToAdd.length === 0 ||
                  store.writableSelectedContacts.length === 0
                "
                @click="handleBulkAddTags"
              >
                <RefreshCw v-if="store.isBulkUpdating" class="w-3.5 h-3.5 animate-spin" />
                <Plus v-else class="w-3.5 h-3.5" />
                <span>
                  {{
                    L(
                      `Tilføj ${parsedTagsToAdd.length > 1 ? `${parsedTagsToAdd.length} tags` : 'tag'} til ${store.writableSelectedContacts.length}`,
                      `Add ${parsedTagsToAdd.length > 1 ? `${parsedTagsToAdd.length} tags` : 'tag'} to ${store.writableSelectedContacts.length}`
                    )
                  }}
                </span>
              </button>
            </div>

            <!-- Hurtigvalg af eksisterende tags -->
            <div v-if="store.allCategories.length > 0" class="space-y-1.5">
              <div class="text-[11px] text-slate-400">
                {{ L('Vælg blandt eksisterende tags (klik for at tilvælge):', 'Pick from existing tags (click to toggle):') }}
              </div>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="cat in store.allCategories"
                  :key="cat.name"
                  type="button"
                  class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] border transition"
                  :class="
                    isStagedTag(cat.name)
                      ? 'bg-blue-500/25 border-blue-400/60 text-blue-200 font-semibold'
                      : 'bg-slate-800/70 border-slate-700/70 text-slate-300 hover:bg-slate-800'
                  "
                  @click="toggleStagedTag(cat.name)"
                >
                  <Plus v-if="!isStagedTag(cat.name)" class="w-3 h-3 opacity-70" />
                  <CheckSquare v-else class="w-3 h-3 text-blue-300" />
                  <span>{{ cat.name }}</span>
                </button>
              </div>
            </div>

            <!-- Aktive tags på valgte kontakter (fjern med ét klik) -->
            <div v-if="selectedContactsTagSummary.length > 0" class="pt-3 border-t border-white/10 space-y-1.5">
              <div class="text-[11px] text-slate-400">
                {{ L('Tags på de valgte kontakter (klik × for at fjerne fra alle):', 'Tags on selected contacts (click × to remove from all):') }}
              </div>
              <div class="flex flex-wrap gap-1.5">
                <span
                  v-for="tag in selectedContactsTagSummary"
                  :key="tag.name"
                  class="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-200 text-[11px]"
                >
                  <Tag class="w-3 h-3 text-blue-400" />
                  <span>{{ tag.name }}</span>
                  <span class="text-[10px] text-blue-300/75">
                    ({{ tag.count }}/{{ store.writableSelectedContacts.length }})
                  </span>
                  <button
                    type="button"
                    class="p-0.5 rounded-full hover:bg-rose-500/30 text-blue-300 hover:text-rose-200 transition disabled:opacity-40"
                    :disabled="store.isBulkUpdating"
                    :title="L(`Fjern ${tag.name} fra alle valgte`, `Remove ${tag.name} from all selected`)"
                    @click="handleBulkRemoveTag(tag.name)"
                  >
                    <X class="w-3 h-3" />
                  </button>
                </span>
              </div>
            </div>
          </div>

          <!-- Sektion 2: Firma / Organisation -->
          <div class="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-3 text-xs">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Building2 class="w-3.5 h-3.5 text-emerald-400" /> {{ L('Sæt firma / organisation (valgfrit)', 'Set company / organization (optional)') }}
            </div>
            <div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input
                v-model="bulkOrgInput"
                type="text"
                :placeholder="L('F.eks. Brogaard ApS', 'e.g. Acme Ltd')"
                class="flex-1 min-w-[180px] px-3 py-2 rounded-xl bg-slate-950/90 border border-slate-700/80 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                @keydown.enter.prevent="handleBulkSetOrganization(false)"
              />
              <button
                type="button"
                class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition disabled:opacity-45 shrink-0"
                :disabled="
                  store.isBulkUpdating ||
                  !bulkOrgInput.trim() ||
                  store.writableSelectedContacts.length === 0
                "
                @click="handleBulkSetOrganization(false)"
              >
                {{ L('Opdater firma', 'Update company') }}
              </button>
              <button
                type="button"
                class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-500/40 text-slate-300 hover:text-rose-200 text-xs font-medium transition disabled:opacity-45 shrink-0"
                :disabled="store.isBulkUpdating || store.writableSelectedContacts.length === 0"
                @click="handleBulkSetOrganization(true)"
              >
                {{ L('Ryd firma', 'Clear company') }}
              </button>
            </div>
          </div>

          <!-- Flet duplikater (Merge kontakter) -->
          <div
            v-if="store.writableSelectedContacts.length >= 2"
            class="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-3 text-xs"
          >
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Users class="w-3.5 h-3.5 text-blue-400" /> {{ L('Flet dubletter (Merge kontakter)', 'Merge duplicates') }}
            </div>
            <p class="text-[11px] text-slate-400 leading-relaxed">
              {{ L('Samler alle e-mailadresser, telefonnumre, tags, noter og profilbillede på én valgt hovedkontakt og sletter de overskydende dubletter.', 'Combines all email addresses, phone numbers, tags, notes, and profile photo into one primary contact and deletes the remaining duplicates.') }}
            </p>
            <div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <select
                v-model="mergePrimaryId"
                class="flex-1 min-w-[180px] px-3 py-2 rounded-xl bg-slate-950/90 border border-slate-700/80 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
              >
                <option
                  v-for="c in store.writableSelectedContacts"
                  :key="c.id"
                  :value="c.id"
                >
                  {{ L('Hovedkontakt:', 'Primary:') }} {{ c.fullName }}{{ c.emails[0]?.value ? ` (${c.emails[0].value})` : c.phones[0]?.value ? ` (${c.phones[0].value})` : '' }}
                </option>
              </select>
              <button
                type="button"
                class="px-3.5 py-2 rounded-xl dav-theme-btn text-xs font-semibold flex items-center gap-1.5 shadow transition disabled:opacity-45 shrink-0"
                :disabled="store.isBulkUpdating"
                @click="confirmMergeSelected"
              >
                <Users class="w-3.5 h-3.5" />
                <span>{{ L(`Flet ${store.writableSelectedContacts.length} kontakter til én`, `Merge ${store.writableSelectedContacts.length} contacts`) }}</span>
              </button>
            </div>
          </div>

          <!-- Sektion 3: Hurtighandlinger -->
          <div class="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-3 text-xs">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {{ L('Hurtighandlinger', 'Quick actions') }}
            </div>
            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-amber-500/20 border border-slate-700 hover:border-amber-400/40 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition disabled:opacity-45"
                :disabled="store.isBulkUpdating"
                @click="store.bulkSetFavorite(true)"
              >
                <Star class="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span>{{ L('Tilføj til favoritter', 'Add to favorites') }}</span>
              </button>
              <button
                type="button"
                class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition disabled:opacity-45"
                :disabled="store.isBulkUpdating"
                @click="store.bulkSetFavorite(false)"
              >
                <Star class="w-3.5 h-3.5 text-slate-400" />
                <span>{{ L('Fjern fra favoritter', 'Remove from favorites') }}</span>
              </button>
              <button
                v-if="suiteStore.isAnyModuleEnabled('mail') && selectedEmailRecipients.length > 0"
                type="button"
                class="px-3 py-2 rounded-xl dav-theme-btn text-xs font-semibold flex items-center gap-1.5 shadow transition"
                @click="handleBulkSendEmail('bcc')"
              >
                <Mail class="w-3.5 h-3.5" />
                <span>{{ L(`Send e-mail (BCC til ${selectedEmailRecipients.length})`, `Send email (BCC to ${selectedEmailRecipients.length})`) }}</span>
              </button>
              <button
                type="button"
                class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition"
                @click="store.exportContactsVcf(store.selectedContacts)"
              >
                <Download class="w-3.5 h-3.5 text-blue-400" />
                <span>{{ L('Eksportér (.vcf)', 'Export (.vcf)') }}</span>
              </button>
              <button
                type="button"
                class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition"
                @click="store.exportContactsCsv(store.selectedContacts)"
              >
                <Download class="w-3.5 h-3.5 text-emerald-400" />
                <span>{{ L('Eksportér (.csv)', 'Export (.csv)') }}</span>
              </button>
              <button
                type="button"
                class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition"
                @click="printContacts(store.selectedContacts, L('Valgte kontakter', 'Selected contacts'))"
              >
                <Printer class="w-3.5 h-3.5 text-slate-300" />
                <span>{{ L('Udskriv', 'Print') }}</span>
              </button>
              <button
                type="button"
                class="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-45"
                :disabled="store.isBulkUpdating || store.writableSelectedContacts.length === 0"
                @click="confirmBulkDelete"
              >
                <Trash2 class="w-3.5 h-3.5" />
                <span>{{ L('Slet valgte', 'Delete selected') }} ({{ store.writableSelectedContacts.length }})</span>
              </button>
            </div>
          </div>
        </div>

        <div
          v-else-if="!store.selectedContact"
          class="flex-1 flex flex-col items-center justify-center p-8 text-center select-none"
        >
          <div class="w-14 h-14 rounded-2xl bg-slate-900/80 border border-white/10 flex items-center justify-center text-slate-500 mb-3">
            <BookUser class="w-7 h-7" />
          </div>
          <h3 class="text-sm font-bold text-slate-200">{{ L('Vælg en kontakt for at se detaljer', 'Select a contact to view details') }}</h3>
          <p class="text-xs text-slate-400 mt-1 max-w-sm">
            {{ L('Alle ændringer synkroniseres automatisk med din CardDAV-adressebog og dine mobile enheder.', 'All changes sync automatically with your CardDAV address book and mobile devices.') }}
          </p>
        </div>

        <div v-else class="p-6 max-w-2xl w-full mx-auto space-y-6">
          <!-- Top Profilkort -->
          <div class="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-white/10">
            <div class="flex items-center gap-4 min-w-0">
              <label
                v-if="!store.isAddressBookReadOnly(store.selectedContact.addressBookId)"
                class="group relative w-16 h-16 rounded-2xl shrink-0 flex items-center justify-center text-xl font-bold text-white overflow-hidden shadow-lg border border-white/20 cursor-pointer"
                :style="!resolveContactAvatarSrc(store.selectedContact, 160) ? { backgroundColor: getAvatarColor(store.selectedContact.fullName) } : undefined"
                :title="L('Klik for at uploade eller skifte kontaktbillede', 'Click to upload or change contact photo')"
              >
                <img
                  v-if="resolveContactAvatarSrc(store.selectedContact, 160)"
                  :src="resolveContactAvatarSrc(store.selectedContact, 160) || undefined"
                  :alt="store.selectedContact.fullName"
                  referrerpolicy="no-referrer"
                  class="w-full h-full object-cover"
                  @error="markGravatarFailed(resolveContactAvatarSrc(store.selectedContact, 160))"
                />
                <span v-else>{{ getInitials(store.selectedContact) }}</span>
                <span
                  class="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
                >
                  <Camera class="w-5 h-5 text-white drop-shadow" />
                </span>
                <input
                  type="file"
                  accept="image/*"
                  class="hidden"
                  @change="handleQuickPhotoChange($event, store.selectedContact)"
                />
              </label>
              <div
                v-else
                class="w-16 h-16 rounded-2xl shrink-0 flex items-center justify-center text-xl font-bold text-white overflow-hidden shadow-lg border border-white/20"
                :style="!resolveContactAvatarSrc(store.selectedContact, 160) ? { backgroundColor: getAvatarColor(store.selectedContact.fullName) } : undefined"
              >
                <img
                  v-if="resolveContactAvatarSrc(store.selectedContact, 160)"
                  :src="resolveContactAvatarSrc(store.selectedContact, 160) || undefined"
                  :alt="store.selectedContact.fullName"
                  referrerpolicy="no-referrer"
                  class="w-full h-full object-cover"
                  @error="markGravatarFailed(resolveContactAvatarSrc(store.selectedContact, 160))"
                />
                <span v-else>{{ getInitials(store.selectedContact) }}</span>
              </div>

              <div class="min-w-0 space-y-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <h2 class="text-xl font-bold text-slate-100 truncate">
                    {{ store.selectedContact.fullName }}
                  </h2>
                  <span
                    v-if="store.selectedContact.nickname"
                    class="text-xs text-slate-400"
                  >
                    "{{ store.selectedContact.nickname }}"
                  </span>
                </div>
                <p
                  v-if="store.selectedContact.title || store.selectedContact.organization"
                  class="text-xs text-slate-300 flex items-center gap-1.5"
                >
                  <Building2 class="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>
                    {{ [store.selectedContact.title, store.selectedContact.organization].filter(Boolean).join(' • ') }}
                  </span>
                </p>
                <div v-if="store.selectedContact.categories.length > 0" class="flex flex-wrap gap-1.5 pt-1">
                  <span
                    v-for="cat in store.selectedContact.categories"
                    :key="cat"
                    class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-300 text-[10.5px] font-medium"
                  >
                    <Tag class="w-2.5 h-2.5" /> {{ cat }}
                  </span>
                </div>
              </div>
            </div>

            <div class="flex items-center gap-2 shrink-0">
              <button
                type="button"
                class="px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition"
                :class="
                  store.selectedContact.starred
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200 hover:bg-amber-500/30'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                "
                :title="
                  store.selectedContact.starred ? L('Fjern fra favoritter', 'Remove from favorites') : L('Tilføj til favoritter', 'Add to favorites')
                "
                @click="store.toggleFavorite(store.selectedContact)"
              >
                <Star
                  class="w-3.5 h-3.5"
                  :class="
                    store.selectedContact.starred
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-amber-300'
                  "
                />
                <span>{{ L('Favorit', 'Favorite') }}</span>
              </button>

              <button
                v-if="suiteStore.isAnyModuleEnabled('mail') && store.selectedContact.emails.length > 0"
                type="button"
                class="px-3 py-1.5 rounded-xl dav-theme-btn text-xs font-semibold flex items-center gap-1.5 shadow transition"
                @click="suiteStore.composeMailTo(store.selectedContact.emails[0].value, store.selectedContact.fullName)"
              >
                <Mail class="w-3.5 h-3.5" />
                <span>{{ L('Send e-mail', 'Send email') }}</span>
              </button>

              <button
                v-if="suiteStore.isAnyModuleEnabled('mail') && store.selectedContact.emails.length > 0"
                type="button"
                class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition"
                :title="L('Søg efter alle mails med denne kontakt', 'Search all emails with this contact')"
                @click="suiteStore.viewMailsForContact(store.selectedContact)"
              >
                <Search class="w-3.5 h-3.5 text-sky-400" />
                <span>{{ L('Se mails', 'View emails') }}</span>
              </button>

              <button
                type="button"
                class="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition"
                :title="L('Vis vCard QR-kode til mobil-deling', 'Show vCard QR code for sharing')"
                @click="openContactQrModal(store.selectedContact)"
              >
                <QrCode class="w-3.5 h-3.5 text-emerald-400" />
                <span>QR</span>
              </button>

              <button
                type="button"
                class="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition"
                :title="L('Udskriv kontaktkort', 'Print contact card')"
                @click="printContacts([store.selectedContact], store.selectedContact.fullName)"
              >
                <Printer class="w-3.5 h-3.5" />
              </button>

              <template v-if="!store.isAddressBookReadOnly(store.selectedContact.addressBookId)">
                <button
                  type="button"
                  class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition"
                  @click="store.openEditContactModal(store.selectedContact)"
                >
                  <Pencil class="w-3.5 h-3.5 text-blue-400" />
                  <span>{{ L('Redigér', 'Edit') }}</span>
                </button>
                <button
                  type="button"
                  class="p-2 rounded-xl bg-slate-800 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 transition"
                  :title="L('Slet kontakt', 'Delete contact')"
                  @click="confirmDelete(store.selectedContact)"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </template>
              <span
                v-else
                class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-semibold"
              >
                <Lock class="w-3 h-3" /> {{ L('Skrivebeskyttet', 'Read-only') }}
              </span>
            </div>
          </div>

          <!-- Detaljekort -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <!-- E-mailadresser -->
            <div class="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-2.5">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Mail class="w-3.5 h-3.5 text-blue-400" /> {{ L('E-mailadresser', 'Email addresses') }}
              </div>
              <div v-if="store.selectedContact.emails.length === 0" class="text-slate-500">
                {{ L('Ingen e-mail registreret', 'No email registered') }}
              </div>
              <div
                v-for="(em, i) in store.selectedContact.emails"
                :key="i"
                class="flex items-center justify-between gap-2"
              >
                <button
                  v-if="suiteStore.isAnyModuleEnabled('mail')"
                  type="button"
                  class="text-blue-400 hover:text-blue-300 hover:underline font-medium truncate text-left"
                  :title="L('Klik for at sende e-mail', 'Click to send email')"
                  @click="suiteStore.composeMailTo(em.value, store.selectedContact?.fullName)"
                >
                  {{ em.value }}
                </button>
                <span v-else class="text-slate-200 truncate">{{ em.value }}</span>
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px] shrink-0">
                  {{ emailTypeLabel(em.type) }}
                </span>
              </div>
            </div>

            <!-- Telefonnumre -->
            <div class="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-2.5">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Phone class="w-3.5 h-3.5 text-emerald-400" /> {{ L('Telefonnumre', 'Phone numbers') }}
              </div>
              <div v-if="store.selectedContact.phones.length === 0" class="text-slate-500">
                {{ L('Intet telefonnummer registreret', 'No phone number registered') }}
              </div>
              <div
                v-for="(ph, i) in store.selectedContact.phones"
                :key="i"
                class="flex items-center justify-between gap-2"
              >
                <a
                  :href="`tel:${ph.value}`"
                  class="text-emerald-300 hover:text-emerald-200 hover:underline font-medium truncate"
                >
                  {{ ph.value }}
                </a>
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px] shrink-0">
                  {{ phoneTypeLabel(ph.type) }}
                </span>
              </div>
            </div>

            <!-- Fødselsdag -->
            <div
              v-if="store.selectedContact.birthday"
              class="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-1.5"
            >
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Cake class="w-3.5 h-3.5 text-pink-400" /> {{ L('Fødselsdag', 'Birthday') }}
              </div>
              <div class="text-slate-100 font-medium">
                {{ formatBirthdayLabel(store.selectedContact.birthday) }}
              </div>
            </div>

            <!-- Bryllupsdag / Mærkedag -->
            <div
              v-if="store.selectedContact.anniversary"
              class="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-1.5"
            >
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Heart class="w-3.5 h-3.5 text-rose-400" />
                <span>{{ store.selectedContact.anniversaryLabel || L('Bryllupsdag', 'Anniversary') }}</span>
              </div>
              <div class="text-slate-100 font-medium">
                {{ formatBirthdayLabel(store.selectedContact.anniversary) }}
              </div>
            </div>

            <!-- Adresser (Privat, Arbejde m.fl.) -->
            <div
              v-if="getContactAddressesList(store.selectedContact).length > 0"
              class="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-2.5"
            >
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <MapPin class="w-3.5 h-3.5 text-rose-400" />
                <span>{{ getContactAddressesList(store.selectedContact).length > 1 ? L('Adresser', 'Addresses') : L('Adresse', 'Address') }}</span>
              </div>
              <div
                v-for="(addr, i) in getContactAddressesList(store.selectedContact)"
                :key="i"
                class="flex items-start justify-between gap-2 pt-1 first:pt-0 border-t first:border-t-0 border-white/5"
              >
                <div class="text-slate-200 leading-relaxed min-w-0">
                  <div>{{ formatSingleAddress(addr) }}</div>
                  <a
                    :href="getMapsUrlForAddress(addr)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-[10.5px] text-blue-400 hover:underline inline-flex items-center gap-1 mt-0.5"
                  >
                    {{ L('Åbn kort', 'Open map') }} <ExternalLink class="w-3 h-3" />
                  </a>
                </div>
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px] shrink-0">
                  {{ addressTypeLabel(addr.type) }}
                </span>
              </div>
            </div>

            <!-- Hjemmeside -->
            <div
              v-if="getSafeWebsite(store.selectedContact.website)"
              class="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-1.5 sm:col-span-2"
            >
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Globe class="w-3.5 h-3.5 text-sky-400" /> {{ L('Hjemmeside', 'Website') }}
              </div>
              <a
                :href="getSafeWebsite(store.selectedContact.website)"
                target="_blank"
                rel="noopener noreferrer"
                class="text-sky-400 hover:underline inline-flex items-center gap-1 break-all"
              >
                <span>{{ getSafeWebsite(store.selectedContact.website) }}</span>
                <ExternalLink class="w-3 h-3 shrink-0" />
              </a>
            </div>
          </div>

          <!-- Noter -->
          <div
            v-if="store.selectedContact.notes"
            class="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-2 text-xs"
          >
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <FileText class="w-3.5 h-3.5 text-amber-400" /> {{ L('Noter', 'Notes') }}
            </div>
            <p class="text-slate-200 whitespace-pre-wrap leading-relaxed">
              {{ store.selectedContact.notes }}
            </p>
          </div>
        </div>
      </main>
    </div>

    <!-- Modal: Automatisk Dublet-finder -->
    <Teleport to="body">
      <div
        v-if="isDuplicatesModalOpen"
        class="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      >
        <div class="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
          <div class="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <div class="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
                <Sparkles class="w-4 h-4" />
              </div>
              <div>
                <h3 class="text-sm font-bold text-slate-100">
                  {{ L('Dublet-finder (Kontakter)', 'Duplicate Finder (Contacts)') }}
                </h3>
                <p class="text-[11px] text-slate-400">
                  {{ L('Finder automatisk kontakter med ens e-mail, telefonnummer eller navn.', 'Automatically finds contacts sharing email, phone number, or name.') }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200"
              @click="isDuplicatesModalOpen = false"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <div class="p-4 overflow-y-auto space-y-3 text-xs flex-1">
            <div
              v-if="duplicateGroups.length === 0"
              class="p-8 text-center text-slate-400 space-y-2"
            >
              <Check class="w-8 h-8 text-emerald-400 mx-auto" />
              <div class="font-semibold text-slate-200">
                {{ L('Ingen dubletter fundet!', 'No duplicates found!') }}
              </div>
              <p class="text-[11px] text-slate-500">
                {{ L('Alle dine skrivbare kontakter ser unikke ud.', 'All your writable contacts look unique.') }}
              </p>
            </div>

            <div
              v-for="grp in duplicateGroups"
              :key="grp.key"
              class="p-3.5 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2.5"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span
                    v-for="reason in grp.reasons"
                    :key="reason"
                    class="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[10.5px] font-semibold"
                  >
                    {{ reason }}
                  </span>
                </div>
                <button
                  type="button"
                  :disabled="store.isBulkUpdating"
                  class="px-3 py-1.5 rounded-lg dav-theme-btn text-xs font-semibold flex items-center gap-1.5 shadow disabled:opacity-50 transition"
                  @click="mergeDuplicateGroup(grp)"
                >
                  <Users class="w-3.5 h-3.5" />
                  <span>{{ L(`Flet ${grp.contacts.length} til én`, `Merge ${grp.contacts.length}`) }}</span>
                </button>
              </div>

              <div class="space-y-1.5">
                <label
                  v-for="c in grp.contacts"
                  :key="c.id"
                  class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border cursor-pointer transition"
                  :class="
                    getDuplicatePrimaryId(grp) === c.id
                      ? 'bg-blue-600/15 border-blue-500/50 text-slate-100'
                      : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:bg-slate-800/70'
                  "
                >
                  <div class="flex items-center gap-2 min-w-0">
                    <input
                      type="radio"
                      :name="`dup-${grp.key}`"
                      :checked="getDuplicatePrimaryId(grp) === c.id"
                      class="text-blue-500 focus:ring-0"
                      @change="duplicatePrimaryByGroup[grp.key] = c.id"
                    />
                    <div class="min-w-0">
                      <div class="font-semibold truncate">{{ c.fullName }}</div>
                      <div class="text-[10.5px] text-slate-400 truncate">
                        {{
                          [
                            ...c.emails.map((e) => e.value),
                            ...c.phones.map((p) => p.value)
                          ].filter(Boolean).join(' • ') || L('Ingen kontaktoplysninger', 'No contact details')
                        }}
                      </div>
                    </div>
                  </div>
                  <span
                    v-if="getDuplicatePrimaryId(grp) === c.id"
                    class="px-2 py-0.5 rounded bg-blue-500/20 text-blue-200 text-[10px] font-semibold shrink-0"
                  >
                    {{ L('Hovedkontakt', 'Primary') }}
                  </span>
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Modal: Kontakt QR-kode -->
    <Teleport to="body">
      <div
        v-if="qrModalContact"
        class="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      >
        <div class="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
          <div class="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <QrCode class="w-4 h-4 text-emerald-400 shrink-0" />
              <h3 class="text-sm font-bold text-slate-100 truncate">
                {{ qrModalContact.fullName }}
              </h3>
            </div>
            <button
              type="button"
              class="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200"
              @click="qrModalContact = null"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <div class="p-5 flex flex-col items-center text-center space-y-4">
            <p class="text-[11px] text-slate-400">
              {{ L('Scan QR-koden med et mobilkamera for at gemme kontakten direkte.', 'Scan the QR code with a phone camera to save this contact.') }}
            </p>
            <div
              v-if="isLoadingQr"
              class="w-60 h-60 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-center text-xs text-slate-400"
            >
              {{ L('Danner QR-kode...', 'Generating QR code...') }}
            </div>
            <div v-else-if="qrDataUrl" class="p-3 bg-white rounded-2xl shadow-xl">
              <img :src="qrDataUrl" :alt="qrModalContact.fullName" class="w-56 h-56 block" />
            </div>

            <div class="flex items-center gap-2 w-full">
              <button
                v-if="qrDataUrl"
                type="button"
                class="flex-1 px-3 py-2 rounded-xl dav-theme-btn text-xs font-semibold flex items-center justify-center gap-1.5 shadow transition"
                @click="downloadContactQrPng"
              >
                <Download class="w-3.5 h-3.5" />
                <span>{{ L('Download QR', 'Download QR') }}</span>
              </button>
              <button
                type="button"
                class="flex-1 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition"
                @click="store.exportContactsVcf([qrModalContact])"
              >
                <Download class="w-3.5 h-3.5 text-blue-400" />
                <span>.vcf</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
