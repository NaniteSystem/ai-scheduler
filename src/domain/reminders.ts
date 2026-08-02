import type { GTDTask, Session } from '../types.ts';
import { isOpen } from './taskStatus.ts';

/**
 * When a task's or session's reminders should fire.
 *
 * Kept separate from the notification layer so the scheduling rules — quiet
 * hours, "don't fire in the past", deadline warnings — are testable without a
 * device attached.
 */

/** Fallback time of day for a task that has a due date but no due time. */
export const DEFAULT_DUE_TIME = '09:00';

/** Offsets offered in the UI, in minutes before the due time. */
export const REMINDER_OFFSETS = [0, 5, 15, 30, 60, 120, 24 * 60, 2 * 24 * 60] as const;

/** Snooze durations offered on the notification (C8). */
export const SNOOZE_MINUTES = [5, 10, 30, 60] as const;

/** C25 — how often an unfinished reminder repeats; 0 is off. */
export const NAG_INTERVALS = [0, 10, 30, 60] as const;
/** Enough to be hard to sleep through, few enough to stop being a punishment. */
export const NAG_REPEATS = 3;

/**
 * C25 — follow-up times for a reminder that has not been acted on.
 *
 * Nothing here knows whether the task was done: the whole reminder set is
 * rebuilt from scratch on every change, so finishing a task removes its
 * follow-ups on the next sync. That is also why these are scheduled ahead of
 * time rather than "kept alive" by anything running in the background.
 */
export function naggingReminders(base: Date, everyMinutes: number, now: Date = new Date()): Date[] {
  if (!everyMinutes || everyMinutes <= 0) return [];
  const out: Date[] = [];
  for (let i = 1; i <= NAG_REPEATS; i++) {
    const at = new Date(base.getTime() + i * everyMinutes * 60_000);
    if (at.getTime() > now.getTime()) out.push(at);
  }
  return out;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Combine a 'yyyy-MM-dd' and an 'HH:MM' into a local Date. */
export function atTime(dateKey: string, time?: string): Date | null {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return null;
  const match = TIME_PATTERN.exec(time || DEFAULT_DUE_TIME);
  if (!match) return null;
  return new Date(y, m - 1, d, Number(match[1]), Number(match[2]), 0, 0);
}

/** The moment a task is due, or null when it has no date at all. */
export function taskDueAt(task: GTDTask): Date | null {
  if (!task.dueDate) return null;
  return atTime(task.dueDate, task.dueTime);
}

export interface PlannedReminder {
  at: Date;
  /** Minutes before the due time; null for a standalone absolute reminder. */
  offset: number | null;
}

/**
 * Every reminder a task should fire from `now` onwards, earliest first.
 *
 * Past reminders are dropped rather than fired late: a notification for a time
 * that has already gone by is noise, and on Android a backdated alarm fires
 * immediately, which reads as a bug.
 */
export function taskReminders(task: GTDTask, now: Date = new Date()): PlannedReminder[] {
  if (!isOpen(task)) return [];
  const out: PlannedReminder[] = [];
  const dueAt = taskDueAt(task);

  if (dueAt) {
    for (const offset of new Set(task.reminders ?? [])) {
      if (!Number.isFinite(offset) || offset < 0) continue;
      out.push({ at: new Date(dueAt.getTime() - offset * 60_000), offset });
    }
  }
  if (task.remindAt) {
    const at = new Date(task.remindAt);
    if (!Number.isNaN(at.getTime())) out.push({ at, offset: null });
  }

  return out
    .filter(r => r.at.getTime() > now.getTime())
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** When a session's single relative reminder fires, or null if it has none. */
export function sessionReminder(session: Session, now: Date = new Date()): Date | null {
  if (session.reminderMinutes == null || session.reminderMinutes < 0) return null;
  if (session.status === 'done') return null;
  // All-day blocks have no start time, so anchor their reminder on the morning.
  const base = session.allDay
    ? atTime(session.date, DEFAULT_DUE_TIME)
    : atTime(session.date, `${String(session.startHour).padStart(2, '0')}:${String(session.startMinute || 0).padStart(2, '0')}`);
  if (!base) return null;
  const at = new Date(base.getTime() - session.reminderMinutes * 60_000);
  return at.getTime() > now.getTime() ? at : null;
}

/**
 * Tasks whose deadline is approaching (C26), within `daysAhead` and not yet due.
 *
 * Distinct from a reminder: it warns that time is running out, which is what
 * people actually miss when a task has no reminder set at all.
 */
export function deadlineWarnings(tasks: GTDTask[], daysAhead: number, now: Date = new Date()): { task: GTDTask; at: Date }[] {
  if (daysAhead <= 0) return [];
  const out: { task: GTDTask; at: Date }[] = [];
  for (const task of tasks) {
    if (!isOpen(task)) continue;
    const dueAt = taskDueAt(task);
    if (!dueAt) continue;
    const at = new Date(dueAt.getTime() - daysAhead * 24 * 60 * 60_000);
    if (at.getTime() > now.getTime()) out.push({ task, at });
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** True when `at` falls inside the quiet-hours window (which may wrap midnight). */
export function inQuietHours(
  at: Date,
  prefs: { quietEnabled: boolean; quietStart: string; quietEnd: string },
): boolean {
  if (!prefs.quietEnabled) return false;
  const parse = (value: string) => {
    const match = TIME_PATTERN.exec(value);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  };
  const start = parse(prefs.quietStart);
  const end = parse(prefs.quietEnd);
  if (start == null || end == null || start === end) return false;
  const minute = at.getHours() * 60 + at.getMinutes();
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

/**
 * Next occurrence of a daily 'HH:MM' summary strictly after `now`.
 * Used for the morning plan and the evening review (C5/C6).
 */
export function nextDailyAt(time: string, now: Date = new Date()): Date | null {
  const match = TIME_PATTERN.exec(time);
  if (!match) return null;
  const at = new Date(now);
  at.setHours(Number(match[1]), Number(match[2]), 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return at;
}

/** Tasks that belong in a given day's plan summary. */
export function tasksDueOn(tasks: GTDTask[], dateKey: string): GTDTask[] {
  return tasks.filter(task =>
    isOpen(task)
    && (task.dueDate === dateKey || task.todayFocusDate === dateKey));
}

/** Open tasks whose due date has already passed — the evening rollover list. */
export function overdueTasks(tasks: GTDTask[], dateKey: string): GTDTask[] {
  return tasks.filter(task =>
    isOpen(task)
    && !!task.dueDate && task.dueDate < dateKey);
}
