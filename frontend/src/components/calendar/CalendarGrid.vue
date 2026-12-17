<script setup lang="ts">
import { ref, computed, watch, onMounted, nextTick } from 'vue';
import FullCalendar from '@fullcalendar/vue3';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import listPlugin from '@fullcalendar/list';
import interactionPlugin from '@fullcalendar/interaction';
import type {
  CalendarOptions,
  EventClickArg,
  EventContentArg,
  EventDropArg
} from '@fullcalendar/core';
import type { DateClickArg, EventResizeDoneArg } from '@fullcalendar/interaction';
import { Check, Copy, Scissors, X, Plus, Repeat, Lock, MapPin } from 'lucide-vue-next';
import { useCalendarStore, toDateOnlyString } from '../../stores/calendarStore';
import { addDaysYmd, diffDaysYmd, shiftRruleForMovedDate } from '../../utils/rrule';
import { useTheme } from '../../composables/useTheme';
import { useViewport } from '../../composables/useViewport';
import { useI18n } from '../../i18n';
import type { CalendarEvent, CalendarViewType } from '../../types/calendar';
import YearView from './YearView.vue';

const emit = defineEmits<{
  (e: 'title-change', title: string): void;
}>();

const store = useCalendarStore();
const calendarRef = ref<InstanceType<typeof FullCalendar> | null>(null);
const gridContainerRef = ref<HTMLElement | null>(null);
let lastClickTime = 0;
let lastClickedId = '';
let touchStartX = 0;
let touchStartY = 0;

const initialView = store.currentView === 'multiMonthYear' ? 'dayGridMonth' : store.currentView;
const yearViewYear = ref<number>(new Date().getFullYear());
const mobileDaySheetDate = ref<string | null>(null);

