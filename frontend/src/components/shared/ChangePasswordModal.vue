<script setup lang="ts">
import { ref, watch } from 'vue';
import { KeyRound, X, Eye, EyeOff, Loader2, ShieldCheck, AlertCircle } from 'lucide-vue-next';
import { useSuiteStore } from '../../stores/suiteStore';
import { apiChangePassword } from '../../services/authApi';
import { useI18n } from '../../i18n';

const suiteStore = useSuiteStore();
const { L } = useI18n();

const currentPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const showCurrent = ref(false);
const showNew = ref(false);
const showConfirm = ref(false);
const isSaving = ref(false);
const errorMsg = ref('');

function resetForm() {
  currentPassword.value = '';
  newPassword.value = '';
  confirmPassword.value = '';
  showCurrent.value = false;
  showNew.value = false;
  showConfirm.value = false;
  errorMsg.value = '';
}

watch(
  () => suiteStore.isPasswordModalOpen,
  (open) => {
    if (open) {
      resetForm();
    }
  }
);

function closeModal() {
  if (isSaving.value) return;
  suiteStore.isPasswordModalOpen = false;
}

async function handleSubmit() {
  errorMsg.value = '';
  if (!currentPassword.value || !newPassword.value || !confirmPassword.value) {
    errorMsg.value = L('Udfyld venligst alle adgangskodefelter.', 'Please fill in all password fields.');
    return;
  }
  if (newPassword.value.length < 8) {
    errorMsg.value = L(
      'Det nye kodeord skal være på mindst 8 tegn.',
      'The new password must be at least 8 characters.'
    );
    return;
  }
  if (newPassword.value !== confirmPassword.value) {
    errorMsg.value = L(
      'Det nye kodeord og bekræftelsen matcher ikke.',
      'The new password and confirmation do not match.'
    );
    return;
  }
  if (newPassword.value === currentPassword.value) {
    errorMsg.value = L(
      'Det nye kodeord skal være forskelligt fra det nuværende.',
      'The new password must differ from your current password.'
    );
    return;
  }

  isSaving.value = true;
  try {
    await apiChangePassword({
      currentPassword: currentPassword.value,
      newPassword: newPassword.value,
      confirmPassword: confirmPassword.value
    });
    suiteStore.isPasswordModalOpen = false;
    resetForm();
    suiteStore.notify(
      L('Adgangskode opdateret', 'Password updated'),
      L(
        'Dit kodeord er nu opdateret i både Mailcow (IMAP/SMTP) og SOGo (Kalender/Kontakter).',
        'Your password is now updated in both Mailcow (IMAP/SMTP) and SOGo (Calendar/Contacts).'
      ),
      'success',
      6000
    );
  } catch (err: any) {
    errorMsg.value =
      err?.message || L('Kunne ikke ændre adgangskode.', 'Could not change password.');
  } finally {
    isSaving.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="suiteStore.isPasswordModalOpen"
      class="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
      @click.self="closeModal"
    >
      <div class="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-xs">
        <!-- Header -->
        <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
              <KeyRound class="w-4 h-4" />
            </div>
            <div>
              <h3 class="text-sm font-bold text-slate-100">
                {{ L('Skift adgangskode', 'Change Password') }}
              </h3>
              <p class="text-[11px] text-slate-400">
                {{ suiteStore.username }}
              </p>
            </div>
          </div>

          <button
            type="button"
            :disabled="isSaving"
            class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 disabled:opacity-40"
            @click="closeModal"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <!-- Formular -->
        <form class="p-5 space-y-3.5" @submit.prevent="handleSubmit">
          <div class="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-start gap-2 text-[11px] text-slate-300">
            <ShieldCheck class="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              {{
                L(
                  'Opdaterer dit Mailcow-kodeord med det samme for både Mail (IMAP/SMTP) og SOGo (Kalender & Kontakter).',
                  'Updates your Mailcow password immediately for both Mail (IMAP/SMTP) and SOGo (Calendar & Contacts).'
                )
              }}
            </span>
          </div>

          <div
            v-if="errorMsg"
            class="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 flex items-start gap-2 text-[11px]"
          >
            <AlertCircle class="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{{ errorMsg }}</span>
          </div>

          <div>
            <label class="block text-slate-300 font-medium mb-1">
              {{ L('Nuværende adgangskode', 'Current password') }}
            </label>
            <div class="relative">
              <input
                v-model="currentPassword"
                :type="showCurrent ? 'text' : 'password'"
                autocomplete="current-password"
                required
                class="w-full pl-3 pr-9 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                @click="showCurrent = !showCurrent"
              >
                <EyeOff v-if="showCurrent" class="w-3.5 h-3.5" />
                <Eye v-else class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div>
            <label class="block text-slate-300 font-medium mb-1">
              {{ L('Ny adgangskode (mindst 8 tegn)', 'New password (at least 8 characters)') }}
            </label>
            <div class="relative">
              <input
                v-model="newPassword"
                :type="showNew ? 'text' : 'password'"
                autocomplete="new-password"
                minlength="8"
                required
                class="w-full pl-3 pr-9 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                @click="showNew = !showNew"
              >
                <EyeOff v-if="showNew" class="w-3.5 h-3.5" />
                <Eye v-else class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div>
            <label class="block text-slate-300 font-medium mb-1">
              {{ L('Bekræft ny adgangskode', 'Confirm new password') }}
            </label>
            <div class="relative">
              <input
                v-model="confirmPassword"
                :type="showConfirm ? 'text' : 'password'"
                autocomplete="new-password"
                minlength="8"
                required
                class="w-full pl-3 pr-9 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                @click="showConfirm = !showConfirm"
              >
                <EyeOff v-if="showConfirm" class="w-3.5 h-3.5" />
                <Eye v-else class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              :disabled="isSaving"
              class="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium disabled:opacity-50 transition"
              @click="closeModal"
            >
              {{ L('Annullér', 'Cancel') }}
            </button>
            <button
              type="submit"
              :disabled="isSaving"
              class="px-4 py-2 rounded-xl dav-theme-btn font-semibold flex items-center gap-1.5 disabled:opacity-50 transition"
            >
              <Loader2 v-if="isSaving" class="w-3.5 h-3.5 animate-spin" />
              <KeyRound v-else class="w-3.5 h-3.5" />
              <span>{{ isSaving ? L('Opdaterer...', 'Updating...') : L('Gem nyt kodeord', 'Save new password') }}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
