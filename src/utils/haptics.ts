import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

import { useStore } from '../store';

// M17: checked here rather than at the ~20 call sites, so switching vibration
// off cannot be defeated by one helper someone forgot to guard.
const canVibrate = () => useStore.getState().uiPrefs.haptics
  && (Capacitor.isNativePlatform() || (typeof navigator !== 'undefined' && 'vibrate' in navigator));

/** Light tick — button presses, toggles, swipe thresholds. */
export async function hapticTick() {
  if (!canVibrate()) return;
  try { await Haptics.impact({ style: ImpactStyle.Light }); } catch { /* web without vibrate — ignore */ }
}

/** Success buzz — completing a task/habit/session. */
export async function hapticSuccess() {
  if (!canVibrate()) return;
  try { await Haptics.notification({ type: NotificationType.Success }); } catch { /* ignore */ }
}
