import { useEffect, useState } from 'react';

export type ConnectionState = 'online' | 'offline' | 'restored';

/**
 * Connection state for the offline banner (L10/L11).
 *
 * 'restored' is a brief state after coming back, so the banner can confirm the
 * recovery instead of vanishing silently and leaving the user unsure whether
 * anything changed. It clears itself after a few seconds.
 */
export function useOnlineStatus(restoredMs = 3000): ConnectionState {
  const [state, setState] = useState<ConnectionState>(
    () => (typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online'),
  );

  useEffect(() => {
    const goOffline = () => setState('offline');
    // Only announce a recovery to someone who saw the failure.
    const goOnline = () => setState(current => (current === 'offline' ? 'restored' : 'online'));
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  useEffect(() => {
    if (state !== 'restored') return;
    const id = setTimeout(() => setState('online'), restoredMs);
    return () => clearTimeout(id);
  }, [state, restoredMs]);

  return state;
}
