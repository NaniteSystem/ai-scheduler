import assert from 'node:assert/strict';
import { conflictsWith, freeWindows, overdueCount, overlappingIds, rolloverOverdue, timedSessions } from './dayPlan.ts';
import type { GTDTask, Session } from '../types.ts';

const DAY = '2026-07-28';
const at = (id: string, hour: number, minute: number, duration: number, patch: Partial<Session> = {}): Session => ({
  id, goalId: '', date: DAY, startHour: hour, startMinute: minute, durationMinutes: duration,
  title: id, description: '', tasks: [], sessionType: 'regular', status: 'planned', ...patch,
});
const task = (id: string, patch: Partial<GTDTask> = {}): GTDTask => ({
  id, title: id, status: 'next-action', priority: 3,
  createdAt: '2026-07-01T00:00:00.000Z', ...patch,
});

// ── Which blocks belong to the day ──
{
  const sessions = [
    at('a', 9, 0, 60),
    at('b', 8, 0, 60, { date: '2026-07-29' }),
    at('c', 0, 0, 0, { allDay: true }),
    at('d', 7, 30, 0),
  ];
  assert.deepEqual(timedSessions(sessions, DAY).map(s => s.id), ['a'], 'other days, all-day and zero-length are out');
}

// ── B19: overlaps ──
{
  const ids = overlappingIds([at('a', 9, 0, 60), at('b', 9, 30, 60), at('c', 14, 0, 30)], DAY);
  assert.deepEqual([...ids].sort(), ['a', 'b']);
}
// Back-to-back is a tidy plan, not a clash.
assert.equal(overlappingIds([at('a', 9, 0, 60), at('b', 10, 0, 60)], DAY).size, 0);
// One block swallowing another counts on both sides.
{
  const ids = overlappingIds([at('a', 9, 0, 180), at('b', 10, 0, 30)], DAY);
  assert.deepEqual([...ids].sort(), ['a', 'b']);
}
// Three-way pile-up.
{
  const ids = overlappingIds([at('a', 9, 0, 120), at('b', 9, 30, 30), at('c', 10, 0, 60)], DAY);
  assert.equal(ids.size, 3);
}
assert.equal(overlappingIds([], DAY).size, 0);
assert.equal(overlappingIds([at('a', 9, 0, 60)], DAY).size, 0);

// ── Conflicts for a candidate block ──
{
  const existing = [at('a', 9, 0, 60), at('b', 13, 0, 60)];
  assert.deepEqual(conflictsWith(existing, DAY, { start: 9 * 60 + 30, end: 10 * 60 }).map(s => s.id), ['a']);
  assert.deepEqual(conflictsWith(existing, DAY, { start: 10 * 60, end: 11 * 60 }), [], 'starts exactly when a ends');
  // Editing a block must not report it as clashing with itself.
  assert.deepEqual(conflictsWith(existing, DAY, { start: 9 * 60, end: 10 * 60 }, 'a'), []);
}

// ── B20: free windows ──
const WORK = { start: 9 * 60, end: 18 * 60 };
{
  const gaps = freeWindows([at('a', 10, 0, 60), at('b', 14, 0, 120)], DAY, WORK);
  assert.deepEqual(gaps, [
    { start: 9 * 60, end: 10 * 60 },
    { start: 11 * 60, end: 14 * 60 },
    { start: 16 * 60, end: 18 * 60 },
  ]);
}
// An empty day is one long window; a full one has none.
assert.deepEqual(freeWindows([], DAY, WORK), [{ start: 9 * 60, end: 18 * 60 }]);
assert.deepEqual(freeWindows([at('a', 9, 0, 540)], DAY, WORK), []);
// Gaps under the threshold are not worth offering.
assert.deepEqual(freeWindows([at('a', 9, 0, 60), at('b', 10, 15, 465)], DAY, WORK, 30), []);
assert.deepEqual(freeWindows([at('a', 9, 0, 60), at('b', 10, 15, 465)], DAY, WORK, 15),
  [{ start: 10 * 60, end: 10 * 60 + 15 }]);
{
  // Overlapping blocks must not invent a window between them.
  const gaps = freeWindows([at('a', 9, 0, 120), at('b', 10, 0, 120)], DAY, WORK);
  assert.deepEqual(gaps, [{ start: 12 * 60, end: 18 * 60 }]);
}
{
  // Blocks reaching outside the window clip rather than push it around.
  const gaps = freeWindows([at('a', 7, 0, 180), at('b', 17, 0, 180)], DAY, WORK);
  assert.deepEqual(gaps, [{ start: 10 * 60, end: 17 * 60 }]);
}

// ── B15: rollover ──
const NOW = new Date('2026-07-28T08:00:00.000Z');
{
  const tasks = [
    task('late', { dueDate: '2026-07-20' }),
    task('today', { dueDate: DAY }),
    task('future', { dueDate: '2026-08-05' }),
    task('undated'),
    task('finished', { dueDate: '2026-07-20', status: 'done' }),
    task('abandoned', { dueDate: '2026-07-20', status: 'cancelled' }),
    task('booked', { dueDate: '2026-07-20', status: 'scheduled', scheduledDate: '2026-07-20' }),
  ];
  const rolled = rolloverOverdue(tasks, DAY, NOW);
  const byId = Object.fromEntries(rolled.map(t => [t.id, t]));
  assert.equal(byId.late.dueDate, DAY, 'the overdue one moves');
  assert.equal(byId.late.updatedAt, NOW.toISOString());
  assert.equal(byId.today.dueDate, DAY);
  assert.equal(byId.future.dueDate, '2026-08-05');
  assert.equal(byId.undated.dueDate, undefined);
  assert.equal(byId.finished.dueDate, '2026-07-20', 'finished work is not rescheduled');
  assert.equal(byId.abandoned.dueDate, '2026-07-20');
  assert.equal(byId.booked.dueDate, '2026-07-20', 'a task with calendar time stays put');
  assert.equal(overdueCount(tasks, DAY), 1);
}
{
  // A deadline is the thing being missed — rolling it forward would erase it.
  const [rolled] = rolloverOverdue([task('t', { dueDate: '2026-07-20', deadline: '2026-07-21', startDate: '2026-07-01' })], DAY, NOW);
  assert.equal(rolled.dueDate, DAY);
  assert.equal(rolled.deadline, '2026-07-21');
  assert.equal(rolled.startDate, '2026-07-01');
}
{
  // Nothing to do: the very same array comes back, so no pointless state write.
  const tasks = [task('a', { dueDate: DAY }), task('b')];
  assert.equal(rolloverOverdue(tasks, DAY, NOW), tasks);
  assert.equal(overdueCount(tasks, DAY), 0);
}

console.log('dayPlan.test.ts ✓');
