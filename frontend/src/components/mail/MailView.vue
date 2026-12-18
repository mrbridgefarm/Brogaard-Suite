<script setup lang="ts">
import { ref, watch, nextTick } from 'vue';
import MailTopBar from './MailTopBar.vue';
import MailSidebar from './MailSidebar.vue';
import MessageList from './MessageList.vue';
import MessageReader from './MessageReader.vue';
import MailContextMenu from './MailContextMenu.vue';
import ComposeModal from './ComposeModal.vue';
import AliasModal from './AliasModal.vue';
import SieveModal from './SieveModal.vue';
import { useMailStore } from '../../stores/mailStore';
import { useTheme } from '../../composables/useTheme';
import { useViewport } from '../../composables/useViewport';
import { useI18n } from '../../i18n';
import { AlertTriangle, Star, X } from 'lucide-vue-next';

const SIDEBAR_WIDTH_KEY = 'imap_sync_mail_sidebar_width_v1';
const SIDEBAR_COLLAPSED_KEY = 'imap_sync_mail_sidebar_collapsed_v1';
const MSGLIST_WIDTH_KEY = 'imap_sync_mail_msglist_width_v1';
const MSGLIST_HEIGHT_KEY = 'imap_sync_mail_msglist_height_v1';

const store = useMailStore();
const { currentTheme } = useTheme();
const { isMobile } = useViewport();
const { L } = useI18n();

const mobileDrawerOpen = ref(false);
const mobileShowReader = ref(false);
const confirmActionBtnRef = ref<HTMLButtonElement | null>(null);

watch(
  () => store.pendingConfirm,
  async (val) => {
    if (val) {
      await nextTick();
      confirmActionBtnRef.value?.focus();
    }
  }
);

const sidebarCollapsed = ref<boolean>(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true');
const sidebarWidth = ref<number>(
  Math.min(380, Math.max(180, Number(localStorage.getItem(SIDEBAR_WIDTH_KEY)) || 250))
);
const msgListWidth = ref<number>(
  Math.min(620, Math.max(260, Number(localStorage.getItem(MSGLIST_WIDTH_KEY)) || 380))
);
const msgListHeight = ref<number>(
  Math.min(540, Math.max(160, Number(localStorage.getItem(MSGLIST_HEIGHT_KEY)) || 280))
);
const isResizing = ref<boolean>(false);

watch(
  () => store.activeFolderPath,
  () => {
    mobileShowReader.value = false;
  }
);

watch(
  () => store.activeMessageId,
  (id) => {
    if (!id) {
      mobileShowReader.value = false;
    } else if (isMobile.value) {
      mobileShowReader.value = true;
    }
  }
);

function toggleSidebar() {
  if (isMobile.value) {
    mobileDrawerOpen.value = !mobileDrawerOpen.value;
    return;
  }
  sidebarCollapsed.value = !sidebarCollapsed.value;
  localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(sidebarCollapsed.value));
}