function createSvgIcon(paths: string[]): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.classList.add('w-3', 'h-3');
  for (const d of paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

const { currentTheme } = useTheme();
const { isMobile } = useViewport();
const { dateLocale, locale, fullCalendarLocale, L } = useI18n();
const ICON_VIDEO_TPL = createSvgIcon(['m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5', 'M2 6h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z']);
const ICON_USERS_TPL = createSvgIcon(['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75']);
const ICON_LOCK_TPL = createSvgIcon(['M7 11V7a5 5 0 0 1 10 0v4', 'M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z']);
const ICON_REPEAT_TPL = createSvgIcon(['m17 2 4 4-4 4', 'M3 11v-1a4 4 0 0 1 4-4h14', 'm7 22-4-4 4-4', 'M21 13v1a4 4 0 0 1-4 4H3']);

function getReadableEventTextColor(hexColor: string): string {
  const clean = (hexColor || '').trim();
  const fullHex = clean.match(/^#([0-9a-f]{6})$/i);
  const shortHex = clean.match(/^#([0-9a-f]{3})$/i);
  let r = 0;
  let g = 0;
  let b = 0;
  if (fullHex) {
    r = parseInt(fullHex[1].slice(0, 2), 16);
    g = parseInt(fullHex[1].slice(2, 4), 16);
    b = parseInt(fullHex[1].slice(4, 6), 16);
  } else if (shortHex) {
    r = parseInt(shortHex[1][0] + shortHex[1][0], 16);
    g = parseInt(shortHex[1][1] + shortHex[1][1], 16);
    b = parseInt(shortHex[1][2] + shortHex[1][2], 16);
  } else {
    return '#ffffff';
  }
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.56 ? '#0f172a' : '#ffffff';
}

function renderEventContent(arg: EventContentArg) {
  const props = arg.event.extendedProps;
  const calColor = (props.calColor as string) || '#06b6d4';
  const isInClipboard = Boolean(props.isInClipboard);
  const clipboardMode = props.clipboardMode as string | null;
  const hasGuests = Boolean(props.hasGuests);
  const hasVideo = Boolean(props.hasVideo);
  const isReadOnly = Boolean(props.isReadOnly);
  const isRecurring = Boolean(props.isRecurring);
  const calendarName = (props.calendarName as string) || '';
  const isCompactMobileMonth = isMobile.value && arg.view.type === 'dayGridMonth';
  const fgColor = getReadableEventTextColor(calColor);
  const isDarkText = fgColor === '#0f172a';

  const root = document.createElement('div');
  root.setAttribute('data-dav-event-id', arg.event.id);
  root.className = isCompactMobileMonth
    ? 'w-full px-[3px] py-0 flex items-center overflow-hidden text-[10px] leading-[15px] cursor-pointer select-none rounded-[3px]'
    : 'w-full px-1.5 py-[1px] flex items-center justify-between gap-1 overflow-hidden text-[10.5px] leading-[14px] cursor-pointer select-none rounded-[4px]';
  root.style.backgroundColor = calColor;
  if (!isCompactMobileMonth) {
    root.style.borderLeft = isDarkText
      ? '3px solid rgba(15, 23, 42, 0.35)'
      : '3px solid rgba(255, 255, 255, 0.5)';
    root.style.boxShadow = 'inset 0 0 0 1px rgba(255, 255, 255, 0.14)';
  }
  root.title = `${arg.timeText ? `${arg.timeText} · ` : ''}${arg.event.title} — ${L('Kalender', 'Calendar')}: ${calendarName}${isInClipboard ? L(' (I UDKLIPSHOLDER)', ' (IN CLIPBOARD)') : ''}${hasGuests ? L(' (Har mødedeltagere - Ctrl+C spærret)', ' (Has attendees - Ctrl+C blocked)') : ''}`;

  const left = document.createElement('div');
  left.className = 'flex items-center gap-1 min-w-0 truncate';
  left.style.color = fgColor;
  if (!isDarkText) {
    left.style.textShadow = '0 1px 1px rgba(0, 0, 0, 0.45)';
  }

  if (isInClipboard) {
    const badge = document.createElement('span');
    badge.className = 'px-1 py-0.2 rounded bg-black/50 text-emerald-300 text-[9px] font-bold uppercase shrink-0';
    badge.textContent = clipboardMode === 'CUT' ? L('KLIP', 'CUT') : L('KOPI', 'COPY');
    left.appendChild(badge);
  }

  const titleEl = document.createElement('span');
  titleEl.className = isCompactMobileMonth ? 'font-semibold truncate w-full' : 'font-semibold truncate';
  titleEl.textContent = arg.event.title;
  left.appendChild(titleEl);

  root.appendChild(left);

  const showLock = isReadOnly && !store.isPublicShareMode;
  if (!isCompactMobileMonth && (isRecurring || hasVideo || hasGuests || showLock)) {
    const right = document.createElement('div');
    right.className = 'flex items-center gap-0.5 shrink-0';
    right.style.color = isDarkText ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.9)';
    if (isRecurring) right.appendChild(ICON_REPEAT_TPL.cloneNode(true));
    if (hasVideo) right.appendChild(ICON_VIDEO_TPL.cloneNode(true));
    if (hasGuests) right.appendChild(ICON_USERS_TPL.cloneNode(true));
    if (showLock) right.appendChild(ICON_LOCK_TPL.cloneNode(true));
    root.appendChild(right);
  }

  return { domNodes: [root] };
}

const fcEvents = computed(() => {
  const calendarMap = new Map(store.calendars.map((c) => [c.id, c]));
  const selectedSet = new Set(store.selectedEventIds);
  const clipSet = store.clipboardEventIds;
  const clipMode = store.clipboard.mode;
  const isShare = store.isPublicShareMode;

  return store.visibleEvents.map((ev) => {
    const cal = calendarMap.get(ev.calendarId) || store.getCalendarById(ev.calendarId);
    const calColor = cal?.color || '#06b6d4';
    const masterId = ev.recurrenceMasterId || ev.id;
    const isSelected = selectedSet.has(ev.id) || selectedSet.has(masterId);
    const isInClipboard = clipSet.has(ev.id) || clipSet.has(masterId);
    const clipboardMode = isInClipboard ? clipMode : null;
    const isReadOnly = isShare || Boolean(cal?.readOnly);
    const hasGuests = store.hasInvitedAttendees(ev);

    return {
      id: ev.id,
      title: ev.title,
      start: ev.start,
      end: ev.end,
      allDay: ev.allDay,
      display: 'block',
      editable: !isReadOnly,
      startEditable: !isReadOnly,
      durationEditable: !isReadOnly,
      backgroundColor: calColor,
      borderColor: isSelected
        ? '#f8fafc'
        : isInClipboard
          ? '#34d399'
          : calColor,
      textColor: '#ffffff',
      classNames: [
        'dav-event-box',
        isSelected ? 'dav-event-selected' : '',
        isInClipboard && clipboardMode === 'COPY' ? 'dav-event-copied' : '',
        isInClipboard && clipboardMode === 'CUT' ? 'dav-event-cut' : '',
        isReadOnly ? 'dav-event-readonly' : ''
      ].filter(Boolean),
      extendedProps: {
        eventId: ev.id,
        rawEvent: ev,
        calColor,
        isSelected,
        isInClipboard,
        clipboardMode,
        isReadOnly,
        hasGuests,
        isRecurring: Boolean(ev.rrule),
        hasVideo: Boolean(ev.videoUrl),
        calendarName: cal?.name || ''
      }
    };
  });
});

function updateSelectedDayHighlight() {
  if (!gridContainerRef.value) return;
  gridContainerRef.value
    .querySelectorAll<HTMLElement>('.dav-day-selected')
    .forEach((el) => el.classList.remove('dav-day-selected'));

  const targetYmd = (store.selectedDateStr || '').slice(0, 10);
  if (!targetYmd) return;

  gridContainerRef.value
    .querySelectorAll<HTMLElement>(`[data-date="${CSS.escape(targetYmd)}"]`)
    .forEach((el) => {
      if (el.classList.contains('fc-daygrid-day') || el.classList.contains('fc-timegrid-col')) {
        el.classList.add('dav-day-selected');
      }
    });
}

watch(
  () => store.selectedDateStr,
  () => {
    void nextTick(updateSelectedDayHighlight);
  }
);

function handleDateClick(arg: DateClickArg) {
  store.closeContextMenu();
  const clickedDateStr = arg.allDay ? toDateOnlyString(arg.date) : arg.dateStr;
  store.selectedDateStr = clickedDateStr;
  store.selectedEventIds = [];

  if (isMobile.value) {
    mobileDaySheetDate.value = clickedDateStr.slice(0, 10);
    return;
  }

  if (store.isPublicShareMode) return;

  const now = Date.now();
  if (now - lastClickTime < 320 && lastClickedId === `date:${clickedDateStr}`) {
    store.openCreateEventModal(clickedDateStr, arg.allDay);
  }
  lastClickTime = now;
  lastClickedId = `date:${clickedDateStr}`;
}

function handleEventClick(arg: EventClickArg) {
  arg.jsEvent.stopPropagation();
  store.closeContextMenu();

  const evId = arg.event.id;
  const ev = store.visibleEvents.find((e) => e.id === evId) || (arg.event.extendedProps.rawEvent as CalendarEvent);
  if (!ev) return;

  store.selectedDateStr = toDateOnlyString(new Date(ev.start));

  if (store.isPublicShareMode || isMobile.value) {
    store.selectedEventIds = [ev.id];
    store.openEditEventModal(ev);
    return;
  }

  const selKey = ev.id;
  if (arg.jsEvent.ctrlKey || arg.jsEvent.metaKey || arg.jsEvent.shiftKey) {
    if (store.selectedEventIds.includes(selKey)) {
      store.selectedEventIds = store.selectedEventIds.filter((id) => id !== selKey);
    } else {
      store.selectedEventIds = [...store.selectedEventIds, selKey];
    }
    return;
  }

  store.selectedEventIds = [selKey];

  const now = Date.now();
  if (now - lastClickTime < 350 && lastClickedId === `ev:${ev.id}`) {
    store.openEditEventModal(ev);
  }
  lastClickTime = now;
  lastClickedId = `ev:${ev.id}`;
}

function handleGridContextMenu(e: MouseEvent) {
  if (store.isPublicShareMode) return;
  e.preventDefault();
  const target = e.target as HTMLElement | null;
  if (!target) return;

  const eventContentEl = target.closest<HTMLElement>('[data-dav-event-id]');
  if (eventContentEl) {
    const evId = eventContentEl.getAttribute('data-dav-event-id');
    const ev = evId
      ? store.visibleEvents.find((item) => item.id === evId) || store.resolveMasterEvent(evId)
      : undefined;
    if (ev) {
      const selKey = ev.id;
      if (!store.selectedEventIds.includes(selKey)) {
        store.selectedEventIds = [selKey];
      }
      store.selectedDateStr = toDateOnlyString(new Date(ev.start));
      store.openContextMenu({
        x: e.clientX,
        y: e.clientY,
        targetType: 'EVENT',
        event: ev,
        dateStr: toDateOnlyString(new Date(ev.start))
      });
      return;
    }
  }

  const dateEl = target.closest<HTMLElement>('[data-date]');
  const dateStr = dateEl?.getAttribute('data-date') || store.selectedDateStr;
  if (dateStr) {
    store.selectedDateStr = dateStr;
  }

  store.openContextMenu({
    x: e.clientX,
    y: e.clientY,
    targetType: 'DATE',
    event: null,
    dateStr: dateStr || store.selectedDateStr,
    allDay: true
  });
}

async function handleEventDrop(arg: EventDropArg) {
  const ev =
    store.visibleEvents.find((e) => e.id === arg.event.id) ||
    (arg.event.extendedProps.rawEvent as CalendarEvent);
  if (!ev || store.isCalendarReadOnly(ev.calendarId)) {
    arg.revert();
    store.notify(
      L('Skrivebeskyttet kalender (Read-Only)', 'Read-Only Calendar'),
      L('Du kan ikke flytte begivenheder i en skrivebeskyttet kalender.', 'You cannot move events in a read-only calendar.'),
      'error'
    );
    return;
  }

  const isRecurringRef = Boolean(
    ev.recurrenceMasterId || ev.id.includes('::occ::') || ev.id.includes('::exc::')
  );
  const master = isRecurringRef ? store.resolveMasterEvent(ev) || ev : ev;
  const droppedStart = arg.event.start;
  const droppedEnd = arg.event.end;

  if (isRecurringRef && master.rrule && droppedStart) {
    let nextMasterStart: string;
    let nextMasterEnd: string;
    let singleStart: string;
    let singleEnd: string;
    const oldOccStart = new Date(ev.start);
    const newOccStart = droppedStart;

    if (arg.event.allDay) {
      const oldOccYmd = ev.start.slice(0, 10);
      const newOccYmd = toDateOnlyString(droppedStart);
      const dayShift = diffDaysYmd(oldOccYmd, newOccYmd);
      const mStartYmd = master.start.slice(0, 10);
      const mEndYmd = (master.end || master.start).slice(0, 10);
      const origSpan = Math.max(1, diffDaysYmd(mStartYmd, mEndYmd) || 1);
      const newSpan = droppedEnd
        ? Math.max(1, diffDaysYmd(newOccYmd, toDateOnlyString(droppedEnd)) || origSpan)
        : origSpan;
      singleStart = newOccYmd;
      singleEnd = addDaysYmd(newOccYmd, newSpan);
      nextMasterStart = addDaysYmd(mStartYmd, dayShift);
      nextMasterEnd = addDaysYmd(nextMasterStart, newSpan);
    } else {
      const deltaMs = newOccStart.getTime() - oldOccStart.getTime();
      const origMasterStart = new Date(master.start);
      const origMasterEnd = new Date(master.end || master.start);
      const durationMs = droppedEnd
        ? Math.max(15 * 60 * 1000, droppedEnd.getTime() - newOccStart.getTime())
        : Math.max(15 * 60 * 1000, origMasterEnd.getTime() - origMasterStart.getTime());
      singleStart = newOccStart.toISOString();
      singleEnd = new Date(newOccStart.getTime() + durationMs).toISOString();
      const shiftedStart = new Date(origMasterStart.getTime() + deltaMs);
      nextMasterStart = shiftedStart.toISOString();
      nextMasterEnd = new Date(shiftedStart.getTime() + durationMs).toISOString();
    }

    const nextRrule = shiftRruleForMovedDate(master.rrule, oldOccStart, newOccStart, arg.event.allDay);
    store.requestRecurringEdit({
      mode: 'move',
      masterId: master.id,
      title: master.title,
      occurrenceDate: ev.occurrenceDate || ev.start.slice(0, 10),
      occurrenceStart: ev.start,
      allDay: Boolean(master.allDay),
      singlePayload: {
        ...master,
        start: singleStart,
        end: singleEnd,
        allDay: arg.event.allDay,
        rrule: null,
        exdates: []
      },
      seriesPayload: {
        ...master,
        start: nextMasterStart,
        end: nextMasterEnd,
        allDay: arg.event.allDay,
        rrule: nextRrule
      },
      onCancel: () => arg.revert()
    });
    return;
  }

  const newStart = droppedStart
    ? arg.event.allDay
      ? toDateOnlyString(droppedStart)
      : droppedStart.toISOString()
    : master.start;
  const newEnd = droppedEnd
    ? arg.event.allDay
      ? toDateOnlyString(droppedEnd)
      : droppedEnd.toISOString()
    : newStart;

  await store.saveEvent({
    ...master,
    start: newStart,
    end: newEnd,
    allDay: arg.event.allDay
  });
}

async function handleEventResize(arg: EventResizeDoneArg) {
  const ev =
    store.visibleEvents.find((e) => e.id === arg.event.id) ||
    (arg.event.extendedProps.rawEvent as CalendarEvent);
  if (!ev || store.isCalendarReadOnly(ev.calendarId)) {
    arg.revert();
    store.notify(
      L('Skrivebeskyttet kalender (Read-Only)', 'Read-Only Calendar'),
      L('Du kan ikke ændre varighed i en skrivebeskyttet kalender.', 'You cannot resize events in a read-only calendar.'),
      'error'
    );
    return;
  }

  const isRecurringRef = Boolean(
    ev.recurrenceMasterId || ev.id.includes('::occ::') || ev.id.includes('::exc::')
  );
  const master = isRecurringRef ? store.resolveMasterEvent(ev) || ev : ev;
  if (isRecurringRef && master.rrule && arg.event.start && arg.event.end) {
    let singleStart: string;
    let singleEnd: string;
    let nextMasterEnd: string;

    if (master.allDay) {
      const mStartYmd = master.start.slice(0, 10);
      const newOccStartYmd = toDateOnlyString(arg.event.start);
      const newOccEndYmd = toDateOnlyString(arg.event.end);
      const newSpan = Math.max(1, diffDaysYmd(newOccStartYmd, newOccEndYmd) || 1);
      singleStart = newOccStartYmd;
      singleEnd = addDaysYmd(newOccStartYmd, newSpan);
      nextMasterEnd = addDaysYmd(mStartYmd, newSpan);
    } else {
      const durationMs = Math.max(15 * 60 * 1000, arg.event.end.getTime() - arg.event.start.getTime());
      const mStartMs = new Date(master.start).getTime();
      singleStart = arg.event.start.toISOString();
      singleEnd = new Date(arg.event.start.getTime() + durationMs).toISOString();
      nextMasterEnd = new Date(mStartMs + durationMs).toISOString();
    }

    store.requestRecurringEdit({
      mode: 'resize',
      masterId: master.id,
      title: master.title,
      occurrenceDate: ev.occurrenceDate || ev.start.slice(0, 10),
      occurrenceStart: ev.start,
      allDay: Boolean(master.allDay),
      singlePayload: {
        ...master,
        start: singleStart,
        end: singleEnd,
        rrule: null,
        exdates: []
      },
      seriesPayload: {
        ...master,
        end: nextMasterEnd
      },
      onCancel: () => arg.revert()
    });
    return;
  }

  const newStart = arg.event.start
    ? arg.event.allDay
      ? toDateOnlyString(arg.event.start)
      : arg.event.start.toISOString()
    : master.start;
  const newEnd = arg.event.end
    ? arg.event.allDay
      ? toDateOnlyString(arg.event.end)
      : arg.event.end.toISOString()
    : master.end;

  await store.saveEvent({
    ...master,
    start: newStart,
    end: newEnd
  });
}

const mobileDaySheetEvents = computed(() => {
  const targetYmd = mobileDaySheetDate.value;
  if (!targetYmd) return [];
  const nextYmd = addDaysYmd(targetYmd, 1);
  const dayStartMs = new Date(`${targetYmd}T00:00:00`).getTime();
  const dayEndMs = new Date(`${nextYmd}T00:00:00`).getTime();

  return store.visibleEvents
    .filter((ev) => {
      if (ev.allDay) {
        const s = ev.start.slice(0, 10);
        const rawE = (ev.end || ev.start).slice(0, 10);
        const e = rawE > s ? rawE : addDaysYmd(s, 1);
        return s < nextYmd && e > targetYmd;
      }
      const sMs = new Date(ev.start).getTime();
      const eMs = new Date(ev.end || ev.start).getTime();
      return !Number.isNaN(sMs) && sMs < dayEndMs && eMs > dayStartMs;
    })
    .sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return new Date(a.start).getTime() - new Date(b.start).getTime();
    });
});

