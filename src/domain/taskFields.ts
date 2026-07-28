import type { GTDTask } from '../types.ts';
import { isOpen } from './taskStatus.ts';

/**
 * Semantics of the task fields the editor writes: length limits (A29), the
 * start date that defers a task (A15) and the deadline that is separate from
 * the planned due date (A16).
 */

/** Free-text limits. Long enough for a real sentence, short enough to stay a title. */
export const TITLE_MAX = 200;
export const NOTES_MAX = 5000;

/**
 * Cut text to `max` characters.
 *
 * Counting is by code point, not UTF-16 unit: `String.prototype.slice` would cut
 * an emoji or any astral character in half and leave a lone surrogate behind.
 */
export function clampText(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length <= max ? value : chars.slice(0, max).join('');
}

/** Code-point length, so the counter agrees with what `clampText` allows. */
export const textLength = (value: string): number => Array.from(value).length;

/** The earliest date this task actually comes due, planned or hard. */
function firstDueKey(task: GTDTask): string | undefined {
  const dates = [task.dueDate, task.deadline].filter(Boolean) as string[];
  return dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : undefined;
}

/**
 * A15 — is the task still waiting for its start date?
 *
 * A deferred task is hidden from the action lists, so the rule has one guard: a
 * start date never hides a task that is already due. "Hide until the 10th" on
 * something due the 1st would make the task vanish exactly when it matters.
 */
export function isDeferred(task: GTDTask, todayKey: string): boolean {
  if (!task.startDate || task.startDate <= todayKey) return false;
  const due = firstDueKey(task);
  return !(due && due <= todayKey);
}

export type DeadlineState = 'none' | 'overdue' | 'today' | 'soon' | 'later';

/**
 * A16 — how close the hard deadline is.
 *
 * Kept separate from `dueDate`: the due date is when you plan to do the work,
 * the deadline is when it stops being worth doing. A finished task has neither.
 */
export function deadlineState(task: GTDTask, todayKey: string, soonDays = 3): DeadlineState {
  if (!task.deadline || !isOpen(task)) return 'none';
  if (task.deadline < todayKey) return 'overdue';
  if (task.deadline === todayKey) return 'today';
  return task.deadline <= addDays(todayKey, soonDays) ? 'soon' : 'later';
}

/**
 * Drop drafts whose task no longer exists (A27).
 *
 * A draft outlives the drawer it was typed in, so without this a purged task
 * leaves its unsaved text in storage forever — invisible, unreachable, and
 * still counting against the localStorage quota.
 */
export function pruneDrafts(drafts: Record<string, string>, tasks: GTDTask[]): Record<string, string> {
  const live = new Set(tasks.map(task => task.id));
  const keys = Object.keys(drafts);
  if (keys.every(id => live.has(id))) return drafts;
  return Object.fromEntries(keys.filter(id => live.has(id)).map(id => [id, drafts[id]]));
}

/** Shift a 'yyyy-MM-dd' key by whole days, through a Date so months roll over. */
export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const shifted = new Date(y, m - 1, d + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}-${pad(shifted.getDate())}`;
}
