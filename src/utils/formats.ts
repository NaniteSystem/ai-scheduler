import { format } from 'date-fns';
import type { Locale } from 'date-fns';
import { useStore } from '../store';
import { datePattern, formatClockWith } from '../domain/uiPrefs';

/**
 * Display formats that honour the user's choices (M10/M11).
 *
 * The preference is read from the store here rather than passed in, so the
 * hundred-odd call sites that only ever wanted "a date" keep their signatures
 * and cannot drift out of step with each other.
 */

/** Full date — "28 Jul 2026", "Jul 28, 2026" or "2026-07-28" (M11). */
export function formatFullDate(date: Date, locale?: Locale): string {
  const { uiPrefs, lang } = useStore.getState();
  return format(date, datePattern(lang, uiPrefs.dateFormat), { locale });
}

/** Clock text for a minute offset within the day (M10). */
export function formatTime(minutes: number): string {
  const { uiPrefs, lang } = useStore.getState();
  return formatClockWith(minutes, lang, uiPrefs.clock);
}
