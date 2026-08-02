import type { SwipeAction, UiPrefs } from '../types.ts';

/**
 * Rules behind the appearance and formatting settings (section M).
 *
 * The values themselves live in the store; everything that *derives* from them
 * is here, so the day boundary and the clock format can be tested without a
 * browser.
 */

export const DEFAULT_UI_PREFS: UiPrefs = {
  amoled: false,
  accent: 'default',
  fontScale: 1,
  density: 'comfortable',
  reduceMotion: false,
  haptics: true,
  clock: 'auto',
  dateFormat: 'auto',
  startView: 'home',
  dayStartHour: 0,
  // The gestures the app shipped with; changing the default would retrain
  // fingers that already know what a swipe does.
  swipeRight: 'complete',
  swipeLeft: 'delete',
};

/** Every action a swipe can be bound to, in the order the settings list them. */
export const SWIPE_ACTIONS: SwipeAction[] = ['complete', 'today', 'tomorrow', 'someday', 'delete', 'none'];

/** Selectable accents (M6). Each carries a dark-theme variant, because a colour
 *  readable on white is rarely readable on near-black. */
export const ACCENTS: Record<string, { light: string; dark: string }> = {
  default: { light: '#6659e8', dark: '#9a8cff' },
  ocean:   { light: '#0f7fbf', dark: '#5cb8ec' },
  forest:  { light: '#2f8f5b', dark: '#5fc98d' },
  amber:   { light: '#b26a00', dark: '#f0ad3c' },
  rose:    { light: '#c23f6b', dark: '#f177a1' },
  slate:   { light: '#4a5568', dark: '#9aa5b8' },
};

export const FONT_SCALES = [0.9, 1, 1.15, 1.3] as const;

/** Repair anything missing or out of range in a stored/imported prefs object. */
export function normalizeUiPrefs(value: unknown): UiPrefs {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<UiPrefs>;
  const scale = Number(raw.fontScale);
  const hour = Number(raw.dayStartHour);
  return {
    amoled: raw.amoled === true,
    accent: typeof raw.accent === 'string' && raw.accent in ACCENTS ? raw.accent : 'default',
    fontScale: (FONT_SCALES as readonly number[]).includes(scale) ? scale : 1,
    density: raw.density === 'compact' ? 'compact' : 'comfortable',
    reduceMotion: raw.reduceMotion === true,
    haptics: raw.haptics !== false,
    clock: raw.clock === '12h' || raw.clock === '24h' ? raw.clock : 'auto',
    dateFormat: raw.dateFormat === 'dmy' || raw.dateFormat === 'mdy' || raw.dateFormat === 'ymd' ? raw.dateFormat : 'auto',
    startView: raw.startView === 'calendar' || raw.startView === 'manage' ? raw.startView : 'home',
    // A "day" starting at noon would be nonsense; the small hours are the point.
    dayStartHour: Number.isInteger(hour) && hour >= 0 && hour <= 6 ? hour : 0,
    swipeRight: swipeAction(raw.swipeRight, 'complete'),
    swipeLeft: swipeAction(raw.swipeLeft, 'delete'),
  };
}

const swipeAction = (value: unknown, fallback: SwipeAction): SwipeAction =>
  SWIPE_ACTIONS.includes(value as SwipeAction) ? value as SwipeAction : fallback;

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * M13 — which calendar day a moment belongs to.
 *
 * With a day start of 4am, anything before 04:00 still counts as the previous
 * day: someone finishing at 1am is having a late night, not an early morning,
 * and their task list should not have rolled over underneath them.
 */
export function dayKey(date: Date, dayStartHour = 0): string {
  const shifted = new Date(date.getTime());
  if (dayStartHour > 0 && shifted.getHours() < dayStartHour) shifted.setDate(shifted.getDate() - 1);
  return `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}-${pad(shifted.getDate())}`;
}

/** Does this language write times as 12-hour by default? */
const langPrefers12h = (lang: string) => lang === 'en';

/** M10 — 'HH:MM' or 'h:MM AM', from a minute offset within the day. */
export function formatClockWith(minutes: number, lang: string, clock: UiPrefs['clock']): string {
  const value = ((minutes % 1440) + 1440) % 1440;
  const hour = Math.floor(value / 60);
  const minute = pad(value % 60);
  const use12 = clock === '12h' || (clock === 'auto' && langPrefers12h(lang));
  if (!use12) return `${pad(hour)}:${minute}`;
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** M11 — a date-fns pattern for the chosen order. */
export function datePattern(lang: string, format: UiPrefs['dateFormat']): string {
  const resolved = format === 'auto' ? (lang === 'en' ? 'mdy' : lang === 'ja' ? 'ymd' : 'dmy') : format;
  return resolved === 'mdy' ? 'MMM d, yyyy' : resolved === 'ymd' ? 'yyyy-MM-dd' : 'd MMM yyyy';
}
