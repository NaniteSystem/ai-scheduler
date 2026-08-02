import assert from 'node:assert/strict';
import { parseDeepLink, SHARED_TEXT_MAX } from './deepLink.ts';

// ── Views ──
assert.deepEqual(parseDeepLink('nebulla://today'), { kind: 'view', view: 'dashboard' });
assert.deepEqual(parseDeepLink('nebulla://calendar'), { kind: 'view', view: 'week' });
assert.deepEqual(parseDeepLink('nebulla://manager'), { kind: 'view', view: 'manager' });
assert.deepEqual(parseDeepLink('nebulla://goals'), { kind: 'view', view: 'goals' });
// Trailing slashes and fragments are what launchers and share sheets actually send.
assert.deepEqual(parseDeepLink('nebulla://today/'), { kind: 'view', view: 'dashboard' });
assert.deepEqual(parseDeepLink('nebulla://today#x'), { kind: 'view', view: 'dashboard' });

// ── Task (C10) ──
assert.deepEqual(parseDeepLink('nebulla://task/t-123'), { kind: 'task', id: 't-123' });
assert.deepEqual(parseDeepLink('nebulla://task/t-123?from=notif'), { kind: 'task', id: 't-123' });
assert.equal(parseDeepLink('nebulla://task'), null, 'a task link without an id points nowhere');
assert.equal(parseDeepLink('nebulla://task/'), null);

// ── Capture, with and without shared text (J11/J12) ──
assert.deepEqual(parseDeepLink('nebulla://capture'), { kind: 'capture' });
assert.deepEqual(parseDeepLink('nebulla://capture?text=Call%20the%20dentist'),
  { kind: 'capture', text: 'Call the dentist' });
// A shared page arrives as "title url"; both halves survive.
assert.deepEqual(
  parseDeepLink('nebulla://capture?text=' + encodeURIComponent('Release notes https://example.com/a?b=1')),
  { kind: 'capture', text: 'Release notes https://example.com/a?b=1' },
);
// "&" inside the shared text must not truncate it.
assert.deepEqual(
  parseDeepLink('nebulla://capture?text=' + encodeURIComponent('Tea & biscuits')),
  { kind: 'capture', text: 'Tea & biscuits' },
);
// Newlines and runs of spaces collapse — a task title is one line.
assert.deepEqual(
  parseDeepLink('nebulla://capture?text=' + encodeURIComponent('  first\n\nsecond  ')),
  { kind: 'capture', text: 'first second' },
);
// Someone shares a whole article: keep the opening, not the essay.
{
  const long = parseDeepLink('nebulla://capture?text=' + encodeURIComponent('x'.repeat(1000)));
  assert.equal(long?.kind, 'capture');
  assert.equal(long.kind === 'capture' && long.text?.length, SHARED_TEXT_MAX);
}
// Empty shared text is the same as no text at all, not an empty title.
assert.deepEqual(parseDeepLink('nebulla://capture?text=%20%20'), { kind: 'capture' });

// ── Nothing at all ──
assert.equal(parseDeepLink(undefined), null);
assert.equal(parseDeepLink(''), null);
assert.equal(parseDeepLink('https://example.com'), null, 'someone else’s link is not ours');
assert.equal(parseDeepLink('nebulla://unknown'), null, 'unknown hosts land nowhere, not on a default screen');

console.log('deepLink.test.ts ✓');
