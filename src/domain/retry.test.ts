import assert from 'node:assert/strict';
import { isRetryable, MAX_ATTEMPTS, retryDelay } from './retry.ts';

// ── What is worth retrying ──
assert.equal(isRetryable(undefined), true, 'the request never landed');
assert.equal(isRetryable(500), true);
assert.equal(isRetryable(502), true);
assert.equal(isRetryable(503), true);
assert.equal(isRetryable(599), true);
assert.equal(isRetryable(429), true, '"not now" is not "not ever"');
assert.equal(isRetryable(408), true, 'a timeout deserves another go');
// Repeating a request the server has already rejected on its merits cannot help.
assert.equal(isRetryable(400), false);
assert.equal(isRetryable(401), false);
assert.equal(isRetryable(403), false);
assert.equal(isRetryable(404), false);
assert.equal(isRetryable(422), false);
assert.equal(isRetryable(200), false, 'success is not a retry case');
assert.equal(isRetryable(600), false, 'nonsense status, no retry');

assert.ok(MAX_ATTEMPTS >= 2 && MAX_ATTEMPTS <= 5, 'enough to ride out a blip, not enough to hammer');

// ── Backoff ──
// With jitter pinned to its midpoint the growth is exactly exponential.
const mid = () => 0.5;
assert.equal(retryDelay(1, 400, mid), 400);
assert.equal(retryDelay(2, 400, mid), 800);
assert.equal(retryDelay(3, 400, mid), 1600);
assert.equal(retryDelay(4, 400, mid), 3200);
// The wait is capped, or a long-lived retry loop would drift into minutes.
assert.equal(retryDelay(10, 400, mid), 8000);
assert.equal(retryDelay(50, 400, mid), 8000);

// Jitter stays inside ±25% and never returns the same value for everyone.
{
  const low = retryDelay(2, 400, () => 0);
  const high = retryDelay(2, 400, () => 0.999);
  assert.equal(low, 600, 'floor is 75% of the nominal wait');
  assert.ok(high <= 1000 && high >= 999, 'ceiling is 125%');
  assert.notEqual(low, high, 'concurrent failures must not all return together');
}
// Attempt numbering is forgiving: 0 or negative behaves like the first attempt.
assert.equal(retryDelay(0, 400, mid), 400);
assert.equal(retryDelay(-3, 400, mid), 400);

console.log('retry.test.ts ✓');