function startResizeSidebar(e: MouseEvent) {
  e.preventDefault();
  isResizing.value = true;
  const startX = e.clientX;
  const startWidth = sidebarWidth.value;

  const onMouseMove = (moveEvent: MouseEvent) => {
    const delta = moveEvent.clientX - startX;
    sidebarWidth.value = Math.min(380, Math.max(180, startWidth + delta));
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
  sidebarWidth.value = 250;
  localStorage.setItem(SIDEBAR_WIDTH_KEY, '250');
}

function startResizeMsgList(e: MouseEvent) {
  e.preventDefault();
  isResizing.value = true;
  const startX = e.clientX;
  const startWidth = msgListWidth.value;

  const onMouseMove = (moveEvent: MouseEvent) => {
    const delta = moveEvent.clientX - startX;
    msgListWidth.value = Math.min(620, Math.max(260, startWidth + delta));
  };

  const onMouseUp = () => {
    isResizing.value = false;
    localStorage.setItem(MSGLIST_WIDTH_KEY, String(msgListWidth.value));
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
  };

  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
}

function resetMsgListWidth() {
  msgListWidth.value = 380;
  localStorage.setItem(MSGLIST_WIDTH_KEY, '380');
}

function startResizeMsgListHeight(e: MouseEvent) {
  e.preventDefault();
  isResizing.value = true;
  const startY = e.clientY;
  const startHeight = msgListHeight.value;

  const onMouseMove = (moveEvent: MouseEvent) => {
    const delta = moveEvent.clientY - startY;
    msgListHeight.value = Math.min(540, Math.max(160, startHeight + delta));
  };

  const onMouseUp = () => {
    isResizing.value = false;
    localStorage.setItem(MSGLIST_HEIGHT_KEY, String(msgListHeight.value));
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
  };

  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
}

function resetMsgListHeight() {
  msgListHeight.value = 280;
  localStorage.setItem(MSGLIST_HEIGHT_KEY, '280');
}
</script>

<template>
  <div
    class="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
    :class="{ 'select-none': isResizing }"
  >
    <MailTopBar
      :sidebar-collapsed="isMobile ? !mobileDrawerOpen : sidebarCollapsed"
      @toggle-sidebar="toggleSidebar"
    />

    <!-- Mobil Slide-Over Skuffe til IMAP Mapper -->
    <div
      v-if="isMobile && mobileDrawerOpen"
      class="fixed inset-0 z-40 flex"
    >
      <div
        class="fixed inset-0 bg-black/65 backdrop-blur-sm"
        @click="mobileDrawerOpen = false"
      ></div>
      <div class="relative z-10 w-[285px] max-w-[85vw] h-full p-2">
        <MailSidebar
          :width="270"
          :mobile-drawer="true"
          @close-drawer="mobileDrawerOpen = false"
        />
      </div>
    </div>

    <div
      class="flex-1 flex min-h-0 overflow-hidden relative z-10"
      :class="currentTheme.wallpaper ? 'px-2 sm:px-2.5 pb-2 sm:pb-2.5 pt-2' : ''"
    >
      <template v-if="!isMobile && !sidebarCollapsed">
        <MailSidebar :width="sidebarWidth" />
        <div
          class="cursor-col-resize transition-colors shrink-0 relative"
          :class="currentTheme.wallpaper ? 'w-2 bg-transparent hover:bg-white/15 active:bg-white/25 rounded-full my-2' : 'w-1.5 bg-slate-800/80 hover:bg-blue-500 active:bg-blue-400'"
          :title="L('Træk for at tilpasse sidepanelets bredde (dobbeltklik for standardbredde)', 'Drag to resize sidebar width (double-click for default width)')"
          @mousedown="startResizeSidebar"
          @dblclick="resetSidebarWidth"
        >
          <div class="absolute inset-y-0 -left-1 -right-1"></div>
        </div>
      </template>

      <!-- Mobil: 1-rude Liste -> Detalje -->
      <template v-if="isMobile">
        <MessageReader
          v-if="mobileShowReader && store.activeMessageId"
          :show-mobile-back="true"
          @mobile-back="mobileShowReader = false"
        />
        <MessageList
          v-else
          :full-width="true"
          :split-mode="false"
          @open-message="mobileShowReader = true"
        />
      </template>

      <!-- Desktop Layout A: 3-Kolonne Widescreen -->
      <template v-else-if="store.layoutMode === 'THREE_COL'">
        <MessageList :width="msgListWidth" :split-mode="false" />
        <div
          class="cursor-col-resize transition-colors shrink-0 relative"
          :class="currentTheme.wallpaper ? 'w-2 bg-transparent hover:bg-white/15 active:bg-white/25 rounded-full my-2' : 'w-1.5 bg-slate-800/80 hover:bg-blue-500 active:bg-blue-400'"
          :title="L('Træk for at tilpasse beskedlistens bredde (dobbeltklik for standardbredde)', 'Drag to resize message list width (double-click for default width)')"
          @mousedown="startResizeMsgList"
          @dblclick="resetMsgListWidth"
        >
          <div class="absolute inset-y-0 -left-1 -right-1"></div>
        </div>
        <MessageReader />
      </template>

      <!-- Desktop Layout B: Klassisk Split-View -->
      <div v-else class="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        <MessageList :height="msgListHeight" :split-mode="true" />
        <div
          class="cursor-row-resize transition-colors shrink-0 relative"
          :class="currentTheme.wallpaper ? 'h-2 bg-transparent hover:bg-white/15 active:bg-white/25 rounded-full mx-2' : 'h-1.5 bg-slate-800/80 hover:bg-blue-500 active:bg-blue-400'"
          :title="L('Træk for at tilpasse beskedlistens højde (dobbeltklik for standardhøjde)', 'Drag to resize message list height (double-click for default height)')"
          @mousedown="startResizeMsgListHeight"
          @dblclick="resetMsgListHeight"
        >
          <div class="absolute inset-x-0 -top-1 -bottom-1"></div>
        </div>
        <MessageReader />
      </div>
    </div>

    <MailContextMenu />
    <ComposeModal />
    <AliasModal />
    <SieveModal />

    <Teleport to="body">
      <div
        v-if="store.pendingConfirm"
        class="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        @click.self="store.resolveMailConfirm(false)"
      >
        <div
          role="alertdialog"
          aria-modal="true"
          class="w-full max-w-md rounded-2xl bg-slate-900/95 border shadow-2xl overflow-hidden text-slate-100"
          :class="store.pendingConfirm.tone === 'danger' ? 'border-red-500/40' : 'border-amber-400/35'"
        >
          <div class="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-800/80">
            <div class="flex items-center gap-3 min-w-0">
              <div
                class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
                :class="
                  (store.pendingConfirm.starredCount || 0) > 0
                    ? 'bg-amber-500/15 border-amber-400/35 text-amber-400'
                    : 'bg-red-500/15 border-red-500/35 text-red-400'
                "
              >
                <Star
                  v-if="(store.pendingConfirm.starredCount || 0) > 0"
                  class="w-5 h-5 fill-amber-400 text-amber-400"
                />
                <AlertTriangle v-else class="w-5 h-5" />
              </div>
              <h3 class="text-base font-semibold text-white leading-snug">
                {{ store.pendingConfirm.title }}
              </h3>
            </div>
            <button
              type="button"
              class="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
              :title="L('Luk (Esc)', 'Close (Esc)')"
              @click="store.resolveMailConfirm(false)"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <div class="px-5 py-4 space-y-3 text-sm">
            <div
              v-if="(store.pendingConfirm.starredCount || 0) > 0"
              class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200 text-xs font-medium"
            >
              <Star class="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
              <span>
                {{
                  store.pendingConfirm.starredCount === 1
                    ? L('Stjernemarkeret e-mail', 'Starred email')
                    : L(
                        `${store.pendingConfirm.starredCount} stjernemarkerede e-mails`,
                        `${store.pendingConfirm.starredCount} starred emails`
                      )
                }}
              </span>
            </div>

            <p class="text-slate-200 leading-relaxed break-words">
              {{ store.pendingConfirm.message }}
            </p>
            <p v-if="store.pendingConfirm.detail" class="text-xs text-slate-400 leading-relaxed">
              {{ store.pendingConfirm.detail }}
            </p>
          </div>

          <div class="flex items-center justify-end gap-2.5 px-5 py-3.5 bg-slate-950/50 border-t border-slate-800/80">
            <button
              type="button"
              data-mail-confirm-cancel="true"
              :title="L('Annuller (Esc)', 'Cancel (Esc)')"
              class="px-3.5 py-2 rounded-xl text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-400/60"
              @click="store.resolveMailConfirm(false)"
            >
              {{ store.pendingConfirm.cancelLabel }}
            </button>
            <button
              ref="confirmActionBtnRef"
              type="button"
              :title="L('Bekræft (Enter)', 'Confirm (Enter)')"
              class="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white shadow-lg transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-slate-900"
              :class="
                store.pendingConfirm.tone === 'danger'
                  ? 'bg-red-600 hover:bg-red-500 focus:ring-red-400'
                  : 'bg-amber-600 hover:bg-amber-500 focus:ring-amber-300'
              "
              @click="store.resolveMailConfirm(true)"
            >
              <span>{{ store.pendingConfirm.confirmLabel }}</span>
              <kbd class="px-1.5 py-0.5 rounded bg-black/25 border border-white/20 text-[10px] font-mono text-white/90 leading-none">
                Enter
              </kbd>
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