function formatSheetDateHeader(ymd: string): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3) return ymd;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString(dateLocale.value, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

function formatSheetEventTime(ev: CalendarEvent): string {
  if (ev.allDay) return L('Heldag', 'All-day');
  const s = new Date(ev.start);
  const e = new Date(ev.end || ev.start);
  const opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hour12: false };
  return `${s.toLocaleTimeString(dateLocale.value, opts)} – ${e.toLocaleTimeString(dateLocale.value, opts)}`;
}

function getEventColor(ev: CalendarEvent): string {
  return store.getCalendarById(ev.calendarId)?.color || '#06b6d4';
}

function openCreateFromSheet() {
  const targetDay = mobileDaySheetDate.value;
  mobileDaySheetDate.value = null;
  if (targetDay) {
    store.openCreateEventModal(targetDay, false);
  }
}

function openEditFromSheet(ev: CalendarEvent) {
  mobileDaySheetDate.value = null;
  store.openEditEventModal(ev);
}

function handleTouchStart(e: TouchEvent) {
  if (!isMobile.value || e.touches.length !== 1) return;
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
}

function handleTouchEnd(e: TouchEvent) {
  if (!isMobile.value || store.currentView === 'multiMonthYear' || e.changedTouches.length !== 1) {
    return;
  }
  const dx = e.changedTouches[0].clientX - touchStartX;
  const dy = e.changedTouches[0].clientY - touchStartY;
  if (Math.abs(dx) > 65 && Math.abs(dy) < 45) {
    if (dx < 0) goNext();
    else goPrev();
  }
}

