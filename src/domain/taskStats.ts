import type { GTDTask, Project } from '../types.ts';
import { isCompleted, isOpen } from './taskStatus.ts';

/**
 * What the task record can honestly say about how the work went (section O).
 *
 * Every figure here is derived from data the app already keeps, except the
 * postpone counter, which nothing was recording — see `postponedCount`.
 */

/** O7 — completions per hour of the day, from `completedAt`. */
export function completionByHour(tasks: GTDTask[]): number[] {
  const hours = new Array(24).fill(0);
  for (const task of tasks) {
    if (!isCompleted(task) || !task.completedAt) continue;
    const at = new Date(task.completedAt);
    if (Number.isNaN(at.getTime())) continue;
    hours[at.getHours()] += 1;
  }
  return hours;
}

/** The busiest stretch of the day, as a start hour and its share of the total. */
export function peakHour(hours: number[]): { hour: number; count: number } | null {
  const total = hours.reduce((sum, n) => sum + n, 0);
  if (!total) return null;
  let best = 0;
  for (let hour = 1; hour < hours.length; hour++) if (hours[hour] > hours[best]) best = hour;
  return { hour: best, count: hours[best] };
}

export interface LatenessStats {
  /** Tasks that had a date to be judged against and were finished. */
  measured: number;
  /** Of those, how many were finished after that date. */
  late: number;
  /** Mean days late across the late ones — 0 when nothing was late. */
  averageDaysLate: number;
}

/**
 * O8 — how far past its date work tends to land.
 *
 * Measured against the deadline when there is one, otherwise the due date: the
 * deadline is the promise, the due date is only the plan. Early completions are
 * counted in `measured` but never as negative lateness, or one task finished a
 * month early would erase a genuine pattern of running late.
 */
export function latenessStats(tasks: GTDTask[]): LatenessStats {
  let measured = 0;
  let late = 0;
  let totalDays = 0;
  for (const task of tasks) {
    if (!isCompleted(task) || !task.completedAt) continue;
    const target = task.deadline || task.dueDate;
    if (!target) continue;
    measured += 1;
    const finished = task.completedAt.slice(0, 10);
    if (finished <= target) continue;
    late += 1;
    totalDays += daysBetween(target, finished);
  }
  return { measured, late, averageDaysLate: late ? +(totalDays / late).toFixed(1) : 0 };
}

/** Whole days from one 'yyyy-MM-dd' key to another, ignoring clock time. */
function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const start = Date.UTC(fy, fm - 1, fd);
  const end = Date.UTC(ty, tm - 1, td);
  return Math.round((end - start) / 86_400_000);
}

/**
 * O9 — the postpone counter for a due-date change.
 *
 * Only a move *forward* counts. Pulling a task earlier, giving it a first date,
 * or clearing one are not acts of putting it off, and counting them would turn
 * the number into noise.
 */
export function postponedCount(task: GTDTask, nextDueDate: string | undefined): number {
  const current = task.postponedCount ?? 0;
  if (!task.dueDate || !nextDueDate) return current;
  return nextDueDate > task.dueDate ? current + 1 : current;
}

export interface ProjectStat {
  project: Project;
  open: number;
  done: number;
  overdue: number;
  /** Share of finished work, 0-100; cancelled tasks are in neither half. */
  percent: number;
}

/** O6 — per-project totals, ordered by what needs attention first. */
export function projectStats(tasks: GTDTask[], projects: Project[], todayKey: string): ProjectStat[] {
  return projects.map(project => {
    const mine = tasks.filter(task => task.projectId === project.id);
    const open = mine.filter(isOpen);
    const done = mine.filter(isCompleted);
    const tracked = open.length + done.length;
    return {
      project,
      open: open.length,
      done: done.length,
      overdue: open.filter(task => !!task.dueDate && task.dueDate < todayKey).length,
      percent: tracked ? Math.round((done.length / tracked) * 100) : 0,
    };
  }).sort((a, b) => b.overdue - a.overdue || b.open - a.open || a.project.title.localeCompare(b.project.title));
}

export interface FocusStats {
  /** Pomodoros recorded against tasks. */
  pomodoros: number;
  /** Minutes the timer actually booked, as opposed to minutes estimated. */
  minutes: number;
  /** Tasks that have any recorded focus time. */
  tasks: number;
}

/** O19 — what the focus timer accumulated, which nothing was surfacing. */
export function focusStats(tasks: GTDTask[]): FocusStats {
  let pomodoros = 0;
  let minutes = 0;
  let touched = 0;
  for (const task of tasks) {
    const p = task.completedPomodoros ?? 0;
    const m = task.actualMinutes ?? 0;
    if (!p && !m) continue;
    pomodoros += p;
    minutes += m;
    touched += 1;
  }
  return { pomodoros, minutes, tasks: touched };
}

/** O9 — the tasks most often pushed forward, worst first. */
export function mostPostponed(tasks: GTDTask[], limit = 3): GTDTask[] {
  return tasks
    .filter(task => (task.postponedCount ?? 0) > 0 && task.status !== 'trash')
    .sort((a, b) => (b.postponedCount ?? 0) - (a.postponedCount ?? 0))
    .slice(0, limit);
}

/** Total number of postponements on record. */
export const totalPostponements = (tasks: GTDTask[]): number =>
  tasks.reduce((sum, task) => sum + (task.status === 'trash' ? 0 : task.postponedCount ?? 0), 0);
