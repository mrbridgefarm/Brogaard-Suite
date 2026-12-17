<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import {
  X,
  Users,
  Plus,
  Trash2,
  Save,
  Star,
  Camera,
  ImagePlus,
  Search,
  Download,
  Check
} from 'lucide-vue-next';
import { useContactsStore } from '../../stores/contactsStore';
import { useSuiteStore } from '../../stores/suiteStore';
import { L } from '../../i18n';
import { apiFetchContactPhoto } from '../../services/carddavApi';
import { processContactPhotoFile, processContactPhotoDataUrl } from '../../utils/contactPhoto';
import { getGravatarAvatarUrlForEmail, markGravatarFailed, isAvatarUrlFailed } from '../../utils/gravatar';
import type { Contact, ContactAddress, ContactEmail, ContactPhone } from '../../types/contacts';

const store = useContactsStore();
const suiteStore = useSuiteStore();

const addressBookId = ref('');
const firstName = ref('');
const lastName = ref('');
const fullName = ref('');
const nickname = ref('');
const organization = ref('');
const title = ref('');
const emails = ref<ContactEmail[]>([]);
const phones = ref<ContactPhone[]>([]);
const birthday = ref('');
const anniversary = ref('');
const anniversaryLabel = ref(L('Bryllupsdag', 'Anniversary'));
const addresses = ref<ContactAddress[]>([]);
const categoriesText = ref('');
const website = ref('');
const notes = ref('');
const starred = ref(false);
const photoDataUrl = ref<string | null | undefined>(undefined);
const isProcessingPhoto = ref(false);
const isDraggingPhoto = ref(false);
const mergeSearchQuery = ref('');
const isFetchingGravatar = ref(false);

const isExisting = computed(() => Boolean(store.editingContact?.id));

const mergeCandidates = computed<Contact[]>(() => {
  if (!store.senderContext || isExisting.value) return [];
  return store.findMatchingWritableContacts(
    store.senderContext.senderName,
    mergeSearchQuery.value,
    5
  );
});

const senderEmailImages = computed<string[]>(() => store.senderContext?.emailImages || []);

const canSaveGravatarToCardDav = computed<boolean>(
  () => !photoDataUrl.value && Boolean(autoGravatarUrl.value)
);

watch(
  () => store.isContactModalOpen,
  (isOpen) => {
    if (!isOpen) {
      store.senderContext = null;
      mergeSearchQuery.value = '';
    }
  }
);

const previewInitials = computed(() => {
  const composed =
    fullName.value.trim() ||
    [firstName.value.trim(), lastName.value.trim()].filter(Boolean).join(' ').trim() ||
    organization.value.trim();
  if (!composed) return '?';
  const parts = composed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return composed.slice(0, 2).toUpperCase();
});

const autoGravatarUrl = computed(() => {
  if (photoDataUrl.value) return null;
  for (const em of emails.value) {
    const url = getGravatarAvatarUrlForEmail(em.value, 160);
    if (url) return url;
  }
  return null;
});

const effectivePreviewSrc = computed(() => {
  if (photoDataUrl.value && !isAvatarUrlFailed(photoDataUrl.value)) {
    return photoDataUrl.value;
  }
  return autoGravatarUrl.value || null;
});

watch(
  () => store.editingContact,
  (c) => {
    if (!c) return;
    addressBookId.value = c.addressBookId || store.defaultWritableAddressBook?.id || '';
    firstName.value = c.firstName || '';
    lastName.value = c.lastName || '';
    fullName.value = c.fullName || '';
    nickname.value = c.nickname || '';
    organization.value = c.organization || '';
    title.value = c.title || '';
    emails.value =
      c.emails && c.emails.length > 0
        ? c.emails.map((e) => ({ ...e }))
        : [{ type: 'home', value: '', pref: true }];
    phones.value =
      c.phones && c.phones.length > 0
        ? c.phones.map((p) => ({ ...p }))
        : [{ type: 'mobile', value: '', pref: true }];
    birthday.value = c.birthday || '';
    anniversary.value = c.anniversary || '';
    anniversaryLabel.value = c.anniversaryLabel || L('Bryllupsdag', 'Anniversary');
    const sourceAddrs =
      c.addresses && c.addresses.length > 0
        ? c.addresses
        : c.address &&
            (c.address.street?.trim() ||
              c.address.postalCode?.trim() ||
              c.address.city?.trim() ||
              c.address.country?.trim())
          ? [c.address]
          : [];
    addresses.value =
      sourceAddrs.length > 0
        ? sourceAddrs.map((a) => ({
            type: a.type || 'home',
            street: a.street || '',
            postalCode: a.postalCode || '',
            city: a.city || '',
            country: a.country || ''
          }))
        : [{ type: 'home', street: '', postalCode: '', city: '', country: '' }];
    categoriesText.value = (c.categories || []).join(', ');
    website.value = c.website || '';
    notes.value = c.notes || '';
    starred.value = Boolean(c.starred);
    photoDataUrl.value = c.photoDataUrl;
  },
  { immediate: true }
);

