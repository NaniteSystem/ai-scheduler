import assert from 'node:assert/strict';
import {
  createPinRecord, hashPin, isValidPin, LOCK_TIMEOUTS, normalizePinRecord,
  normalizeTimeout, shouldLock, verifyPin,
} from './appLock.ts';

// ── What counts as a PIN ──
assert.equal(isValidPin('1234'), true);
assert.equal(isValidPin('12345678'), true);
assert.equal(isValidPin('123'), false, 'too short to be worth asking for');
assert.equal(isValidPin('123456789'), false);
assert.equal(isValidPin('12a4'), false, 'digits only — the keypad has no letters');
assert.equal(isValidPin(''), false);
assert.equal(isValidPin(' 1234'), false);

// ── Hashing ──
{
  const record = await createPinRecord('1234', 5);
  assert.match(record.hash, /^[0-9a-f]{64}$/);
  assert.equal(record.timeoutMinutes, 5);
  assert.equal(record.length, 4, 'the keypad needs to know how many dots to draw');
  assert.equal(await verifyPin('1234', record), true);
  assert.equal(await verifyPin('4321', record), false);
  assert.equal(await verifyPin('nonsense', record), false);
  // The PIN itself never appears in what gets stored.
  assert.ok(!JSON.stringify(record).includes('1234'));

  // Two people choosing the same PIN do not end up with the same stored hash.
  const other = await createPinRecord('1234', 5);
  assert.notEqual(record.salt, other.salt);
  assert.notEqual(record.hash, other.hash);
}
{
  // Same salt and PIN, same hash — otherwise unlocking would be a coin toss.
  const a = await hashPin('9999', 'salt');
  const b = await hashPin('9999', 'salt');
  assert.equal(a, b);
  assert.notEqual(a, await hashPin('9999', 'other-salt'));
}
await assert.rejects(() => createPinRecord('abc', 0), /invalid-pin/);

// ── Timeouts ──
assert.equal(normalizeTimeout(5), 5);
assert.equal(normalizeTimeout('15'), 15);
assert.equal(normalizeTimeout(7), 0, 'an unoffered value falls back to locking at once');
assert.equal(normalizeTimeout(undefined), 0);
assert.deepEqual([...LOCK_TIMEOUTS], [0, 1, 5, 15]);

// ── Repairing what was stored ──
assert.equal(normalizePinRecord(null), null);
assert.equal(normalizePinRecord({ salt: 'abc' }), null, 'half a record is no record');
assert.equal(normalizePinRecord({ salt: 'abc', hash: 'not-a-hash' }), null);
{
  const hash = 'a'.repeat(64);
  assert.deepEqual(normalizePinRecord({ salt: 'abc', hash, timeoutMinutes: 99 }),
    { salt: 'abc', hash, timeoutMinutes: 0, length: 4 });
  assert.equal(normalizePinRecord({ salt: 'abc', hash, length: 6 })?.length, 6);
  assert.equal(normalizePinRecord({ salt: 'abc', hash, length: 99 })?.length, 4, 'a nonsense length still draws a usable keypad');
}

// ── When the lock closes ──
{
  const record = { salt: 's', hash: 'h', timeoutMinutes: 0, length: 4 };
  assert.equal(shouldLock(null, 60_000), false, 'no PIN set, nothing to lock');
  assert.equal(shouldLock(record, 0), true, 'zero timeout means every trip away locks it');
  assert.equal(shouldLock({ ...record, timeoutMinutes: 5 }, 4 * 60_000), false, 'still within the grace period');
  assert.equal(shouldLock({ ...record, timeoutMinutes: 5 }, 5 * 60_000), true);
  // A clock that moved backwards (timezone change, manual set) must not be an
  // excuse to leave the app open.
  assert.equal(shouldLock({ ...record, timeoutMinutes: 15 }, -1), true);
}

console.log('appLock.test.ts ✓');