const calendarOptions = computed<CalendarOptions>(() => ({
  plugins: [dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin],
  initialView,
  locale: fullCalendarLocale.value,
  firstDay: 1,
  weekNumbers: true,
  weekText: isMobile.value ? '' : L('Uge ', 'W'),
  headerToolbar: false,
  height: '100%',
  expandRows: isMobile.value,
  fixedWeekCount: false,
  dayMaxEvents: isMobile.value ? 8 : 7,
  dayHeaderFormat: isMobile.value ? { weekday: 'narrow' } : undefined,
  dayCellContent: (arg) => ({
    html: isMobile.value ? String(arg.date.getDate()) : arg.dayNumberText
  }),
  noEventsText: L('Ingen begivenheder i denne periode', 'No events in this period'),
  eventDisplay: 'block',
  eventContent: renderEventContent,
  moreLinkText: (num: number) => L(`+ ${num} flere`, `+ ${num} more`),
  navLinks: false,
  editable: !store.isPublicShareMode && !isMobile.value,
  selectable: false,
  nowIndicator: true,
  slotMinTime: '06:00:00',
  slotMaxTime: '23:00:00',
  allDayText: L('Heldag', 'All-day'),
  eventTimeFormat: {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  },
  slotLabelFormat: {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  },
  events: fcEvents.value,
  dateClick: handleDateClick,
  eventClick: handleEventClick,
  eventDrop: handleEventDrop,
  eventResize: handleEventResize,
  datesSet: (info) => {
    store.activeViewAnchorYear = info.view.currentStart.getFullYear();
    emit('title-change', info.view.title);
    void nextTick(updateSelectedDayHighlight);
  }
}));

