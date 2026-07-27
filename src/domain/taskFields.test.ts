import assert from 'node:assert/strict';
import { NOTES_MAX, TITLE_MAX, addDays, clampText, deadlineState, isDeferred, pruneDrafts, textLength } from './taskFields.ts';
import { duplicateTask } from './taskTransitions.ts';
import type { GTDTask } from '../types.ts';

const task = (patch: Partial<GTDTask> = {}): GTDTask => ({
  id: 't1', title: 'Task', status: 'next-action', priority: 3,
  createdAt: '2026-07-01T00:00:00.000Z', ...patch,
});

// ── Limits ──
assert.equal(TITLE_MAX, 200);
assert.equal(NOTES_MAX, 5000);
assert.equal(clampText('short', 10), 'short');
assert.equal(clampText('abcdef', 3), 'abc');
// Astral characters must not be cut in half: slicing by UTF-16 unit would leave
// a lone surrogate that renders as a replacement glyph.
assert.equal(clampText('👍👍👍', 2), '👍👍');
assert.equal(textLength('👍👍👍'), 3);
assert.equal(textLength(''), 0);
assert.equal(clampText('', 5), '');

// ── Date shifting ──
assert.equal(addDays('2026-07-28', 3), '2026-07-31');
assert.equal(addDays('2026-07-30', 3), '2026-08-02', 'month rolls over');
assert.equal(addDays('2026-12-31', 1), '2027-01-01', 'year rolls over');
assert.equal(addDays('2026-03-01', -1), '2026-02-28');

// ── A15: deferred until the start date ──
const TODAY = '2026-07-28';
assert.equal(isDeferred(task(), TODAY), false, 'no start date, never deferred');
assert.equal(isDeferred(task({ startDate: '2026-08-01' }), TODAY), true);
assert.equal(isDeferred(task({ startDate: TODAY }), TODAY), false, 'starts today');
assert.equal(isDeferred(task({ startDate: '2026-07-01' }), TODAY), false, 'already started');
// The guard: a start date must never hide something that is already due.
assert.equal(isDeferred(task({ startDate: '2026-08-10', dueDate: '2026-07-20' }), TODAY), false, 'overdue wins over deferral');
assert.equal(isDeferred(task({ startDate: '2026-08-10', dueDate: TODAY }), TODAY), false, 'due today wins');
assert.equal(isDeferred(task({ startDate: '2026-08-10', deadline: '2026-07-25' }), TODAY), false, 'passed deadline wins');
assert.equal(isDeferred(task({ startDate: '2026-08-01', dueDate: '2026-08-05' }), TODAY), true, 'both still ahead');

// ── A16: deadline urgency ──
assert.equal(deadlineState(task(), TODAY), 'none');
assert.equal(deadlineState(task({ deadline: '2026-07-20' }), TODAY), 'overdue');
assert.equal(deadlineState(task({ deadline: TODAY }), TODAY), 'today');
assert.equal(deadlineState(task({ deadline: '2026-07-31' }), TODAY), 'soon', 'within 3 days');
assert.equal(deadlineState(task({ deadline: '2026-08-15' }), TODAY), 'later');
assert.equal(deadlineState(task({ deadline: '2026-08-15' }), TODAY, 30), 'soon', 'window is configurable');
// A finished or discarded task has no live deadline to warn about.
assert.equal(deadlineState(task({ deadline: '2026-07-20', status: 'done' }), TODAY), 'none');
assert.equal(deadlineState(task({ deadline: '2026-07-20', status: 'trash' }), TODAY), 'none');

// ── A27: drafts never outlive their task ──
{
  const tasks = [task({ id: 'a' }), task({ id: 'b' })];
  const drafts = { a: '{"title":"edited"}', gone: '{"title":"orphan"}' };
  assert.deepEqual(pruneDrafts(drafts, tasks), { a: '{"title":"edited"}' });
  // Nothing to drop: the same object comes back, so no needless state update.
  const clean = { a: 'x', b: 'y' };
  assert.equal(pruneDrafts(clean, tasks), clean);
  assert.deepEqual(pruneDrafts({}, tasks), {});
  assert.deepEqual(pruneDrafts({ a: 'x' }, []), {});
}

// ── A24: duplication ──
{
  const original = task({
    id: 'orig', title: 'Write the report', status: 'done',
    completedAt: '2026-07-20T10:00:00.000Z', completedPomodoros: 4, actualMinutes: 120,
    dueDate: '2026-07-20', notes: 'draft in Drive', tags: ['work'], projectId: 'p1',
    subtasks: [{ id: 's1', title: 'Outline', done: true }, { id: 's2', title: 'Draft', done: false }],
    comments: [{ id: 'c1', text: 'sent for review', createdAt: '2026-07-19T10:00:00.000Z' }],
    blockedBy: ['other'], relatedIds: ['sibling'], pinned: true,
    trashedAt: '2026-07-21T00:00:00.000Z', todayFocusDate: '2026-07-20',
  });
  let n = 0;
  const copy = duplicateTask(original, () => `new-${++n}`, new Date('2026-07-28T09:00:00.000Z'));

  assert.notEqual(copy.id, original.id);
  assert.equal(copy.title, 'Write the report', 'the title is copied verbatim');
  assert.equal(copy.createdAt, '2026-07-28T09:00:00.000Z');
  // A copy is work still to do, not a second record of finished work.
  assert.equal(copy.status, 'next-action');
  assert.equal(copy.completedAt, undefined);
  assert.equal(copy.completedPomodoros, undefined);
  assert.equal(copy.actualMinutes, undefined);
  assert.equal(copy.trashedAt, undefined);
  assert.equal(copy.todayFocusDate, undefined);
  // Planning fields carry over — that is the point of duplicating.
  assert.equal(copy.dueDate, '2026-07-20');
  assert.equal(copy.notes, 'draft in Drive');
  assert.equal(copy.projectId, 'p1');
  assert.deepEqual(copy.tags, ['work']);
  assert.deepEqual(copy.blockedBy, ['other'], 'still waits on the same task');
  // Subtasks come back unticked, with fresh ids so the two lists stay independent.
  assert.deepEqual(copy.subtasks?.map(s => s.done), [false, false]);
  assert.notEqual(copy.subtasks?.[0].id, 's1');
  // History and symmetric links belong to the original alone.
  assert.equal(copy.comments, undefined);
  assert.equal(copy.relatedIds, undefined);
  assert.equal(copy.pinned, undefined);
  // The original is untouched.
  assert.equal(original.status, 'done');
  assert.deepEqual(original.subtasks?.map(s => s.done), [true, false]);
}
{
  // A repeating task keeps its rule: duplicating a routine should give a routine.
  const copy = duplicateTask(
    task({ recurrenceRule: { freq: 'weekly', interval: 1, byWeekday: [1] } }),
    id => `${id}-x`,
    new Date('2026-07-28T09:00:00.000Z'),
  );
  assert.deepEqual(copy.recurrenceRule, { freq: 'weekly', interval: 1, byWeekday: [1] });
}

console.log('taskFields.test.ts ✓');
