<script setup lang="ts">
import { ref, watch, nextTick } from 'vue';
import { Plus, Repeat, Trash2, Pencil, X } from 'lucide-vue-next';
import CalendarTopBar from './CalendarTopBar.vue';
import CalendarSidebar from './CalendarSidebar.vue';
import CalendarGrid from './CalendarGrid.vue';
import CalendarContextMenu from './CalendarContextMenu.vue';
import EventModal from './EventModal.vue';
import TrashModal from './TrashModal.vue';
import ShareModal from './ShareModal.vue';
import ImportExportModal from './ImportExportModal.vue';
import BulkDeleteModal from './BulkDeleteModal.vue';
import { useTheme } from '../../composables/useTheme';
import { useViewport } from '../../composables/useViewport';
import { useI18n } from '../../i18n';
import { useCalendarStore } from '../../stores/calendarStore';
import { useSuiteStore } from '../../stores/suiteStore';
import type { CalendarViewType } from '../../types/calendar';

const SIDEBAR_WIDTH_KEY = 'dav_sync_cal_sidebar_width_v1';
const SIDEBAR_COLLAPSED_KEY = 'dav_sync_cal_sidebar_collapsed_v1';

const calendarGridRef = ref<InstanceType<typeof CalendarGrid> | null>(null);
const currentTitle = ref('');

const store = useCalendarStore();
const suiteStore = useSuiteStore();
const { currentTheme } = useTheme();
const { isMobile } = useViewport();
const { L } = useI18n();

const mobileViewTabs: Array<{ key: CalendarViewType; da: string; en: string }> = [
  { key: 'listMonth', da: 'Liste', en: 'Agenda' },
  { key: 'timeGridDay', da: 'Dag', en: 'Day' },
  { key: 'timeGridWeek', da: 'Uge', en: 'Week' },
  { key: 'dayGridMonth', da: 'Måned', en: 'Month' },
  { key: 'multiMonthYear', da: 'År', en: 'Year' }
];
const mobileDrawerOpen = ref(false);
const sidebarCollapsed = ref<boolean>(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true');
const sidebarWidth = ref<number>(
  Math.min(420, Math.max(180, Number(localStorage.getItem(SIDEBAR_WIDTH_KEY)) || 260))
);
const isResizingSidebar = ref<boolean>(false);

watch(isMobile, () => {
  void nextTick(() => {
    window.setTimeout(() => calendarGridRef.value?.updateSize(), 60);
  });
});

function toggleSidebar() {
  if (isMobile.value) {
    mobileDrawerOpen.value = !mobileDrawerOpen.value;
    return;
  }
  sidebarCollapsed.value = !sidebarCollapsed.value;
  localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(sidebarCollapsed.value));
  void nextTick(() => {
    window.setTimeout(() => calendarGridRef.value?.updateSize(), 50);
  });
}

function startResizeSidebar(e: MouseEvent) {
  e.preventDefault();
  isResizingSidebar.value = true;
  const startX = e.clientX;
  const startWidth = sidebarWidth.value;

  const onMouseMove = (moveEvent: MouseEvent) => {
    const delta = moveEvent.clientX - startX;
    sidebarWidth.value = Math.min(420, Math.max(180, startWidth + delta));
    calendarGridRef.value?.updateSize();
  };

  const onMouseUp = () => {
    isResizingSidebar.value = false;
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth.value));
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    calendarGridRef.value?.updateSize();
  };

  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
}

function resetSidebarWidth() {
  sidebarWidth.value = 260;
  localStorage.setItem(SIDEBAR_WIDTH_KEY, '260');
  void nextTick(() => calendarGridRef.value?.updateSize());
}

function updateSize() {
  calendarGridRef.value?.updateSize();
}

function jumpToDate(dateIso: string) {
  calendarGridRef.value?.jumpToDate(dateIso);
}

watch(
  () => suiteStore.pendingCalendarJumpDate,
  (targetDate) => {
    if (!targetDate) return;
    void nextTick(() => {
      window.setTimeout(() => {
        calendarGridRef.value?.jumpToDate(targetDate);
        suiteStore.pendingCalendarJumpDate = null;
      }, 60);
    });
  },
  { immediate: true }
);

defineExpose({
  updateSize,
  jumpToDate
});
</script>

