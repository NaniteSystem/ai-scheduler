import assert from 'node:assert/strict';
import {
  TRASH_RETENTION_DAYS,
  daysUntilPurge,
  emptyTrash,
  purgeExpiredTrash,
  purgeTask,
  trashedTime,
} from './trash.ts';
import type { GTDTask, Session } from '../types.ts';

const DAY = 86_400_000;
const NOW = Date.parse('2026-07-26T12:00:00.000Z');
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

const task = (id: string, patch: Partial<GTDTask> = {}): GTDTask => ({
  id, title: id, status: 'trash', priority: 3, createdAt: ago(90), ...patch,
});
const session = (id: string, taskId?: string): Session => ({
  id, goalId: '', date: '2026-07-26', startHour: 9, durationMinutes: 60,
  title: id, description: '', tasks: [], sessionType: 'regular', status: 'planned',
  ...(taskId ? { taskId } : {}),
});

// ── trashedTime falls back through the timestamps an older task may have ──
assert.equal(trashedTime(task('a', { trashedAt: ago(3) })), NOW - 3 * DAY);
assert.equal(trashedTime(task('b', { trashedAt: undefined, updatedAt: ago(5) })), NOW - 5 * DAY);
assert.equal(trashedTime(task('c', { trashedAt: undefined, updatedAt: undefined, createdAt: ago(7) })), NOW - 7 * DAY);
// A malformed stamp must not read as "trashed in 1970 + NaN" and silently skip the purge.
assert.equal(trashedTime(task('d', { trashedAt: 'not-a-date' })), 0);

// ── Expiry window ──
const expired = purgeExpiredTrash(
  [
    task('fresh', { trashedAt: ago(1) }),
    task('edge', { trashedAt: ago(TRASH_RETENTION_DAYS - 1) }),
    task('old', { trashedAt: ago(TRASH_RETENTION_DAYS + 1) }),
    task('keep', { status: 'next-action', trashedAt: ago(99) }),   // not trashed → never purged
  ],
  [],
  NOW,
);
assert.deepEqual(expired.gtdTasks.map(t => t.id), ['fresh', 'edge', 'keep']);
assert.equal(expired.purged, 1);

// Exactly at the boundary the task is due — retention is inclusive of the cutoff.
assert.equal(purgeExpiredTrash([task('x', { trashedAt: ago(TRASH_RETENTION_DAYS) })], [], NOW).purged, 1);

// Nothing to purge returns the same array reference so React state stays stable.
const untouched = [task('fresh', { trashedAt: ago(1) })];
const noop = purgeExpiredTrash(untouched, [], NOW);
assert.equal(noop.gtdTasks, untouched);
assert.equal(noop.purged, 0);

// ── daysUntilPurge ──
assert.equal(daysUntilPurge(task('a', { trashedAt: ago(0) }), NOW), TRASH_RETENTION_DAYS);
assert.equal(daysUntilPurge(task('a', { trashedAt: ago(29) }), NOW), 1);
assert.equal(daysUntilPurge(task('a', { trashedAt: ago(40) }), NOW), 0);

// ── Single purge detaches lingering session links ──
const single = purgeTask(
  [task('gone'), task('stay')],
  [session('s1', 'gone'), session('s2', 'stay'), session('s3')],
  'gone',
);
assert.deepEqual(single.gtdTasks.map(t => t.id), ['stay']);
assert.equal(single.purged, 1);
assert.equal('taskId' in single.sessions[0], false, 's1 must not point at a deleted task');
assert.equal(single.sessions[1].taskId, 'stay');
assert.equal('taskId' in single.sessions[2], false);

// A task that is not in the trash cannot be hard-deleted by id.
const guarded = purgeTask([task('live', { status: 'next-action' })], [], 'live');
assert.equal(guarded.purged, 0);
assert.deepEqual(guarded.gtdTasks.map(t => t.id), ['live']);

// ── Empty trash ──
const emptied = emptyTrash(
  [task('t1'), task('t2'), task('active', { status: 'inbox' }), task('done', { status: 'done' })],
  [session('s1', 't1')],
);
assert.deepEqual(emptied.gtdTasks.map(t => t.id), ['active', 'done']);
assert.equal(emptied.purged, 2);
assert.equal('taskId' in emptied.sessions[0], false);

// Emptying an already-empty trash is a no-op.
assert.equal(emptyTrash([task('a', { status: 'inbox' })], []).purged, 0);

console.log('trash.test.ts ✓');
