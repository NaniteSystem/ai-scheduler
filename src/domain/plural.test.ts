import assert from 'node:assert/strict';
import { pluralCategory, pluralKey } from './plural.ts';

// ── English: one / other ──
assert.equal(pluralCategory('en', 0), 'other');
assert.equal(pluralCategory('en', 1), 'one');
assert.equal(pluralCategory('en', 2), 'other');
assert.equal(pluralCategory('en', 21), 'other');

// ── Japanese: no grammatical number ──
for (const n of [0, 1, 2, 5, 11, 21]) assert.equal(pluralCategory('ja', n), 'other');

// ── Russian: 1 задача / 2 задачи / 5 задач ──
assert.equal(pluralCategory('ru', 1), 'one');
assert.equal(pluralCategory('ru', 2), 'few');
assert.equal(pluralCategory('ru', 3), 'few');
assert.equal(pluralCategory('ru', 4), 'few');
assert.equal(pluralCategory('ru', 5), 'many');
assert.equal(pluralCategory('ru', 0), 'many');

// The 11–14 exception must beat the mod-10 rule (11 задач, not 11 задача).
assert.equal(pluralCategory('ru', 11), 'many');
assert.equal(pluralCategory('ru', 12), 'many');
assert.equal(pluralCategory('ru', 13), 'many');
assert.equal(pluralCategory('ru', 14), 'many');

// …but the mod-10 rule resumes past the exception window.
assert.equal(pluralCategory('ru', 21), 'one');
assert.equal(pluralCategory('ru', 22), 'few');
assert.equal(pluralCategory('ru', 25), 'many');
assert.equal(pluralCategory('ru', 101), 'one');
assert.equal(pluralCategory('ru', 111), 'many');
assert.equal(pluralCategory('ru', 112), 'many');
assert.equal(pluralCategory('ru', 121), 'one');

// Negative counts categorise by magnitude rather than falling through to `other`.
assert.equal(pluralCategory('ru', -2), 'few');
assert.equal(pluralCategory('en', -1), 'one');

// Non-integers and non-finite values are always `other`.
assert.equal(pluralCategory('ru', 1.5), 'other');
assert.equal(pluralCategory('ru', NaN), 'other');
assert.equal(pluralCategory('en', Infinity), 'other');

// ── Key resolution ──
const full = new Set(['t.one', 't.few', 't.many', 't.other']);
const has = (k: string) => full.has(k);
assert.equal(pluralKey('ru', 't', 1, has), 't.one');
assert.equal(pluralKey('ru', 't', 3, has), 't.few');
assert.equal(pluralKey('ru', 't', 8, has), 't.many');
assert.equal(pluralKey('en', 't', 2, has), 't.other');

// A dictionary that only declares `other` still resolves for every count —
// this is what lets the English dict skip `few`/`many` entirely.
const sparse = (k: string) => k === 't.other';
assert.equal(pluralKey('ru', 't', 1, sparse), 't.other');
assert.equal(pluralKey('ru', 't', 3, sparse), 't.other');
assert.equal(pluralKey('ru', 't', 8, sparse), 't.other');

// English declaring only one/other must not resolve `few` to a missing key.
const enOnly = (k: string) => k === 't.one' || k === 't.other';
assert.equal(pluralKey('en', 't', 1, enOnly), 't.one');
assert.equal(pluralKey('en', 't', 7, enOnly), 't.other');

// A `many` count falls back to `few` before `other` when `many` is absent.
const noMany = (k: string) => k === 't.few' || k === 't.other';
assert.equal(pluralKey('ru', 't', 8, noMany), 't.few');

// Nothing declared at all still yields a deterministic key rather than throwing.
assert.equal(pluralKey('ru', 't', 5, () => false), 't.other');

console.log('plural.test.ts ✓');
