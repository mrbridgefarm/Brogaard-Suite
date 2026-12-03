<script setup lang="ts">
import { ref, watch, computed, nextTick, onMounted, onUnmounted } from 'vue';
import {
  Globe,
  X,
  LogIn,
  AlertCircle,
  ExternalLink,
  Mail,
  Calendar,
  Users,
  Eye,
  EyeOff,
  ShieldCheck,
  ArrowLeft
} from 'lucide-vue-next';
import { useSuiteStore } from '../../stores/suiteStore';
import { useTheme } from '../../composables/useTheme';
import ThemeAmbientEffects from './ThemeAmbientEffects.vue';
import { useI18n } from '../../i18n';

const suiteStore = useSuiteStore();
const { currentTheme } = useTheme();
const { locale, dateLocale, L, toggleLocale } = useI18n();

const LAST_SERVER_HOST_STORAGE_KEY = 'brogaard_suite_last_server_host';
const username = ref('');
const password = ref('');
const showPassword = ref(false);
const isLoginBoxOpen = ref(false);
const emailInputRef = ref<HTMLInputElement | null>(null);
const customServerHost = ref(
  typeof window !== 'undefined' ? window.localStorage.getItem(LAST_SERVER_HOST_STORAGE_KEY) || '' : ''
);
const showCustomServerField = ref(false);
const errorMsg = ref('');
const now = ref(new Date());
const twoFactorChallengeId = ref('');
const twoFactorUsername = ref('');
const twoFactorCode = ref('');
const trustDevice = ref(true);
const twoFactorInputRef = ref<HTMLInputElement | null>(null);

let clockTimer: ReturnType<typeof setInterval> | null = null;

const isScreenVisible = computed(
  () =>
    suiteStore.isLoginModalOpen || (!suiteStore.isAuthenticated && !suiteStore.isPublicShareMode)
);

const greetingTitle = computed(() => {
  const hour = now.value.getHours();
  if (hour >= 5 && hour < 10) return L('Godmorgen', 'Good morning');
  if (hour >= 10 && hour < 12) return L('God formiddag', 'Good morning');
  if (hour >= 12 && hour < 18) return L('God eftermiddag', 'Good afternoon');
  return L('Godaften', 'Good evening');
});

const dateEyebrow = computed(() => {
  const dt = now.value;
  const weekday = dt.toLocaleDateString(dateLocale.value, { weekday: 'long' }).replace(/\.$/, '');
  const dayMonth = dt.toLocaleDateString(dateLocale.value, { day: 'numeric', month: 'long' });
  return `${weekday} · ${dayMonth}`;
});

function focusEmailField() {
  void nextTick(() => {
    emailInputRef.value?.focus();
  });
}

function openLoginBox() {
  isLoginBoxOpen.value = true;
  focusEmailField();
}

function resetTwoFactorState() {
  twoFactorChallengeId.value = '';
  twoFactorUsername.value = '';
  twoFactorCode.value = '';
}

function closeLoginBox() {
  if (!isLoginBoxOpen.value) return;
  showPassword.value = false;
  errorMsg.value = '';
  resetTwoFactorState();
  if (canCloseModal.value) {
    suiteStore.isLoginModalOpen = false;
  } else {
    isLoginBoxOpen.value = false;
  }
}

function toggleTopRightLogin() {
  if (isLoginBoxOpen.value) {
    closeLoginBox();
  } else {
    openLoginBox();
  }
}

function handleBackdropClick() {
  closeLoginBox();
}

function handleGlobalKeydown(e: KeyboardEvent) {
  if (!isScreenVisible.value) return;
  if (!isLoginBoxOpen.value && (e.key === 'Enter' || e.key === ' ')) {
    const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
    if (tag === 'button' || tag === 'a' || tag === 'input') return;
    e.preventDefault();
    openLoginBox();
  } else if (isLoginBoxOpen.value && e.key === 'Escape') {
    e.preventDefault();
    handleBackdropClick();
  }
}

