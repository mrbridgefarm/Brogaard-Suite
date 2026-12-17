export const COMMON_TIMEZONES: Array<{ zone: string; label: string }> = [
  { zone: 'Europe/Copenhagen', label: 'København (Europe/Copenhagen)' },
  { zone: 'Europe/London', label: 'London (Europe/London)' },
  { zone: 'Europe/Berlin', label: 'Berlin / Paris (Europe/Berlin)' },
  { zone: 'Europe/Stockholm', label: 'Stockholm (Europe/Stockholm)' },
  { zone: 'Europe/Oslo', label: 'Oslo (Europe/Oslo)' },
  { zone: 'Atlantic/Reykjavik', label: 'Reykjavik (UTC+0)' },
  { zone: 'UTC', label: 'UTC (Koordineret universaltid)' },
  { zone: 'America/New_York', label: 'New York (Eastern Time)' },
  { zone: 'America/Chicago', label: 'Chicago (Central Time)' },
  { zone: 'America/Denver', label: 'Denver (Mountain Time)' },
  { zone: 'America/Los_Angeles', label: 'Los Angeles (Pacific Time)' },
  { zone: 'America/Toronto', label: 'Toronto (America/Toronto)' },
  { zone: 'Asia/Dubai', label: 'Dubai (Asia/Dubai)' },
  { zone: 'Asia/Bangkok', label: 'Bangkok (Asia/Bangkok)' },
  { zone: 'Asia/Tokyo', label: 'Tokyo (Asia/Tokyo)' },
  { zone: 'Australia/Sydney', label: 'Sydney (Australia/Sydney)' }
];

export function getLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Copenhagen';
  } catch {
    return 'Europe/Copenhagen';
  }
}

export function formatTimeZoneLabel(tz: string): string {
  const hit = COMMON_TIMEZONES.find((t) => t.zone === tz);
  return hit ? hit.label : tz;
}

export function getDateTimePartsInTimeZone(
  isoOrDate: string | Date,
  timeZone: string
): { date: string; time: string } {
  const dt = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(dt.getTime())) {
    return { date: '2026-01-01', time: '09:00' };
  }
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const map: Record<string, string> = {};
    for (const part of fmt.formatToParts(dt)) {
      if (part.type !== 'literal') map[part.type] = part.value;
    }
    const hh = map.hour === '24' ? '00' : map.hour || '00';
    return {
      date: `${map.year}-${map.month}-${map.day}`,
      time: `${hh}:${map.minute || '00'}`
    };
  } catch {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    const hh = String(dt.getHours()).padStart(2, '0');
    const mm = String(dt.getMinutes()).padStart(2, '0');
    return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
  }
}

export function zonedDateTimeToUtcIso(
  dateYmd: string,
  timeHm: string,
  timeZone: string
): string {
  const dm = dateYmd.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  const tm = timeHm.trim().match(/^(\d{2}):(\d{2})/);
  if (!dm || !tm) {
    return new Date(`${dateYmd}T${timeHm}:00`).toISOString();
  }
  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);

  if (!timeZone || timeZone === getLocalTimeZone()) {
    return new Date(year, month - 1, day, hour, minute, 0).toISOString();
  }
  if (timeZone === 'UTC') {
    return new Date(Date.UTC(year, month - 1, day, hour, minute, 0)).toISOString();
  }

  try {
    const targetUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0);
    let guess = new Date(targetUtcMs);
    for (let i = 0; i < 3; i++) {
      const parts = getDateTimePartsInTimeZone(guess, timeZone);
      const [py, pm, pd] = parts.date.split('-').map(Number);
      const [ph, pmin] = parts.time.split(':').map(Number);
      const asUtcMs = Date.UTC(py, pm - 1, pd, ph, pmin, 0);
      const diff = targetUtcMs - asUtcMs;
      if (diff === 0) break;
      guess = new Date(guess.getTime() + diff);
    }
    return guess.toISOString();
  } catch {
    return new Date(year, month - 1, day, hour, minute, 0).toISOString();
  }
}

export function formatIsoInTimeZone(iso: string, timeZone: string, locale = 'da-DK'): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    return dt.toLocaleString(locale, {
      timeZone,
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return dt.toLocaleString(locale);
  }
}
