import type { CalendarEvent } from '../types/calendar';

export type RruleFreq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type WeekdayCode = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';
export type RrulePresetKey =
  | 'none'
  | 'daily'
  | 'weekly'
  | 'monthly_nth'
  | 'monthly_day'
  | 'yearly'
  | 'weekdays'
  | 'custom';

export interface ByDayToken {
  nth?: number; // f.eks. 1, 2, -1
  code: WeekdayCode;
}

export interface ParsedRrule {
  freq: RruleFreq;
  interval: number;
  byday: ByDayToken[];
  bymonthday: number[];
  bymonth: number[];
  count?: number;
  until?: string; // YYYY-MM-DD (eller ISO/YYYYMMDDTHHMMSSZ som parsed YYYY-MM-DD)
  wkst: WeekdayCode;
}

export interface RrulePresetOption {
  key: Exclude<RrulePresetKey, 'custom'>;
  label: string;
  rrule: string;
}

export const WEEKDAY_CODES_MON_FIRST: WeekdayCode[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const WEEKDAY_CODES_SUN_FIRST: WeekdayCode[] = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const WEEKDAY_NAMES_DA: Record<WeekdayCode, string> = {
  MO: 'mandag',
  TU: 'tirsdag',
  WE: 'onsdag',
  TH: 'torsdag',
  FR: 'fredag',
  SA: 'lørdag',
  SU: 'søndag'
};

const WEEKDAY_NAMES_EN: Record<WeekdayCode, string> = {
  MO: 'Monday',
  TU: 'Tuesday',
  WE: 'Wednesday',
  TH: 'Thursday',
  FR: 'Friday',
  SA: 'Saturday',
  SU: 'Sunday'
};

const MONTH_NAMES_DA = [
  'januar',
  'februar',
  'marts',
  'april',
  'maj',
  'juni',
  'juli',
  'august',
  'september',
  'oktober',
  'november',
  'december'
];

const MONTH_NAMES_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function toLocalYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseYmdParts(ymd: string): [number, number, number] | null {
  const m = String(ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
  return [y, mo, da];
}

export function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function addDaysYmd(ymd: string, delta: number): string {
  const parts = parseYmdParts(ymd);
  if (!parts) return ymd;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + delta));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function diffDaysYmd(startYmd: string, endYmd: string): number {
  const a = parseYmdParts(startYmd);
  const b = parseYmdParts(endYmd);
  if (!a || !b) return 0;
  const utcA = Date.UTC(a[0], a[1] - 1, a[2]);
  const utcB = Date.UTC(b[0], b[1] - 1, b[2]);
  return Math.round((utcB - utcA) / 86400000);
}

export function jsDayToWeekdayCode(jsDay: number): WeekdayCode {
  return WEEKDAY_CODES_SUN_FIRST[((jsDay % 7) + 7) % 7];
}

export function weekdayCodeToJsDay(code: WeekdayCode): number {
  return WEEKDAY_CODES_SUN_FIRST.indexOf(code);
}

export function getNthWeekdayInMonth(
  year: number,
  month1To12: number,
  day: number
): { nth: number; code: WeekdayCode; isLast: boolean } {
  const jsDay = new Date(Date.UTC(year, month1To12 - 1, day)).getUTCDay();
  const code = jsDayToWeekdayCode(jsDay);
  const nth = Math.ceil(day / 7);
  const isLast = day + 7 > daysInMonth(year, month1To12);
  return { nth, code, isLast };
}

function getEffectiveStartYmd(rawDateStr: string): string {
  const m = String(rawDateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const dt = new Date(rawDateStr);
  if (!Number.isNaN(dt.getTime())) return toLocalYmd(dt);
  return toLocalYmd(new Date());
}

export function parseRrule(raw?: string | null): ParsedRrule | null {
  if (!raw || typeof raw !== 'string') return null;
  const clean = raw.replace(/^RRULE:/i, '').trim();
  if (!clean) return null;

  let freq: RruleFreq | null = null;
  let interval = 1;
  const byday: ByDayToken[] = [];
  const bymonthday: number[] = [];
  const bymonth: number[] = [];
  let count: number | undefined;
  let until: string | undefined;
  let wkst: WeekdayCode = 'MO';

  for (const part of clean.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim().toUpperCase();
    const val = part.slice(eqIdx + 1).trim().toUpperCase();
    if (!val) continue;

    switch (key) {
      case 'FREQ':
        if (val === 'DAILY' || val === 'WEEKLY' || val === 'MONTHLY' || val === 'YEARLY') {
          freq = val;
        }
        break;
      case 'INTERVAL': {
        const n = Number.parseInt(val, 10);
        if (Number.isFinite(n) && n >= 1) interval = Math.min(999, n);
        break;
      }
      case 'BYDAY':
        for (const token of val.split(',')) {
          const m = token.trim().match(/^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/);
          if (m) {
            const nth = m[1] ? Number.parseInt(m[1], 10) : undefined;
            byday.push({
              ...(nth !== undefined && Number.isFinite(nth) && nth !== 0 ? { nth } : {}),
              code: m[2] as WeekdayCode
            });
          }
        }
        break;
      case 'BYMONTHDAY':
        for (const token of val.split(',')) {
          const n = Number.parseInt(token.trim(), 10);
          if (Number.isFinite(n) && n !== 0 && n >= -31 && n <= 31) {
            bymonthday.push(n);
          }
        }
        break;
      case 'BYMONTH':
        for (const token of val.split(',')) {
          const n = Number.parseInt(token.trim(), 10);
          if (Number.isFinite(n) && n >= 1 && n <= 12) {
            bymonth.push(n);
          }
        }
        break;
      case 'COUNT': {
        const n = Number.parseInt(val, 10);
        if (Number.isFinite(n) && n >= 1) count = Math.min(9999, n);
        break;
      }
      case 'UNTIL': {
        const m = val.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
        if (m) {
          until = `${m[1]}-${m[2]}-${m[3]}`;
        }
        break;
      }
      case 'WKST':
        if ((WEEKDAY_CODES_MON_FIRST as string[]).includes(val)) {
          wkst = val as WeekdayCode;
        }
        break;
    }
  }

  if (!freq) return null;
  return { freq, interval, byday, bymonthday, bymonth, count, until, wkst };
}

export function serializeRrule(rule: ParsedRrule, allDay: boolean): string {
  const parts: string[] = [`FREQ=${rule.freq}`];
  if (rule.interval > 1) {
    parts.push(`INTERVAL=${Math.max(1, Math.round(rule.interval))}`);
  }
  if (rule.byday.length > 0) {
    const tokens = rule.byday.map((t) => (t.nth !== undefined ? `${t.nth}${t.code}` : t.code));
    parts.push(`BYDAY=${tokens.join(',')}`);
  }
  if (rule.bymonthday.length > 0) {
    parts.push(`BYMONTHDAY=${rule.bymonthday.join(',')}`);
  }
  if (rule.bymonth.length > 0) {
    parts.push(`BYMONTH=${rule.bymonth.join(',')}`);
  }
  if (rule.until) {
    const compact = rule.until.replace(/-/g, '').slice(0, 8);
    if (/^\d{8}$/.test(compact)) {
      parts.push(allDay ? `UNTIL=${compact}` : `UNTIL=${compact}T235959Z`);
    }
  } else if (rule.count && rule.count >= 1) {
    parts.push(`COUNT=${Math.round(rule.count)}`);
  }
  return parts.join(';');
}

function formatOrdinalDa(nth: number): string {
  if (nth < 0) return 'sidste';
  if (nth === 1) return 'første';
  if (nth === 2) return 'anden';
  if (nth === 3) return 'tredje';
  if (nth === 4) return 'fjerde';
  return 'sidste';
}

function formatOrdinalEn(nth: number): string {
  if (nth < 0) return 'last';
  if (nth === 1) return 'first';
  if (nth === 2) return 'second';
  if (nth === 3) return 'third';
  if (nth === 4) return 'fourth';
  return 'last';
}

export function getPresetRruleOptions(startDateYmd: string, isEn: boolean): RrulePresetOption[] {
  const parts = parseYmdParts(getEffectiveStartYmd(startDateYmd)) || [2026, 1, 1];
  const [y, m, d] = parts;
  const info = getNthWeekdayInMonth(y, m, d);
  const effNth = info.nth >= 5 ? -1 : info.nth;
  const weekdayLabel = isEn ? WEEKDAY_NAMES_EN[info.code] : WEEKDAY_NAMES_DA[info.code];
  const monthLabel = isEn ? MONTH_NAMES_EN[m - 1] : MONTH_NAMES_DA[m - 1];
  const nthLabel = isEn ? formatOrdinalEn(effNth) : formatOrdinalDa(effNth);

  return [
    {
      key: 'none',
      label: isEn ? 'Does not repeat' : 'Gentages ikke',
      rrule: ''
    },
    {
      key: 'daily',
      label: isEn ? 'Daily' : 'Dagligt',
      rrule: 'FREQ=DAILY'
    },
    {
      key: 'weekly',
      label: isEn ? `Weekly on ${weekdayLabel}` : `Ugentligt hver ${weekdayLabel}`,
      rrule: `FREQ=WEEKLY;BYDAY=${info.code}`
    },
    {
      key: 'monthly_nth',
      label: isEn
        ? `Monthly on the ${nthLabel} ${weekdayLabel}`
        : `Månedligt på den ${nthLabel} ${weekdayLabel}`,
      rrule: `FREQ=MONTHLY;BYDAY=${effNth}${info.code}`
    },
    {
      key: 'monthly_day',
      label: isEn ? `Monthly on day ${d}` : `Månedligt den ${d}.`,
      rrule: `FREQ=MONTHLY;BYMONTHDAY=${d}`
    },
    {
      key: 'yearly',
      label: isEn ? `Annually on ${monthLabel} ${d}` : `Årligt den ${d}. ${monthLabel}`,
      rrule: 'FREQ=YEARLY'
    },
    {
      key: 'weekdays',
      label: isEn ? 'Every weekday (Monday to Friday)' : 'Alle hverdage (mandag til fredag)',
      rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'
    }
  ];
}

export function detectPresetKey(rrule: string | null | undefined, startDateYmd: string): RrulePresetKey {
  const parsed = parseRrule(rrule);
  if (!parsed) return 'none';
  if (parsed.count !== undefined || parsed.until !== undefined || parsed.interval !== 1) {
    return 'custom';
  }

  const parts = parseYmdParts(getEffectiveStartYmd(startDateYmd)) || [2026, 1, 1];
  const [y, m, d] = parts;
  const info = getNthWeekdayInMonth(y, m, d);
  const effNth = info.nth >= 5 ? -1 : info.nth;

  if (parsed.freq === 'DAILY' && parsed.byday.length === 0 && parsed.bymonthday.length === 0 && parsed.bymonth.length === 0) {
    return 'daily';
  }
  if (parsed.freq === 'WEEKLY' && parsed.bymonthday.length === 0 && parsed.bymonth.length === 0) {
    const codes = parsed.byday.map((t) => `${t.nth ?? ''}${t.code}`);
    if (codes.length === 0 || (codes.length === 1 && codes[0] === info.code)) {
      return 'weekly';
    }
    if (codes.length === 5 && ['MO', 'TU', 'WE', 'TH', 'FR'].every((c) => codes.includes(c))) {
      return 'weekdays';
    }
  }
  if (parsed.freq === 'MONTHLY' && parsed.bymonth.length === 0) {
    if (
      parsed.byday.length === 1 &&
      parsed.bymonthday.length === 0 &&
      parsed.byday[0].code === info.code &&
      parsed.byday[0].nth === effNth
    ) {
      return 'monthly_nth';
    }
    if (
      parsed.bymonthday.length === 1 &&
      parsed.byday.length === 0 &&
      parsed.bymonthday[0] === d
    ) {
      return 'monthly_day';
    }
  }
  if (
    parsed.freq === 'YEARLY' &&
    parsed.byday.length === 0 &&
    (parsed.bymonthday.length === 0 || (parsed.bymonthday.length === 1 && parsed.bymonthday[0] === d)) &&
    (parsed.bymonth.length === 0 || (parsed.bymonth.length === 1 && parsed.bymonth[0] === m))
  ) {
    return 'yearly';
  }

  return 'custom';
}

export function formatRruleSummary(raw: string | null | undefined, startDateYmd: string, isEn: boolean): string {
  const parsed = parseRrule(raw);
  if (!parsed) return isEn ? 'Does not repeat' : 'Gentages ikke';

  const parts = parseYmdParts(getEffectiveStartYmd(startDateYmd)) || [2026, 1, 1];
  const [y, m, d] = parts;
  const info = getNthWeekdayInMonth(y, m, d);
  const wNames = isEn ? WEEKDAY_NAMES_EN : WEEKDAY_NAMES_DA;

  let base = '';
  const n = parsed.interval;
  if (parsed.freq === 'DAILY') {
    base = isEn
      ? n === 1 ? 'Every day' : `Every ${n} days`
      : n === 1 ? 'Hver dag' : `Hver ${n}. dag`;
  } else if (parsed.freq === 'WEEKLY') {
    const dayCodes = parsed.byday.length > 0 ? parsed.byday.map((t) => t.code) : [info.code];
    const dayStr = dayCodes.map((c) => wNames[c]).join(', ');
    base = isEn
      ? n === 1 ? `Weekly on ${dayStr}` : `Every ${n} weeks on ${dayStr}`
      : n === 1 ? `Hver uge (${dayStr})` : `Hver ${n}. uge (${dayStr})`;
  } else if (parsed.freq === 'MONTHLY') {
    if (parsed.byday.length > 0) {
      const tok = parsed.byday[0];
      const nthText = tok.nth !== undefined
        ? (isEn ? `${formatOrdinalEn(tok.nth)} ` : `den ${formatOrdinalDa(tok.nth)} `)
        : '';
      base = isEn
        ? n === 1 ? `Monthly on the ${nthText}${wNames[tok.code]}` : `Every ${n} months on the ${nthText}${wNames[tok.code]}`
        : n === 1 ? `Hver måned på ${nthText}${wNames[tok.code]}` : `Hver ${n}. måned på ${nthText}${wNames[tok.code]}`;
    } else {
      const md = parsed.bymonthday[0] ?? d;
      base = isEn
        ? n === 1 ? `Monthly on day ${md}` : `Every ${n} months on day ${md}`
        : n === 1 ? `Hver måned den ${md}.` : `Hver ${n}. måned den ${md}.`;
    }
  } else {
    const monName = (isEn ? MONTH_NAMES_EN : MONTH_NAMES_DA)[(parsed.bymonth[0] ?? m) - 1];
    const md = parsed.bymonthday[0] ?? d;
    base = isEn
      ? n === 1 ? `Annually on ${monName} ${md}` : `Every ${n} years on ${monName} ${md}`
      : n === 1 ? `Hvert år den ${md}. ${monName}` : `Hvert ${n}. år den ${md}. ${monName}`;
  }

  if (parsed.until) {
    base += isEn ? `, until ${parsed.until}` : `, indtil ${parsed.until}`;
  } else if (parsed.count) {
    base += isEn ? `, ${parsed.count} times` : `, ${parsed.count} gange`;
  }
  return base;
}

export function shiftRruleForMovedDate(
  raw: string | null | undefined,
  oldDate: Date,
  newDate: Date,
  allDay: boolean
): string | null {
  const parsed = parseRrule(raw);
  if (!parsed) return raw ?? null;

  const oldCode = jsDayToWeekdayCode(oldDate.getDay());
  const newCode = jsDayToWeekdayCode(newDate.getDay());
  const newDay = newDate.getDate();
  const newNthInfo = getNthWeekdayInMonth(newDate.getFullYear(), newDate.getMonth() + 1, newDay);
  const newEffNth = newNthInfo.nth >= 5 ? -1 : newNthInfo.nth;

  if (parsed.freq === 'WEEKLY' && parsed.byday.length === 1 && parsed.byday[0].code === oldCode) {
    parsed.byday = [{ code: newCode }];
  } else if (parsed.freq === 'MONTHLY') {
    if (parsed.byday.length === 1 && parsed.bymonthday.length === 0) {
      parsed.byday = [{ nth: newEffNth, code: newCode }];
    } else if (parsed.bymonthday.length === 1 && parsed.byday.length === 0) {
      parsed.bymonthday = [newDay];
    }
  } else if (parsed.freq === 'YEARLY') {
    if (parsed.bymonth.length <= 1 && parsed.bymonthday.length <= 1 && parsed.byday.length === 0) {
      if (parsed.bymonth.length === 1) parsed.bymonth = [newDate.getMonth() + 1];
      if (parsed.bymonthday.length === 1) parsed.bymonthday = [newDay];
    }
  }

  return serializeRrule(parsed, allDay);
}

function normalizeExdateSet(exdates?: string[]): Set<string> {
  const set = new Set<string>();
  if (!Array.isArray(exdates)) return set;
  for (const raw of exdates) {
    const str = String(raw || '').trim();
    if (!str) continue;
    const dateOnlyMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnlyMatch) {
      set.add(`${dateOnlyMatch[1]}-${dateOnlyMatch[2]}-${dateOnlyMatch[3]}`);
      continue;
    }
    const dt = new Date(str);
    if (!Number.isNaN(dt.getTime())) {
      set.add(toLocalYmd(dt));
    }
  }
  return set;
}

function resolveMonthDaysByByDay(year: number, month1To12: number, tokens: ByDayToken[]): string[] {
  const dim = daysInMonth(year, month1To12);
  const matched = new Set<string>();

  for (const tok of tokens) {
    const targetJsDay = weekdayCodeToJsDay(tok.code);
    const matchingDays: number[] = [];
    for (let d = 1; d <= dim; d++) {
      if (new Date(Date.UTC(year, month1To12 - 1, d)).getUTCDay() === targetJsDay) {
        matchingDays.push(d);
      }
    }
    if (tok.nth === undefined) {
      for (const d of matchingDays) {
        matched.add(`${year}-${pad2(month1To12)}-${pad2(d)}`);
      }
    } else if (tok.nth > 0) {
      const idx = tok.nth - 1;
      if (idx >= 0 && idx < matchingDays.length) {
        matched.add(`${year}-${pad2(month1To12)}-${pad2(matchingDays[idx])}`);
      }
    } else if (tok.nth < 0) {
      const idx = matchingDays.length + tok.nth;
      if (idx >= 0 && idx < matchingDays.length) {
        matched.add(`${year}-${pad2(month1To12)}-${pad2(matchingDays[idx])}`);
      }
    }
  }

  return Array.from(matched).sort();
}

function resolveMonthDaysByNumbers(year: number, month1To12: number, monthDays: number[]): string[] {
  const dim = daysInMonth(year, month1To12);
  const matched = new Set<string>();
  for (const rawDay of monthDays) {
    const d = rawDay > 0 ? rawDay : dim + 1 + rawDay;
    if (d >= 1 && d <= dim) {
      matched.add(`${year}-${pad2(month1To12)}-${pad2(d)}`);
    }
  }
  return Array.from(matched).sort();
}

export function expandRecurringEvent(
  ev: CalendarEvent,
  windowStartYear: number,
  windowEndYear: number,
  maxOccurrences = 500
): CalendarEvent[] {
  const rule = parseRrule(ev.rrule);
  if (!rule) return [ev];

  const startYmd = getEffectiveStartYmd(ev.start);
  const startParts = parseYmdParts(startYmd);
  if (!startParts) return [ev];

  const [startY, startM, startD] = startParts;
  if (startY > windowEndYear) return [];

  const exdateSet = normalizeExdateSet(ev.exdates);
  const origStartDt = new Date(ev.start);
  const origEndDt = new Date(ev.end || ev.start);
  const durationMs = Math.max(
    15 * 60 * 1000,
    !Number.isNaN(origStartDt.getTime()) && !Number.isNaN(origEndDt.getTime())
      ? origEndDt.getTime() - origStartDt.getTime()
      : 60 * 60 * 1000
  );
  const allDaySpan = ev.allDay
    ? Math.max(1, diffDaysYmd(ev.start.slice(0, 10), (ev.end || ev.start).slice(0, 10)) || 1)
    : 0;

  const origH = Number.isNaN(origStartDt.getTime()) ? 9 : origStartDt.getHours();
  const origMin = Number.isNaN(origStartDt.getTime()) ? 0 : origStartDt.getMinutes();
  const origSec = Number.isNaN(origStartDt.getTime()) ? 0 : origStartDt.getSeconds();

  const windowStartYmd = `${windowStartYear}-01-01`;
  const windowEndYmd = `${windowEndYear}-12-31`;
  const effectiveStopYmd =
    rule.until && rule.until < windowEndYmd ? rule.until : windowEndYmd;

  if (effectiveStopYmd < startYmd) return [];

  const occurrenceYmds: string[] = [];
  let totalCounted = 0;

  const pushCandidate = (ymd: string): boolean => {
    if (ymd < startYmd) return true;
    if (ymd > effectiveStopYmd) return false;
    totalCounted += 1;
    if (rule.count !== undefined && totalCounted > rule.count) return false;
    if (ymd >= windowStartYmd && !exdateSet.has(ymd)) {
      occurrenceYmds.push(ymd);
      if (occurrenceYmds.length >= maxOccurrences) return false;
    }
    return true;
  };

  if (rule.freq === 'DAILY') {
    const bydaySet = rule.byday.length > 0 ? new Set(rule.byday.map((t) => t.code)) : null;
    let cursor = startYmd;
    let safety = 0;
    while (cursor <= effectiveStopYmd && safety < 5000) {
      const p = parseYmdParts(cursor)!;
      const code = jsDayToWeekdayCode(new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay());
      if (!bydaySet || bydaySet.has(code)) {
        if (!pushCandidate(cursor)) break;
      }
      cursor = addDaysYmd(cursor, rule.interval);
      safety++;
    }
  } else if (rule.freq === 'WEEKLY') {
    const startJsDay = new Date(Date.UTC(startY, startM - 1, startD)).getUTCDay();
    const wkstJsDay = weekdayCodeToJsDay(rule.wkst);
    const offsetToWkst = ((startJsDay - wkstJsDay) % 7 + 7) % 7;
    let weekStartYmd = addDaysYmd(startYmd, -offsetToWkst);

    const targetCodes =
      rule.byday.length > 0
        ? new Set(rule.byday.map((t) => t.code))
        : new Set<WeekdayCode>([jsDayToWeekdayCode(startJsDay)]);

    let safety = 0;
    let keepGoing = true;
    while (keepGoing && weekStartYmd <= effectiveStopYmd && safety < 2500) {
      for (let dOffset = 0; dOffset < 7; dOffset++) {
        const ymd = addDaysYmd(weekStartYmd, dOffset);
        if (ymd > effectiveStopYmd) {
          keepGoing = false;
          break;
        }
        const p = parseYmdParts(ymd)!;
        const code = jsDayToWeekdayCode(new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay());
        if (targetCodes.has(code)) {
          if (!pushCandidate(ymd)) {
            keepGoing = false;
            break;
          }
        }
      }
      weekStartYmd = addDaysYmd(weekStartYmd, 7 * rule.interval);
      safety++;
    }
  } else if (rule.freq === 'MONTHLY') {
    let curY = startY;
    let curM = startM;
    let safety = 0;
    let keepGoing = true;

    while (keepGoing && safety < 1200) {
      const monthFirstYmd = `${curY}-${pad2(curM)}-01`;
      if (monthFirstYmd > effectiveStopYmd) break;

      const candidates =
        rule.byday.length > 0
          ? resolveMonthDaysByByDay(curY, curM, rule.byday)
          : resolveMonthDaysByNumbers(
              curY,
              curM,
              rule.bymonthday.length > 0 ? rule.bymonthday : [startD]
            );

      for (const ymd of candidates) {
        if (!pushCandidate(ymd)) {
          keepGoing = false;
          break;
        }
      }

      const nextMonthIdx = curM - 1 + rule.interval;
      curY += Math.floor(nextMonthIdx / 12);
      curM = (nextMonthIdx % 12) + 1;
      safety++;
    }
  } else if (rule.freq === 'YEARLY') {
    const months = rule.bymonth.length > 0 ? [...rule.bymonth].sort((a, b) => a - b) : [startM];
    let curY = startY;
    let safety = 0;
    let keepGoing = true;

    while (keepGoing && curY <= windowEndYear && safety < 300) {
      for (const mon of months) {
        const candidates =
          rule.byday.length > 0
            ? resolveMonthDaysByByDay(curY, mon, rule.byday)
            : resolveMonthDaysByNumbers(
                curY,
                mon,
                rule.bymonthday.length > 0 ? rule.bymonthday : [startD]
              );

        for (const ymd of candidates) {
          if (!pushCandidate(ymd)) {
            keepGoing = false;
            break;
          }
        }
        if (!keepGoing) break;
      }
      curY += rule.interval;
      safety++;
    }
  }

  return occurrenceYmds.map((occYmd) => {
    let occStart: string;
    let occEnd: string;

    if (ev.allDay) {
      occStart = occYmd;
      occEnd = addDaysYmd(occYmd, allDaySpan);
    } else {
      const p = parseYmdParts(occYmd)!;
      const startDt = new Date(p[0], p[1] - 1, p[2], origH, origMin, origSec, 0);
      const endDt = new Date(startDt.getTime() + durationMs);
      occStart = startDt.toISOString();
      occEnd = endDt.toISOString();
    }

    return {
      ...ev,
      id: `${ev.id}::occ::${occYmd}`,
      start: occStart,
      end: occEnd,
      recurrenceMasterId: ev.id,
      occurrenceDate: occYmd
    };
  });
}