async function applyPhotoFile(file: File) {
  isProcessingPhoto.value = true;
  try {
    photoDataUrl.value = await processContactPhotoFile(file);
  } catch (err: any) {
    suiteStore.notify(
      L('Billedfejl', 'Image error'),
      err?.message || L('Kunne ikke indlæse det valgte billede.', 'Could not load the selected image.'),
      'error'
    );
  } finally {
    isProcessingPhoto.value = false;
  }
}

function handlePhotoInput(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) {
    void applyPhotoFile(file);
  }
}

function handlePhotoDrop(e: DragEvent) {
  isDraggingPhoto.value = false;
  const file = e.dataTransfer?.files?.[0];
  if (file) {
    void applyPhotoFile(file);
  }
}

function removePhoto() {
  photoDataUrl.value = null;
}

function switchToExistingContact(target: Contact) {
  const ctx = store.senderContext;
  const senderEmail = ctx?.senderEmail || emails.value.find((e) => e.value.trim())?.value.trim() || '';
  if (!senderEmail && senderEmailImages.value.length === 0) return;
  store.openMergeSenderIntoContact(target, {
    fullName: ctx?.senderName || fullName.value,
    email: senderEmail,
    emailImages: senderEmailImages.value
  });
}

async function saveGravatarPhotoToCardDav() {
  const candidateEmail =
    emails.value.find((e) => Boolean(getGravatarAvatarUrlForEmail(e.value, 160)))?.value.trim() ||
    '';
  if (!candidateEmail) return;

  isFetchingGravatar.value = true;
  try {
    const fetched = await apiFetchContactPhoto({ email: candidateEmail });
    if (fetched) {
      photoDataUrl.value = fetched;
      suiteStore.notify(
        L('Profilbillede hentet', 'Profile photo fetched'),
        L(
          'Billedet er indlæst i kontakten og gemmes i CardDAV, når du trykker Gem kontakt.',
          'The photo is loaded into the contact and will be saved in CardDAV when you press Save contact.'
        ),
        'success'
      );
    } else {
      suiteStore.notify(
        L('Intet offentligt billede fundet', 'No public photo found'),
        L(
          'Kunne ikke hente et billede fra Gravatar for denne e-mailadresse.',
          'Could not find a Gravatar image for this email address.'
        ),
        'info'
      );
    }
  } catch (err: any) {
    suiteStore.notify(
      L('Billedhentning fejlede', 'Photo fetch failed'),
      err?.message || L('Kunne ikke hente profilbillede.', 'Could not fetch profile photo.'),
      'error'
    );
  } finally {
    isFetchingGravatar.value = false;
  }
}

async function useEmailImageAsPhoto(rawDataUrl: string) {
  isProcessingPhoto.value = true;
  try {
    photoDataUrl.value = await processContactPhotoDataUrl(rawDataUrl, 256);
    suiteStore.notify(
      L('Billede fra e-mail valgt', 'Email image selected'),
      L(
        'Billedet er beskåret og klar til at blive gemt i kontakten.',
        'The image has been cropped and is ready to be saved with the contact.'
      ),
      'success'
    );
  } catch (err: any) {
    suiteStore.notify(
      L('Billedfejl', 'Image error'),
      err?.message || L('Kunne ikke bruge billedet fra e-mailen.', 'Could not use the image from the email.'),
      'error'
    );
  } finally {
    isProcessingPhoto.value = false;
  }
}

function addEmailRow() {
  emails.value.push({ type: 'work', value: '' });
}

