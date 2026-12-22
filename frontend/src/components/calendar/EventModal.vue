<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import {
  X,
  MapPin,
  Video,
  Users,
  Bell,
  Lock,
  Trash2,
  ExternalLink,
  CheckCircle2,
  HelpCircle,
  XCircle,
  UserPlus,
  Repeat,
  Mail,
  AlertTriangle,
  Globe
} from 'lucide-vue-next';
import { useCalendarStore } from '../../stores/calendarStore';
import { useContactsStore } from '../../stores/contactsStore';
import { useI18n } from '../../i18n';
import {
  COMMON_TIMEZONES,
  getLocalTimeZone,
  getDateTimePartsInTimeZone,
  zonedDateTimeToUtcIso,
  formatIsoInTimeZone,
  formatTimeZoneLabel
} from '../../utils/timezone';
import {
  getPresetRruleOptions,
  detectPresetKey,
  parseRrule,
  serializeRrule,
  formatRruleSummary,
  WEEKDAY_CODES_MON_FIRST,
  jsDayToWeekdayCode,
  getNthWeekdayInMonth,
  parseYmdParts,
  addDaysYmd,
  diffDaysYmd,
  shiftRruleForMovedDate,
  type RruleFreq,
  type RrulePresetKey,
  type WeekdayCode
} from '../../utils/rrule';
import type { Attendee, RsvpStatus } from '../../types/calendar';

const store = useCalendarStore();
const contactsStore = useContactsStore();
const { isEn, L } = useI18n();

const title = ref('');
const calendarId = ref('');
const allDay = ref(false);
const startDate = ref('');
const startTime = ref('09:00');
const endDate = ref('');
const endTime = ref('10:00');
const localTimeZone = getLocalTimeZone();
const timezone = ref(localTimeZone);
const location = ref('');
const videoUrl = ref('');
const description = ref('');
const reminderMinutes = ref<number | null>(null);
const attendees = ref<Attendee[]>([]);
const newAttendeeEmail = ref('');
const showAttendeeSuggestions = ref(false);
const sendInviteEmail = ref(true);

// --- Gentagelse (RFC 5545 RRULE) ---
const repeatMode = ref<RrulePresetKey>('none');
const customFreq = ref<RruleFreq>('WEEKLY');
const customInterval = ref<number>(1);
const customWeekdays = ref<WeekdayCode[]>(['MO']);
const customMonthlyMode = ref<'day' | 'nth'>('nth');
const customEndMode = ref<'never' | 'until' | 'count'>('never');
const customUntilDate = ref<string>('');
const customCount = ref<number>(10);
const existingExdates = ref<string[] | undefined>(undefined);

const isExisting = computed(() => Boolean(store.editingEvent?.id));

const isReadOnly = computed(() => {
  if (!calendarId.value) return false;
  return store.isCalendarReadOnly(calendarId.value);
});

const attendeeSuggestions = computed(() => {
  if (!showAttendeeSuggestions.value || isReadOnly.value) return [];
  const q = newAttendeeEmail.value.trim();
  if (!q) return [];
  return contactsStore.searchContactsForAutocomplete(q, 6);
});

const currentUserRsvp = computed<RsvpStatus | null>(() => {
  const email = (store.session?.username || '').toLowerCase().trim();
  const found = attendees.value.find((a) => a.email.toLowerCase().trim() === email);
  return found ? found.partstat : null;
});

const externalAttendeesCount = computed<number>(() => {
  const currentUser = (store.session?.username || '').toLowerCase().trim();
  const currentLocal = currentUser.split('@')[0];
  return attendees.value.filter((a) => {
    const mail = (a.email || '').toLowerCase().trim();
    if (!mail) return false;
    if (currentUser && (mail === currentUser || mail.split('@')[0] === currentLocal)) {
      return false;
    }
    return true;
  }).length;
});

watch(
  () => store.editingEvent,
  (ev) => {
    if (!ev) return;
    title.value = ev.title || '';
    calendarId.value = ev.calendarId || store.defaultWritableCalendar?.id || '';
    allDay.value = Boolean(ev.allDay);

    const occInfo = store.editingOccurrenceInfo;
    const displayStartRaw = occInfo?.start || ev.start;
    const displayEndRaw = occInfo?.end || ev.end || displayStartRaw;

    if (ev.allDay) {
      startDate.value = displayStartRaw.slice(0, 10);
      endDate.value = displayEndRaw.slice(0, 10);
      startTime.value = '09:00';
      endTime.value = '10:00';
      timezone.value = ev.timezone || localTimeZone;
    } else {
      const targetTz = ev.timezone || localTimeZone;
      timezone.value = targetTz;
      const sp = getDateTimePartsInTimeZone(displayStartRaw, targetTz);
      const ep = getDateTimePartsInTimeZone(displayEndRaw, targetTz);
      startDate.value = sp.date;
      startTime.value = sp.time;
      endDate.value = ep.date;
      endTime.value = ep.time;
    }

    location.value = ev.location || '';
    videoUrl.value = ev.videoUrl || '';
    description.value = ev.description || '';
    reminderMinutes.value = ev.reminderMinutes !== undefined ? ev.reminderMinutes : null;
    attendees.value = ev.attendees ? [...ev.attendees] : [];
    newAttendeeEmail.value = '';
    showAttendeeSuggestions.value = false;
    sendInviteEmail.value = true;

    const effStartYmd = startDate.value || toLocalDateInput(new Date());
    const startParts = parseYmdParts(effStartYmd) || [2026, 1, 1];
    const startWeekday = jsDayToWeekdayCode(
      new Date(startParts[0], startParts[1] - 1, startParts[2]).getDay()
    );
    repeatMode.value = detectPresetKey(ev.rrule, effStartYmd);
    const parsedRule = parseRrule(ev.rrule);
    if (parsedRule) {
      customFreq.value = parsedRule.freq;
      customInterval.value = parsedRule.interval || 1;
      customWeekdays.value =
        parsedRule.byday.length > 0
          ? Array.from(new Set(parsedRule.byday.map((t) => t.code)))
          : [startWeekday];
      customMonthlyMode.value =
        parsedRule.freq === 'MONTHLY' && parsedRule.bymonthday.length > 0 && parsedRule.byday.length === 0
          ? 'day'
          : 'nth';
      if (parsedRule.until) {
        customEndMode.value = 'until';
        customUntilDate.value = parsedRule.until;
        customCount.value = 10;
      } else if (parsedRule.count) {
        customEndMode.value = 'count';
        customCount.value = parsedRule.count;
        customUntilDate.value = '';
      } else {
        customEndMode.value = 'never';
        customUntilDate.value = '';
        customCount.value = 10;
      }
    } else {
      customFreq.value = 'WEEKLY';
      customInterval.value = 1;
      customWeekdays.value = [startWeekday];
      customMonthlyMode.value = 'nth';
      customEndMode.value = 'never';
      customUntilDate.value = '';
      customCount.value = 10;
    }
    existingExdates.value = ev.exdates ? [...ev.exdates] : undefined;
  },
  { immediate: true }
);

