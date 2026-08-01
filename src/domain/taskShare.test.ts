import assert from 'node:assert/strict';
import { taskToText } from './taskShare.ts';
import type { GTDTask, Project } from '../types.ts';

const task = (patch: Partial<GTDTask> = {}): GTDTask => ({
  id: 't1', title: 'Ship the beta', status: 'next-action', priority: 3,
  createdAt: '2026-07-01T00:00:00.000Z', ...patch,
});
const projects: Project[] = [{
  id: 'p1', title: 'Launch', emoji: '🚀', outcome: '', color: '#000',
  status: 'active', health: 'unknown', createdAt: '2026-07-01T00:00:00.000Z',
}];

// A bare task is just its title — no empty scaffolding around it.
assert.equal(taskToText(task()), 'Ship the beta');

{
  const text = taskToText(task({
    projectId: 'p1', dueDate: '2026-08-01', dueTime: '10:00', deadline: '2026-08-05',
    priority: 1, tags: ['work', 'urgent'],
  }), projects);
  assert.equal(text, 'Ship the beta\n🚀 Launch · 2026-08-01 10:00 · ⚑ 2026-08-05 · P1 · #work · #urgent');
}
// A due date without a time does not invent one.
assert.equal(taskToText(task({ dueDate: '2026-08-01' })), 'Ship the beta\n2026-08-01');
// Low priorities are not worth the noise.
assert.equal(taskToText(task({ priority: 3 })), 'Ship the beta');
assert.equal(taskToText(task({ priority: 2 })), 'Ship the beta\nP2');
// An unknown project id is skipped rather than printed raw.
assert.equal(taskToText(task({ projectId: 'gone' }), projects), 'Ship the beta');

{
  const text = taskToText(task({
    notes: 'check the changelog',
    subtasks: [{ id: 's1', title: 'Tag build', done: true }, { id: 's2', title: 'Announce', done: false }],
  }));
  assert.equal(text, [
    'Ship the beta',
    '',
    'check the changelog',
    '',
    '- [x] Tag build',
    '- [ ] Announce',
  ].join('\n'));
}
// Whitespace-only notes add nothing.
assert.equal(taskToText(task({ notes: '   \n  ' })), 'Ship the beta');

console.log('taskShare.test.ts ✓');
