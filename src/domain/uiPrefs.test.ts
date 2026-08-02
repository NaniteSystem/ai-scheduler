import assert from 'node:assert/strict';
import { ACCENTS, DEFAULT_UI_PREFS, datePattern, dayKey, formatClockWith, normalizeUiPrefs } from './uiPrefs.ts';

// ── Defaults are the "nothing chosen yet" state ──
assert.deepEqual(normalizeUiPrefs(undefined), DEFAULT_UI_PREFS);
assert.deepEqual(normalizeUiPrefs({}), DEFAULT_UI_PREFS);
assert.deepEqual(normalizeUiPrefs(null), DEFAULT_UI_PREFS);
assert.deepEqual(normalizeUiPrefs('nonsense'), DEFAULT_UI_PREFS);
assert.equal(DEFAULT_UI_PREFS.haptics, true, 'vibration is on until switched off');

// ── Repair of bad or hostile values ──
{
  const fixed = normalizeUiPrefs({
    amoled: 'yes', accent: 'chartreuse', fontScale: 99, density: 'roomy',
    reduceMotion: 1, haptics: 0, clock: '36h', dateFormat: 'stardate',
    startView: 'settings', dayStartHour: 13,
  });
  assert.equal(fixed.amoled, false, 'only a real boolean turns it on');
  assert.equal(fixed.accent, 'default', 'an unknown accent falls back');
  assert.equal(fixed.fontScale, 1);
  assert.equal(fixed.density, 'comfortable');
  assert.equal(fixed.reduceMotion, false);
  assert.equal(fixed.haptics, true, 'only an explicit false disables it');
  assert.equal(fixed.clock, 'auto');
  assert.equal(fixed.dateFormat, 'auto');
  assert.equal(fixed.startView, 'home');
  // A day starting at 13:00 is not a day start, it is a bug.
  assert.equal(fixed.dayStartHour, 0);
}
{
  const kept = normalizeUiPrefs({
    amoled: true, accent: 'ocean', fontScale: 1.3, density: 'compact',
    reduceMotion: true, haptics: false, clock: '12h', dateFormat: 'ymd',
    startView: 'calendar', dayStartHour: 4,
  });
  assert.deepEqual(kept, {
    amoled: true, accent: 'ocean', fontScale: 1.3, density: 'compact',
    reduceMotion: true, haptics: false, clock: '12h', dateFormat: 'ymd',
    startView: 'calendar', dayStartHour: 4,
    swipeRight: 'complete', swipeLeft: 'delete',
  });
}
assert.equal(normalizeUiPrefs({ dayStartHour: 6 }).dayStartHour, 6, 'the top of the range is allowed');
assert.equal(normalizeUiPrefs({ dayStartHour: 7 }).dayStartHour, 0, 'past it is not');
assert.equal(normalizeUiPrefs({ dayStartHour: 3.5 }).dayStartHour, 0, 'whole hours only');
assert.equal(normalizeUiPrefs({ fontScale: 1.15 }).fontScale, 1.15);

// Every accent has both variants — a missing dark value would render invisible.
for (const [name, pair] of Object.entries(ACCENTS)) {
  assert.match(pair.light, /^#[0-9a-f]{6}$/i, `${name} light`);
  assert.match(pair.dark, /^#[0-9a-f]{6}$/i, `${name} dark`);
}

// ── M13: the day boundary ──
const at = (h: number, m = 0) => new Date(2026, 6, 28, h, m);
assert.equal(dayKey(at(9)), '2026-07-28', 'midnight boundary by default');
assert.equal(dayKey(at(0, 30)), '2026-07-28');
assert.equal(dayKey(at(9), 4), '2026-07-28');
// The point of the setting: 1am belongs to the night that just happened.
assert.equal(dayKey(at(1, 30), 4), '2026-07-27');
assert.equal(dayKey(at(3, 59), 4), '2026-07-27');
assert.equal(dayKey(at(4, 0), 4), '2026-07-28', 'the boundary itself starts the new day');
// Month and year rollover through the shift.
assert.equal(dayKey(new Date(2026, 7, 1, 2, 0), 4), '2026-07-31');
assert.equal(dayKey(new Date(2027, 0, 1, 2, 0), 4), '2026-12-31');

// ── M10: clock ──
assert.equal(formatClockWith(9 * 60 + 5, 'ru', 'auto'), '09:05');
assert.equal(formatClockWith(9 * 60 + 5, 'en', 'auto'), '9:05 AM', 'English defaults to 12-hour');
assert.equal(formatClockWith(9 * 60 + 5, 'en', '24h'), '09:05', 'the choice overrides the language');
assert.equal(formatClockWith(13 * 60, 'ru', '12h'), '1:00 PM');
assert.equal(formatClockWith(0, 'en', '12h'), '12:00 AM', 'midnight is 12 AM, not 0 AM');
assert.equal(formatClockWith(12 * 60, 'en', '12h'), '12:00 PM', 'noon is 12 PM');
assert.equal(formatClockWith(23 * 60 + 59, 'ru', '24h'), '23:59');
// Out-of-range minutes wrap instead of producing nonsense.
assert.equal(formatClockWith(1440, 'ru', '24h'), '00:00');
assert.equal(formatClockWith(-60, 'ru', '24h'), '23:00');

// ── M11: date order ──
assert.equal(datePattern('en', 'auto'), 'MMM d, yyyy');
assert.equal(datePattern('ru', 'auto'), 'd MMM yyyy');
assert.equal(datePattern('ja', 'auto'), 'yyyy-MM-dd');
assert.equal(datePattern('en', 'dmy'), 'd MMM yyyy', 'an explicit choice wins over the language');
assert.equal(datePattern('ru', 'mdy'), 'MMM d, yyyy');
assert.equal(datePattern('ja', 'dmy'), 'd MMM yyyy');

// ── Swipe actions (K18) ──
{
  // Defaults preserve the gestures the app shipped with.
  assert.equal(DEFAULT_UI_PREFS.swipeRight, 'complete');
  assert.equal(DEFAULT_UI_PREFS.swipeLeft, 'delete');
  assert.equal(normalizeUiPrefs({}).swipeRight, 'complete');
  assert.equal(normalizeUiPrefs({}).swipeLeft, 'delete');
  // A chosen action survives; nonsense falls back rather than disabling the gesture.
  assert.equal(normalizeUiPrefs({ swipeRight: 'today' }).swipeRight, 'today');
  assert.equal(normalizeUiPrefs({ swipeLeft: 'none' }).swipeLeft, 'none');
  assert.equal(normalizeUiPrefs({ swipeRight: 'launch-rocket' }).swipeRight, 'complete');
  assert.equal(normalizeUiPrefs({ swipeLeft: 42 }).swipeLeft, 'delete');
  // Both directions may carry the same action — odd, but the user's business.
  assert.equal(normalizeUiPrefs({ swipeRight: 'delete', swipeLeft: 'delete' }).swipeRight, 'delete');
}

console.log('uiPrefs.test.ts ✓');
