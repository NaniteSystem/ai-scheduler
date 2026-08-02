import { Capacitor, registerPlugin } from '@capacitor/core';
import { format } from 'date-fns';
import { ru, ja } from 'date-fns/locale';
import type { Session, GTDTask, Habit } from '../types';
import { useStore, habitDueOn } from '../store';
import { translate } from '../i18n';
import { hasTodayFocus } from '../domain/taskFocus';
import { isOpen } from '../domain/taskStatus';

interface WidgetBridgePlugin {
  setToday(opts: { date: string; lines: string; empty: string }): Promise<void>;
  setTaskShortcuts(opts: { items: { id: string; title: string }[] }): Promise<void>;
  batteryOptimized(): Promise<{ optimized: boolean }>;
  openBatterySettings(): Promise<void>;
  openChannelSettings(opts: { channelId: string }): Promise<void>;
}

const WidgetBridge = registerPlugin<WidgetBridgePlugin>('WidgetBridge');

const pad = (n: number) => String(n).padStart(2, '0');

/** Push a snapshot of today's agenda to the Android home-screen widget. Best-effort no-op on web. */
export async function syncWidget(sessions: Session[], tasks: GTDTask[], habits: Habit[]): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const lang = useStore.getState().lang;
    const now = new Date();
    const todayKey = format(now, 'yyyy-MM-dd');
    const items: string[] = [];

    const timed = sessions
      .filter(s => s.date === todayKey && !s.allDay && s.status !== 'done' && Number.isFinite(s.startHour))
      .sort((a, b) => (a.startHour * 60 + (a.startMinute || 0)) - (b.startHour * 60 + (b.startMinute || 0)));
    for (const s of timed) items.push(`${pad(s.startHour)}:${pad(s.startMinute || 0)}  ${s.title}`);

    // I13: a private task exists for the person holding the phone, not for
    // whoever glances at the home screen over their shoulder.
    const due = tasks.filter(t =>
      isOpen(t) && !t.private &&
      (hasTodayFocus(t, todayKey) || (t.dueDate && t.dueDate.slice(0, 10) <= todayKey)));
    for (const t of due) items.push(`•  ${t.title}`);

    for (const h of habits) {
      if (h.archived || !habitDueOn(h, now)) continue;
      if (h.log[todayKey]?.status === 'done') continue;
      items.push(`${h.emoji || '✓'}  ${h.title}`);
    }

    const lines = items.slice(0, 7).join('\n') + (items.length > 7 ? `\n+${items.length - 7}…` : '');
    const locale = lang === 'ru' ? ru : lang === 'ja' ? ja : undefined;
    await WidgetBridge.setToday({
      date: format(now, 'EEEE, d MMM', { locale }),
      lines,
      empty: translate(lang, 'widget.empty'),
    });

    // J10: the same "what am I doing today" list, projected onto the launcher.
    // Focused tasks first — those are the ones a person chose for today, rather
    // than everything that merely happens to be due.
    const shortcutTasks = [
      ...due.filter(t => hasTodayFocus(t, todayKey)),
      ...due.filter(t => !hasTodayFocus(t, todayKey)),
    ].slice(0, 3).map(t => ({ id: t.id, title: t.title }));
    await WidgetBridge.setTaskShortcuts({ items: shortcutTasks });
  } catch {
    /* widget is best-effort */
  }
}

/**
 * C13 — is the OS allowed to hold this app's alarms back to save battery?
 *
 * null where the question does not apply (the web build), so the settings screen
 * can stay quiet rather than warn about a platform it is not running on.
 */
export async function batteryOptimized(): Promise<boolean | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try { return (await WidgetBridge.batteryOptimized()).optimized; } catch { return null; }
}

/** Open the system screen where that restriction is lifted (C13). */
export async function openBatterySettings(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try { await WidgetBridge.openBatterySettings(); } catch { /* nothing to fall back to */ }
}

/** Open Android's own settings for a notification channel — sound included (C17). */
export async function openChannelSettings(channelId: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try { await WidgetBridge.openChannelSettings({ channelId }); } catch { /* nothing to fall back to */ }
}
