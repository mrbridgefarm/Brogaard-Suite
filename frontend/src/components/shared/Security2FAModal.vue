<script setup lang="ts">
import { ref, watch } from 'vue';
import {
  ShieldCheck,
  ShieldAlert,
  QrCode,
  Copy,
  Check,
  X,
  KeyRound,
  RefreshCw,
  Loader2,
  AlertCircle,
  Smartphone
} from 'lucide-vue-next';
import { useSuiteStore } from '../../stores/suiteStore';
import {
  apiGet2faStatus,
  apiStart2faSetup,
  apiEnable2fa,
  apiDisable2fa,
  apiRegenerate2faBackupCodes,
  apiRevoke2faTrustedDevices
} from '../../services/authApi';
import type { TwoFactorStatus } from '../../types/suite';
import { useI18n } from '../../i18n';

const suiteStore = useSuiteStore();
const { L, dateLocale } = useI18n();

const status = ref<TwoFactorStatus | null>(null);
const isLoading = ref(false);
const isBusy = ref(false);
const errorMsg = ref('');

// Setup state
const setupSecret = ref('');
const setupQrDataUrl = ref('');
const setupCode = ref('');
const copiedSecret = ref(false);

// Backup codes shown once after activation or regeneration
const revealedBackupCodes = ref<string[]>([]);
const copiedBackupCodes = ref(false);

// Actions when already enabled
const regenCode = ref('');
const disablePassword = ref('');
const disableCode = ref('');

function resetTransientState() {
  errorMsg.value = '';
  setupSecret.value = '';
  setupQrDataUrl.value = '';
  setupCode.value = '';
  revealedBackupCodes.value = [];
  regenCode.value = '';
  disablePassword.value = '';
  disableCode.value = '';
}

async function loadStatus() {
  isLoading.value = true;
  errorMsg.value = '';
  try {
    const res = await apiGet2faStatus();
    status.value = res;
    suiteStore.setTwoFactorEnabled(res.enabled);
  } catch (err: any) {
    errorMsg.value =
      err?.message || L('Kunne ikke hente 2FA-status.', 'Could not load 2FA status.');
  } finally {
    isLoading.value = false;
  }
}

watch(
  () => suiteStore.is2faModalOpen,
  (open) => {
    if (open) {
      resetTransientState();
      void loadStatus();
    }
  }
);

function closeModal() {
  if (isBusy.value) return;
  suiteStore.is2faModalOpen = false;
}

async function handleStartSetup() {
  if (isBusy.value) return;
  isBusy.value = true;
  errorMsg.value = '';
  try {
    const res = await apiStart2faSetup();
    setupSecret.value = res.secret;
    setupQrDataUrl.value = res.qrDataUrl;
    setupCode.value = '';
  } catch (err: any) {
    errorMsg.value =
      err?.message || L('Kunne ikke generere QR-kode.', 'Could not generate QR code.');
  } finally {
    isBusy.value = false;
  }
}

async function handleEnable2fa() {
  if (isBusy.value || !setupCode.value.trim()) return;
  isBusy.value = true;
  errorMsg.value = '';
  try {
    const res = await apiEnable2fa(setupCode.value.trim());
    status.value = res.status;
    suiteStore.setTwoFactorEnabled(true);
    revealedBackupCodes.value = res.backupCodes;
    setupSecret.value = '';
    setupQrDataUrl.value = '';
    setupCode.value = '';
    suiteStore.notify(
      L('To-trins-godkendelse aktiveret', 'Two-factor authentication enabled'),
      L(
        'Gem dine 8 engangs-gendannelseskoder et sikkert sted.',
        'Save your 8 one-time recovery codes in a safe place.'
      ),
      'success',
      6000
    );
  } catch (err: any) {
    errorMsg.value = err?.message || L('Ugyldig kode.', 'Invalid code.');
  } finally {
    isBusy.value = false;
  }
}

async function handleRegenerateBackupCodes() {
  if (isBusy.value || !regenCode.value.trim()) return;
  isBusy.value = true;
  errorMsg.value = '';
  try {
    const res = await apiRegenerate2faBackupCodes(regenCode.value.trim());
    status.value = res.status;
    revealedBackupCodes.value = res.backupCodes;
    regenCode.value = '';
    suiteStore.notify(
      L('Nye gendannelseskoder oprettet', 'New recovery codes generated'),
      L('Tidligere koder er nu ugyldige.', 'Previous codes are now invalidated.'),
      'success'
    );
  } catch (err: any) {
    errorMsg.value = err?.message || L('Kunne ikke oprette nye koder.', 'Could not generate codes.');
  } finally {
    isBusy.value = false;
  }
}