function goPrev() {
  if (store.currentView === 'multiMonthYear') {
    yearViewYear.value -= 1;
    emit('title-change', String(yearViewYear.value));
    return;
  }
  const api = calendarRef.value?.getApi();
  if (api) {
    api.prev();
    emit('title-change', api.view.title);
    void nextTick(updateSelectedDayHighlight);
  }
}

function goNext() {
  if (store.currentView === 'multiMonthYear') {
    yearViewYear.value += 1;
    emit('title-change', String(yearViewYear.value));
    return;
  }
  const api = calendarRef.value?.getApi();
  if (api) {
    api.next();
    emit('title-change', api.view.title);
    void nextTick(updateSelectedDayHighlight);
  }
}

function goToday() {
  const now = new Date();
  store.selectedDateStr = toDateOnlyString(now);
  if (store.currentView === 'multiMonthYear') {
    yearViewYear.value = now.getFullYear();
    emit('title-change', String(yearViewYear.value));
    return;
  }
  const api = calendarRef.value?.getApi();
  if (api) {
    api.today();
    emit('title-change', api.view.title);
    void nextTick(updateSelectedDayHighlight);
  }
}

function changeView(viewName: CalendarViewType) {
  const prevView = store.currentView;
  store.currentView = viewName;

  if (viewName === 'multiMonthYear') {
    const api = calendarRef.value?.getApi();
    const currentDate = api?.getDate() || new Date(store.selectedDateStr || Date.now());
    yearViewYear.value = Number.isNaN(currentDate.getTime()) ? new Date().getFullYear() : currentDate.getFullYear();
    emit('title-change', String(yearViewYear.value));
    return;
  }

  const api = calendarRef.value?.getApi();
  if (api) {
    void nextTick(() => {
      api.changeView(viewName);
      if (prevView === 'multiMonthYear') {
        api.updateSize();
      }
      emit('title-change', api.view.title);
      void nextTick(updateSelectedDayHighlight);
    });
  }
}

