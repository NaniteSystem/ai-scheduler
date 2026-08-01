import type { GTDTask, Session } from '../types.ts';
import { isOpen } from './taskStatus.ts';

/**
 * What a single day's calendar looks like: which blocks collide (B19), where the
 * gaps are (B20), and what to do with yesterday's leftovers (B15).
 *
 * All of it works in minutes from midnight, so nothing here has to reason about
 * time zones or Date arithmetic.
 */

export interface Span { start: number; end: number }

/** Minute offset of a session's start; all-day blocks have no position. */
const startMinute = (session: Session): number => session.startHour * 60 + (session.startMinute || 0);

export const sessionSpan = (session: Session): Span => ({
  start: startMinute(session),
  end: startMinute(session) + Math.max(0, session.durationMinutes),
});

/** Timed, still-live blocks on one date, earliest first. */
export function timedSessions(sessions: Session[], dateKey: string): Session[] {
  return sessions
    .filter(session => session.date === dateKey && !session.allDay && session.durationMinutes > 0)
    .sort((a, b) => startMinute(a) - startMinute(b));
}

/**
 * B19 — ids of blocks that overlap at least one other block.
 *
 * Touching edges do not count: a block ending at 10:00 and the next starting at
 * 10:00 is a tidy back-to-back plan, not a double booking.
 */
export function overlappingIds(sessions: Session[], dateKey: string): Set<string> {
  const items = timedSessions(sessions, dateKey).map(session => ({ id: session.id, ...sessionSpan(session) }));
  const clashing = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      // Sorted by start: once one block starts at or after this one ends, so do
      // all the rest, and there is nothing further to compare against.
      if (items[j].start >= items[i].end) break;
      clashing.add(items[i].id);
      clashing.add(items[j].id);
    }
  }
  return clashing;
}

/** Does `candidate` collide with anything already on that date, ignoring itself? */
export function conflictsWith(sessions: Session[], dateKey: string, candidate: Span, ignoreId?: string): Session[] {
  return timedSessions(sessions, dateKey).filter(session => {
    if (session.id === ignoreId) return false;
    const span = sessionSpan(session);
    return candidate.start < span.end && candidate.end > span.start;
  });
}

/**
 * B20 — the gaps left in a day.
 *
 * Overlapping and back-to-back blocks are merged before the gaps are read off,
 * so two colliding meetings do not conjure a free window between them.
 */
export function freeWindows(
  sessions: Session[],
  dateKey: string,
  window: Span,
  minMinutes = 30,
): Span[] {
  const busy = timedSessions(sessions, dateKey)
    .map(sessionSpan)
    .filter(span => span.end > window.start && span.start < window.end)
    .sort((a, b) => a.start - b.start);

  const merged: Span[] = [];
  for (const span of busy) {
    const last = merged[merged.length - 1];
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ ...span });
  }

  const gaps: Span[] = [];
  let cursor = window.start;
  for (const span of merged) {
    if (span.start - cursor >= minMinutes) gaps.push({ start: cursor, end: span.start });
    cursor = Math.max(cursor, span.end);
  }
  if (window.end - cursor >= minMinutes) gaps.push({ start: cursor, end: window.end });
  return gaps;
}

/**
 * B15 — carry unfinished work forward to today.
 *
 * Only the due date moves. A start date, a deadline and any scheduled calendar
 * time stay where the user put them: rolling a deadline forward would quietly
 * erase the very thing that made the task late.
 *
 * This deliberately does not touch `postponedCount` (O9). That counter measures
 * how often *the user* puts something off; an automatic daily carry-forward
 * would add one every morning and drown the signal it exists to show.
 */
export function rolloverOverdue(tasks: GTDTask[], todayKey: string, now: Date = new Date()): GTDTask[] {
  const timestamp = now.toISOString();
  let changed = false;
  const next = tasks.map(task => {
    if (!isOpen(task) || !task.dueDate || task.dueDate >= todayKey) return task;
    // A task with its own calendar reservation is already placed in time; moving
    // its due date would put the two out of step.
    if (task.status === 'scheduled' || task.scheduledDate) return task;
    changed = true;
    return { ...task, dueDate: todayKey, updatedAt: timestamp };
  });
  return changed ? next : tasks;
}

/** How many tasks a rollover would move — for the setting's explanatory line. */
export function overdueCount(tasks: GTDTask[], todayKey: string): number {
  return tasks.filter(task =>
    isOpen(task) && !!task.dueDate && task.dueDate < todayKey
    && task.status !== 'scheduled' && !task.scheduledDate).length;
}
