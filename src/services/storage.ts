/**
 * localStorage wrapper that notices when the browser stops accepting writes.
 *
 * Zustand's default storage swallows the `QuotaExceededError` a full origin
 * throws, so the app keeps running against an in-memory store and every edit
 * made after that point is lost on the next launch — silently. This surfaces
 * the failure instead, so the UI can warn before the data is gone.
 */

export type StorageStatus = 'ok' | 'quota-exceeded' | 'unavailable';

let status: StorageStatus = 'ok';
const listeners = new Set<(status: StorageStatus) => void>();

export function storageStatus(): StorageStatus {
  return status;
}

export function onStorageStatus(listener: (status: StorageStatus) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function setStatus(next: StorageStatus) {
  if (status === next) return;
  status = next;
  for (const listener of listeners) listener(next);
}

/**
 * A quota failure and a blocked-storage failure need different messages, and
 * browsers disagree on how they report the former: Firefox uses code 1014 with
 * its own name, Safari historically threw a plain `QuotaExceededError`, and
 * older Chrome used code 22.
 */
function isQuotaError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as DOMException).code;
  return error.name === 'QuotaExceededError'
    || error.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || code === 22
    || code === 1014;
}

export const safeStorage = {
  getItem: (name: string): string | null => {
    try {
      return localStorage.getItem(name);
    } catch {
      setStatus('unavailable');
      return null;
    }
  },
  setItem: (name: string, value: string): void => {
    try {
      localStorage.setItem(name, value);
      setStatus('ok');
    } catch (error) {
      setStatus(isQuotaError(error) ? 'quota-exceeded' : 'unavailable');
    }
  },
  removeItem: (name: string): void => {
    try {
      localStorage.removeItem(name);
    } catch {
      setStatus('unavailable');
    }
  },
};
