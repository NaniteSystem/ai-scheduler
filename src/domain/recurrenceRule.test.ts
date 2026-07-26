import assert from 'node:assert/strict';
import {
  describeRule,
  fromLegacyPattern,
  hasFutureOccurrence,
  nextOccurrence,
  normalizeRule,
  occurrences,
  skipOccurrence,
  toRRule,
} from './recurrenceRule.ts';
import type { RecurrenceRule } from '../types.ts';

const rule = (r: Partial<RecurrenceRule> & Pick<RecurrenceRule, 'freq'>): RecurrenceRule =>
  ({ interval: 1, ...r });

// ── D1: daily ──
assert.deepEqual(
  occurrences(rule({ freq: 'daily' }), '2026-07-26', 4),
  ['2026-07-26', '2026-07-27', '2026-07-28', '2026-07-29'],
);

// ── D6: arbitrary interval ──
assert.deepEqual(
  occurrences(rule({ freq: 'daily', interval: 3 }), '2026-07-26', 3),
  ['2026-07-26', '2026-07-29', '2026-08-01'],
);
assert.deepEqual(
  occurrences(rule({ freq: 'weekly', interval: 6 }), '2026-07-26', 3),
  ['2026-07-26', '2026-09-06', '2026-10-18'],
);

// ── D2: weekly on chosen weekdays ──
// 2026-07-26 is a Sunday; Tue+Thu of that week are the 28th and 30th.
assert.deepEqual(
  occurrences(rule({ freq: 'weekly', byWeekday: [2, 4] }), '2026-07-26', 5),
  ['2026-07-28', '2026-07-30', '2026-08-04', '2026-08-06', '2026-08-11'],
);
// Weekday order in the input must not leak into the output order.
assert.deepEqual(
  occurrences(rule({ freq: 'weekly', byWeekday: [4, 2] }), '2026-07-26', 2),
  ['2026-07-28', '2026-07-30'],
);
// Every 2 weeks on Mon/Fri, anchored on a Monday: the off-week is skipped whole.
assert.deepEqual(
  occurrences(rule({ freq: 'weekly', interval: 2, byWeekday: [1, 5] }), '2026-07-27', 4),
  ['2026-07-27', '2026-07-31', '2026-08-10', '2026-08-14'],
);
// No byWeekday → repeat on the anchor's own weekday.
assert.deepEqual(
  occurrences(rule({ freq: 'weekly' }), '2026-07-28', 3),
  ['2026-07-28', '2026-08-04', '2026-08-11'],
);

// ── D7: weekdays / weekends as weekday sets ──
assert.deepEqual(
  occurrences(fromLegacyPattern('weekdays'), '2026-07-31', 4),   // Friday
  ['2026-07-31', '2026-08-03', '2026-08-04', '2026-08-05'],
);
assert.deepEqual(
  occurrences(fromLegacyPattern('weekends'), '2026-07-31', 3),
  ['2026-08-01', '2026-08-02', '2026-08-08'],
);

// ── D3: monthly by day-of-month ──
assert.deepEqual(
  occurrences(rule({ freq: 'monthly' }), '2026-03-15', 3),
  ['2026-03-15', '2026-04-15', '2026-05-15'],
);
// The 31st must skip short months rather than silently sliding to the 28th/30th.
assert.deepEqual(
  occurrences(rule({ freq: 'monthly' }), '2026-01-31', 4),
  ['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31'],
);

// ── D4: monthly by rule ("2nd Tuesday") ──
assert.deepEqual(
  occurrences(rule({ freq: 'monthly', monthlyMode: 'weekday', weekdayOrdinal: 2, byWeekday: [2] }), '2026-07-01', 3),
  ['2026-07-14', '2026-08-11', '2026-09-08'],
);
// Last Friday of the month.
assert.deepEqual(
  occurrences(rule({ freq: 'monthly', monthlyMode: 'weekday', weekdayOrdinal: -1, byWeekday: [5] }), '2026-07-01', 3),
  ['2026-07-31', '2026-08-28', '2026-09-25'],
);
// A 5th weekday exists only in some months; those months are skipped, not clamped.
assert.deepEqual(
  occurrences(rule({ freq: 'monthly', monthlyMode: 'weekday', weekdayOrdinal: 4, byWeekday: [3] }), '2026-07-01', 2),
  ['2026-07-22', '2026-08-26'],
);

// ── D5: yearly ──
assert.deepEqual(
  occurrences(rule({ freq: 'yearly' }), '2026-02-10', 3),
  ['2026-02-10', '2027-02-10', '2028-02-10'],
);
// Feb 29 only recurs in leap years.
assert.deepEqual(
  occurrences(rule({ freq: 'yearly' }), '2028-02-29', 3),
  ['2028-02-29', '2032-02-29', '2036-02-29'],
);