async function handleRevokeDevices() {
  if (isBusy.value) return;
  isBusy.value = true;
  errorMsg.value = '';
  try {
    status.value = await apiRevoke2faTrustedDevices();
    suiteStore.notify(
      L('Betroede enheder nulstillet', 'Trusted devices revoked'),
      L('Næste login vil kræve 2FA-kode på alle enheder.', 'Next sign-in will require a 2FA code on all devices.'),
      'info'
    );
  } catch (err: any) {
    errorMsg.value = err?.message || L('Kunne ikke nulstille enheder.', 'Could not revoke devices.');
  } finally {
    isBusy.value = false;
  }
}

async function handleDisable2fa() {
  if (isBusy.value || !disablePassword.value || !disableCode.value.trim()) return;
  isBusy.value = true;
  errorMsg.value = '';
  try {
    const res = await apiDisable2fa({
      currentPassword: disablePassword.value,
      code: disableCode.value.trim()
    });
    status.value = res;
    suiteStore.setTwoFactorEnabled(false);
    resetTransientState();
    suiteStore.notify(
      L('To-trins-godkendelse slået fra', 'Two-factor authentication disabled'),
      L('Din konto logger nu kun ind med e-mail og adgangskode.', 'Your account now signs in with email and password only.'),
      'info'
    );
  } catch (err: any) {
    errorMsg.value = err?.message || L('Kunne ikke slå 2FA fra.', 'Could not disable 2FA.');
  } finally {
    isBusy.value = false;
  }
}

async function copySecret() {
  if (!setupSecret.value) return;
  try {
    await navigator.clipboard.writeText(setupSecret.value);
    copiedSecret.value = true;
    window.setTimeout(() => {
      copiedSecret.value = false;
    }, 2000);
  } catch {
    // Ignorér clipboard fejl
  }
}

