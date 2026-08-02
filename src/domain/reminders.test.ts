import assert from 'node:assert/strict';
import {
  atTime,
  deadlineWarnings,
  inQuietHours,
  nextDailyAt,
  overdueTasks,
  sessionReminder,
  taskDueAt,
  taskReminders,
  tasksDueOn,
  naggingReminders,
  NAG_INTERVALS,
  NAG_REPEATS,
} from './reminders.ts';
import type { GTDTask, Session } from '../types.ts';

const NOW = new Date(2026, 6, 26, 12, 0, 0);   // Sun 26 Jul 2026, 12:00 local

const task = (patch: Partial<GTDTask> = {}): GTDTask => ({
  id: 't', title: 'T', status: 'next-action', priority: 3,
  createdAt: '2026-07-01T00:00:00.000Z', ...patch,
});
const session = (patch: Partial<Session> = {}): Session => ({
  id: 's', goalId: '', date: '2026-07-27', startHour: 9, startMinute: 0, durationMinutes: 60,
  title: 'S', description: '', tasks: [], sessionType: 'regular', status: 'planned', ...patch,
});

// ── atTime / taskDueAt ──
assert.equal(atTime('2026-07-27', '14:30')?.getHours(), 14);
assert.equal(atTime('2026-07-27', '14:30')?.getMinutes(), 30);
// No time given → the default hour, not midnight (midnight would fire a
// "due today" reminder in the middle of the night before).
assert.equal(atTime('2026-07-27')?.getHours(), 9);
assert.equal(atTime('2026-07-27', '25:00'), null, 'invalid hour rejected');
assert.equal(atTime('2026-07-27', 'nonsense'), null);
assert.equal(atTime('', '09:00'), null);

assert.equal(taskDueAt(task({ dueDate: '2026-07-27', dueTime: '18:45' }))?.getHours(), 18);
assert.equal(taskDueAt(task()), null, 'no due date → no due moment');

// ── C2/C3: multiple relative reminders ──
{
  const t = task({ dueDate: '2026-07-28', dueTime: '10:00', reminders: [0, 60, 24 * 60] });
  const fired = taskReminders(t, NOW);
  assert.deepEqual(
    fired.map(r => r.offset),
    [24 * 60, 60, 0],
    'earliest first: a day before, an hour before, then at the due time',
  );
  assert.equal(fired[0].at.getDate(), 27, 'a day before the 28th');
  assert.equal(fired[0].at.getHours(), 10);
  assert.equal(fired[1].at.getDate(), 28);
  assert.equal(fired[1].at.getHours(), 9, 'an hour before 10:00');
  assert.equal(fired[2].at.getDate(), 28);
  assert.equal(fired[2].at.getHours(), 10);
}

// A due date far enough out keeps a long offset; one too close silently drops it
// rather than firing a "1 day before" alert after the day has started.
{
  const t = task({ dueDate: '2026-07-27', dueTime: '10:00', reminders: [0, 60, 24 * 60] });
  assert.deepEqual(taskReminders(t, NOW).map(r => r.offset), [60, 0]);
}

// Reminders already in the past are dropped, not fired late.
{
  const t = task({ dueDate: '2026-07-26', dueTime: '10:00', reminders: [0, 60] });
  assert.deepEqual(taskReminders(t, NOW), [], 'all offsets precede now');
}

// Duplicate offsets collapse; negative and non-finite ones are ignored.
{
  const t = task({ dueDate: '2026-07-28', dueTime: '10:00', reminders: [60, 60, -5, NaN] });
  assert.equal(taskReminders(t, NOW).length, 1);
}

// An absolute remindAt fires alongside the relative ones.
{
  const t = task({ dueDate: '2026-07-28', dueTime: '10:00', reminders: [60], remindAt: '2026-07-27T08:00' });
  const fired = taskReminders(t, NOW);
  assert.equal(fired.length, 2);
  assert.equal(fired[0].offset, null, 'the absolute one comes first here');
  assert.equal(fired[1].offset, 60);
}

// A malformed remindAt must not produce an Invalid Date reminder.
assert.deepEqual(taskReminders(task({ remindAt: 'not-a-date' }), NOW), []);

// Completed and trashed tasks stop reminding.
for (const status of ['done', 'trash'] as const) {
  const t = task({ status, dueDate: '2026-07-28', reminders: [0] });
  assert.deepEqual(taskReminders(t, NOW), [], `${status} tasks stay quiet`);
}

// Relative reminders need a due date to anchor on.
assert.deepEqual(taskReminders(task({ reminders: [60] }), NOW), []);