onMounted(() => {
  clockTimer = setInterval(() => {
    now.value = new Date();
  }, 30000);
  window.addEventListener('keydown', handleGlobalKeydown);
});

onUnmounted(() => {
  if (clockTimer) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
  window.removeEventListener('keydown', handleGlobalKeydown);
});

const canCloseModal = computed(() => suiteStore.isAuthenticated);

watch(
  () =>
    [
      suiteStore.isLoginModalOpen,
      suiteStore.isAuthenticated,
      suiteStore.hasDefaultServer,
      suiteStore.username
    ] as const,
  ([modalOpen, authenticated]) => {
    if (suiteStore.username) {
      username.value = suiteStore.username;
    }
    showCustomServerField.value = !suiteStore.hasDefaultServer;
    if (modalOpen && authenticated) {
      openLoginBox();
    } else if (!authenticated && !modalOpen) {
      isLoginBoxOpen.value = false;
    }
  },
  { immediate: true }
);

async function handleLogin() {
  errorMsg.value = '';

  if (twoFactorChallengeId.value) {
    const cleanCode = twoFactorCode.value.trim();
    if (!cleanCode) {
      errorMsg.value = L(
        'Indtast venligst din 6-cifrede 2FA-kode eller en gendannelseskode.',
        'Please enter your 6-digit 2FA code or a recovery code.'
      );
      return;
    }
    try {
      await suiteStore.verifyTwoFactorLogin({
        challengeId: twoFactorChallengeId.value,
        code: cleanCode,
        trustDevice: trustDevice.value
      });
      password.value = '';
      showPassword.value = false;
      resetTwoFactorState();
      isLoginBoxOpen.value = false;
    } catch (err: any) {
      errorMsg.value = err?.message || L(
        'Ugyldig 2FA-kode. Prøv igen.',
        'Invalid 2FA code. Please try again.'
      );
      if (/udløbet|for mange|Log venligst ind igen/i.test(errorMsg.value)) {
        resetTwoFactorState();
      }
    }
    return;
  }

  const effectiveCustomHost = !suiteStore.hasDefaultServer ? customServerHost.value.trim() : '';

  if (!effectiveCustomHost && !suiteStore.hasDefaultServer) {
    errorMsg.value = L(
      'Angiv venligst en Mailcow-server (eller sæt DEFAULT_MAIL_HOST i .env).',
      'Please enter a Mailcow server (or set DEFAULT_MAIL_HOST in .env).'
    );
    showCustomServerField.value = true;
    return;
  }

  try {
    const res = await suiteStore.login({
      username: username.value.trim(),
      password: password.value,
      serverHost: effectiveCustomHost || undefined
    });
    if (effectiveCustomHost && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LAST_SERVER_HOST_STORAGE_KEY, effectiveCustomHost);
      } catch {
        // Ignore storage quota errors
      }
    }
    if (res.requiresTwoFactor && res.challengeId) {
      twoFactorChallengeId.value = res.challengeId;
      twoFactorUsername.value = res.username || username.value.trim();
      twoFactorCode.value = '';
      password.value = '';
      showPassword.value = false;
      void nextTick(() => {
        twoFactorInputRef.value?.focus();
      });
      return;
    }
    password.value = '';
    showPassword.value = false;
    resetTwoFactorState();
    isLoginBoxOpen.value = false;
  } catch (err: any) {
    errorMsg.value = err?.message || L(
      'Kunne ikke logge ind. Kontrollér e-mail og adgangskode.',
      'Unable to sign in. Check your email and password.'
    );
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isScreenVisible"
      class="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-slate-950"
      @click.self="handleBackdropClick"
    >
      <!-- Baggrundsbillede + stemningsfuld vignette -->
      <div
        v-if="currentTheme.wallpaper"
        class="fixed inset-0 z-0 pointer-events-none bg-cover bg-center transition-transform duration-700 ease-out"
        :class="isLoginBoxOpen ? 'scale-[1.02]' : 'scale-100'"
        :style="{ backgroundImage: `url(${currentTheme.wallpaper})` }"
      ></div>
      <div
        class="fixed inset-0 z-0 pointer-events-none transition-opacity duration-500"
        :class="isLoginBoxOpen ? 'opacity-100' : 'opacity-65'"
        :style="{ background: currentTheme.loginOverlay }"
      ></div>
      <ThemeAmbientEffects layer="backdrop" class="fixed inset-0 z-[1]" />

      <!-- Frostet Log ind-glasknap i øverste højre hjørne -->
      <div class="fixed top-5 right-6 z-30 flex items-center gap-2">
        <button
          type="button"
          :aria-label="isLoginBoxOpen ? L('Skjul loginboks', 'Hide login box') : L('Log ind', 'Sign in')"
          :aria-expanded="isLoginBoxOpen"
          :title="isLoginBoxOpen ? L('Skjul loginboks (Esc)', 'Hide login box (Esc)') : L('Klik for at logge ind', 'Click to sign in')"
          class="group relative inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/12 hover:bg-white/22 border border-white/25 hover:border-white/45 text-white/95 hover:text-white backdrop-blur-xl shadow-[0_10px_28px_-6px_rgba(0,0,0,0.5)] transition-all duration-300 cursor-pointer focus:outline-none focus:border-white/60 select-none"
          @click="toggleTopRightLogin"
        >
          <span
            aria-hidden="true"
            class="pointer-events-none absolute inset-x-3 top-0 h-px bg-gradient-to-r from-transparent via-white/65 to-transparent"
          ></span>
          <template v-if="isLoginBoxOpen">
            <X class="w-4 h-4 text-slate-200 group-hover:text-white transition-transform duration-300 group-hover:rotate-90" />
            <span class="text-xs font-medium tracking-wide">{{ L('Luk', 'Close') }}</span>
          </template>
          <template v-else>
            <LogIn class="w-4 h-4 text-sky-200 group-hover:text-white transition-transform duration-300 group-hover:translate-x-0.5" />
            <span class="text-xs font-semibold tracking-wide">{{ L('Log ind', 'Sign in') }}</span>
          </template>
        </button>
      </div>

      <!-- Stor, ren Brogaard Suite-signatur placeret højt i billedet (uden ikon) -->
      <header
        class="relative z-10 pt-12 sm:pt-16 pb-4 px-6 flex items-center justify-center select-none pointer-events-none shrink-0"
      >
        <div class="flex items-center gap-4 sm:gap-6">
          <span
            aria-hidden="true"
            class="h-px w-10 sm:w-20 bg-gradient-to-r from-transparent via-white/35 to-white/60"
          ></span>
          <span
            class="text-xl sm:text-3xl tracking-[0.28em] uppercase text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.45)]"
          >
            <span class="font-semibold">Brogaard</span>
            <span class="font-extralight text-sky-200/95 ml-2.5 sm:ml-3.5">Suite</span>
          </span>
          <span
            aria-hidden="true"
            class="h-px w-10 sm:w-20 bg-gradient-to-l from-transparent via-white/35 to-white/60"
          ></span>
        </div>
      </header>

      <!-- Centreret frostet krystalglas-panel -->
      <main
        class="relative z-10 flex-1 px-4 pb-12 flex items-center justify-center"
        @click.self="handleBackdropClick"
      >
        <Transition name="suite-login-reveal">
          <div
            v-if="isLoginBoxOpen"
            class="dav-login-card relative overflow-hidden w-full max-w-[400px] rounded-2xl px-7 py-8 shadow-2xl border transition-all duration-300"
          :class="
            currentTheme.wallpaper
              ? 'backdrop-blur-md backdrop-saturate-150 border-white/25'
              : 'backdrop-blur-xl'
          "
          :style="{
            background: currentTheme.loginCard,
            ...(currentTheme.wallpaper ? {} : { borderColor: currentTheme.border })
          }"
        >
          <!-- Subtilt lysrefleks / glasglans overlay -->
          <div
            v-if="currentTheme.wallpaper"
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 rounded-2xl"
            style="background: linear-gradient(135deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.03) 45%, rgba(255, 255, 255, 0.07) 100%)"
          ></div>

          <!-- Diskret luk-knap inde i selve glas-kortets hjørne -->
          <button
            type="button"
            :aria-label="L('Skjul loginboks', 'Hide login box')"
            :title="L('Skjul (Esc)', 'Hide (Esc)')"
            class="absolute top-3.5 right-3.5 z-20 p-1.5 rounded-xl text-slate-200/65 hover:text-white hover:bg-white/10 transition cursor-pointer"
            @click="closeLoginBox"
          >
            <X class="w-4 h-4" />
          </button>

          <div class="relative z-10">
            <div class="text-center">
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-200/75 drop-shadow-sm">
                {{ dateEyebrow }}
              </p>
              <h1 class="text-2xl font-bold text-white tracking-tight drop-shadow mt-1">
                {{ greetingTitle }}
              </h1>

              <!-- Nordiske glas-badges for aktive moduler -->
              <div class="mt-3.5 flex flex-wrap items-center justify-center gap-1.5">
                <span
                  v-if="suiteStore.isAnyModuleEnabled('mail')"
                  class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 backdrop-blur-md text-[11px] font-medium text-slate-100/95 shadow-sm"
                >
                  <Mail class="w-3 h-3 text-sky-300/95 shrink-0" />
                  <span>Mail</span>
                </span>
                <span
                  v-if="suiteStore.isAnyModuleEnabled('calendar')"
                  class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 backdrop-blur-md text-[11px] font-medium text-slate-100/95 shadow-sm"
                >
                  <Calendar class="w-3 h-3 text-indigo-300/95 shrink-0" />
                  <span>{{ L('Kalender', 'Calendar') }}</span>
                </span>
                <span
                  v-if="suiteStore.isAnyModuleEnabled('contacts')"
                  class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 backdrop-blur-md text-[11px] font-medium text-slate-100/95 shadow-sm"
                >
                  <Users class="w-3 h-3 text-emerald-300/95 shrink-0" />
                  <span>{{ L('Kontakter', 'Contacts') }}</span>
                </span>
                <button
                  type="button"
                  :aria-label="L('Skift sprog (Dansk / Engelsk)', 'Switch language (Danish / English)')"
                  :title="L('Skift sprog (Dansk / Engelsk)', 'Switch language (Danish / English)')"
                  class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/12 hover:bg-white/22 border border-white/25 hover:border-white/45 backdrop-blur-md text-[11px] font-semibold text-white/95 shadow-sm transition cursor-pointer"
                  @click="toggleLocale()"
                >
                  <Globe class="w-3 h-3 text-sky-300 shrink-0" />
                  <span>{{ locale === 'en' ? 'EN' : 'DA' }}</span>
                </button>
              </div>
            </div>

            <form class="mt-6 space-y-4 text-xs" @submit.prevent="handleLogin">
              <div
                v-if="errorMsg"
                class="p-3 rounded-xl bg-rose-500/20 backdrop-blur-sm border border-rose-400/40 text-rose-100 flex items-start gap-2"
              >
                <AlertCircle class="w-4 h-4 shrink-0 mt-0.5" />
                <span>{{ errorMsg }}</span>
              </div>

              <!-- Trin 2: To-trins-godkendelse (2FA) -->
              <template v-if="twoFactorChallengeId">
                <div class="p-3 rounded-xl bg-emerald-500/15 backdrop-blur-sm border border-emerald-400/35 text-emerald-100 space-y-1">
                  <div class="font-semibold flex items-center gap-1.5">
                    <ShieldCheck class="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>{{ L('To-trins-godkendelse påkrævet', 'Two-factor authentication required') }}</span>
                  </div>
                  <div class="text-[11px] text-emerald-100/80 truncate">
                    {{ twoFactorUsername }}
                  </div>
                </div>

                <div>
                  <label
                    for="suite-login-2fa"
                    class="block text-slate-100 font-medium text-[12px] mb-1.5 drop-shadow-sm"
                  >
                    {{ L('6-cifret kode eller gendannelseskode', '6-digit code or recovery code') }}
                  </label>
                  <input
                    id="suite-login-2fa"
                    ref="twoFactorInputRef"
                    v-model="twoFactorCode"
                    type="text"
                    inputmode="numeric"
                    autocomplete="one-time-code"
                    maxlength="16"
                    required
                    autofocus
                    placeholder="123456"
                    class="w-full px-3.5 py-2.5 bg-black/25 backdrop-blur-sm border border-white/25 rounded-xl font-mono text-base tracking-[0.22em] text-center text-white placeholder-slate-300/50 focus:outline-none focus:bg-black/35 focus:border-white/55 transition"
                  />
                </div>

                <label class="flex items-center gap-2 text-[11.5px] text-slate-100/90 cursor-pointer select-none">
                  <input
                    v-model="trustDevice"
                    type="checkbox"
                    class="rounded border-white/30 bg-black/30 text-emerald-500 focus:ring-0"
                  />
                  <span>{{ L('Stol på denne enhed i 30 dage', 'Trust this device for 30 days') }}</span>
                </label>

                <div class="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    :disabled="suiteStore.isLoggingIn"
                    class="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-slate-100 font-medium flex items-center gap-1 disabled:opacity-50 transition"
                    @click="errorMsg = ''; resetTwoFactorState()"
                  >
                    <ArrowLeft class="w-3.5 h-3.5" />
                    <span>{{ L('Tilbage', 'Back') }}</span>
                  </button>
                  <button
                    type="submit"
                    :disabled="suiteStore.isLoggingIn"
                    class="dav-theme-btn flex-1 py-2.5 rounded-xl font-semibold text-sm shadow-lg transition disabled:opacity-50"
                  >
                    {{ suiteStore.isLoggingIn ? L('Bekræfter...', 'Verifying...') : L('Bekræft & log ind', 'Verify & sign in') }}
                  </button>
                </div>
              </template>

              <!-- Trin 1: E-mail & adgangskode -->
              <template v-else>
                <div>
                  <label
                    for="suite-login-email"
                    class="block text-slate-100 font-medium text-[12px] mb-1.5 drop-shadow-sm"
                  >
                    {{ L('E-mailadresse', 'Email address') }}
                  </label>
                  <input
                    id="suite-login-email"
                    ref="emailInputRef"
                    v-model="username"
                    type="email"
                    name="username"
                    autocomplete="username"
                    required
                    autofocus
                    :placeholder="L('bruger@domæne.dk', 'user@example.com')"
                    class="w-full px-3.5 py-2.5 bg-black/20 backdrop-blur-sm border border-white/20 rounded-xl text-sm text-white placeholder-slate-200/65 focus:outline-none focus:bg-black/30 focus:border-white/45 transition"
                  />
                </div>

                <!-- Vises kun hvis DEFAULT_MAIL_HOST ikke er konfigureret i .env -->
                <div v-if="showCustomServerField" class="p-3 rounded-xl bg-black/20 backdrop-blur-sm border border-white/15 space-y-1.5">
                  <label
                    for="suite-login-server"
                    class="flex items-center gap-1.5 text-slate-100 font-medium"
                  >
                    <Globe class="w-3.5 h-3.5 opacity-80" /> {{ L('Mailcow Server (IMAP, SMTP & DAV vært)', 'Mailcow Server (IMAP, SMTP & DAV host)') }}
                  </label>
                  <input
                    id="suite-login-server"
                    v-model="customServerHost"
                    type="text"
                    required
                    :placeholder="L('f.eks. mail.ditdomæne.dk', 'e.g. mail.example.com')"
                    class="w-full px-3 py-2 bg-black/25 border border-white/20 rounded-xl text-slate-100 placeholder-slate-200/65 focus:outline-none focus:bg-black/35 focus:border-white/45 transition"
                  />
                </div>

                <div>
                  <label
                    for="suite-login-password"
                    class="block text-slate-100 font-medium text-[12px] mb-1.5 drop-shadow-sm"
                  >
                    {{ L('Adgangskode', 'Password') }}
                  </label>
                  <div class="relative">
                    <input
                      id="suite-login-password"
                      v-model="password"
                      :type="showPassword ? 'text' : 'password'"
                      name="password"
                      autocomplete="current-password"
                      required
                      placeholder="••••••••••••••••"
                      class="suite-pwd-input w-full pl-3.5 pr-10 py-2.5 bg-black/20 backdrop-blur-sm border border-white/20 rounded-xl text-sm text-white placeholder-slate-200/70 focus:outline-none focus:bg-black/30 focus:border-white/45 transition"
                    />
                    <button
                      type="button"
                      :aria-label="showPassword ? L('Skjul adgangskode', 'Hide password') : L('Vis adgangskode', 'Show password')"
                      :aria-pressed="showPassword"
                      :title="showPassword ? L('Skjul adgangskode', 'Hide password') : L('Vis adgangskode', 'Show password')"
                      class="absolute inset-y-0 right-0 px-3 flex items-center text-slate-200/70 hover:text-white focus:outline-none transition"
                      @click="showPassword = !showPassword"
                    >
                      <EyeOff v-if="showPassword" class="w-4 h-4" />
                      <Eye v-else class="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  :disabled="suiteStore.isLoggingIn"
                  class="dav-theme-btn w-full py-2.5 rounded-xl font-semibold text-sm shadow-lg transition disabled:opacity-50 mt-2"
                >
                  {{ suiteStore.isLoggingIn ? L('Logger ind...', 'Signing in...') : L('Log ind', 'Sign in') }}
                </button>
              </template>
            </form>

            <!-- Valgfri genvej til klassisk SOGo hvis SOGO_URL er konfigureret -->
            <div
              v-if="suiteStore.sogoUrl"
              class="mt-5 pt-4 border-t border-white/15 text-center"
            >
              <a
                :href="suiteStore.sogoUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1.5 text-[11px] text-slate-200/90 hover:text-white transition"
              >
                <span>{{ L('Foretrækker du klassisk SOGo? Åbn SOGo', 'Prefer classic SOGo? Open SOGo') }}</span>
                <ExternalLink class="w-3 h-3" />
              </a>
            </div>
          </div>
          </div>
        </Transition>
      </main>
    </div>
  </Teleport>
</template>

<style scoped>
/* Skjul Edge/Windows indbyggede password-øje så der ikke vises to ikoner samtidig */
.suite-pwd-input::-ms-reveal,
.suite-pwd-input::-ms-clear {
  display: none;
}

/* Blød glas-animation når login-boksen åbnes og skjules */
.suite-login-reveal-enter-active {
  transition:
    opacity 0.28s cubic-bezier(0.16, 1, 0.3, 1),
    transform 0.32s cubic-bezier(0.16, 1, 0.3, 1);
}
.suite-login-reveal-leave-active {
  transition:
    opacity 0.2s ease-in,
    transform 0.2s ease-in;
}
.suite-login-reveal-enter-from,
.suite-login-reveal-leave-to {
  opacity: 0;
  transform: translateY(12px) scale(0.96);
}
</style>
