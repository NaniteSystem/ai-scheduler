import type { Lang } from '../i18n';
import { formatClockWith } from '../domain/uiPrefs.ts';

/**
 * Locale-appropriate compact clock text for a minute offset within a day.
 *
 * Kept as the pure, language-only form: callers that want the user's 12/24-hour
 * choice applied use `utils/formats.formatTime`, which reads the preference.
 */
export function formatClock(minutes: number, lang: Lang): string {
  return formatClockWith(minutes, lang, 'auto');
}
