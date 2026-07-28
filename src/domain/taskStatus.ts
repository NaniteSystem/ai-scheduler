import type { GTDStatus, GTDTask } from '../types.ts';

/**
 * The three questions the rest of the app asks about a task's status (A20).
 *
 * Before `cancelled` existed, "not done and not trashed" was written out by hand
 * in twenty-odd places and meant "still open". Adding a second terminal status
 * to that idiom by hand would have leaked abandoned tasks into the scheduler,
 * the reminders, the widget and every list, so the question lives here instead.
 */

/** Statuses a task can hold while there is still work to do. */
export const OPEN_STATUSES: GTDStatus[] = ['inbox', 'next-action', 'scheduled', 'doing', 'someday-maybe'];

/** Statuses the user can pick in the editor, in the order they are offered. */
export const ASSIGNABLE_STATUSES: GTDStatus[] = ['inbox', 'next-action', 'doing', 'someday-maybe', 'done', 'cancelled'];

/** Still actionable: not finished, not abandoned, not deleted, not archived. */
export function isOpen(task: GTDTask): boolean {
  return !isFinished(task) && task.status !== 'trash' && !task.isArchived;
}

/**
 * Over with, one way or the other.
 *
 * `done` and `cancelled` differ in what they say about the outcome, but both
 * mean the task is out of the working set — which is what the lists care about.
 */
export function isFinished(task: GTDTask): boolean {
  return task.status === 'done' || task.status === 'cancelled';
}

/**
 * Finished *successfully*.
 *
 * Statistics, streaks and "done today" counts must use this rather than
 * `isFinished`: abandoning a task is not an accomplishment, and counting it as
 * one would quietly inflate every completion figure in the app.
 */
export function isCompleted(task: GTDTask): boolean {
  return task.status === 'done';
}

/** Work the user has explicitly started. */
export function isDoing(task: GTDTask): boolean {
  return task.status === 'doing';
}
