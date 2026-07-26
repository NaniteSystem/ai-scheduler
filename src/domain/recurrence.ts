import { addDays, format } from 'date-fns';
import type { RecurrenceRule, Session } from '../types.ts';
import { createId } from './id.ts';
import { fromLegacyPattern, occurrences, parseKey } from './recurrenceRule.ts';

// Recurring session series are materialized ~8 weeks at creation time and
// otherwise just stop — the user sees no signal that "every Monday" quietly ran
// out. This keeps each series topped up to a rolling horizon.

const HORIZON_DAYS = 60;          // keep each series filled this far into the future
const REFILL_THRESHOLD_DAYS = 21; // only bother extending once the tail is closer than this

/** The rule a session's series repeats by, upgrading a legacy pattern on the fly. */
export function sessionRule(session: Session): RecurrenceRule | undefined {
  if (session.recurrenceRule) return session.recurrenceRule;
  if (session.recurrence) return fromLegacyPattern(session.recurrence);
  return undefined;
}

/**
 * Returns NEW sessions to append so every active recurring series reaches the
 * rolling horizon. Pure and idempotent — safe to call on every load.
 *
 * Unlike the flat-pattern version this understands weekday sets and intervals,
 * so series that used to be skipped as unrepresentable now extend correctly, and
 * a series with an `until`/`count` bound stops instead of running forever.
 */
export function extendRecurringSeries(
  sessions: Session[],
  today: Date = new Date(),
  idFactory: (prefix: string) => string = createId,
): Session[] {
  const bySeries = new Map<string, Session[]>();
  for (const s of sessions) {
    if (!s.seriesId || !sessionRule(s)) continue;
    (bySeries.get(s.seriesId) ?? bySeries.set(s.seriesId, []).get(s.seriesId)!).push(s);
  }

  const todayKey = format(today, 'yyyy-MM-dd');
  const refillBy = format(addDays(today, REFILL_THRESHOLD_DAYS), 'yyyy-MM-dd');
  const horizonKey = format(addDays(today, HORIZON_DAYS), 'yyyy-MM-dd');
  const added: Session[] = [];

  for (const group of bySeries.values()) {
    if (group.length < 2) continue; // a single instance isn't a materialized series yet
    const sorted = [...group].sort((a, b) => a.date.localeCompare(b.date));
    const last = sorted.at(-1)!;
    if (last.date < todayKey || last.date >= refillBy) continue; // lapsed, or not close to running out

    const anchor = last.seriesAnchor || sorted[0].date;
    const existing = new Set(group.map(s => s.date));
    // Legacy 'custom' series never recorded which weekdays the user picked, but
    // the occurrences they already produced do. Recover the set from the group
    // rather than guessing a single weekday from the tail.
    const rule = !last.recurrenceRule && last.recurrence === 'custom'
      ? { freq: 'weekly' as const, interval: 1, byWeekday: [...new Set(sorted.map(s => parseKey(s.date).getDay()))].sort((a, b) => a - b) }
      : sessionRule(last)!;

    // Ask the rule for dates from the tail onwards rather than stepping blindly:
    // this is what respects weekday sets, intervals, exceptions and series bounds.
    for (const date of occurrences(rule, anchor, 200, last.date)) {
      if (date > horizonKey) break;
      if (existing.has(date)) continue;
      added.push({
        ...last,
        id: idFactory('session'),
        date,
        status: 'planned',
        progressLog: undefined,
        seriesAnchor: anchor,
      });
    }
  }
  return added;
}