async function copyAllBackupCodes() {
  if (revealedBackupCodes.value.length === 0) return;
  try {
    await navigator.clipboard.writeText(revealedBackupCodes.value.join('\n'));
    copiedBackupCodes.value = true;
    window.setTimeout(() => {
      copiedBackupCodes.value = false;
    }, 2000);
    suiteStore.notify(
      L('Gendannelseskoder kopieret', 'Recovery codes copied'),
      L('Gem dem sikkert (f.eks. i din password manager).', 'Store them safely (e.g. in your password manager).'),
      'success'
    );
  } catch {
    // Ignorér clipboard fejl
  }
}

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(dateLocale.value, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="suiteStore.is2faModalOpen"
      class="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
      @click.self="closeModal"
    >
      <div class="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden text-xs">
        <!-- Header -->
        <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
              <ShieldCheck class="w-4 h-4" />
            </div>
            <div>
              <h3 class="text-sm font-bold text-slate-100">
                {{ L('To-trins-godkendelse (2FA)', 'Two-Factor Authentication (2FA)') }}
              </h3>
              <p class="text-[11px] text-slate-400">
                {{ suiteStore.username }}
              </p>
            </div>
          </div>

          <button
            type="button"
            :disabled="isBusy"
            class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 disabled:opacity-40"
            @click="closeModal"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <div class="flex-1 overflow-y-auto p-5 space-y-4">
          <div
            v-if="errorMsg"
            class="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 flex items-start gap-2 text-[11px]"
          >
            <AlertCircle class="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{{ errorMsg }}</span>
          </div>

          <div v-if="isLoading && !status" class="py-8 text-center text-slate-400">
            {{ L('Henter 2FA-status...', 'Loading 2FA status...') }}
          </div>

          <template v-else-if="status">
            <!-- Engangs-gendannelseskoder boks efter aktivering eller fornyelse -->
            <div
              v-if="revealedBackupCodes.length > 0"
              class="p-4 rounded-xl bg-emerald-950/50 border border-emerald-500/40 space-y-3"
            >
              <div class="flex items-center justify-between gap-2">
                <div>
                  <div class="font-bold text-emerald-200">
                    {{ L('Gem dine engangs-gendannelseskoder', 'Save your one-time recovery codes') }}
                  </div>
                  <p class="text-[11px] text-emerald-100/80 mt-0.5">
                    {{
                      L(
                        'Koderne vises kun denne ene gang. Hver kode kan bruges én gang, hvis du mister adgangen til din Authenticator-app.',
                        'These codes are shown only once. Each code can be used once if you lose access to your authenticator app.'
                      )
                    }}
                  </p>
                </div>
                <button
                  type="button"
                  class="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1 shrink-0 transition"
                  @click="copyAllBackupCodes"
                >
                  <Check v-if="copiedBackupCodes" class="w-3.5 h-3.5" />
                  <Copy v-else class="w-3.5 h-3.5" />
                  <span>{{ copiedBackupCodes ? L('Kopieret', 'Copied') : L('Kopiér alle', 'Copy all') }}</span>
                </button>
              </div>

              <div class="grid grid-cols-2 gap-1.5">
                <div
                  v-for="bc in revealedBackupCodes"
                  :key="bc"
                  class="px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-emerald-500/30 font-mono text-center font-semibold text-emerald-200 tracking-wider"
                >
                  {{ bc }}
                </div>
              </div>
            </div>

            <!-- Når 2FA er slået FRA -->
            <div v-if="!status.enabled" class="space-y-4">
              <div class="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2">
                <div class="font-semibold text-slate-200 flex items-center gap-2">
                  <QrCode class="w-4 h-4 text-sky-400" />
                  <span>{{ L('Beskyt dit login i Brogaard Suite med Authenticator-app', 'Protect your Brogaard Suite sign-in with an Authenticator app') }}</span>
                </div>
                <p class="text-[11px] text-slate-400 leading-relaxed">
                  {{
                    L(
                      'Når 2FA er slået til, kræver login i Brogaard Suite ud over din adgangskode også en 6-cifret engangskode (Google Authenticator, Microsoft Authenticator, Bitwarden, 1Password osv.). IMAP/CalDAV i telefonapps påvirkes ikke.',
                      'When 2FA is enabled, signing in to Brogaard Suite requires a 6-digit code from an authenticator app in addition to your account password. External IMAP/CalDAV apps are unaffected.'
                    )
                  }}
                </p>
              </div>

              <div v-if="!setupQrDataUrl" class="flex justify-end">
                <button
                  type="button"
                  :disabled="isBusy"
                  class="px-4 py-2 rounded-xl dav-theme-btn font-semibold flex items-center gap-1.5 disabled:opacity-50 transition"
                  @click="handleStartSetup"
                >
                  <Loader2 v-if="isBusy" class="w-3.5 h-3.5 animate-spin" />
                  <QrCode v-else class="w-3.5 h-3.5" />
                  <span>{{ L('Opsæt 2FA nu', 'Set up 2FA now') }}</span>
                </button>
              </div>

              <!-- QR-kode + bekræftelse -->
              <form
                v-else
                class="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3.5"
                @submit.prevent="handleEnable2fa"
              >
                <div class="text-slate-200 font-semibold">
                  {{ L('1. Scan QR-koden med din Authenticator-app', '1. Scan the QR code with your Authenticator app') }}
                </div>

                <div class="flex flex-col sm:flex-row items-center gap-4">
                  <div class="p-2 rounded-xl bg-white shrink-0 shadow">
                    <img :src="setupQrDataUrl" alt="2FA QR" class="w-36 h-36 block" />
                  </div>
                  <div class="min-w-0 flex-1 space-y-2 w-full">
                    <div class="text-[11px] text-slate-400">
                      {{ L('Eller indtast nøglen manuelt i appen:', 'Or enter the secret key manually:') }}
                    </div>
                    <div class="flex items-center gap-1.5">
                      <code class="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-[11px] text-sky-200 break-all">
                        {{ setupSecret }}
                      </code>
                      <button
                        type="button"
                        class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 shrink-0"
                        @click="copySecret"
                      >
                        <Check v-if="copiedSecret" class="w-3.5 h-3.5 text-emerald-400" />
                        <Copy v-else class="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label class="block text-slate-200 font-semibold mb-1">
                    {{ L('2. Indtast den 6-cifrede kode fra appen for at aktivere', '2. Enter the 6-digit code from the app to enable') }}
                  </label>
                  <div class="flex items-center gap-2">
                    <input
                      v-model="setupCode"
                      type="text"
                      inputmode="numeric"
                      autocomplete="one-time-code"
                      maxlength="12"
                      required
                      placeholder="123456"
                      class="flex-1 px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl font-mono text-sm tracking-widest text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="submit"
                      :disabled="isBusy"
                      class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 disabled:opacity-50 shrink-0 transition"
                    >
                      <Loader2 v-if="isBusy" class="w-3.5 h-3.5 animate-spin" />
                      <ShieldCheck v-else class="w-3.5 h-3.5" />
                      <span>{{ L('Aktivér 2FA', 'Enable 2FA') }}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>

            <!-- Når 2FA er AKTIV -->
            <div v-else class="space-y-4">
              <div class="p-3.5 rounded-xl bg-emerald-950/35 border border-emerald-500/35 flex items-center justify-between gap-3">
                <div class="space-y-0.5">
                  <div class="font-bold text-emerald-200 flex items-center gap-1.5">
                    <ShieldCheck class="w-4 h-4 text-emerald-400" />
                    <span>{{ L('2FA er aktiv på denne konto', '2FA is active on this account') }}</span>
                  </div>
                  <div class="text-[11px] text-slate-300">
                    <span v-if="status.enabledAt">
                      {{ L('Aktiveret:', 'Enabled:') }} {{ formatDate(status.enabledAt) }} ·
                    </span>
                    {{ L(`Gendannelseskoder tilbage: ${status.remainingBackupCodes}`, `Recovery codes left: ${status.remainingBackupCodes}`) }}
                  </div>
                </div>
              </div>

              <!-- Betroede enheder (30 dage) -->
              <div class="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <div class="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Smartphone class="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>{{ L(`Betroede enheder (30 dage): ${status.trustedDeviceCount}`, `Trusted devices (30 days): ${status.trustedDeviceCount}`) }}</span>
                  </div>
                  <p class="text-[11px] text-slate-400 mt-0.5">
                    {{ L('Enheder hvor du har sat flueben i "Stol på denne enhed i 30 dage".', 'Devices where you checked "Trust this device for 30 days".') }}
                  </p>
                </div>
                <button
                  type="button"
                  :disabled="isBusy || status.trustedDeviceCount === 0"
                  class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium shrink-0 disabled:opacity-45 transition"
                  @click="handleRevokeDevices"
                >
                  {{ L('Nulstil alle', 'Revoke all') }}
                </button>
              </div>

              <!-- Opret nye gendannelseskoder -->
              <form
                class="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5"
                @submit.prevent="handleRegenerateBackupCodes"
              >
                <div class="font-semibold text-slate-200 flex items-center gap-1.5">
                  <RefreshCw class="w-3.5 h-3.5 text-amber-300" />
                  <span>{{ L('Opret 8 nye engangs-gendannelseskoder', 'Generate 8 new one-time recovery codes') }}</span>
                </div>
                <div class="flex items-center gap-2">
                  <input
                    v-model="regenCode"
                    type="text"
                    inputmode="numeric"
                    maxlength="12"
                    required
                    :placeholder="L('6-cifret kode fra app', '6-digit code from app')"
                    class="flex-1 px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-xl font-mono text-slate-100 focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    :disabled="isBusy"
                    class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold shrink-0 disabled:opacity-50 transition"
                  >
                    {{ L('Generér nye', 'Regenerate') }}
                  </button>
                </div>
              </form>

              <!-- Slå 2FA fra -->
              <form
                class="p-3.5 rounded-xl bg-rose-950/25 border border-rose-500/30 space-y-2.5"
                @submit.prevent="handleDisable2fa"
              >
                <div class="font-semibold text-rose-200 flex items-center gap-1.5">
                  <ShieldAlert class="w-3.5 h-3.5 text-rose-400" />
                  <span>{{ L('Slå to-trins-godkendelse fra', 'Disable two-factor authentication') }}</span>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    v-model="disablePassword"
                    type="password"
                    autocomplete="current-password"
                    required
                    :placeholder="L('Din adgangskode', 'Your password')"
                    class="px-3 py-1.5 bg-slate-900 border border-rose-500/30 rounded-xl text-slate-100 focus:outline-none focus:border-rose-400"
                  />
                  <input
                    v-model="disableCode"
                    type="text"
                    maxlength="16"
                    required
                    :placeholder="L('2FA- eller backupkode', '2FA or recovery code')"
                    class="px-3 py-1.5 bg-slate-900 border border-rose-500/30 rounded-xl font-mono text-slate-100 focus:outline-none focus:border-rose-400"
                  />
                </div>
                <div class="flex justify-end">
                  <button
                    type="submit"
                    :disabled="isBusy"
                    class="px-3.5 py-1.5 rounded-xl bg-rose-900/70 hover:bg-rose-800 border border-rose-500/40 text-rose-100 font-semibold flex items-center gap-1.5 disabled:opacity-50 transition"
                  >
                    <KeyRound class="w-3.5 h-3.5" />
                    <span>{{ L('Slå 2FA fra', 'Disable 2FA') }}</span>
                  </button>
                </div>
              </form>
            </div>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>
