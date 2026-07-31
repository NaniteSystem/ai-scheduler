import { useStore } from '../store';
import { dayKey } from '../domain/uiPrefs';

/**
 * "Today", as the user has defined it (M13).
 *
 * Every screen has to agree on this. If some lists rolled over at midnight and
 * others at the configured hour, the app would contradict itself every night
 * between the two — so this is the single answer they all ask for.
 */
export function todayKey(now: Date = new Date()): string {
  return dayKey(now, useStore.getState().uiPrefs.dayStartHour);
}
