import assert from 'node:assert/strict';
import {
  addBlocker,
  allSubtasksDone,
  blocking,
  moveSubtask,
  openBlockers,
  pruneLinks,
  removeBlocker,
  toggleRelated,
  wouldCreateCycle,
} from './taskLinks.ts';
import type { GTDTask } from '../types.ts';

const task = (id: string, patch: Partial<GTDTask> = {}): GTDTask => ({
  id, title: id, status: 'next-action', priority: 3,
  createdAt: '2026-07-01T00:00:00.000Z', ...patch,
});

// ── Open blockers ──
{
  const tasks = [
    task('a', { blockedBy: ['b', 'c', 'gone'] }),
    task('b'),
    task('c', { status: 'done' }),
  ];
  assert.deepEqual(openBlockers(tasks[0], tasks).map(t => t.id), ['b'],
    'completed and missing blockers do not hold a task back');
  assert.deepEqual(openBlockers(task('x'), tasks), [], 'no blockers → none');
  // A trashed or archived blocker is equally irrelevant.
  const withDead = [task('a', { blockedBy: ['t', 'r'] }), task('t', { status: 'trash' }), task('r', { isArchived: true })];
  assert.deepEqual(openBlockers(withDead[0], withDead), []);
}

// ── Reverse edge ──
{
  const tasks = [task('a', { blockedBy: ['b'] }), task('b'), task('c', { blockedBy: ['b'] }), task('d', { blockedBy: ['b'], status: 'done' })];
  assert.deepEqual(blocking('b', tasks).map(t => t.id), ['a', 'c'], 'done dependants are not listed');
  assert.deepEqual(blocking('a', tasks), []);
}

// ── Cycle detection ──
{
  const tasks = [task('a', { blockedBy: ['b'] }), task('b', { blockedBy: ['c'] }), task('c')];
  assert.equal(wouldCreateCycle(tasks, 'a', 'a'), true, 'self-dependency');
  assert.equal(wouldCreateCycle(tasks, 'c', 'a'), true, 'c→a closes a→b→c');
  assert.equal(wouldCreateCycle(tasks, 'b', 'a'), true, 'b→a closes a→b');
  assert.equal(wouldCreateCycle(tasks, 'a', 'c'), false, 'already implied, but not a loop');
  // A dependency graph with a diamond must not be mistaken for a cycle.
  const diamond = [task('a', { blockedBy: ['b', 'c'] }), task('b', { blockedBy: ['d'] }), task('c', { blockedBy: ['d'] }), task('d')];
  assert.equal(wouldCreateCycle(diamond, 'd', 'a'), true);
  assert.equal(wouldCreateCycle(diamond, 'b', 'c'), false);
}

// ── Adding and removing blockers ──
{
  const tasks = [task('a'), task('b'), task('c')];
  const linked = addBlocker(tasks, 'a', 'b');
  assert.deepEqual(linked[0].blockedBy, ['b']);
  // Idempotent, and the array reference is kept when nothing changes.
  assert.equal(addBlocker(linked, 'a', 'b'), linked);
  assert.equal(addBlocker(tasks, 'a', 'a'), tasks, 'no self-dependency');
  assert.equal(addBlocker(tasks, 'a', 'missing'), tasks, 'unknown blocker ignored');

  // A cycle is refused rather than silently accepted.
  const chain = addBlocker(addBlocker(tasks, 'a', 'b'), 'b', 'c');
  assert.equal(addBlocker(chain, 'c', 'a'), chain, 'c→a would close the loop');

  const unlinked = removeBlocker(linked, 'a', 'b');
  assert.equal(unlinked[0].blockedBy, undefined, 'an empty list is dropped, not left as []');
  assert.equal(removeBlocker(tasks, 'a', 'b'), tasks, 'removing a link that is not there is a no-op');
}

// ── Related tasks are symmetric ──
{
  const tasks = [task('a'), task('b')];
  const linked = toggleRelated(tasks, 'a', 'b');
  assert.deepEqual(linked[0].relatedIds, ['b']);
  assert.deepEqual(linked[1].relatedIds, ['a'], 'both sides record the link');

  const unlinked = toggleRelated(linked, 'a', 'b');
  assert.equal(unlinked[0].relatedIds, undefined);
  assert.equal(unlinked[1].relatedIds, undefined);

  // Unlinking from the other side works too.
  const fromB = toggleRelated(toggleRelated(tasks, 'a', 'b'), 'b', 'a');
  assert.equal(fromB[0].relatedIds, undefined);
  assert.equal(fromB[1].relatedIds, undefined);

  assert.equal(toggleRelated(tasks, 'a', 'a'), tasks, 'cannot relate a task to itself');
  assert.equal(toggleRelated(tasks, 'a', 'missing'), tasks);
}

// ── Pruning dangling references ──
{
  const tasks = [task('a', { blockedBy: ['b', 'gone'], relatedIds: ['c', 'vanished'] }), task('b'), task('c')];
  const pruned = pruneLinks(tasks);
  assert.deepEqual(pruned[0].blockedBy, ['b']);
  assert.deepEqual(pruned[0].relatedIds, ['c']);
  // Nothing dangling → same reference back.
  assert.equal(pruneLinks(pruned), pruned);
  // A list that becomes empty is dropped rather than kept as [].
  const allGone = pruneLinks([task('a', { blockedBy: ['x'], relatedIds: ['y'] })]);
  assert.equal(allGone[0].blockedBy, undefined);
  assert.equal(allGone[0].relatedIds, undefined);
}

// ── Subtask ordering ──
{
  const subs = [
    { id: '1', title: 'one', done: false },
    { id: '2', title: 'two', done: false },
    { id: '3', title: 'three', done: false },
  ];
  assert.deepEqual(moveSubtask(subs, 0, 2).map(s => s.id), ['2', '3', '1']);
  assert.deepEqual(moveSubtask(subs, 2, 0).map(s => s.id), ['3', '1', '2']);
  assert.equal(moveSubtask(subs, 1, 1), subs, 'a no-op keeps the reference');
  assert.equal(moveSubtask(subs, -1, 0), subs, 'out of range is ignored');
  assert.equal(moveSubtask(subs, 0, 9), subs);
  assert.deepEqual(subs.map(s => s.id), ['1', '2', '3'], 'input is not mutated');
}

// ── Parent completion ──
assert.equal(allSubtasksDone(task('a')), false, 'no subtasks is not "all done"');
assert.equal(allSubtasksDone(task('a', { subtasks: [] })), false);
assert.equal(allSubtasksDone(task('a', { subtasks: [{ id: '1', title: 'x', done: true }] })), true);
assert.equal(allSubtasksDone(task('a', { subtasks: [
  { id: '1', title: 'x', done: true },
  { id: '2', title: 'y', done: false },
] })), false);

console.log('taskLinks.test.ts ✓');