// ── D9: end date ──
assert.deepEqual(
  occurrences(rule({ freq: 'daily', until: '2026-07-29' }), '2026-07-26', 10),
  ['2026-07-26', '2026-07-27', '2026-07-28', '2026-07-29'],
);

// ── D10: occurrence limit ──
assert.deepEqual(
  occurrences(rule({ freq: 'daily', count: 3 }), '2026-07-26', 10),
  ['2026-07-26', '2026-07-27', '2026-07-28'],
);
// count and until together: whichever bites first wins.
assert.equal(occurrences(rule({ freq: 'daily', count: 9, until: '2026-07-28' }), '2026-07-26', 10).length, 3);

// ── D11: skipping one occurrence keeps the series running ──
const skipped = skipOccurrence(rule({ freq: 'daily' }), '2026-07-27');
assert.deepEqual(
  occurrences(skipped, '2026-07-26', 3),
  ['2026-07-26', '2026-07-28', '2026-07-29'],
);
// Skipping is idempotent — the same date twice must not duplicate the exception.
assert.equal(skipOccurrence(skipped, '2026-07-27').exceptions?.length, 1);
// An exception consumes its slot against `count` rather than extending the run.
assert.deepEqual(
  occurrences({ ...skipped, count: 3 }, '2026-07-26', 10),
  ['2026-07-26', '2026-07-28'],
);

// ── D15: shifting off weekends ──
// Anchor Friday; the Sat and Sun occurrences both land on Monday and collapse.
assert.deepEqual(
  occurrences(rule({ freq: 'daily', skipWeekends: true }), '2026-07-31', 3),
  ['2026-07-31', '2026-08-03', '2026-08-04'],
);

// ── nextOccurrence ──
assert.equal(nextOccurrence(rule({ freq: 'daily' }), '2026-07-26', '2026-07-26'), '2026-07-27');
assert.equal(nextOccurrence(rule({ freq: 'weekly', byWeekday: [2, 4] }), '2026-07-26', '2026-07-28'), '2026-07-30');
// A finished series reports no next date instead of looping forever.
assert.equal(nextOccurrence(rule({ freq: 'daily', count: 2 }), '2026-07-26', '2026-07-27'), null);
assert.equal(nextOccurrence(rule({ freq: 'daily', until: '2026-07-27' }), '2026-07-26', '2026-07-27'), null);
assert.equal(hasFutureOccurrence(rule({ freq: 'daily', count: 2 }), '2026-07-26', '2026-07-27'), false);
assert.equal(hasFutureOccurrence(rule({ freq: 'daily' }), '2026-07-26', '2030-01-01'), true);

// ── normalizeRule ──
assert.equal(normalizeRule(rule({ freq: 'daily', interval: 0 })).interval, 1);
assert.equal(normalizeRule(rule({ freq: 'daily', interval: -5 })).interval, 1);
assert.equal(normalizeRule(rule({ freq: 'daily', interval: 1e6 })).interval, 999);
// Out-of-range weekdays are dropped and the rest deduped/sorted.
assert.deepEqual(normalizeRule(rule({ freq: 'weekly', byWeekday: [5, 1, 5, 9, -1] })).byWeekday, [1, 5]);
// A weekday list that is entirely invalid falls back to "anchor's weekday".
assert.equal(normalizeRule(rule({ freq: 'weekly', byWeekday: [9, 12] })).byWeekday, undefined);
assert.equal(normalizeRule(rule({ freq: 'monthly' })).monthlyMode, 'monthday');
assert.equal(normalizeRule(rule({ freq: 'monthly', monthlyMode: 'weekday', weekdayOrdinal: 9 })).weekdayOrdinal, 4);
assert.equal(normalizeRule(rule({ freq: 'monthly', monthlyMode: 'weekday', weekdayOrdinal: -1 })).weekdayOrdinal, -1);
assert.equal(normalizeRule(rule({ freq: 'daily', count: 0 })).count, undefined);

// ── Legacy migration ──
assert.deepEqual(fromLegacyPattern('daily'), { freq: 'daily', interval: 1 });
assert.deepEqual(fromLegacyPattern('weekdays'), { freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5] });
assert.deepEqual(fromLegacyPattern('weekends'), { freq: 'weekly', interval: 1, byWeekday: [0, 6] });
assert.deepEqual(fromLegacyPattern('monthly'), { freq: 'monthly', interval: 1, monthlyMode: 'monthday' });
assert.equal(fromLegacyPattern('custom').freq, 'weekly');
assert.equal(fromLegacyPattern('daily', true).fromCompletion, true);

