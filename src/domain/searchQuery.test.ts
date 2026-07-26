import assert from 'node:assert/strict';
import {
  collectTags,
  highlightRanges,
  matchTask,
  parseSearchQuery,
  queryIsEmpty,
  removeTag,
  renameTag,
  suggestTags,
} from './searchQuery.ts';
import type { GTDTask, Project } from '../types.ts';

const task = (patch: Partial<GTDTask> = {}): GTDTask => ({
  id: 't', title: 'Task', status: 'next-action', priority: 3,
  createdAt: '2026-07-01T00:00:00.000Z', ...patch,
});
const project = (id: string, title: string): Project => ({
  id, title, outcome: '', color: '#000', status: 'active', health: 'unknown',
  createdAt: '2026-07-01T00:00:00.000Z',
});

// ── Parsing ──
assert.deepEqual(parseSearchQuery('buy milk'), { terms: ['buy', 'milk'], tags: [], projects: [] });
assert.deepEqual(parseSearchQuery('#home'), { terms: [], tags: ['home'], projects: [] });
assert.deepEqual(parseSearchQuery('/launch'), { terms: [], tags: [], projects: ['launch'] });
assert.deepEqual(parseSearchQuery('+launch'), { terms: [], tags: [], projects: ['launch'] });
assert.deepEqual(
  parseSearchQuery('  Fix   BUG #work /site  '),
  { terms: ['fix', 'bug'], tags: ['work'], projects: ['site'] },
);
// A lone sigil is not a filter — otherwise results vanish the moment you type '#'.
assert.deepEqual(parseSearchQuery('#'), { terms: [], tags: [], projects: [] });
assert.deepEqual(parseSearchQuery('/'), { terms: [], tags: [], projects: [] });
assert.deepEqual(parseSearchQuery('milk #'), { terms: ['milk'], tags: [], projects: [] });
assert.equal(queryIsEmpty(parseSearchQuery('   ')), true);
assert.equal(queryIsEmpty(parseSearchQuery('#a')), false);

// ── Matching ──
const projects = [project('p1', 'Website launch'), project('p2', 'Home')];
{
  const t = task({ title: 'Fix the login bug', notes: 'happens on Safari', tags: ['work', 'urgent'], projectId: 'p1' });
  assert.equal(matchTask(t, parseSearchQuery('login'), projects), true);
  assert.equal(matchTask(t, parseSearchQuery('safari'), projects), true, 'notes are searched');
  assert.equal(matchTask(t, parseSearchQuery('LOGIN'), projects), true, 'case-insensitive');
  // Multiple terms are AND-ed, and may come from different fields.
  assert.equal(matchTask(t, parseSearchQuery('login safari'), projects), true);
  assert.equal(matchTask(t, parseSearchQuery('login android'), projects), false);
  // Tags
  assert.equal(matchTask(t, parseSearchQuery('#work'), projects), true);
  assert.equal(matchTask(t, parseSearchQuery('#work #urgent'), projects), true);
  assert.equal(matchTask(t, parseSearchQuery('#work #home'), projects), false, 'all tags required');
  assert.equal(matchTask(t, parseSearchQuery('#wo'), projects), true, 'prefix of a tag matches');
  // Projects
  assert.equal(matchTask(t, parseSearchQuery('/website'), projects), true);
  assert.equal(matchTask(t, parseSearchQuery('/home'), projects), false);
  // Combined
  assert.equal(matchTask(t, parseSearchQuery('bug #work /launch'), projects), true);
  assert.equal(matchTask(t, parseSearchQuery('bug #work /home'), projects), false);
}
// A task with no project cannot satisfy a project filter.
assert.equal(matchTask(task({ title: 'x' }), parseSearchQuery('/anything'), projects), false);
// An empty query matches everything, so an untyped search doesn't blank the list.
assert.equal(matchTask(task(), parseSearchQuery(''), projects), true);

// ── Highlighting ──
assert.deepEqual(highlightRanges('Fix the login bug', ['login']), [[8, 13]]);
assert.deepEqual(highlightRanges('bug bug bug', ['bug']), [[0, 3], [4, 7], [8, 11]]);
assert.deepEqual(highlightRanges('Login', ['login']), [[0, 5]], 'case-insensitive');
assert.deepEqual(highlightRanges('abc', ['zzz']), []);
assert.deepEqual(highlightRanges('abc', ['']), [], 'an empty term highlights nothing');
// Overlapping hits merge into one run instead of nesting.
assert.deepEqual(highlightRanges('aaaa', ['aa', 'aaa']), [[0, 4]]);
// Adjacent hits merge too — "foo" + "bar" in "foobar" is one continuous run, and
// splitting it would render two spans with a seam between them.
assert.deepEqual(highlightRanges('foobar', ['foo', 'bar']), [[0, 6]]);
// A real gap keeps the runs separate.
assert.deepEqual(highlightRanges('foo bar', ['foo', 'bar']), [[0, 3], [4, 7]]);

// ── Tag registry ──
{
  const tasks = [
    task({ id: 'a', tags: ['work', 'urgent'] }),
    task({ id: 'b', tags: ['work'] }),
    task({ id: 'c', tags: ['home'] }),
    task({ id: 'd', tags: ['work'], status: 'trash' }),      // excluded
    task({ id: 'e', tags: ['work'], isArchived: true }),      // excluded
    task({ id: 'f', tags: ['  '] }),                          // blank ignored
  ];
  assert.deepEqual(collectTags(tasks), [
    { name: 'work', count: 2 },
    { name: 'home', count: 1 },
    { name: 'urgent', count: 1 },
  ], 'sorted by count, then name');

  assert.deepEqual(suggestTags(tasks, 'w'), ['work']);
  assert.deepEqual(suggestTags(tasks, '#w'), ['work'], 'the sigil is stripped');
  assert.deepEqual(suggestTags(tasks, ''), ['work', 'home', 'urgent']);
  assert.deepEqual(suggestTags(tasks, 'zz'), []);
  assert.equal(suggestTags(tasks, '', 2).length, 2, 'limit respected');
}

// ── Rename / remove ──
{
  const tasks = [
    task({ id: 'a', tags: ['work', 'urgent'] }),
    task({ id: 'b', tags: ['Work'] }),      // different case, same tag
    task({ id: 'c', tags: ['home'] }),
  ];
  const renamed = renameTag(tasks, 'work', 'office');
  assert.deepEqual(renamed[0].tags, ['office', 'urgent']);
  assert.deepEqual(renamed[1].tags, ['office'], 'case-insensitive match');
  assert.deepEqual(renamed[2].tags, ['home'], 'untouched');

  // Renaming onto an existing tag merges rather than duplicating.
  const merged = renameTag([task({ id: 'a', tags: ['work', 'office'] })], 'work', 'office');
  assert.deepEqual(merged[0].tags, ['office']);

  // A no-op rename returns the original array so React state stays stable.
  assert.equal(renameTag(tasks, 'missing', 'x'), tasks);
  assert.equal(renameTag(tasks, '', 'x'), tasks);
  assert.equal(renameTag(tasks, 'work', '  '), tasks);

  const removed = removeTag(tasks, 'WORK');
  assert.deepEqual(removed[0].tags, ['urgent']);
  assert.deepEqual(removed[1].tags, []);
  assert.deepEqual(removed[2].tags, ['home']);
  assert.equal(removeTag(tasks, 'nope'), tasks, 'no-op keeps the reference');
}

console.log('searchQuery.test.ts ✓');