function toLocalDateInput(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function toLocalTimeInput(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${min}`;
}

function selectSuggestedAttendee(item: { name: string; email: string }) {
  const email = item.email.trim();
  if (!attendees.value.some((a) => a.email.toLowerCase() === email.toLowerCase())) {
    attendees.value.push({
      email,
      name: item.name || email.split('@')[0],
      partstat: 'NEEDS-ACTION'
    });
  }
  newAttendeeEmail.value = '';
  showAttendeeSuggestions.value = false;
}

function handleAttendeeBlur() {
  window.setTimeout(() => {
    showAttendeeSuggestions.value = false;
  }, 160);
}

function addAttendee() {
  const email = newAttendeeEmail.value.trim();
  if (!email) return;
  if (!email.includes('@') && attendeeSuggestions.value.length > 0) {
    selectSuggestedAttendee(attendeeSuggestions.value[0]);
    return;
  }
  if (!email.includes('@')) return;
  if (!attendees.value.some((a) => a.email.toLowerCase() === email.toLowerCase())) {
    attendees.value.push({
      email,
      name: email.split('@')[0],
      partstat: 'NEEDS-ACTION'
    });
  }
  newAttendeeEmail.value = '';
  showAttendeeSuggestions.value = false;
}

function removeAttendee(email: string) {
  attendees.value = attendees.value.filter((a) => a.email !== email);
}

const presetOptions = computed(() => getPresetRruleOptions(startDate.value, isEn.value));

const weekdayShortLabels = computed<Array<{ code: WeekdayCode; label: string }>>(() =>
  isEn.value
    ? [
        { code: 'MO', label: 'M' },
        { code: 'TU', label: 'T' },
        { code: 'WE', label: 'W' },
        { code: 'TH', label: 'T' },
        { code: 'FR', label: 'F' },
        { code: 'SA', label: 'S' },
        { code: 'SU', label: 'S' }
      ]
    : [
        { code: 'MO', label: 'M' },
        { code: 'TU', label: 'T' },
        { code: 'WE', label: 'O' },
        { code: 'TH', label: 'T' },
        { code: 'FR', label: 'F' },
        { code: 'SA', label: 'L' },
        { code: 'SU', label: 'S' }
      ]
);

const monthlyStartPreview = computed(() => {
  const parts = parseYmdParts(startDate.value) || [2026, 1, 1];
  const info = getNthWeekdayInMonth(parts[0], parts[1], parts[2]);
  const effNth = info.nth >= 5 ? -1 : info.nth;
  const presets = getPresetRruleOptions(startDate.value, isEn.value);
  return {
    dayNum: parts[2],
    nthCode: `${effNth}${info.code}`,
    nthLabel: presets.find((p) => p.key === 'monthly_nth')?.label || '',
    dayLabel: presets.find((p) => p.key === 'monthly_day')?.label || ''
  };
});

function handleRepeatModeChange() {
  if (repeatMode.value === 'none') {
    customEndMode.value = 'never';
    customUntilDate.value = '';
    return;
  }
  if (repeatMode.value === 'custom' && customWeekdays.value.length === 0) {
    const parts = parseYmdParts(startDate.value) || [2026, 1, 1];
    customWeekdays.value = [
      jsDayToWeekdayCode(new Date(parts[0], parts[1] - 1, parts[2]).getDay())
    ];
  }
}

watch(customEndMode, (mode) => {
  if (mode === 'until' && !customUntilDate.value && startDate.value) {
    customUntilDate.value = startDate.value;
  }
});

watch(startDate, (nextStart) => {
  if (
    customEndMode.value === 'until' &&
    nextStart &&
    customUntilDate.value &&
    customUntilDate.value < nextStart
  ) {
    customUntilDate.value = nextStart;
  }
});

function toggleCustomWeekday(code: WeekdayCode) {
  if (customWeekdays.value.includes(code)) {
    if (customWeekdays.value.length <= 1) return;
    customWeekdays.value = customWeekdays.value.filter((c) => c !== code);
  } else {
    customWeekdays.value = WEEKDAY_CODES_MON_FIRST.filter(
      (c) => c === code || customWeekdays.value.includes(c)
    );
  }
}

const computedRrule = computed<string | null>(() => {
  if (repeatMode.value === 'none') return null;

  const endCount =
    customEndMode.value === 'count'
      ? Math.max(1, Math.min(999, Math.round(Number(customCount.value) || 1)))
      : undefined;
  const endUntil =
    customEndMode.value === 'until' && customUntilDate.value ? customUntilDate.value : undefined;

  if (repeatMode.value !== 'custom') {
    const match = presetOptions.value.find((opt) => opt.key === repeatMode.value);
    const parsedPreset = parseRrule(match?.rrule);
    if (!parsedPreset) return match?.rrule || null;
    if (!endUntil && !endCount) return match?.rrule || null;
    return serializeRrule(
      {
        ...parsedPreset,
        until: endUntil,
        count: endUntil ? undefined : endCount
      },
      allDay.value
    );
  }

  const parts = parseYmdParts(startDate.value) || [2026, 1, 1];
  const interval = Math.max(1, Math.min(999, Math.round(Number(customInterval.value) || 1)));
  const byday =
    customFreq.value === 'WEEKLY'
      ? (customWeekdays.value.length > 0
          ? customWeekdays.value
          : [jsDayToWeekdayCode(new Date(parts[0], parts[1] - 1, parts[2]).getDay())]
        ).map((code) => ({ code }))
      : customFreq.value === 'MONTHLY' && customMonthlyMode.value === 'nth'
        ? (() => {
            const info = getNthWeekdayInMonth(parts[0], parts[1], parts[2]);
            const effNth = info.nth >= 5 ? -1 : info.nth;
            return [{ nth: effNth, code: info.code }];
          })()
        : [];

  const bymonthday =
    customFreq.value === 'MONTHLY' && customMonthlyMode.value === 'day' ? [parts[2]] : [];

  return serializeRrule(
    {
      freq: customFreq.value,
      interval,
      byday,
      bymonthday,
      bymonth: [],
      count: endUntil ? undefined : endCount,
      until: endUntil,
      wkst: 'MO'
    },
    allDay.value
  );
});

const rruleSummary = computed(() =>
  formatRruleSummary(computedRrule.value, startDate.value, isEn.value)
);

async function handleSave() {
  if (isReadOnly.value) return;

  let startIso: string;
  let endIso: string;

  if (allDay.value) {
    startIso = startDate.value;
    endIso = endDate.value || startDate.value;
  } else {
    startIso = zonedDateTimeToUtcIso(startDate.value, startTime.value, timezone.value);
    endIso = zonedDateTimeToUtcIso(
      endDate.value || startDate.value,
      endTime.value,
      timezone.value
    );
    const s = new Date(startIso);
    const e = new Date(endIso);
    if (e <= s) {
      endIso = new Date(s.getTime() + 30 * 60 * 1000).toISOString();
    }
  }

  const effectiveOrganizer =
    store.editingEvent?.organizer ||
    (externalAttendeesCount.value > 0 ? store.session?.username : undefined);
  const wantInvite = sendInviteEmail.value && externalAttendeesCount.value > 0;

  if (isExisting.value && store.editingEvent?.rrule && store.editingOccurrenceInfo) {
    const master = store.editingEvent;
    const occInfo = store.editingOccurrenceInfo;
    const trimmedTitle = title.value || L('(Ingen titel)', '(Untitled)');

    const singlePayload = {
      calendarId: calendarId.value,
      title: trimmedTitle,
      start: startIso,
      end: endIso,
      allDay: allDay.value,
      timezone: allDay.value ? undefined : timezone.value,
      location: location.value,
      videoUrl: videoUrl.value,
      description: description.value,
      reminderMinutes: reminderMinutes.value,
      attendees: [...attendees.value],
      organizer: effectiveOrganizer,
      rrule: null,
      exdates: []
    };

    let seriesStart = master.start;
    let seriesEnd = master.end || master.start;
    let nextSeriesRrule = computedRrule.value;

    if (allDay.value && master.allDay) {
      const occYmd = occInfo.dateYmd;
      const newYmd = startIso.slice(0, 10);
      const dayShift = diffDaysYmd(occYmd, newYmd);
      const span = Math.max(1, diffDaysYmd(newYmd, endIso.slice(0, 10) || newYmd) || 1);
      seriesStart = dayShift !== 0 ? addDaysYmd(master.start.slice(0, 10), dayShift) : master.start.slice(0, 10);
      seriesEnd = addDaysYmd(seriesStart, span);
      if (dayShift !== 0 && nextSeriesRrule) {
        nextSeriesRrule = shiftRruleForMovedDate(
          nextSeriesRrule,
          new Date(`${occYmd}T12:00:00`),
          new Date(`${newYmd}T12:00:00`),
          true
        );
      }
    } else if (!allDay.value && !master.allDay) {
      const oldOccStart = new Date(occInfo.start);
      const newOccStart = new Date(startIso);
      const newOccEnd = new Date(endIso);
      const deltaMs = newOccStart.getTime() - oldOccStart.getTime();
      const durationMs = Math.max(15 * 60 * 1000, newOccEnd.getTime() - newOccStart.getTime());
      const shiftedMasterStart = new Date(new Date(master.start).getTime() + deltaMs);
      seriesStart = shiftedMasterStart.toISOString();
      seriesEnd = new Date(shiftedMasterStart.getTime() + durationMs).toISOString();
      if (deltaMs !== 0 && nextSeriesRrule) {
        nextSeriesRrule = shiftRruleForMovedDate(nextSeriesRrule, oldOccStart, newOccStart, false);
      }
    } else {
      seriesStart = startIso;
      seriesEnd = endIso;
    }

    const seriesPayload = {
      id: master.id,
      uid: master.uid,
      calendarId: calendarId.value,
      title: trimmedTitle,
      start: seriesStart,
      end: seriesEnd,
      allDay: allDay.value,
      timezone: allDay.value ? undefined : timezone.value,
      location: location.value,
      videoUrl: videoUrl.value,
      description: description.value,
      reminderMinutes: reminderMinutes.value,
      attendees: [...attendees.value],
      organizer: effectiveOrganizer,
      rrule: nextSeriesRrule,
      exdates: nextSeriesRrule ? existingExdates.value : []
    };

    store.isEventModalOpen = false;
    store.requestRecurringEdit({
      mode: 'edit',
      masterId: master.id,
      title: trimmedTitle,
      occurrenceDate: occInfo.dateYmd,
      occurrenceStart: occInfo.start,
      allDay: Boolean(master.allDay),
      singlePayload,
      seriesPayload,
      sendInvite: wantInvite
    });
    return;
  }

  const saved = await store.saveEvent({
    id: store.editingEvent?.id || undefined,
    uid: store.editingEvent?.uid || undefined,
    calendarId: calendarId.value,
    title: title.value || L('(Ingen titel)', '(Untitled)'),
    start: startIso,
    end: endIso,
    allDay: allDay.value,
    timezone: allDay.value ? undefined : timezone.value,
    location: location.value,
    videoUrl: videoUrl.value,
    description: description.value,
    reminderMinutes: reminderMinutes.value,
    attendees: attendees.value,
    organizer: effectiveOrganizer,
    rrule: computedRrule.value,
    exdates: computedRrule.value ? existingExdates.value : []
  });

  store.isEventModalOpen = false;

  if (saved && wantInvite) {
    void store.sendCalendarInvite(saved, {
      method: 'REQUEST',
      isUpdate: isExisting.value
    });
  }
}

async function handleDelete() {
  if (!store.editingEvent?.id || isReadOnly.value) return;
  const ev = store.editingEvent;
  const occInfo = store.editingOccurrenceInfo;
  store.isEventModalOpen = false;
  await store.requestDeleteEvent(ev, occInfo);
}

async function handleRsvp(status: RsvpStatus) {
  if (!store.editingEvent?.id) return;
  await store.respondToInvite(store.editingEvent.id, status);
  if (store.editingEvent?.attendees) {
    attendees.value = [...store.editingEvent.attendees];
  }
}

const mapsSearchUrl = computed(() => {
  if (!location.value.trim()) return '';
  if (/^https?:\/\//i.test(location.value.trim())) return location.value.trim();
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(location.value.trim())}`;
});

