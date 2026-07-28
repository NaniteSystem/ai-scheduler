import assert from 'node:assert/strict';
import { ASSIGNABLE_STATUSES, isCompleted, isDoing, isFinished, isOpen, OPEN_STATUSES } from './taskStatus.ts';
import { transitionTaskStatus, duplicateTask } from './taskTransitions.ts';
import type { GTDStatus, GTDTask, Session } from '../types.ts';

const task = (patch: Partial<GTDTask> = {}): GTDTask => ({
  id: 't1', title: 'Task', status: 'next-action', priority: 3,
  createdAt: '2026-07-01T00:00:00.000Z', ...patch,
});

const ALL: GTDStatus[] = ['inbox', 'next-action', 'scheduled', 'doing', 'someday-maybe', 'done', 'cancelled', 'trash'];

// ── Open ──
for (const status of ALL) {
  const expected = OPEN_STATUSES.includes(status);
  assert.equal(isOpen(task({ status })), expected, `isOpen(${status})`);
}
assert.equal(isOpen(task({ status: 'next-action', isArchived: true })), false, 'archived is not open');
assert.equal(isOpen(task({ status: 'doing' })), true, 'work in progress is still open');

// ── Finished vs completed ──
assert.equal(isFinished(task({ status: 'done' })), true);
assert.equal(isFinished(task({ status: 'cancelled' })), true);
assert.equal(isFinished(task({ status: 'trash' })), false, 'deleted is not the same as finished');
assert.equal(isFinished(task({ status: 'doing' })), false);
// The distinction that keeps the statistics honest.
assert.equal(isCompleted(task({ status: 'done' })), true);
assert.equal(isCompleted(task({ status: 'cancelled' })), false, 'abandoning is not accomplishing');
assert.equal(isDoing(task({ status: 'doing' })), true);
assert.equal(isDoing(task({ status: 'next-action' })), false);

// Every assignable status is real, and both terminal ones are offered.
for (const status of ASSIGNABLE_STATUSES) assert.ok(ALL.includes(status), `${status} is a real status`);
assert.ok(ASSIGNABLE_STATUSES.includes('done') && ASSIGNABLE_STATUSES.includes('cancelled'));
assert.ok(!ASSIGNABLE_STATUSES.includes('trash'), 'deleting is not a status you pick from a menu');

// ── Transitions ──
const state = (tasks: GTDTask[], sessions: Session[] = []) => ({ gtdTasks: tasks, sessions });
const NOW = new Date('2026-07-28T09:00:00.000Z');

{
  // Cancelling records no completion date — nothing was completed.
  const next = transitionTaskStatus(state([task()]), 't1', 'cancelled', {}, NOW);
  assert.equal(next.gtdTasks[0].status, 'cancelled');
  assert.equal(next.gtdTasks[0].completedAt, undefined);
}
{
  // Cancelled work must not keep holding time in the calendar.
  const scheduled = task({ status: 'scheduled', sessionId: 's1' });
  const session: Session = {
    id: 's1', goalId: '', date: '2026-07-28', startHour: 9, startMinute: 0, durationMinutes: 60,
    title: 'Task', description: '', tasks: [], sessionType: 'regular', status: 'planned', taskId: 't1',
  };
  const next = transitionTaskStatus(state([scheduled], [session]), 't1', 'cancelled', {}, NOW);
  assert.equal(next.sessions.length, 0, 'the reservation is released');
  assert.equal(next.gtdTasks[0].scheduledDate, undefined);
}
{
  // A cancelled occurrence does not spawn the next one: the series is being
  // abandoned here, not carried forward the way completing it would.
  const repeating = task({ dueDate: '2026-07-28', recurrenceRule: { freq: 'daily', interval: 1 } });
  const cancelled = transitionTaskStatus(state([repeating]), 't1', 'cancelled', {}, NOW);
  assert.equal(cancelled.gtdTasks.length, 1, 'no successor');
  const completed = transitionTaskStatus(state([repeating]), 't1', 'done', {}, NOW);
  assert.equal(completed.gtdTasks.length, 2, 'completing still carries the series on');
}
{
  // Starting work keeps the task open and stamps nothing terminal.
  const next = transitionTaskStatus(state([task()]), 't1', 'doing', {}, NOW);
  assert.equal(next.gtdTasks[0].status, 'doing');
  assert.ok(isOpen(next.gtdTasks[0]));
  // ...and picking it back up after cancelling is a plain status change.
  const resumed = transitionTaskStatus(state([task({ status: 'cancelled' })]), 't1', 'next-action', {}, NOW);
  assert.equal(resumed.gtdTasks[0].status, 'next-action');
  assert.ok(isOpen(resumed.gtdTasks[0]));
}
{
  // A copy of an abandoned task is work to do again, like a copy of a finished one.
  const copy = duplicateTask(task({ status: 'cancelled' }), id => `${id}-1`, NOW);
  assert.equal(copy.status, 'next-action');
  assert.equal(duplicateTask(task({ status: 'doing' }), id => `${id}-1`, NOW).status, 'doing',
    'an in-progress copy stays in progress');
}

console.log('taskStatus.test.ts ✓');
