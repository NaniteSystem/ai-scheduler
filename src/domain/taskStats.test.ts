import assert from 'node:assert/strict';
import {
  completionByHour, focusStats, latenessStats, mostPostponed, peakHour,
  postponedCount, projectStats, totalPostponements,
} from './taskStats.ts';
import type { GTDTask, Project } from '../types.ts';

const task = (id: string, patch: Partial<GTDTask> = {}): GTDTask => ({
  id, title: id, status: 'next-action', priority: 3,
  createdAt: '2026-07-01T00:00:00.000Z', ...patch,
});
const project = (id: string, title: string): Project => ({
  id, title, outcome: '', color: '#000', status: 'active', health: 'unknown',
  createdAt: '2026-07-01T00:00:00.000Z',
});
/** A local-time completion stamp, so the hour buckets are not timezone-dependent. */
const doneAt = (y: number, m: number, d: number, h: number) =>
  new Date(y, m - 1, d, h, 0, 0).toISOString();

// ── O7: time of day ──
{
  const hours = completionByHour([
    task('a', { status: 'done', completedAt: doneAt(2026, 7, 28, 9) }),
    task('b', { status: 'done', completedAt: doneAt(2026, 7, 27, 9) }),
    task('c', { status: 'done', completedAt: doneAt(2026, 7, 26, 22) }),
    task('d', { status: 'next-action', completedAt: doneAt(2026, 7, 26, 3) }),
    task('e', { status: 'cancelled', completedAt: doneAt(2026, 7, 26, 4) }),
    task('f', { status: 'done' }),
    task('g', { status: 'done', completedAt: 'not a date' }),
  ]);
  assert.equal(hours.length, 24);
  assert.equal(hours[9], 2);
  assert.equal(hours[22], 1);
  assert.equal(hours[3], 0, 'unfinished work has no completion hour');
  assert.equal(hours[4], 0, 'abandoned work is not an accomplishment');
  assert.equal(hours.reduce((a, b) => a + b, 0), 3, 'missing and malformed stamps are skipped');
  assert.deepEqual(peakHour(hours), { hour: 9, count: 2 });
}
assert.equal(peakHour(new Array(24).fill(0)), null, 'no data, no peak');

// ── O8: lateness ──
{
  const stats = latenessStats([
    // Two days past the deadline.
    task('a', { status: 'done', deadline: '2026-07-20', completedAt: '2026-07-22T10:00:00.000Z' }),
    // Four days past the due date (no deadline set).
    task('b', { status: 'done', dueDate: '2026-07-10', completedAt: '2026-07-14T10:00:00.000Z' }),
    // On time.
    task('c', { status: 'done', dueDate: '2026-07-15', completedAt: '2026-07-15T10:00:00.000Z' }),
    // Early — measured, but never negative lateness.
    task('d', { status: 'done', dueDate: '2026-08-30', completedAt: '2026-07-01T10:00:00.000Z' }),
    // No date to judge against, and unfinished work.
    task('e', { status: 'done', completedAt: '2026-07-14T10:00:00.000Z' }),
    task('f', { status: 'next-action', dueDate: '2026-07-01' }),
  ]);
  assert.equal(stats.measured, 4);
  assert.equal(stats.late, 2);
  assert.equal(stats.averageDaysLate, 3, '(2 + 4) / 2');
}
{
  // The deadline wins over the due date: it is the promise, not the plan.
  const stats = latenessStats([
    task('a', { status: 'done', dueDate: '2026-07-01', deadline: '2026-07-20', completedAt: '2026-07-21T09:00:00.000Z' }),
  ]);
  assert.equal(stats.late, 1);
  assert.equal(stats.averageDaysLate, 1);
}
assert.deepEqual(latenessStats([]), { measured: 0, late: 0, averageDaysLate: 0 });
{
  // Month boundaries must not confuse the day arithmetic.
  const stats = latenessStats([task('a', { status: 'done', dueDate: '2026-07-30', completedAt: '2026-08-02T10:00:00.000Z' })]);
  assert.equal(stats.averageDaysLate, 3);
}

// ── O9: postponements ──
{
  const t = task('a', { dueDate: '2026-07-20' });
  assert.equal(postponedCount(t, '2026-07-21'), 1, 'pushed forward');
  assert.equal(postponedCount(t, '2026-07-19'), 0, 'pulled earlier is not putting off');
  assert.equal(postponedCount(t, '2026-07-20'), 0, 'unchanged');
  assert.equal(postponedCount(t, undefined), 0, 'clearing the date is not a postponement');
  assert.equal(postponedCount(task('b'), '2026-07-20'), 0, 'a first date is not a postponement');
  // The counter accumulates.
  assert.equal(postponedCount(task('c', { dueDate: '2026-07-20', postponedCount: 4 }), '2026-07-25'), 5);
}
{
  const tasks = [
    task('a', { postponedCount: 5 }),
    task('b', { postponedCount: 2 }),
    task('c'),
    task('d', { postponedCount: 9, status: 'trash' }),
  ];
  assert.deepEqual(mostPostponed(tasks).map(t => t.id), ['a', 'b'], 'deleted tasks do not shame anyone');
  assert.equal(totalPostponements(tasks), 7);
  assert.deepEqual(mostPostponed(tasks, 1).map(t => t.id), ['a']);
  assert.deepEqual(mostPostponed([]), []);
}

// ── O6: per project ──
{
  const projects = [project('p1', 'Launch'), project('p2', 'Home'), project('p3', 'Empty')];
  const stats = projectStats([
    task('a', { projectId: 'p1', status: 'done' }),
    task('b', { projectId: 'p1', dueDate: '2026-07-01' }),
    task('c', { projectId: 'p1', status: 'cancelled' }),
    task('d', { projectId: 'p2', status: 'done' }),
    task('e', { projectId: 'p2' }),
    task('f', { status: 'done' }),
  ], projects, '2026-07-28');

  const byId = Object.fromEntries(stats.map(s => [s.project.id, s]));
  assert.equal(byId.p1.open, 1);
  assert.equal(byId.p1.done, 1);
  assert.equal(byId.p1.overdue, 1);
  assert.equal(byId.p1.percent, 50, 'the cancelled task is in neither half');
  assert.equal(byId.p2.percent, 50);
  assert.equal(byId.p2.overdue, 0);
  assert.equal(byId.p3.percent, 0, 'an empty project is not 100% done');
  // The one needing attention sorts first.
  assert.equal(stats[0].project.id, 'p1');
}

// ── O19: focus ──
{
  const stats = focusStats([
    task('a', { completedPomodoros: 3, actualMinutes: 75 }),
    task('b', { actualMinutes: 25 }),
    task('c', { completedPomodoros: 1 }),
    task('d'),
  ]);
  assert.deepEqual(stats, { pomodoros: 4, minutes: 100, tasks: 3 });
  assert.deepEqual(focusStats([]), { pomodoros: 0, minutes: 0, tasks: 0 });
}

console.log('taskStats.test.ts ✓');