// ── Sessions ──
assert.equal(sessionReminder(session({ reminderMinutes: 30 }), NOW)?.getHours(), 8);
assert.equal(sessionReminder(session({ reminderMinutes: 30 }), NOW)?.getMinutes(), 30);
assert.equal(sessionReminder(session({}), NOW), null, 'no reminderMinutes → none');
assert.equal(sessionReminder(session({ reminderMinutes: -1 }), NOW), null);
assert.equal(sessionReminder(session({ reminderMinutes: 30, status: 'done' }), NOW), null);
// A past session does not fire a backdated alarm.
assert.equal(sessionReminder(session({ date: '2026-07-25', reminderMinutes: 30 }), NOW), null);
// All-day blocks anchor on the default morning hour.
assert.equal(sessionReminder(session({ allDay: true, reminderMinutes: 60 }), NOW)?.getHours(), 8);

// ── C26: deadline warnings ──
{
  const tasks = [
    task({ id: 'soon', dueDate: '2026-07-29', dueTime: '10:00' }),
    task({ id: 'far', dueDate: '2026-09-01' }),
    task({ id: 'done', status: 'done', dueDate: '2026-07-29' }),
    task({ id: 'undated' }),
  ];
  const warnings = deadlineWarnings(tasks, 2, NOW);
  assert.deepEqual(warnings.map(w => w.task.id), ['soon', 'far']);
  assert.equal(warnings[0].at.getDate(), 27, 'two days before the 29th');
  // A zero or negative window disables the feature rather than warning on everything.
  assert.deepEqual(deadlineWarnings(tasks, 0, NOW), []);
}

// ── Quiet hours ──
const quiet = { quietEnabled: true, quietStart: '22:00', quietEnd: '08:00' };
assert.equal(inQuietHours(new Date(2026, 6, 26, 23, 0), quiet), true);
assert.equal(inQuietHours(new Date(2026, 6, 26, 2, 0), quiet), true, 'window wraps midnight');
assert.equal(inQuietHours(new Date(2026, 6, 26, 12, 0), quiet), false);
assert.equal(inQuietHours(new Date(2026, 6, 26, 22, 0), quiet), true, 'start is inclusive');
assert.equal(inQuietHours(new Date(2026, 6, 26, 8, 0), quiet), false, 'end is exclusive');
assert.equal(inQuietHours(new Date(2026, 6, 26, 23, 0), { ...quiet, quietEnabled: false }), false);
// A zero-length window would silence everything; treat it as disabled.
assert.equal(inQuietHours(new Date(2026, 6, 26, 23, 0), { ...quiet, quietStart: '22:00', quietEnd: '22:00' }), false);
// Same-day window (no wrap).
assert.equal(inQuietHours(new Date(2026, 6, 26, 14, 0), { quietEnabled: true, quietStart: '13:00', quietEnd: '15:00' }), true);

// ── C5/C6: daily summary times ──
assert.equal(nextDailyAt('08:00', NOW)?.getDate(), 27, 'already past today → tomorrow');
assert.equal(nextDailyAt('20:00', NOW)?.getDate(), 26, 'still ahead today');
assert.equal(nextDailyAt('20:00', NOW)?.getHours(), 20);
assert.equal(nextDailyAt('bad', NOW), null);
// Exactly now counts as passed, so a summary never fires twice in one minute.
assert.equal(nextDailyAt('12:00', NOW)?.getDate(), 27);

// ── Summary contents ──
{
  const tasks = [
    task({ id: 'today', dueDate: '2026-07-26' }),
    task({ id: 'focus', todayFocusDate: '2026-07-26' }),
    task({ id: 'late', dueDate: '2026-07-20' }),
    task({ id: 'done', status: 'done', dueDate: '2026-07-26' }),
    task({ id: 'archived', isArchived: true, dueDate: '2026-07-20' }),
  ];
  assert.deepEqual(tasksDueOn(tasks, '2026-07-26').map(t => t.id), ['today', 'focus']);
  assert.deepEqual(overdueTasks(tasks, '2026-07-26').map(t => t.id), ['late']);
}

// ── C25: repeating a reminder that went unanswered ──
{
  const base = new Date('2026-08-02T09:00:00');
  const now = new Date('2026-08-02T08:00:00');
  assert.deepEqual(naggingReminders(base, 0, now), [], 'off means off');
  assert.deepEqual(naggingReminders(base, -5, now), []);
  const every10 = naggingReminders(base, 10, now);
  assert.equal(every10.length, NAG_REPEATS, 'a fixed number of follow-ups, not an endless alarm');
  assert.deepEqual(every10.map(d => d.toISOString()), [
    new Date('2026-08-02T09:10:00').toISOString(),
    new Date('2026-08-02T09:20:00').toISOString(),
    new Date('2026-08-02T09:30:00').toISOString(),
  ]);
  // Follow-ups already in the past are not worth an alarm slot.
  const late = naggingReminders(base, 10, new Date('2026-08-02T09:25:00'));
  assert.equal(late.length, 1);
  assert.deepEqual([...NAG_INTERVALS], [0, 10, 30, 60]);
}

console.log('reminders.test.ts ✓');
