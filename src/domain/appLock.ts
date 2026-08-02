/**
 * PIN lock (I8) and the auto-lock timeout (I10).
 *
 * What this is honest about: the data on disk is not encrypted (I12), so the
 * lock keeps a borrowed or briefly unattended phone out of the app — it is not
 * protection against someone with the device in a lab. Saying otherwise in the
 * interface would be the real security failure.
 */

export interface PinRecord {
  /** Random per-device salt, so two people choosing 1234 do not share a hash. */
  salt: string;
  hash: string;
  /** Minutes in the background before the lock closes again; 0 = immediately. */
  timeoutMinutes: number;
  /**
   * How many digits to expect, so the keypad can show the right number of dots
   * and judge an attempt the moment it is complete. It leaks the length to
   * anyone reading local storage — who already has the salted hash and the data
   * itself, so the honest trade is a keypad that behaves properly.
   */
  length: number;
}

export const LOCK_TIMEOUTS = [0, 1, 5, 15] as const;
export const PIN_MIN = 4;
export const PIN_MAX = 8;

/** Digits only, and long enough to be worth asking for. */
export function isValidPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_MIN},${PIN_MAX}}$`).test(pin);
}

const toHex = (buffer: ArrayBuffer): string =>
  [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');

/**
 * Hash a PIN with its salt.
 *
 * A four-digit PIN has ten thousand possibilities: no amount of hashing makes
 * that unguessable to someone holding the stored value. The hash exists so the
 * PIN itself is not sitting in localStorage in plain sight, not to resist an
 * offline attack it cannot win.
 */
export async function hashPin(pin: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return toHex(digest);
}

export async function createPinRecord(pin: string, timeoutMinutes: number, salt?: string): Promise<PinRecord> {
  if (!isValidPin(pin)) throw new Error('invalid-pin');
  const useSalt = salt ?? toHex(crypto.getRandomValues(new Uint8Array(16)).buffer);
  return {
    salt: useSalt,
    hash: await hashPin(pin, useSalt),
    timeoutMinutes: normalizeTimeout(timeoutMinutes),
    length: pin.length,
  };
}

export async function verifyPin(pin: string, record: PinRecord): Promise<boolean> {
  if (!isValidPin(pin)) return false;
  return (await hashPin(pin, record.salt)) === record.hash;
}

export function normalizeTimeout(minutes: unknown): number {
  const value = Number(minutes);
  return (LOCK_TIMEOUTS as readonly number[]).includes(value) ? value : 0;
}

/** Repair a stored record, or drop it entirely if it is not usable. */
export function normalizePinRecord(value: unknown): PinRecord | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<PinRecord>;
  if (typeof raw.salt !== 'string' || typeof raw.hash !== 'string') return null;
  if (!raw.salt || !/^[0-9a-f]{64}$/.test(raw.hash)) return null;
  const length = Number(raw.length);
  return {
    salt: raw.salt,
    hash: raw.hash,
    timeoutMinutes: normalizeTimeout(raw.timeoutMinutes),
    length: Number.isInteger(length) && length >= PIN_MIN && length <= PIN_MAX ? length : PIN_MIN,
  };
}

/**
 * Should the app ask for the PIN again?
 *
 * `awayMs` is how long the app has been out of sight. A zero timeout means every
 * trip to another app locks it; anything else gives a grace period so switching
 * to the calendar to check a date does not become a chore.
 */
export function shouldLock(record: PinRecord | null, awayMs: number): boolean {
  if (!record) return false;
  if (awayMs < 0) return true;
  return awayMs >= record.timeoutMinutes * 60_000;
}