function jumpToDate(dateIso: string) {
  if (store.currentView === 'multiMonthYear') {
    const d = new Date(dateIso);
    if (!Number.isNaN(d.getTime())) {
      yearViewYear.value = d.getFullYear();
      emit('title-change', String(yearViewYear.value));
    }
    return;
  }
  const api = calendarRef.value?.getApi();
  if (api) {
    api.gotoDate(dateIso);
    emit('title-change', api.view.title);
    void nextTick(updateSelectedDayHighlight);
  }
}

function handleYearOpenMonth(dateStr: string) {
  store.selectedDateStr = dateStr;
  store.currentView = 'dayGridMonth';
  const api = calendarRef.value?.getApi();
  if (api) {
    void nextTick(() => {
      api.changeView('dayGridMonth', dateStr);
      api.updateSize();
      emit('title-change', api.view.title);
      void nextTick(updateSelectedDayHighlight);
    });
  }
}

function handleYearOpenDay(dateStr: string) {
  store.selectedDateStr = dateStr;
  store.currentView = 'timeGridDay';
  const api = calendarRef.value?.getApi();
  if (api) {
    void nextTick(() => {
      api.changeView('timeGridDay', dateStr);
      api.updateSize();
      emit('title-change', api.view.title);
      void nextTick(updateSelectedDayHighlight);
    });
  }
}