// ── D17: RRULE ──
assert.equal(toRRule(rule({ freq: 'daily' })), 'FREQ=DAILY');
assert.equal(toRRule(rule({ freq: 'daily', interval: 3 })), 'FREQ=DAILY;INTERVAL=3');
assert.equal(toRRule(rule({ freq: 'weekly', byWeekday: [2, 4] })), 'FREQ=WEEKLY;BYDAY=TU,TH');
assert.equal(
  toRRule(rule({ freq: 'weekly', interval: 2, byWeekday: [1, 5], count: 10 })),
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;COUNT=10',
);
assert.equal(
  toRRule(rule({ freq: 'monthly', monthlyMode: 'weekday', weekdayOrdinal: 2, byWeekday: [2] })),
  'FREQ=MONTHLY;BYDAY=TU;BYSETPOS=2',
);
assert.equal(
  toRRule(rule({ freq: 'yearly', until: '2030-12-31' })),
  'FREQ=YEARLY;UNTIL=20301231T235959Z',
);

// ── D16: description parts ──
assert.equal(describeRule(rule({ freq: 'daily' })).key, 'rrule.daily');
assert.equal(describeRule(rule({ freq: 'daily', interval: 3 })).key, 'rrule.everyNDays');
assert.equal(describeRule(rule({ freq: 'daily', interval: 3 })).vars.n, 3);
assert.equal(describeRule(rule({ freq: 'weekly', byWeekday: [2, 4] })).key, 'rrule.weeklyOn');
assert.deepEqual(describeRule(rule({ freq: 'weekly', byWeekday: [2, 4] })).weekdays, [2, 4]);
assert.equal(describeRule(rule({ freq: 'weekly' })).key, 'rrule.weekly');
assert.equal(describeRule(rule({ freq: 'monthly', monthlyMode: 'weekday', weekdayOrdinal: 2, byWeekday: [2] })).key, 'rrule.monthlyNthWeekday');
assert.equal(describeRule(rule({ freq: 'monthly', monthlyMode: 'weekday', weekdayOrdinal: -1, byWeekday: [5] })).key, 'rrule.monthlyLastWeekday');
assert.equal(describeRule(rule({ freq: 'yearly' })).key, 'rrule.yearly');
assert.equal(describeRule(rule({ freq: 'daily', until: '2026-12-31' })).untilDate, '2026-12-31');
assert.equal(describeRule(rule({ freq: 'daily', count: 10 })).count, 10);

// ── Far-future cursors ──
// An unbounded series must still resolve years past its anchor; expanding from
// the anchor with a fixed budget used to report these as finished.
assert.equal(nextOccurrence(rule({ freq: 'daily' }), '2026-07-26', '2030-01-01'), '2030-01-02');
assert.equal(nextOccurrence(rule({ freq: 'daily', interval: 3 }), '2026-07-26', '2030-01-01'), '2030-01-03');
assert.equal(nextOccurrence(rule({ freq: 'weekly', byWeekday: [1] }), '2026-07-26', '2031-06-10'), '2031-06-16');
assert.equal(nextOccurrence(rule({ freq: 'monthly' }), '2026-03-15', '2035-01-01'), '2035-01-15');
assert.equal(nextOccurrence(rule({ freq: 'yearly' }), '2026-02-10', '2040-01-01'), '2040-02-10');
// Fast-forwarding must not skip past a boundary that falls exactly on the cursor.
assert.equal(nextOccurrence(rule({ freq: 'daily', interval: 7 }), '2026-01-01', '2026-12-31'), '2027-01-07');
// …and must still respect `until` when the cursor sits beyond the end.
assert.equal(nextOccurrence(rule({ freq: 'daily', until: '2027-01-01' }), '2026-07-26', '2030-01-01'), null);

// A minKey window returns the same dates the full expansion would.
assert.deepEqual(
  occurrences(rule({ freq: 'weekly', byWeekday: [2, 4] }), '2026-07-26', 3, '2026-08-04'),
  ['2026-08-04', '2026-08-06', '2026-08-11'],
);

// ── Guard rails ──
// A rule whose every occurrence is excluded must terminate rather than spin.
const allSkipped = { ...rule({ freq: 'daily', count: 3 }), exceptions: ['2026-07-26', '2026-07-27', '2026-07-28'] };
assert.deepEqual(occurrences(allSkipped, '2026-07-26', 10), []);
// A limit of 0 returns nothing without iterating.
assert.deepEqual(occurrences(rule({ freq: 'daily' }), '2026-07-26', 0), []);

console.log('recurrenceRule.test.ts ✓');