const safeVideoUrl = computed(() => {
  const raw = videoUrl.value.trim();
  if (!raw) return '';
  return /^https?:\/\//i.test(raw) ? raw : '';
});

const availableTimezoneOptions = computed(() => {
  const list = [...COMMON_TIMEZONES];
  if (localTimeZone && !list.some((t) => t.zone === localTimeZone)) {
    list.unshift({ zone: localTimeZone, label: `${localTimeZone} (${L('Lokal', 'Local')})` });
  }
  if (timezone.value && !list.some((t) => t.zone === timezone.value)) {
    list.unshift({ zone: timezone.value, label: timezone.value });
  }
  return list;
});

const localEquivalentPreview = computed(() => {
  if (allDay.value || timezone.value === localTimeZone || !startDate.value || !startTime.value) {
    return '';
  }
  const iso = zonedDateTimeToUtcIso(startDate.value, startTime.value, timezone.value);
  return formatIsoInTimeZone(iso, localTimeZone, isEn.value ? 'en-US' : 'da-DK');
});

const selectedCalendarName = computed(() => {
  return store.calendars.find((c) => c.id === calendarId.value)?.name || '';
});

const modalConflicts = computed(() => {
  if (
    isReadOnly.value ||
    allDay.value ||
    !calendarId.value ||
    !startDate.value ||
    !startTime.value ||
    !endDate.value ||
    !endTime.value
  ) {
    return [];
  }
  const startIso = zonedDateTimeToUtcIso(startDate.value, startTime.value, timezone.value);
  const endIso = zonedDateTimeToUtcIso(endDate.value, endTime.value, timezone.value);
  const startDt = new Date(startIso);
  const endDt = new Date(endIso);
  if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt.getTime() <= startDt.getTime()) {
    return [];
  }
  return store.findConflictingEvents(startIso, endIso, {
    excludeEventId: store.editingEvent?.id || undefined,
    calendarId: calendarId.value
  });
});