function updateSize() {
  const api = calendarRef.value?.getApi();
  if (api) {
    api.updateSize();
  }
}

onMounted(() => {
  const api = calendarRef.value?.getApi();
  if (api) {
    emit('title-change', api.view.title);
  }
  void nextTick(updateSelectedDayHighlight);
});

watch(locale, () => {
  void nextTick(() => {
    const api = calendarRef.value?.getApi();
    if (store.currentView === 'multiMonthYear') {
      emit('title-change', String(yearViewYear.value));
    } else if (api) {
      emit('title-change', api.view.title);
    }
    void nextTick(updateSelectedDayHighlight);
  });
});

defineExpose({
  goPrev,
  goNext,
  goToday,
  changeView,
  jumpToDate,
  updateSize
});
</script>

<template>
  <div
    ref="gridContainerRef"
    class="flex-1 h-full overflow-hidden relative transition-all duration-300"
    :class="isMobile || currentTheme.wallpaper ? 'bg-transparent p-0' : 'bg-slate-950 p-3'"
    @click="store.closeContextMenu()"
    @contextmenu="handleGridContextMenu"
    @touchstart.passive="handleTouchStart"
    @touchend.passive="handleTouchEnd"
  >
    <!-- Valgt mål-dato & markering i toppen af gitteret (kun desktop) -->
    <div v-if="!store.isPublicShareMode && !isMobile" class="flex mb-2 items-center justify-between text-xs px-1 text-slate-400">
      <div class="flex items-center gap-3 flex-wrap">
        <span>
          {{ L('Aktiv mål-dato', 'Active target date') }} (<kbd class="px-1 py-0.5 bg-slate-800 text-slate-200 rounded text-[10px]">Ctrl+V</kbd>):
          <strong class="text-blue-400 font-semibold ml-1">{{ store.selectedDateStr.slice(0, 10) }}</strong>
        </span>
        <span
          v-if="store.selectedEventIds.length > 0"
          class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/20 border border-blue-500/40 text-blue-300 font-medium text-[11px]"
        >
          <Check class="w-3 h-3" />
          {{ L(`${store.selectedEventIds.length} begivenhed(er) valgt — tryk Ctrl+C for at kopiere`, `${store.selectedEventIds.length} event(s) selected — press Ctrl+C to copy`) }}
        </span>
        <span
          v-if="store.clipboard.events.length > 0"
          class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-semibold text-[11px]"
        >
          <Copy v-if="store.clipboard.mode === 'COPY'" class="w-3 h-3" />
          <Scissors v-else class="w-3 h-3" />
          {{ L(`${store.clipboard.events.length} i udklipsholder`, `${store.clipboard.events.length} in clipboard`) }} ({{ store.clipboard.events[0]?.title }})
        </span>
      </div>

      <!-- Hurtig farve-forklaring over synlige kalendere -->
      <div class="hidden md:flex items-center gap-3 text-[11px] overflow-x-auto">
        <span
          v-for="cal in store.visibleCalendars"
          :key="cal.id"
          class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-200 font-medium shrink-0"
        >
          <span
            class="w-2.5 h-2.5 rounded-sm shrink-0"
            :style="{ backgroundColor: cal.color }"
          ></span>
          <span class="truncate max-w-[120px]">{{ cal.name }}</span>
        </span>
      </div>
    </div>

    <div
      :class="[
        store.isPublicShareMode || isMobile ? 'h-full' : 'h-[calc(100%-28px)]',
        isMobile
          ? 'overflow-hidden'
          : currentTheme.wallpaper
            ? 'rounded-2xl overflow-hidden border backdrop-blur-lg shadow-xl'
            : 'rounded-2xl overflow-hidden border border-slate-800 bg-slate-900/50 shadow-inner'
      ]"
      :style="
        currentTheme.wallpaper
          ? { backgroundColor: currentTheme.gridBg, borderColor: currentTheme.border }
          : undefined
      "
    >
      <YearView
        v-if="store.currentView === 'multiMonthYear'"
        :year="yearViewYear"
        @open-month="handleYearOpenMonth"
        @open-day="handleYearOpenDay"
      />
      <FullCalendar
        v-show="store.currentView !== 'multiMonthYear'"
        ref="calendarRef"
        :options="calendarOptions"
      />
    </div>

    <!-- Mobil Dags-oversigt (Bottom Sheet når man trykker på en dag) -->
    <div
      v-if="isMobile && mobileDaySheetDate"
      class="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end justify-center"
      @click="mobileDaySheetDate = null"
    >
      <div
        class="w-full max-h-[75vh] bg-slate-900 border-t border-slate-700 rounded-t-2xl shadow-2xl flex flex-col overflow-hidden pb-safe"
        @click.stop
      >
        <div class="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <h3 class="text-sm font-bold text-slate-100 capitalize truncate">
              {{ formatSheetDateHeader(mobileDaySheetDate) }}
            </h3>
            <p class="text-[11px] text-slate-400">
              {{
                mobileDaySheetEvents.length === 0
                  ? L('Ingen begivenheder', 'No events')
                  : L(`${mobileDaySheetEvents.length} begivenhed(er)`, `${mobileDaySheetEvents.length} event(s)`)
              }}
            </p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button
              v-if="!store.isPublicShareMode"
              type="button"
              class="px-3 py-1.5 rounded-xl dav-theme-btn text-xs font-semibold flex items-center gap-1 shadow-sm"
              @click="openCreateFromSheet"
            >
              <Plus class="w-3.5 h-3.5" />
              <span>{{ L('Ny', 'New') }}</span>
            </button>
            <button
              type="button"
              class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
              @click="mobileDaySheetDate = null"
            >
              <X class="w-4 h-4" />
            </button>
          </div>
        </div>

        <div class="p-3 overflow-y-auto space-y-2">
          <div
            v-if="mobileDaySheetEvents.length === 0"
            class="py-8 text-center text-xs text-slate-400"
          >
            {{ L('Ingen begivenheder denne dag.', 'No events on this day.') }}
          </div>
          <button
            v-for="ev in mobileDaySheetEvents"
            :key="ev.id"
            type="button"
            class="w-full text-left p-3 rounded-xl bg-slate-950/90 hover:bg-slate-800/80 border border-slate-800 flex items-start gap-3 transition"
            @click="openEditFromSheet(ev)"
          >
            <span
              class="w-1.5 self-stretch rounded-full shrink-0"
              :style="{ backgroundColor: getEventColor(ev) }"
            ></span>
            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-semibold text-slate-100 truncate">
                  {{ ev.title }}
                </span>
                <div class="flex items-center gap-1 shrink-0 text-slate-400">
                  <Repeat v-if="ev.rrule" class="w-3.5 h-3.5 text-cyan-400" />
                  <Lock v-if="store.isCalendarReadOnly(ev.calendarId)" class="w-3.5 h-3.5" />
                </div>
              </div>
              <div class="text-xs text-slate-300 mt-0.5">
                {{ formatSheetEventTime(ev) }}
              </div>
              <div v-if="ev.location" class="flex items-center gap-1 text-[11px] text-slate-400 mt-1 truncate">
                <MapPin class="w-3 h-3 shrink-0" />
                <span class="truncate">{{ ev.location }}</span>
              </div>
            </div>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