<template>
  <div
    class="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
    :class="{ 'cursor-col-resize select-none': isResizingSidebar }"
  >
    <CalendarTopBar
      :title-text="currentTitle"
      :sidebar-collapsed="isMobile ? !mobileDrawerOpen : sidebarCollapsed"
      @prev="calendarGridRef?.goPrev()"
      @next="calendarGridRef?.goNext()"
      @today="calendarGridRef?.goToday()"
      @change-view="(v) => calendarGridRef?.changeView(v)"
      @jump-to-date="(d) => calendarGridRef?.jumpToDate(d)"
      @toggle-sidebar="toggleSidebar"
    />

    <!-- Mobil Slide-Over Skuffe til Kalendere -->
    <div
      v-if="isMobile && mobileDrawerOpen"
      class="fixed inset-0 z-40 flex"
    >
      <div
        class="fixed inset-0 bg-black/65 backdrop-blur-sm"
        @click="mobileDrawerOpen = false"
      ></div>
      <div class="relative z-10 w-[295px] max-w-[85vw] h-full p-2">
        <CalendarSidebar
          :width="280"
          :mobile-drawer="true"
          @close-drawer="mobileDrawerOpen = false"
        />
      </div>
    </div>

    <div
      class="flex-1 flex min-h-0 overflow-hidden relative z-10"
      :class="!isMobile && currentTheme.wallpaper ? 'px-2.5 pb-2.5 pt-2' : ''"
    >
      <template v-if="!isMobile && !sidebarCollapsed">
        <CalendarSidebar :width="sidebarWidth" />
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

      <CalendarGrid
        ref="calendarGridRef"
        @title-change="(t) => (currentTitle = t)"
      />

      <!-- Flydende + knap på mobil (ligesom moderne Android kalender-apps) -->
      <button
        v-if="isMobile && !store.isPublicShareMode"
        type="button"
        class="fixed z-30 right-4 w-14 h-14 rounded-2xl dav-theme-btn shadow-2xl flex items-center justify-center active:scale-95 transition"
        :class="suiteStore.enabledModules.length <= 1 ? 'bottom-16 mb-2' : 'bottom-20'"
        :title="L('Opret ny begivenhed', 'Create new event')"
        @click="store.openCreateEventModal()"
      >
        <Plus class="w-6 h-6" />
      </button>
    </div>

    <!-- Slank bundlinje til visningsskift på mobil når Kalender kører som selvstændig app -->
    <nav
      v-if="isMobile && suiteStore.enabledModules.length <= 1 && !store.isPublicShareMode"
      :aria-label="L('Kalendervisninger', 'Calendar views')"
      class="shrink-0 relative z-30 border-t pb-safe backdrop-blur-xl"
      :class="currentTheme.wallpaper ? 'border-white/15' : 'bg-slate-900/95 border-slate-800'"
      :style="
        currentTheme.wallpaper
          ? { backgroundColor: currentTheme.surface, borderColor: currentTheme.border }
          : undefined
      "
    >
      <div class="h-12 px-2 flex items-center justify-around gap-1">
        <button
          v-for="tab in mobileViewTabs"
          :key="tab.key"
          type="button"
          class="flex-1 h-9 rounded-xl text-xs font-medium flex items-center justify-center transition"
          :class="
            store.currentView === tab.key
              ? 'dav-theme-btn font-semibold shadow-sm'
              : 'text-slate-300 hover:bg-white/10'
          "
          @click="calendarGridRef?.changeView(tab.key)"
        >
          {{ L(tab.da, tab.en) }}
        </button>
      </div>
    </nav>

    <CalendarContextMenu />
    <EventModal />
    <TrashModal />
    <ShareModal />
    <ImportExportModal />
    <BulkDeleteModal />

    <Teleport to="body">
      <div
        v-if="store.pendingRecurringDelete"
        class="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        @click.self="store.cancelRecurringDelete()"
      >
        <div
          role="alertdialog"
          aria-modal="true"
          class="w-full max-w-md rounded-2xl bg-slate-900/95 border border-slate-700 shadow-2xl overflow-hidden text-slate-100"
        >
          <div class="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-800/80">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-cyan-500/15 border border-cyan-400/35 text-cyan-300">
                <Repeat class="w-5 h-5" />
              </div>
              <div class="min-w-0">
                <h3 class="text-base font-semibold text-white leading-snug">
                  {{ L('Slet tilbagevendende begivenhed', 'Delete recurring event') }}
                </h3>
                <p class="text-xs text-slate-400 truncate mt-0.5">
                  {{ store.pendingRecurringDelete.title }} · {{ store.pendingRecurringDelete.occurrenceDate }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
              :title="L('Luk (Esc)', 'Close (Esc)')"
              @click="store.cancelRecurringDelete()"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <div class="p-4 space-y-2.5 text-sm">
            <p class="text-xs text-slate-300 mb-1">
              {{
                L(
                  'Denne begivenhed er en del af en tilbagevendende serie. Hvilke forekomster vil du slette?',
                  'This event is part of a recurring series. Which occurrences do you want to delete?'
                )
              }}
            </p>

            <button
              type="button"
              class="w-full text-left px-3.5 py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/30 transition flex items-start gap-3"
              @click="store.confirmRecurringDelete('single')"
            >
              <Trash2 class="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div>
                <div class="font-semibold text-amber-200 text-xs">
                  {{ L('Kun denne begivenhed', 'Only this event') }}
                </div>
                <div class="text-[11px] text-slate-400 mt-0.5">
                  {{
                    L(
                      `Sletter kun ${store.pendingRecurringDelete.occurrenceDate}. Resten af serien fortsætter uændret.`,
                      `Deletes only ${store.pendingRecurringDelete.occurrenceDate}. The rest of the series remains unchanged.`
                    )
                  }}
                </div>
              </div>
            </button>

            <button
              type="button"
              class="w-full text-left px-3.5 py-2.5 rounded-xl bg-orange-500/10 hover:bg-orange-500/20 border border-orange-400/30 transition flex items-start gap-3"
              @click="store.confirmRecurringDelete('future')"
            >
              <Trash2 class="w-4 h-4 text-orange-300 shrink-0 mt-0.5" />
              <div>
                <div class="font-semibold text-orange-200 text-xs">
                  {{ L('Denne og alle fremtidige', 'This and all future events') }}
                </div>
                <div class="text-[11px] text-slate-400 mt-0.5">
                  {{
                    store.pendingRecurringDelete.isFirstOccurrence
                      ? L(
                          'Dette er den første begivenhed i serien, så hele serien slettes.',
                          'This is the first occurrence in the series, so the entire series will be deleted.'
                        )
                      : L(
                          `Beholder alle tidligere før ${store.pendingRecurringDelete.occurrenceDate}, og stopper serien derefter.`,
                          `Keeps all previous occurrences before ${store.pendingRecurringDelete.occurrenceDate} and ends the series.`
                        )
                  }}
                </div>
              </div>
            </button>
          </div>

          <div class="flex items-center justify-between gap-2 px-5 py-3 bg-slate-950/60 border-t border-slate-800/80">
            <span class="text-[11px] text-slate-500">
              {{ L('Kan fortrydes med Ctrl+Z', 'Can be undone with Ctrl+Z') }}
            </span>
            <button
              type="button"
              class="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
              @click="store.cancelRecurringDelete()"
            >
              {{ L('Annullér', 'Cancel') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Popup ved redigering/flytning af tilbagevendende serie -->
    <Teleport to="body">
      <div
        v-if="store.pendingRecurringEdit"
        class="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        @click.self="store.cancelRecurringEdit()"
      >
        <div
          role="dialog"
          aria-modal="true"
          class="w-full max-w-md rounded-2xl bg-slate-900/95 border border-slate-700 shadow-2xl overflow-hidden text-slate-100"
        >
          <div class="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-800/80">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-blue-500/15 border border-blue-400/35 text-blue-300">
                <Repeat class="w-5 h-5" />
              </div>
              <div class="min-w-0">
                <h3 class="text-base font-semibold text-white leading-snug">
                  {{
                    store.pendingRecurringEdit.mode === 'move'
                      ? L('Flyt tilbagevendende begivenhed', 'Move recurring event')
                      : store.pendingRecurringEdit.mode === 'resize'
                        ? L('Ændr varighed på serie', 'Resize recurring event')
                        : L('Redigér tilbagevendende begivenhed', 'Edit recurring event')
                  }}
                </h3>
                <p class="text-xs text-slate-400 truncate mt-0.5">
                  {{ store.pendingRecurringEdit.title }} · {{ store.pendingRecurringEdit.occurrenceDate }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
              :title="L('Luk (Esc)', 'Close (Esc)')"
              @click="store.cancelRecurringEdit()"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <div class="p-4 space-y-2.5 text-sm">
            <p class="text-xs text-slate-300 mb-1">
              {{
                L(
                  'Denne begivenhed er en del af en tilbagevendende serie. Hvad skal ændringen gælde for?',
                  'This event is part of a recurring series. Which occurrences should this change apply to?'
                )
              }}
            </p>

            <button
              type="button"
              class="w-full text-left px-3.5 py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/30 transition flex items-start gap-3"
              @click="store.confirmRecurringEdit('single')"
            >
              <Pencil class="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div>
                <div class="font-semibold text-amber-200 text-xs">
                  {{ L('Kun denne begivenhed', 'Only this event') }}
                </div>
                <div class="text-[11px] text-slate-400 mt-0.5">
                  {{
                    L(
                      `Opdaterer kun ${store.pendingRecurringEdit.occurrenceDate} som en enkeltstående begivenhed. Resten af serien fortsætter uændret.`,
                      `Updates only ${store.pendingRecurringEdit.occurrenceDate} as a standalone event. The rest of the series stays unchanged.`
                    )
                  }}
                </div>
              </div>
            </button>

            <button
              type="button"
              class="w-full text-left px-3.5 py-2.5 rounded-xl bg-blue-500/10 hover:bg-blue-500/20 border border-blue-400/30 transition flex items-start gap-3"
              @click="store.confirmRecurringEdit('series')"
            >
              <Repeat class="w-4 h-4 text-blue-300 shrink-0 mt-0.5" />
              <div>
                <div class="font-semibold text-blue-200 text-xs">
                  {{ L('Hele serien', 'Entire series') }}
                </div>
                <div class="text-[11px] text-slate-400 mt-0.5">
                  {{
                    L(
                      'Opdaterer hele den tilbagevendende serie med ændringen.',
                      'Updates the entire recurring series with this change.'
                    )
                  }}
                </div>
              </div>
            </button>
          </div>

          <div class="flex items-center justify-between gap-2 px-5 py-3 bg-slate-950/60 border-t border-slate-800/80">
            <span class="text-[11px] text-slate-500">
              {{ L('Kan fortrydes med Ctrl+Z', 'Can be undone with Ctrl+Z') }}
            </span>
            <button
              type="button"
              class="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
              @click="store.cancelRecurringEdit()"
            >
              {{ L('Annullér', 'Cancel') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