function formatConflictTimeRange(startRaw: string, endRaw: string): string {
  const s = new Date(startRaw);
  const e = new Date(endRaw || startRaw);
  if (Number.isNaN(s.getTime())) return '';
  const opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  const locale = isEn.value ? 'en-US' : 'da-DK';
  return `${s.toLocaleTimeString(locale, opts)}–${e.toLocaleTimeString(locale, opts)}`;
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="store.isEventModalOpen && store.editingEvent"
      class="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
    >
      <div class="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-none sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col h-[100dvh] sm:h-auto sm:max-h-[90vh]">
        <!-- Header -->
        <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2">
            <h3 class="text-base font-bold text-slate-100">
              {{ isExisting ? (isReadOnly ? L('Begivenhedsdetaljer (Read-Only)', 'Event Details (Read-Only)') : L('Redigér begivenhed', 'Edit event')) : L('Opret ny begivenhed', 'Create new event') }}
            </h3>
            <span
              v-if="isReadOnly"
              class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-xs font-semibold"
            >
              <Lock class="w-3 h-3" /> {{ L('Skrivebeskyttet', 'Read-only') }}
            </span>
          </div>
          <button
            type="button"
            class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200"
            @click="store.isEventModalOpen = false"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <form class="p-5 space-y-4 overflow-y-auto text-xs" @submit.prevent="handleSave">
          <!-- Titel -->
          <div>
            <label class="block text-slate-400 font-medium mb-1">{{ L('Titel', 'Title') }}</label>
            <input
              v-model="title"
              type="text"
              :disabled="isReadOnly"
              required
              :placeholder="L('F.eks. Dagvagt, Deep Work eller Arkitekturmøde...', 'e.g. Shift, Deep Work, or Architecture sync...')"
              class="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
            />
          </div>

          <!-- Kalender & Heldag -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div class="sm:col-span-2">
              <label class="block text-slate-400 font-medium mb-1">{{ L('Kalender', 'Calendar') }}</label>
              <select
                v-model="calendarId"
                :disabled="isReadOnly"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
              >
                <option
                  v-for="cal in store.sortedCalendars"
                  :key="cal.id"
                  :value="cal.id"
                  :disabled="cal.readOnly && cal.id !== calendarId"
                >
                  {{
                    cal.isShared && cal.owner
                      ? L(`${cal.name} (Delt af ${cal.owner})`, `${cal.name} (Shared by ${cal.owner})`)
                      : cal.name
                  }}{{ cal.readOnly ? L(' (Kun læsning)', ' (Read-only)') : cal.isShared ? L(' (Skrivbar)', ' (Writable)') : '' }}
                </option>
                <option
                  v-if="calendarId && !store.calendars.some((c) => c.id === calendarId)"
                  :value="calendarId"
                >
                  {{ store.getCalendarById(calendarId)?.name || L('Fødselsdage (Kontakter)', 'Birthdays (Contacts)') }} (Read-Only)
                </option>
              </select>
            </div>
            <label class="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
              <input
                v-model="allDay"
                type="checkbox"
                :disabled="isReadOnly"
                class="rounded border-slate-600 bg-slate-900 text-blue-600"
              />
              <span class="text-slate-200 font-medium">{{ L('Heldagsbegivenhed', 'All-day event') }}</span>
            </label>
          </div>

          <!-- Dato & Klokkeslæt -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-slate-400 font-medium mb-1">Start</label>
              <div class="flex gap-2">
                <input
                  v-model="startDate"
                  type="date"
                  :disabled="isReadOnly"
                  class="flex-1 px-2.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
                />
                <input
                  v-if="!allDay"
                  v-model="startTime"
                  type="time"
                  :disabled="isReadOnly"
                  class="w-28 px-2.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
                />
              </div>
            </div>
            <div>
              <label class="block text-slate-400 font-medium mb-1">{{ L('Slut', 'End') }}</label>
              <div class="flex gap-2">
                <input
                  v-model="endDate"
                  type="date"
                  :disabled="isReadOnly"
                  class="flex-1 px-2.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
                />
                <input
                  v-if="!allDay"
                  v-model="endTime"
                  type="time"
                  :disabled="isReadOnly"
                  class="w-28 px-2.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
                />
              </div>
            </div>
          </div>

          <!-- Tidszone -->
          <div v-if="!allDay" class="space-y-1">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="flex items-center gap-1.5 text-slate-400 font-medium">
                <Globe class="w-3.5 h-3.5 text-sky-400" />
                {{ L('Tidszone', 'Time zone') }}
              </label>
              <span v-if="localEquivalentPreview" class="text-[10.5px] text-sky-300">
                {{ L('Svarer til lokal tid:', 'Local time:') }} {{ localEquivalentPreview }} ({{ formatTimeZoneLabel(localTimeZone).split(' ')[0] }})
              </span>
            </div>
            <select
              v-model="timezone"
              :disabled="isReadOnly"
              class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
            >
              <option
                v-for="tz in availableTimezoneOptions"
                :key="tz.zone"
                :value="tz.zone"
              >
                {{ tz.label }}
              </option>
            </select>
          </div>

          <!-- Konfliktadvarsel ved tidsmæssigt overlap -->
          <div
            v-if="modalConflicts.length > 0"
            class="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[11px] flex items-start gap-2"
          >
            <AlertTriangle class="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div class="min-w-0 space-y-0.5">
              <div class="font-semibold">
                {{
                  selectedCalendarName
                    ? L(
                        `Overlapper med ${modalConflicts.length} eksisterende aftale(r) i ${selectedCalendarName}:`,
                        `Overlaps with ${modalConflicts.length} existing event(s) in ${selectedCalendarName}:`
                      )
                    : L(
                        `Overlapper med ${modalConflicts.length} eksisterende aftale(r):`,
                        `Overlaps with ${modalConflicts.length} existing event(s):`
                      )
                }}
              </div>
              <div
                v-for="conf in modalConflicts.slice(0, 3)"
                :key="conf.id"
                class="text-amber-100/90 truncate"
              >
                • {{ conf.title }} ({{ formatConflictTimeRange(conf.start, conf.end) }})
              </div>
            </div>
          </div>

          <!-- Gentagelse (RRULE) -->
          <div class="space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <label class="flex items-center gap-1.5 text-slate-400 font-medium">
                <Repeat class="w-3.5 h-3.5 text-cyan-400" />
                {{ L('Gentagelse', 'Repeat') }}
              </label>
              <span
                v-if="isExisting && store.editingEvent?.rrule"
                class="text-[10.5px] text-cyan-300/90"
              >
                {{
                  store.editingOccurrenceInfo
                    ? L(
                        `Del af serie (valgt dato: ${store.editingOccurrenceInfo.dateYmd})`,
                        `Part of series (selected: ${store.editingOccurrenceInfo.dateYmd})`
                      )
                    : L('Redigerer hele serien', 'Editing entire series')
                }}
              </span>
            </div>

            <select
              v-model="repeatMode"
              :disabled="isReadOnly"
              class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
              @change="handleRepeatModeChange"
            >
              <option v-for="opt in presetOptions" :key="opt.key" :value="opt.key">
                {{ opt.label }}
              </option>
              <option value="custom">{{ L('Tilpasset...', 'Custom...') }}</option>
            </select>

            <div
              v-if="repeatMode !== 'none'"
              class="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-3"
            >
              <template v-if="repeatMode === 'custom'">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-slate-300 font-medium">{{ L('Gentag hver', 'Repeat every') }}</span>
                  <input
                    v-model.number="customInterval"
                    type="number"
                    min="1"
                    max="999"
                    :disabled="isReadOnly"
                    class="w-16 px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-center"
                  />
                  <select
                    v-model="customFreq"
                    :disabled="isReadOnly"
                    class="px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100"
                  >
                    <option value="DAILY">{{ customInterval === 1 ? L('dag', 'day') : L('dage', 'days') }}</option>
                    <option value="WEEKLY">{{ customInterval === 1 ? L('uge', 'week') : L('uger', 'weeks') }}</option>
                    <option value="MONTHLY">{{ customInterval === 1 ? L('måned', 'month') : L('måneder', 'months') }}</option>
                    <option value="YEARLY">{{ customInterval === 1 ? L('år', 'year') : L('år', 'years') }}</option>
                  </select>
                </div>

                <div v-if="customFreq === 'WEEKLY'" class="space-y-1.5">
                  <span class="block text-slate-400">{{ L('Gentag på', 'Repeat on') }}</span>
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <button
                      v-for="wd in weekdayShortLabels"
                      :key="wd.code"
                      type="button"
                      :disabled="isReadOnly"
                      class="w-8 h-8 rounded-full text-[11px] font-bold border transition"
                      :class="
                        customWeekdays.includes(wd.code)
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                      "
                      @click="toggleCustomWeekday(wd.code)"
                    >
                      {{ wd.label }}
                    </button>
                  </div>
                </div>

                <div v-if="customFreq === 'MONTHLY'" class="space-y-1.5">
                  <label class="flex items-center gap-2 text-slate-200 cursor-pointer">
                    <input
                      v-model="customMonthlyMode"
                      type="radio"
                      value="day"
                      :disabled="isReadOnly"
                      class="text-blue-600 bg-slate-900 border-slate-600"
                    />
                    <span>{{ monthlyStartPreview.dayLabel }}</span>
                  </label>
                  <label class="flex items-center gap-2 text-slate-200 cursor-pointer">
                    <input
                      v-model="customMonthlyMode"
                      type="radio"
                      value="nth"
                      :disabled="isReadOnly"
                      class="text-blue-600 bg-slate-900 border-slate-600"
                    />
                    <span>{{ monthlyStartPreview.nthLabel }}</span>
                  </label>
                </div>
              </template>

              <div
                class="space-y-1.5"
                :class="repeatMode === 'custom' ? 'pt-2 border-t border-slate-800/80' : ''"
              >
                <span class="block text-slate-400 font-medium">{{ L('Slutter / Slutdato', 'Ends / End date') }}</span>
                <div class="flex flex-wrap items-center gap-3">
                  <label class="flex items-center gap-1.5 text-slate-200 cursor-pointer">
                    <input
                      v-model="customEndMode"
                      type="radio"
                      value="never"
                      :disabled="isReadOnly"
                      class="text-blue-600 bg-slate-900 border-slate-600"
                    />
                    <span>{{ L('Aldrig', 'Never') }}</span>
                  </label>
                  <label class="flex items-center gap-1.5 text-slate-200 cursor-pointer">
                    <input
                      v-model="customEndMode"
                      type="radio"
                      value="until"
                      :disabled="isReadOnly"
                      class="text-blue-600 bg-slate-900 border-slate-600"
                    />
                    <span>{{ L('Slutdato', 'End date') }}</span>
                    <input
                      v-model="customUntilDate"
                      type="date"
                      :min="startDate || undefined"
                      :disabled="isReadOnly"
                      class="px-2 py-1 bg-slate-900 border rounded-lg text-slate-100 transition-colors"
                      :class="
                        customEndMode === 'until'
                          ? 'border-blue-500/70'
                          : 'border-slate-700 opacity-75 hover:opacity-100'
                      "
                      @focus="customEndMode = 'until'"
                      @input="customEndMode = 'until'"
                    />
                  </label>
                  <label class="flex items-center gap-1.5 text-slate-200 cursor-pointer">
                    <input
                      v-model="customEndMode"
                      type="radio"
                      value="count"
                      :disabled="isReadOnly"
                      class="text-blue-600 bg-slate-900 border-slate-600"
                    />
                    <span>{{ L('Efter', 'After') }}</span>
                    <input
                      v-if="customEndMode === 'count'"
                      v-model.number="customCount"
                      type="number"
                      min="1"
                      max="999"
                      :disabled="isReadOnly"
                      class="w-16 px-2 py-1 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-center"
                    />
                    <span v-if="customEndMode === 'count'">{{ L('gange', 'occurrences') }}</span>
                  </label>
                </div>
              </div>

              <div class="text-[11px] text-cyan-300 font-medium pt-1">
                {{ rruleSummary }}
              </div>
            </div>
          </div>

          <!-- Lokation & Videolink -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div class="flex items-center justify-between mb-1">
                <label class="flex items-center gap-1 text-slate-400 font-medium">
                  <MapPin class="w-3.5 h-3.5 text-rose-400" /> {{ L('Lokation', 'Location') }}
                </label>
                <a
                  v-if="mapsSearchUrl"
                  :href="mapsSearchUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:underline"
                >
                  {{ L('Åbn kort', 'Open map') }} <ExternalLink class="w-3 h-3" />
                </a>
              </div>
              <input
                v-model="location"
                type="text"
                :disabled="isReadOnly"
                :placeholder="L('Adresse eller mødelokale...', 'Address or meeting room...')"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
              />
            </div>

            <div>
              <div class="flex items-center justify-between mb-1">
                <label class="flex items-center gap-1 text-slate-400 font-medium">
                  <Video class="w-3.5 h-3.5 text-sky-400" /> {{ L('Videomøde-link', 'Video meeting link') }}
                </label>
                <a
                  v-if="safeVideoUrl"
                  :href="safeVideoUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-semibold hover:underline"
                >
                  {{ L('Deltag i videomøde', 'Join video call') }} <ExternalLink class="w-3 h-3" />
                </a>
              </div>
              <input
                v-model="videoUrl"
                type="url"
                :disabled="isReadOnly"
                :placeholder="L('https://meet.google.com/... eller Teams/Zoom', 'https://meet.google.com/... or Teams/Zoom')"
                class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
              />
            </div>
          </div>

          <!-- VALARM Påmindelse -->
          <div>
            <label class="flex items-center gap-1.5 text-slate-400 font-medium mb-1">
              <Bell class="w-3.5 h-3.5 text-amber-400" /> {{ L('Browser-påmindelse (VALARM)', 'Browser reminder (VALARM)') }}
            </label>
            <select
              v-model="reminderMinutes"
              :disabled="isReadOnly"
              class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100"
            >
              <option :value="null">{{ L('Ingen påmindelse', 'No reminder') }}</option>
              <option :value="0">{{ L('Ved begivenhedens start', 'At start of event') }}</option>
              <option :value="5">{{ L('5 minutter før', '5 minutes before') }}</option>
              <option :value="10">{{ L('10 minutter før', '10 minutes before') }}</option>
              <option :value="15">{{ L('15 minutter før', '15 minutes before') }}</option>
              <option :value="30">{{ L('30 minutter før', '30 minutes before') }}</option>
              <option :value="60">{{ L('1 time før', '1 hour before') }}</option>
            </select>
          </div>

          <!-- RSVP & Deltagere med Kontakt Autocomplete -->
          <div class="p-3.5 rounded-xl bg-slate-950/90 border border-slate-800 space-y-3">
            <div class="flex items-center justify-between">
              <span class="flex items-center gap-1.5 font-semibold text-slate-200">
                <Users class="w-4 h-4 text-purple-400" />
                {{ L('Mødedeltagere & RSVP', 'Attendees & RSVP') }}
              </span>
              <span
                v-if="attendees.length > 0"
                class="text-[10px] px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30"
              >
                {{ L('Ctrl+C spærret (Mødesikkerhed)', 'Ctrl+C blocked (Meeting safeguard)') }}
              </span>
            </div>

            <div v-if="!isReadOnly" class="relative">
              <div class="flex gap-2">
                <input
                  v-model="newAttendeeEmail"
                  type="text"
                  :placeholder="L('Tilføj deltager (søg i kontakter eller skriv e-mail)...', 'Add attendee (search contacts or enter email)...')"
                  class="flex-1 px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-blue-500"
                  @focus="showAttendeeSuggestions = true"
                  @input="showAttendeeSuggestions = true"
                  @blur="handleAttendeeBlur"
                  @keydown.enter.prevent="addAttendee"
                />
                <button
                  type="button"
                  class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center gap-1"
                  @click="addAttendee"
                >
                  <UserPlus class="w-3.5 h-3.5" /> {{ L('Tilføj', 'Add') }}
                </button>
              </div>

              <div
                v-if="attendeeSuggestions.length > 0"
                class="absolute left-0 right-0 mt-1 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl max-h-44 overflow-y-auto z-50 divide-y divide-slate-800"
              >
                <button
                  v-for="item in attendeeSuggestions"
                  :key="item.email"
                  type="button"
                  class="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center justify-between gap-2 transition"
                  @mousedown.prevent="selectSuggestedAttendee(item)"
                >
                  <div class="truncate">
                    <span class="font-semibold text-slate-100">{{ item.name }}</span>
                    <span class="text-slate-400 ml-1.5">&lt;{{ item.email }}&gt;</span>
                  </div>
                  <span v-if="item.organization" class="text-[10px] text-slate-400 shrink-0">
                    {{ item.organization }}
                  </span>
                </button>
              </div>
            </div>

            <div v-if="attendees.length > 0" class="space-y-1.5">
              <div
                v-for="att in attendees"
                :key="att.email"
                class="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800"
              >
                <div class="truncate">
                  <span class="font-medium text-slate-200">{{ att.name || att.email }}</span>
                  <span class="text-slate-500 ml-1.5">({{ att.email }})</span>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <span
                    class="px-2 py-0.5 rounded text-[10px] font-semibold"
                    :class="{
                      'bg-emerald-500/20 text-emerald-300': att.partstat === 'ACCEPTED',
                      'bg-amber-500/20 text-amber-300': att.partstat === 'TENTATIVE',
                      'bg-rose-500/20 text-rose-300': att.partstat === 'DECLINED',
                      'bg-slate-800 text-slate-400': att.partstat === 'NEEDS-ACTION'
                    }"
                  >
                    {{
                      att.partstat === 'ACCEPTED'
                        ? L('Deltager', 'Accepted')
                        : att.partstat === 'TENTATIVE'
                          ? L('Måske', 'Maybe')
                          : att.partstat === 'DECLINED'
                            ? L('Afvist', 'Declined')
                            : L('Afventer', 'Pending')
                    }}
                  </span>
                  <button
                    v-if="!isReadOnly"
                    type="button"
                    class="text-slate-500 hover:text-rose-400"
                    @click="removeAttendee(att.email)"
                  >
                    <X class="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div v-if="isExisting && attendees.length > 0" class="pt-2 border-t border-slate-800 flex items-center justify-between gap-2">
              <span class="text-slate-400 font-medium">{{ L('Dit mødesvar (RSVP):', 'Your RSVP:') }}</span>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  class="px-2.5 py-1 rounded-lg border flex items-center gap-1 font-medium transition"
                  :class="currentUserRsvp === 'ACCEPTED'
                    ? 'bg-emerald-600 text-white border-emerald-500'
                    : 'bg-slate-900 hover:bg-slate-800 text-emerald-300 border-slate-700'"
                  @click="handleRsvp('ACCEPTED')"
                >
                  <CheckCircle2 class="w-3.5 h-3.5" /> {{ L('Deltager', 'Accept') }}
                </button>
                <button
                  type="button"
                  class="px-2.5 py-1 rounded-lg border flex items-center gap-1 font-medium transition"
                  :class="currentUserRsvp === 'TENTATIVE'
                    ? 'bg-amber-600 text-white border-amber-500'
                    : 'bg-slate-900 hover:bg-slate-800 text-amber-300 border-slate-700'"
                  @click="handleRsvp('TENTATIVE')"
                >
                  <HelpCircle class="w-3.5 h-3.5" /> {{ L('Måske', 'Maybe') }}
                </button>
                <button
                  type="button"
                  class="px-2.5 py-1 rounded-lg border flex items-center gap-1 font-medium transition"
                  :class="currentUserRsvp === 'DECLINED'
                    ? 'bg-rose-600 text-white border-rose-500'
                    : 'bg-slate-900 hover:bg-slate-800 text-rose-300 border-slate-700'"
                  @click="handleRsvp('DECLINED')"
                >
                  <XCircle class="w-3.5 h-3.5" /> {{ L('Afvis', 'Decline') }}
                </button>
              </div>
            </div>

            <label
              v-if="!isReadOnly && externalAttendeesCount > 0"
              class="flex items-center gap-2.5 pt-2 border-t border-slate-800/80 text-xs text-slate-200 cursor-pointer select-none"
            >
              <input
                v-model="sendInviteEmail"
                type="checkbox"
                class="rounded border-slate-600 bg-slate-900 text-blue-600"
              />
              <Mail class="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>
                {{
                  isExisting
                    ? L(
                        `Send opdateret e-mailinvitation (.ics) til ${externalAttendeesCount} deltager(e)`,
                        `Send updated email invitation (.ics) to ${externalAttendeesCount} attendee(s)`
                      )
                    : L(
                        `Send automatisk e-mailinvitation (.ics) til ${externalAttendeesCount} deltager(e)`,
                        `Automatically send email invitation (.ics) to ${externalAttendeesCount} attendee(s)`
                      )
                }}
              </span>
            </label>
          </div>

          <!-- Beskrivelse -->
          <div>
            <label class="block text-slate-400 font-medium mb-1">{{ L('Beskrivelse / Noter', 'Description / Notes') }}</label>
            <textarea
              v-model="description"
              rows="3"
              :disabled="isReadOnly"
              :placeholder="L('Fuld tekst-beskrivelse, dagsorden eller noter...', 'Full description, agenda, or notes...')"
              class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-blue-500"
            ></textarea>
          </div>

          <!-- Footer knapper -->
          <div class="pt-3 border-t border-slate-800 flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2 flex-wrap">
              <button
                v-if="isExisting && !isReadOnly"
                type="button"
                class="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 flex items-center gap-1.5 font-medium transition"
                @click="handleDelete"
              >
                <Trash2 class="w-3.5 h-3.5" />
                {{
                  store.editingEvent?.rrule
                    ? L('Slet begivenhed...', 'Delete event...')
                    : L('Flyt til papirkurv', 'Move to Trash')
                }}
              </button>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium transition"
                @click="store.isEventModalOpen = false"
              >
                {{ isReadOnly ? L('Luk', 'Close') : L('Annullér', 'Cancel') }}
              </button>
              <button
                v-if="!isReadOnly"
                type="submit"
                class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow transition"
              >
                {{ L('Gem begivenhed', 'Save event') }}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
