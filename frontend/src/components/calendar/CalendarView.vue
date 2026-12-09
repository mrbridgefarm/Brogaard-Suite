<script setup lang="ts">
import { ref, watch, nextTick } from 'vue';
import { Plus } from 'lucide-vue-next';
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

defineExpose({
  updateSize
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
  </div>
</template>
