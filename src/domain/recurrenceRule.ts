import type { RecurrenceRule, RecurringPattern } from '../types.ts';

/**
 * Occurrence maths for `RecurrenceRule`.
 *
 * Everything here works on 'yyyy-MM-dd' keys and local calendar dates. Times of
 * day never enter into it: a repeat rule answers "which days", and the time is
 * carried separately by the task or session it belongs to.
 */

const MONDAY_OFFSET = [6, 0, 1, 2, 3, 4, 5]; // days from Monday, indexed by getDay()

/** Hard stop for every expansion loop, so a pathological rule can't hang the UI. */
const MAX_STEPS = 12000;

const DAY_MS = 86_400_000;

export const dateKey = (d: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Parse a 'yyyy-MM-dd' key as a local calendar date (no timezone drift). */
export const parseKey = (key: string): Date => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const isWeekendDay = (d: Date) => d.getDay() === 0 || d.getDay() === 6;

/** Same day-of-month N months on, or null when that month is too short.
 *  Skipping is deliberate: "the 31st, monthly" must not silently become the
 *  28th in February and then stay there. */
function addMonthsStrict(d: Date, n: number): Date | null {
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const daysInMonth = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  if (d.getDate() > daysInMonth) return null;
  return new Date(target.getFullYear(), target.getMonth(), d.getDate());
}

/** Same month/day N years on; null for Feb 29 in a non-leap year. */
function addYearsStrict(d: Date, n: number): Date | null {
  const year = d.getFullYear() + n;
  const daysInMonth = new Date(year, d.getMonth() + 1, 0).getDate();
  if (d.getDate() > daysInMonth) return null;
  return new Date(year, d.getMonth(), d.getDate());
}

/** The nth (1–4) or last (-1) `weekday` of the month containing `monthRef`. */
function nthWeekdayOfMonth(monthRef: Date, weekday: number, ordinal: number): Date | null {
  const year = monthRef.getFullYear();
  const month = monthRef.getMonth();
  if (ordinal === -1) {
    const last = new Date(year, month + 1, 0);
    const back = (last.getDay() - weekday + 7) % 7;
    return new Date(year, month, last.getDate() - back);
  }
  const first = new Date(year, month, 1);
  const forward = (weekday - first.getDay() + 7) % 7;
  const day = 1 + forward + (ordinal - 1) * 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  return day > daysInMonth ? null : new Date(year, month, day);
}

/** Clamp a rule into a self-consistent shape. Callers may hand us user input
 *  or decade-old persisted data, so nothing downstream should have to re-check. */
export function normalizeRule(rule: RecurrenceRule): RecurrenceRule {
  const interval = Math.max(1, Math.min(999, Math.floor(rule.interval) || 1));
  const byWeekday = rule.byWeekday?.length
    ? [...new Set(rule.byWeekday.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b)
    : undefined;
  const normalized: RecurrenceRule = { freq: rule.freq, interval };
  if (byWeekday?.length) normalized.byWeekday = byWeekday;
  if (rule.freq === 'monthly') {
    normalized.monthlyMode = rule.monthlyMode === 'weekday' ? 'weekday' : 'monthday';
    if (normalized.monthlyMode === 'weekday') {
      const ordinal = Math.floor(rule.weekdayOrdinal ?? 1);
      normalized.weekdayOrdinal = ordinal === -1 ? -1 : Math.max(1, Math.min(4, ordinal || 1));
    }
  }
  if (rule.until) normalized.until = rule.until;
  if (rule.count && rule.count > 0) normalized.count = Math.min(9999, Math.floor(rule.count));
  if (rule.fromCompletion) normalized.fromCompletion = true;
  if (rule.skipWeekends) normalized.skipWeekends = true;
  if (rule.exceptions?.length) normalized.exceptions = [...new Set(rule.exceptions)].sort();
  return normalized;
}

/** Translate a legacy flat pattern into the structured rule it always meant. */
export function fromLegacyPattern(pattern: RecurringPattern, fromCompletion?: boolean): RecurrenceRule {
  const base: RecurrenceRule = (() => {
    switch (pattern) {
      case 'daily':    return { freq: 'daily', interval: 1 };
      case 'weekly':   return { freq: 'weekly', interval: 1 };
      case 'monthly':  return { freq: 'monthly', interval: 1, monthlyMode: 'monthday' };
      case 'weekdays': return { freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5] };
      case 'weekends': return { freq: 'weekly', interval: 1, byWeekday: [0, 6] };
      // 'custom' never stored its weekday set anywhere, so weekly-from-anchor is
      // the only faithful reading of the data that exists.
      default:         return { freq: 'weekly', interval: 1 };
    }
  })();
  return normalizeRule(fromCompletion ? { ...base, fromCompletion: true } : base);
}

/**
 * Raw occurrence dates the rule produces from `anchor` onwards, in order and
 * including the anchor itself. Applies `until`, `count`, weekend shifting and
 * exceptions; stops at `limit` results.
 *
 * `count` is measured against the dates the rule *generates*, before exceptions
 * are removed — skipping an occurrence shortens the series rather than pushing
 * a replacement onto the end.
 */
export function occurrences(rule: RecurrenceRule, anchorKey: string, limit: number, minKey?: string): string[] {
  const r = normalizeRule(rule);
  const anchor = parseKey(anchorKey);
  const exceptions = new Set(r.exceptions ?? []);
  const out: string[] = [];
  let generated = 0;
  if (limit <= 0) return out;

  const emit = (d: Date): 'ok' | 'stop' => {
    let date = d;
    if (r.skipWeekends) while (isWeekendDay(date)) date = addDays(date, 1);
    const key = dateKey(date);
    if (r.until && key > r.until) return 'stop';
    generated++;
    if (r.count && generated > r.count) return 'stop';
    if (minKey && key < minKey) return 'ok';
    // Weekend shifting can collapse Sat and Sun onto the same Monday.
    if (!exceptions.has(key) && out[out.length - 1] !== key) out.push(key);
    return out.length >= limit ? 'stop' : 'ok';
  };

  // Jump most of the way to `minKey` instead of walking every occurrence from
  // the anchor — without this, asking for the next date years out would run out
  // of iterations and wrongly report the series as finished. A bounded rule is
  // expanded from the start, because `count` has to be tallied from occurrence
  // one to know where the series actually ends.
  const firstStep = (!minKey || r.count) ? 0 : (() => {
    const min = parseKey(minKey);
    if (min <= anchor) return 0;
    const days = Math.floor((min.getTime() - anchor.getTime()) / DAY_MS);
    const back = (n: number) => Math.max(0, n - 1);   // one period of slack
    if (r.freq === 'daily') return back(Math.floor(days / r.interval));
    if (r.freq === 'weekly') return back(Math.floor(days / (7 * r.interval)));
    if (r.freq === 'monthly') {
      const months = (min.getFullYear() - anchor.getFullYear()) * 12 + (min.getMonth() - anchor.getMonth());
      return back(Math.floor(months / r.interval));
    }
    return back(Math.floor((min.getFullYear() - anchor.getFullYear()) / r.interval));
  })();

  if (r.freq === 'weekly') {
    // Order by position within a Monday-started week, not by getDay() index —
    // otherwise Sunday (0) would be emitted before Saturday (6) in the same week.
    const weekdays = (r.byWeekday?.length ? [...r.byWeekday] : [anchor.getDay()])
      .sort((a, b) => MONDAY_OFFSET[a] - MONDAY_OFFSET[b]);
    const anchorWeekStart = addDays(anchor, -MONDAY_OFFSET[anchor.getDay()]);
    for (let k = firstStep; k < firstStep + MAX_STEPS; k++) {
      const weekStart = addDays(anchorWeekStart, k * r.interval * 7);
      for (const wd of weekdays) {
        const date = addDays(weekStart, MONDAY_OFFSET[wd]);
        if (date < anchor) continue;
        if (emit(date) === 'stop') return out;
      }
    }
    return out;
  }

  for (let k = firstStep; k < firstStep + MAX_STEPS; k++) {
    let date: Date | null;
    if (r.freq === 'daily') {
      date = addDays(anchor, k * r.interval);
    } else if (r.freq === 'yearly') {
      date = addYearsStrict(anchor, k * r.interval);
    } else if (r.monthlyMode === 'weekday') {
      const weekday = r.byWeekday?.length ? r.byWeekday[0] : anchor.getDay();
      const ordinal = r.weekdayOrdinal ?? 1;
      const monthRef = new Date(anchor.getFullYear(), anchor.getMonth() + k * r.interval, 1);
      date = nthWeekdayOfMonth(monthRef, weekday, ordinal);
      if (date && date < anchor) continue;
    } else {
      date = addMonthsStrict(anchor, k * r.interval);
    }
    if (!date) continue;   // month/year that cannot host this day — skip, don't shift
    if (emit(date) === 'stop') return out;
  }
  return out;
}

/**
 * First occurrence strictly after `afterKey`, or null when the series has ended.
 *
 * `anchorKey` is where the series is measured from. For a `fromCompletion` rule
 * the caller passes the completion date as both anchor and cursor, which is what
 * makes "every 3 days after I finish it" behave differently from a fixed calendar.
 */
export function nextOccurrence(rule: RecurrenceRule, anchorKey: string, afterKey: string): string | null {
  // Ask for a small window starting at the cursor; a handful of results is
  // enough to step over any run of exceptions sitting on the boundary.
  const dates = occurrences(rule, anchorKey, 40, afterKey);
  return dates.find(key => key > afterKey) ?? null;
}

/** Does this rule still have a future occurrence after `afterKey`? */
export const hasFutureOccurrence = (rule: RecurrenceRule, anchorKey: string, afterKey: string): boolean =>
  nextOccurrence(rule, anchorKey, afterKey) !== null;

/** Mark one date as skipped without disturbing the rest of the series (D11). */
export function skipOccurrence(rule: RecurrenceRule, dateKeyToSkip: string): RecurrenceRule {
  const exceptions = new Set(rule.exceptions ?? []);
  exceptions.add(dateKeyToSkip);
  return normalizeRule({ ...rule, exceptions: [...exceptions] });
}

/**
 * RFC 5545 RRULE for calendar export (D17). Returns the value only — callers add
 * the `RRULE:` prefix and pair it with a DTSTART.
 *
 * `fromCompletion` and `skipWeekends` have no RRULE equivalent; they are app
 * behaviours layered on top, so an exported rule describes the calendar dates
 * this app would have produced, not the completion-relative intent.
 */
export function toRRule(rule: RecurrenceRule): string {
  const r = normalizeRule(rule);
  const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const parts = [`FREQ=${r.freq.toUpperCase()}`];
  if (r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.freq === 'weekly' && r.byWeekday?.length) {
    parts.push(`BYDAY=${r.byWeekday.map(d => DAY_CODES[d]).join(',')}`);
  }
  if (r.freq === 'monthly' && r.monthlyMode === 'weekday' && r.byWeekday?.length) {
    parts.push(`BYDAY=${DAY_CODES[r.byWeekday[0]]}`, `BYSETPOS=${r.weekdayOrdinal ?? 1}`);
  }
  if (r.count) parts.push(`COUNT=${r.count}`);
  if (r.until) parts.push(`UNTIL=${r.until.replace(/-/g, '')}T235959Z`);
  return parts.join(';');
}

/**
 * Pieces for a human-readable summary (D16), e.g. "Every Tue and Thu until 31 Dec".
 *
 * Returns i18n keys and variables rather than a finished string so the caller
 * owns wording, weekday names and list joining in the active language.
 */
export interface RuleDescription {
  key: string;
  vars: Record<string, string | number>;
  /** Weekday indexes the caller should render as localized names. */
  weekdays?: number[];
  untilDate?: string;
  count?: number;
}

export function describeRule(rule: RecurrenceRule): RuleDescription {
  const r = normalizeRule(rule);
  const vars: Record<string, string | number> = { n: r.interval };
  let key: string;

  if (r.freq === 'daily') {
    key = r.interval === 1 ? 'rrule.daily' : 'rrule.everyNDays';
  } else if (r.freq === 'weekly') {
    if (r.byWeekday?.length) {
      key = r.interval === 1 ? 'rrule.weeklyOn' : 'rrule.everyNWeeksOn';
    } else {
      key = r.interval === 1 ? 'rrule.weekly' : 'rrule.everyNWeeks';
    }
  } else if (r.freq === 'monthly') {
    key = r.monthlyMode === 'weekday'
      ? (r.weekdayOrdinal === -1 ? 'rrule.monthlyLastWeekday' : 'rrule.monthlyNthWeekday')
      : (r.interval === 1 ? 'rrule.monthly' : 'rrule.everyNMonths');
    if (r.monthlyMode === 'weekday') vars.ordinal = r.weekdayOrdinal ?? 1;
  } else {
    key = r.interval === 1 ? 'rrule.yearly' : 'rrule.everyNYears';
  }

  return {
    key,
    vars,
    weekdays: r.byWeekday,
    untilDate: r.until,
    count: r.count,
  };
}