function removeEmailRow(idx: number) {
  emails.value.splice(idx, 1);
  if (emails.value.length === 0) {
    emails.value.push({ type: 'home', value: '' });
  }
}

function addPhoneRow() {
  phones.value.push({ type: 'mobile', value: '' });
}

function removePhoneRow(idx: number) {
  phones.value.splice(idx, 1);
  if (phones.value.length === 0) {
    phones.value.push({ type: 'mobile', value: '' });
  }
}

function addAddressRow() {
  const nextType = addresses.value.some((a) => a.type === 'home') ? 'work' : 'home';
  addresses.value.push({ type: nextType, street: '', postalCode: '', city: '', country: '' });
}

function removeAddressRow(idx: number) {
  addresses.value.splice(idx, 1);
  if (addresses.value.length === 0) {
    addresses.value.push({ type: 'home', street: '', postalCode: '', city: '', country: '' });
  }
}

async function handleSubmit() {
  const composedFull =
    fullName.value.trim() ||
    [firstName.value.trim(), lastName.value.trim()].filter(Boolean).join(' ').trim() ||
    organization.value.trim() ||
    emails.value.find((e) => e.value.trim())?.value.trim() ||
    '';

  if (!composedFull) return;

  const categories = categoriesText.value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const validAddresses = addresses.value
    .map((a) => ({
      type: a.type || 'home',
      street: a.street.trim(),
      city: a.city.trim(),
      postalCode: a.postalCode.trim(),
      country: a.country.trim()
    }))
    .filter((a) => Boolean(a.street || a.city || a.postalCode || a.country));

  await store.saveContact({
    id: store.editingContact?.id || '',
    uid: store.editingContact?.uid || '',
    addressBookId: addressBookId.value,
    fullName: composedFull,
    firstName: firstName.value.trim(),
    lastName: lastName.value.trim(),
    nickname: nickname.value.trim() || undefined,
    organization: organization.value.trim() || undefined,
    title: title.value.trim() || undefined,
    emails: emails.value.filter((e) => e.value.trim().length > 0),
    phones: phones.value.filter((p) => p.value.trim().length > 0),
    birthday: birthday.value.trim() || undefined,
    anniversary: anniversary.value.trim() || undefined,
    anniversaryLabel: anniversary.value.trim()
      ? anniversaryLabel.value.trim() || L('Bryllupsdag', 'Anniversary')
      : undefined,
    address: validAddresses[0],
    addresses: validAddresses,
    website: website.value.trim() || undefined,
    notes: notes.value.trim() || undefined,
    categories,
    starred: starred.value,
    photoDataUrl: photoDataUrl.value,
    vcardUrl: store.editingContact?.vcardUrl,
    etag: store.editingContact?.etag,
    rawVcard: store.editingContact?.rawVcard
  });
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="store.isContactModalOpen && store.editingContact"
      class="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
    >
      <form
        class="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-none sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col h-[100dvh] sm:h-auto sm:max-h-[92vh]"
        @submit.prevent="handleSubmit"
      >
        <!-- Fast Header med Annullér & Gem -->
        <div class="px-4 sm:px-5 py-3 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-slate-900">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400 shrink-0">
              <Users class="w-4 h-4" />
            </div>
            <h3 class="text-sm sm:text-base font-bold text-slate-100 truncate">
              {{ isExisting ? L('Redigér kontakt', 'Edit contact') : L('Opret ny kontakt', 'Create new contact') }}
            </h3>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition"
              @click="store.isContactModalOpen = false"
            >
              {{ L('Annullér', 'Cancel') }}
            </button>
            <button
              type="submit"
              :disabled="store.isSaving"
              class="px-3.5 py-1.5 rounded-xl dav-theme-btn text-xs font-semibold flex items-center gap-1.5 shadow transition disabled:opacity-50"
            >
              <Save class="w-3.5 h-3.5" />
              <span>{{ store.isSaving ? L('Gemmer...', 'Saving...') : L('Gem kontakt', 'Save contact') }}</span>
            </button>
            <button
              type="button"
              class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition"
              :title="L('Luk', 'Close')"
              @click="store.isContactModalOpen = false"
            >
              <X class="w-4 h-4" />
            </button>
          </div>
        </div>

        <div class="p-4 space-y-3 overflow-y-auto text-xs flex-1 min-h-0">
          <!-- Smart flette-hjælper ved oprettelse fra afsender i Mail -->
          <div
            v-if="store.senderContext && !isExisting"
            class="p-3.5 rounded-2xl bg-blue-500/10 border border-blue-400/30 space-y-2.5"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="text-xs font-bold text-blue-200">
                  {{ L('Tilføj e-mailen til en eksisterende kontakt?', 'Add this email to an existing contact?') }}
                </div>
                <p class="text-[11px] text-slate-300 mt-0.5">
                  <template v-if="L('da', 'en') === 'da'">
                    Har du allerede oprettet personen (f.eks. kun med telefonnummer), kan du flette <strong class="text-white">{{ store.senderContext.senderEmail }}</strong> ind på det eksisterende kort.
                  </template>
                  <template v-else>
                    If you already have this person saved (e.g. phone number only), you can merge <strong class="text-white">{{ store.senderContext.senderEmail }}</strong> into the existing contact.
                  </template>
                </p>
              </div>
            </div>

            <div class="relative flex items-center">
              <Search class="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                v-model="mergeSearchQuery"
                type="text"
                :placeholder="L('Søg eksisterende kontakt (navn, telefon, firma)...', 'Search existing contact (name, phone, company)...')"
                class="w-full pl-8 pr-3 py-1.5 bg-slate-950/90 border border-slate-700/80 rounded-xl text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-400"
              />
            </div>

            <div v-if="mergeCandidates.length > 0" class="space-y-1.5 max-h-40 overflow-y-auto">
              <button
                v-for="cand in mergeCandidates"
                :key="cand.id"
                type="button"
                class="w-full px-3 py-2 rounded-xl bg-slate-900/90 hover:bg-blue-600/20 border border-slate-700/80 hover:border-blue-400/45 flex items-center justify-between gap-3 text-left transition"
                @click="switchToExistingContact(cand)"
              >
                <div class="min-w-0">
                  <div class="font-semibold text-slate-100 truncate">{{ cand.fullName }}</div>
                  <div class="text-[11px] text-slate-400 truncate">
                    {{
                      cand.phones[0]?.value ||
                      cand.emails[0]?.value ||
                      cand.organization ||
                      L('Ingen telefon eller e-mail endnu', 'No phone or email yet')
                    }}
                  </div>
                </div>
                <span class="px-2.5 py-1 rounded-lg bg-blue-500/20 border border-blue-400/40 text-blue-200 text-[11px] font-semibold shrink-0">
                  {{ L('Flet e-mail ind', 'Merge email') }}
                </span>
              </button>
            </div>
            <div v-else class="text-[11px] text-slate-400 italic">
              {{ L('Ingen matchende eksisterende kontakter fundet — gem formularen nedenfor for at oprette som ny.', 'No matching existing contacts found — save the form below to create a new contact.') }}
            </div>
          </div>

          <div
            v-else-if="store.senderContext && isExisting"
            class="p-3 rounded-2xl bg-emerald-500/12 border border-emerald-400/35 text-xs text-emerald-200 flex items-center gap-2"
          >
            <Check class="w-4 h-4 text-emerald-300 shrink-0" />
            <span>
              {{ L('Opdaterer eksisterende kontakt —', 'Updating existing contact —') }}
              <strong v-if="store.senderContext.senderEmail">{{ store.senderContext.senderEmail }}</strong>
              {{
                store.senderContext.senderEmail
                  ? L('er tilføjet.', 'has been added.')
                  : L('klar til foto-opdatering.', 'ready for photo update.')
              }}
              <template v-if="L('da', 'en') === 'da'">
                Tryk <strong>Gem kontakt</strong> for at synkronisere til serveren.
              </template>
              <template v-else>
                Press <strong>Save contact</strong> to sync to the server.
              </template>
            </span>
          </div>

          <!-- Kontaktbillede & Favorit -->
          <div
            class="p-3.5 rounded-2xl bg-slate-950/80 border transition flex flex-wrap items-center justify-between gap-4"
            :class="isDraggingPhoto ? 'border-blue-400 bg-blue-500/10' : 'border-slate-800'"
            @dragover.prevent="isDraggingPhoto = true"
            @dragleave.prevent="isDraggingPhoto = false"
            @drop.prevent="handlePhotoDrop"
          >
            <div class="flex items-center gap-3.5">
              <label
                class="group relative w-16 h-16 rounded-2xl bg-blue-600/25 border border-white/15 flex items-center justify-center text-lg font-bold text-white overflow-hidden shadow cursor-pointer shrink-0"
                :title="L('Klik eller træk et billede hertil', 'Click or drag an image here')"
              >
                <img
                  v-if="effectivePreviewSrc"
                  :src="effectivePreviewSrc"
                  :alt="L('Kontaktbillede', 'Contact photo')"
                  referrerpolicy="no-referrer"
                  class="w-full h-full object-cover"
                  @error="markGravatarFailed(effectivePreviewSrc)"
                />
                <span v-else>{{ previewInitials }}</span>
                <span
                  class="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
                >
                  <Camera class="w-4 h-4 text-white" />
                </span>
                <input
                  type="file"
                  accept="image/*"
                  class="hidden"
                  @change="handlePhotoInput"
                />
              </label>

              <div class="space-y-1.5">
                <div class="font-semibold text-slate-200">{{ L('Kontaktbillede', 'Contact photo') }}</div>
                <div class="flex flex-wrap items-center gap-2">
                  <label
                    class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium cursor-pointer transition"
                  >
                    <ImagePlus class="w-3.5 h-3.5 text-blue-400" />
                    <span>{{ isProcessingPhoto ? L('Behandler...', 'Processing...') : photoDataUrl ? L('Skift billede', 'Change photo') : L('Vælg billede', 'Choose photo') }}</span>
                    <input
                      type="file"
                      accept="image/*"
                      class="hidden"
                      @change="handlePhotoInput"
                    />
                  </label>
                  <button
                    v-if="photoDataUrl"
                    type="button"
                    class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-rose-500/20 border border-slate-800 hover:border-rose-500/40 text-slate-400 hover:text-rose-300 transition"
                    @click="removePhoto"
                  >
                    <Trash2 class="w-3.5 h-3.5" />
                    <span>{{ L('Fjern', 'Remove') }}</span>
                  </button>
                </div>
                <p class="text-[10.5px] text-slate-500">
                  {{
                    photoDataUrl
                      ? L('Eget billede valgt — synkroniseres til CardDAV.', 'Custom photo selected — synced to CardDAV.')
                      : L('Henter automatisk offentligt profilbillede (hvis tilgængeligt), indtil du vælger eget.', 'Automatically fetches public profile photo (if available) until you choose your own.')
                  }}
                </p>

                <button
                  v-if="canSaveGravatarToCardDav"
                  type="button"
                  :disabled="isFetchingGravatar || isProcessingPhoto"
                  class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/20 hover:bg-blue-500/30 border border-blue-400/40 text-blue-200 text-[11px] font-semibold transition disabled:opacity-50"
                  @click="saveGravatarPhotoToCardDav"
                >
                  <Download class="w-3.5 h-3.5" />
                  <span>{{ isFetchingGravatar ? L('Henter billede...', 'Fetching photo...') : L('Gem profilbillede i CardDAV', 'Save profile photo to CardDAV') }}</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border font-semibold transition"
              :class="
                starred
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
              "
              @click="starred = !starred"
            >
              <Star
                class="w-3.5 h-3.5"
                :class="starred ? 'fill-amber-400 text-amber-400' : 'text-amber-300'"
              />
              <span>{{ starred ? L('Favorit', 'Favorite') : L('Markér som favorit', 'Mark as favorite') }}</span>
            </button>

            <div
              v-if="senderEmailImages.length > 0"
              class="w-full pt-2.5 border-t border-slate-800/80 space-y-1.5"
            >
              <div class="text-[11px] text-slate-400">
                {{ L('Billeder fra e-mailen (klik for at bruge som kontaktbillede):', 'Images from the email (click to use as contact photo):') }}
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <button
                  v-for="(imgUrl, idx) in senderEmailImages"
                  :key="idx"
                  type="button"
                  :disabled="isProcessingPhoto"
                  class="w-11 h-11 rounded-xl overflow-hidden border border-slate-700 hover:border-blue-400 transition bg-slate-900 shrink-0"
                  :title="L('Brug dette billede som kontaktbillede', 'Use this image as contact photo')"
                  @click="useEmailImageAsPhoto(imgUrl)"
                >
                  <img :src="imgUrl" :alt="L('Billede fra e-mail', 'Email image')" class="w-full h-full object-cover" />
                </button>
              </div>
            </div>
          </div>

          <!-- Adressebog (hvis flere skrivbare) -->
          <div v-if="store.writableAddressBooks.length > 1 && !isExisting">
            <label class="block text-slate-400 font-medium mb-1">{{ L('Adressebog', 'Address book') }}</label>
            <select
              v-model="addressBookId"
              class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
            >
              <option
                v-for="book in store.writableAddressBooks"
                :key="book.id"
                :value="book.id"
              >
                {{ book.name }}
              </option>
            </select>
          </div>

          <!-- Navn -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-slate-400 font-medium mb-1">{{ L('Fornavn', 'First name') }}</label>
              <input
                v-model="firstName"
                type="text"
                :placeholder="L('F.eks. Anna', 'e.g. Anna')"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label class="block text-slate-400 font-medium mb-1">{{ L('Efternavn', 'Last name') }}</label>
              <input
                v-model="lastName"
                type="text"
                :placeholder="L('F.eks. Brogaard', 'e.g. Smith')"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label class="block text-slate-400 font-medium mb-1">{{ L('Visningsnavn', 'Display name') }}</label>
              <input
                v-model="fullName"
                type="text"
                :placeholder="L('Udfyldes evt. automatisk', 'Filled automatically if blank')"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <!-- Firma, Titel, Kaldenavn -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-slate-400 font-medium mb-1">{{ L('Firma / Organisation', 'Company / Organization') }}</label>
              <input
                v-model="organization"
                type="text"
                :placeholder="L('Virksomhed...', 'Company...')"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label class="block text-slate-400 font-medium mb-1">{{ L('Titel / Stilling', 'Job title') }}</label>
              <input
                v-model="title"
                type="text"
                :placeholder="L('Stilling...', 'Title...')"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label class="block text-slate-400 font-medium mb-1">{{ L('Kaldenavn', 'Nickname') }}</label>
              <input
                v-model="nickname"
                type="text"
                :placeholder="L('Evt. kaldenavn...', 'Optional nickname...')"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <!-- E-mails -->
          <div class="space-y-2 p-3 rounded-xl bg-slate-950/80 border border-slate-800">
            <div class="flex items-center justify-between">
              <span class="font-semibold text-slate-200">{{ L('E-mailadresser', 'Email addresses') }}</span>
              <button
                type="button"
                class="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1"
                @click="addEmailRow"
              >
                <Plus class="w-3 h-3" /> {{ L('Tilføj e-mail', 'Add email') }}
              </button>
            </div>
            <div
              v-for="(em, idx) in emails"
              :key="idx"
              class="flex items-center gap-2"
            >
              <select
                v-model="em.type"
                class="w-28 px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-200"
              >
                <option value="home">{{ L('Privat', 'Personal') }}</option>
                <option value="work">{{ L('Arbejde', 'Work') }}</option>
                <option value="other">{{ L('Anden', 'Other') }}</option>
              </select>
              <input
                v-model="em.value"
                type="email"
                :placeholder="L('navn@example.com', 'name@example.com')"
                class="flex-1 px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                class="p-2 text-slate-500 hover:text-rose-400"
                @click="removeEmailRow(idx)"
              >
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <!-- Telefonnumre -->
          <div class="space-y-2 p-3 rounded-xl bg-slate-950/80 border border-slate-800">
            <div class="flex items-center justify-between">
              <span class="font-semibold text-slate-200">{{ L('Telefonnumre', 'Phone numbers') }}</span>
              <button
                type="button"
                class="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1"
                @click="addPhoneRow"
              >
                <Plus class="w-3 h-3" /> {{ L('Tilføj telefon', 'Add phone') }}
              </button>
            </div>
            <div
              v-for="(ph, idx) in phones"
              :key="idx"
              class="flex items-center gap-2"
            >
              <select
                v-model="ph.type"
                class="w-28 px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-200"
              >
                <option value="mobile">{{ L('Mobil', 'Mobile') }}</option>
                <option value="home">{{ L('Privat', 'Home') }}</option>
                <option value="work">{{ L('Arbejde', 'Work') }}</option>
                <option value="other">{{ L('Anden', 'Other') }}</option>
              </select>
              <input
                v-model="ph.value"
                type="tel"
                placeholder="+45 12 34 56 78"
                class="flex-1 px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                class="p-2 text-slate-500 hover:text-rose-400"
                @click="removePhoneRow(idx)"
              >
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <!-- Fødselsdag & Mærkedag (Bryllupsdag m.v.) -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-slate-400 font-medium mb-1">{{ L('Fødselsdag (vises i kalender)', 'Birthday (shown in calendar)') }}</label>
              <input
                v-model="birthday"
                type="date"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
              />
            </div>
            <div>
              <div class="flex items-center justify-between gap-2 mb-1">
                <label class="text-slate-400 font-medium">{{ L('Mærkedag (vises i kalender)', 'Anniversary (shown in calendar)') }}</label>
                <input
                  v-model="anniversaryLabel"
                  type="text"
                  maxlength="40"
                  :placeholder="L('Bryllupsdag', 'Anniversary')"
                  :title="L('Navn på mærkedag (f.eks. Bryllupsdag, Årsdag, Jubilæum)', 'Anniversary label (e.g. Wedding anniversary, Milestone)')"
                  class="w-32 px-2 py-0.5 text-[11px] bg-slate-950 border border-slate-700 rounded-lg text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500 text-right"
                />
              </div>
              <input
                v-model="anniversary"
                type="date"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
              />
            </div>
          </div>

          <!-- Grupper / Tags & Hjemmeside -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-slate-400 font-medium mb-1">{{ L('Grupper / Tags (komma)', 'Groups / Tags (comma)') }}</label>
              <input
                v-model="categoriesText"
                type="text"
                :placeholder="L('Familie, Venner, Arbejde', 'Family, Friends, Work')"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
              />
            </div>
            <div>
              <label class="block text-slate-400 font-medium mb-1">{{ L('Hjemmeside', 'Website') }}</label>
              <input
                v-model="website"
                type="url"
                placeholder="https://..."
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
              />
            </div>
          </div>

          <!-- Adresser (flere mulige: Privat / Arbejde / Anden) -->
          <div class="space-y-2 p-3 rounded-xl bg-slate-950/80 border border-slate-800">
            <div class="flex items-center justify-between">
              <span class="font-semibold text-slate-200">{{ L('Adresser', 'Addresses') }}</span>
              <button
                type="button"
                class="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1"
                @click="addAddressRow"
              >
                <Plus class="w-3 h-3" /> {{ L('Tilføj adresse', 'Add address') }}
              </button>
            </div>
            <div
              v-for="(addr, idx) in addresses"
              :key="idx"
              class="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2"
            >
              <div class="flex items-center justify-between gap-2">
                <select
                  v-model="addr.type"
                  class="w-32 px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-200"
                >
                  <option value="home">{{ L('Privat', 'Home') }}</option>
                  <option value="work">{{ L('Arbejde', 'Work') }}</option>
                  <option value="other">{{ L('Anden', 'Other') }}</option>
                </select>
                <button
                  type="button"
                  class="p-1.5 text-slate-500 hover:text-rose-400"
                  :title="L('Fjern adresse', 'Remove address')"
                  @click="removeAddressRow(idx)"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div class="sm:col-span-5">
                  <input
                    v-model="addr.street"
                    type="text"
                    :placeholder="L('Gade & husnummer', 'Street address')"
                    class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                  />
                </div>
                <div class="sm:col-span-2">
                  <input
                    v-model="addr.postalCode"
                    type="text"
                    :placeholder="L('Postnr.', 'ZIP')"
                    class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                  />
                </div>
                <div class="sm:col-span-3">
                  <input
                    v-model="addr.city"
                    type="text"
                    :placeholder="L('By', 'City')"
                    class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                  />
                </div>
                <div class="sm:col-span-2">
                  <input
                    v-model="addr.country"
                    type="text"
                    :placeholder="L('Land', 'Country')"
                    class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                  />
                </div>
              </div>
            </div>
          </div>

          <!-- Noter -->
          <div>
            <label class="block text-slate-400 font-medium mb-1">{{ L('Noter', 'Notes') }}</label>
            <textarea
              v-model="notes"
              rows="2"
              :placeholder="L('Valgfrie noter...', 'Optional notes...')"
              class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
            ></textarea>
          </div>
        </div>
      </form>
    </div>
  </Teleport>
</template>
