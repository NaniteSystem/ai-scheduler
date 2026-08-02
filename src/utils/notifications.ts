import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { Session, GTDTask, Habit } from '../types';
import { useStore, habitDueOn } from '../store';
import { translate, type Lang } from '../i18n';
import {
  actionsNeedRebuild,
  channelsNeedRebuild,
  markActionsBuilt,
  markChannelsBuilt,
} from './notificationState';
import {
  SNOOZE_MINUTES,
  deadlineWarnings,
  inQuietHours,
  nextDailyAt,
  overdueTasks,
  sessionReminder,
  naggingReminders,
  taskReminders,
  tasksDueOn,
} from '../domain/reminders';

const isNative = () => Capacitor.isNativePlatform();

// Stable positive 31-bit numeric id derived from a string key.
function notifId(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return Math.abs(h) % 2147483646 + 1;
}

/** Ids owned by other subsystems, which a reminder re-sync must not cancel. */
const TIMER_NOTIFICATION_IDS = new Set([99001, 99002, 99010]);

/** Fixed ids for the daily summaries, so re-syncing replaces rather than stacks. */
const MORNING_ID = 99020;
const EVENING_ID = 99021;

/**
 * Separate channels so a person can silence summaries without losing the
 * reminder that actually matters (C16). Android ignores per-notification sound
 * and vibration settings once a channel exists, so these carry those too.
 */
export const CHANNELS = {
  reminders: 'reminders',
  summaries: 'summaries',
  timer: 'timer',
} as const;

/** Grouping key: 20 separate reminders in the shade is unusable (C21). */
const GROUP_REMINDERS = 'nebulla.reminders';

let listenerAttached = false;

async function ensureChannels(): Promise<void> {
  if (!isNative() || !channelsNeedRebuild()) return;
  try {
    const { lang, notifPrefs } = useStore.getState();
    const vibrate = notifPrefs.vibrate !== false;
    await LocalNotifications.createChannel({
      id: CHANNELS.reminders,
      name: translate(lang, 'notif.channelReminders'),
      description: translate(lang, 'notif.channelRemindersSub'),
      importance: 5,
      visibility: 1,
      vibration: vibrate,
    });
    await LocalNotifications.createChannel({
      id: CHANNELS.summaries,
      name: translate(lang, 'notif.channelSummaries'),
      description: translate(lang, 'notif.channelSummariesSub'),
      importance: 3,
      visibility: 1,
      vibration: vibrate,
    });
    await LocalNotifications.createChannel({
      id: CHANNELS.timer,
      name: translate(lang, 'notif.channelTimer'),
      description: translate(lang, 'notif.channelTimerSub'),
      importance: 3,
      visibility: 1,
      vibration: false,
    });
    markChannelsBuilt();
  } catch { /* channels are a nicety; scheduling still works without them */ }
}

/** Snooze + Done buttons on a reminder (C7/C8/C9). */
async function registerReminderActions(): Promise<void> {
  if (!isNative() || !actionsNeedRebuild()) return;
  try {
    const { lang, notifPrefs } = useStore.getState();
    const snooze = notifPrefs.snoozeMinutes || 10;
    await LocalNotifications.registerActionTypes({
      types: [{
        id: 'REMINDER',
        actions: [
          { id: 'done', title: translate(lang, 'notif.actionDone') },
          { id: 'snooze', title: translate(lang, 'notif.actionSnooze', { n: snooze }) },
        ],
      }],
    });
    markActionsBuilt();
  } catch { /* best-effort */ }
}

/**
 * Handle taps and action buttons on reminders.
 *
 * "Done" completes the task from the shade; "Snooze" re-arms the same reminder;
 * a plain tap opens the task (C10). Anything without a task id just opens the app.
 */
export async function initReminderActionListener(): Promise<void> {
  if (!isNative() || listenerAttached) return;
  listenerAttached = true;
  try {
    await LocalNotifications.addListener('localNotificationActionPerformed', async (event) => {
      const taskId = (event.notification.extra as { taskId?: string } | undefined)?.taskId;
      const store = useStore.getState();

      if (event.actionId === 'done' && taskId) {
        store.processTask(taskId, 'done');
        return;
      }
      if (event.actionId === 'snooze') {
        const minutes = useStore.getState().notifPrefs.snoozeMinutes || 10;
        const at = new Date(Date.now() + minutes * 60_000);
        try {
          await LocalNotifications.schedule({
            notifications: [{
              id: notifId(`snooze:${event.notification.id}:${at.getTime()}`),
              title: event.notification.title,
              body: event.notification.body,
              actionTypeId: 'REMINDER',
              channelId: CHANNELS.reminders,
              group: GROUP_REMINDERS,
              extra: event.notification.extra,
              schedule: { at, allowWhileIdle: true },
            }],
          });
        } catch { /* best-effort */ }
        return;
      }
      // Plain tap → open the task it refers to.
      if (taskId) {
        store.setActiveView('inbox');
        store.openEditTask(taskId);
      }
    });
  } catch { /* best-effort */ }
}

export async function ensureNotifPermission(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
    return perm.display === 'granted';
  } catch {
    return false;
  }
}

/**
 * Can we still schedule to-the-minute reminders?
 *
 * Android 12+ gates exact alarms behind SCHEDULE_EXACT_ALARM, and Android 14
 * lets the user revoke it at any time. When it is off, reminders silently
 * become inexact — the system may hold them back by ~15 minutes, which for a
 * planner reads as "the notification never came".
 *
 * `null` means the question does not apply (web, or an OS old enough that exact
 * alarms are unconditional), so callers should not nag about it.
 */
export async function checkExactAlarms(): Promise<boolean | null> {
  if (!isNative()) return null;
  try {
    const { exact_alarm } = await LocalNotifications.checkExactNotificationSetting();
    return exact_alarm === 'granted';
  } catch {
    return null;
  }
}

/**
 * Send the user to the system screen where exact alarms are granted.
 *
 * Note: Android restarts the app when this setting changes, and any alarm
 * already scheduled with an exact trigger is dropped — `syncReminders()` on the
 * next launch re-creates them all, so nothing is permanently lost.
 */
export async function requestExactAlarms(): Promise<boolean | null> {
  if (!isNative()) return null;
  try {
    const { exact_alarm } = await LocalNotifications.changeExactNotificationSetting();
    return exact_alarm === 'granted';
  } catch {
    return null;
  }
}

interface Pending {
  id: number;
  title: string;
  body: string;
  at: Date;
  channelId: string;
  taskId?: string;
  actions?: boolean;
}

/**
 * Upcoming habit reminders: for each active habit with a reminderTime, schedule
 * one-off notifications on its next due days (so all recurrence rules work). We
 * cap the look-ahead per habit to keep the total under the OS pending limit.
 */
function habitReminders(habits: Habit[], now: number, lang: Lang, lookAheadDays = 14, maxPerHabit = 7): Pending[] {
  const out: Pending[] = [];
  for (const h of habits) {
    if (h.archived || !h.reminderTime) continue;
    const [hh, mm] = h.reminderTime.split(':').map(Number);
    if (isNaN(hh) || isNaN(mm)) continue;
    let scheduled = 0;
    for (let i = 0; i < lookAheadDays && scheduled < maxPerHabit; i++) {
      const day = new Date();
      day.setDate(day.getDate() + i);
      day.setHours(hh, mm, 0, 0);
      if (day.getTime() <= now) continue;
      if (!habitDueOn(h, day)) continue;
      out.push({
        id: notifId(`habit:${h.id}:${i}`),
        title: `${h.emoji || '✅'} ${h.title}`,
        body: translate(lang, 'notif.habit'),
        at: new Date(day),
        channelId: CHANNELS.reminders,
      });
      scheduled++;
    }
  }
  return out;
}

const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const dayKey = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** The morning "here's your day" and evening "what's left" summaries (C5/C6). */
function summaryNotifications(tasks: GTDTask[], sessions: Session[], lang: Lang, now: Date): Pending[] {
  const { notifPrefs } = useStore.getState();
  const out: Pending[] = [];

  if (notifPrefs.morningSummary) {
    const at = nextDailyAt(notifPrefs.morningTime || '08:00', now);
    if (at) {
      const key = dayKey(at);
      const due = tasksDueOn(tasks, key).length;
      const blocks = sessions.filter(s => s.date === key && s.status !== 'done').length;
      out.push({
        id: MORNING_ID,
        title: translate(lang, 'notif.morningTitle'),
        body: due + blocks === 0
          ? translate(lang, 'notif.morningEmpty')
          : translate(lang, 'notif.morningBody', { tasks: due, blocks }),
        at,
        channelId: CHANNELS.summaries,
      });
    }
  }

  if (notifPrefs.eveningSummary) {
    const at = nextDailyAt(notifPrefs.eveningTime || '21:00', now);
    if (at) {
      const key = dayKey(at);
      const left = tasksDueOn(tasks, key).length;
      const late = overdueTasks(tasks, key).length;
      out.push({
        id: EVENING_ID,
        title: translate(lang, 'notif.eveningTitle'),
        body: left + late === 0
          ? translate(lang, 'notif.eveningClear')
          : translate(lang, 'notif.eveningBody', { left, late }),
        at,
        channelId: CHANNELS.summaries,
      });
    }
  }

  return out;
}

/**
 * Re-sync every scheduled reminder to match the current data.
 *
 * Cancels everything this module owns, then reschedules from scratch. Safe to
 * call on any data change; ids are derived from content so repeats are stable.
 */
export async function syncReminders(sessions: Session[], tasks: GTDTask[] = [], habits: Habit[] = []): Promise<void> {
  if (!isNative()) return;
  try {
    const granted = await ensureNotifPermission();
    if (!granted) return;
    await ensureChannels();
    await registerReminderActions();

    const pending = await LocalNotifications.getPending();
    const ours = pending.notifications.filter(n => !TIMER_NOTIFICATION_IDS.has(n.id));
    if (ours.length) {
      await LocalNotifications.cancel({ notifications: ours.map(n => ({ id: n.id })) });
    }

    const { lang, notifPrefs, habitRemindersEnabled } = useStore.getState();
    const now = new Date();
    const all: Pending[] = [];

    if (notifPrefs.sessions) {
      for (const s of sessions) {
        const at = sessionReminder(s, now);
        if (!at) continue;
        all.push({
          id: notifId(s.id),
          title: s.title || translate(lang, 'notif.session'),
          body: s.allDay ? translate(lang, 'notif.today') : translate(lang, 'notif.at', { time: clock(at) }),
          at,
          channelId: CHANNELS.reminders,
        });
      }
    }

    if (notifPrefs.tasks) {
      for (const task of tasks) {
        for (const reminder of taskReminders(task, now)) {
          all.push({
            id: notifId(`task:${task.id}:${reminder.offset ?? 'abs'}`),
            title: task.title || translate(lang, 'notif.session'),
            body: reminder.offset
              ? translate(lang, 'notif.dueIn', { time: clock(reminder.at) })
              : translate(lang, 'notif.at', { time: clock(reminder.at) }),
            at: reminder.at,
            channelId: CHANNELS.reminders,
            taskId: task.id,
            actions: true,
          });
          // C25: a follow-up for the reminder nobody acted on. Finishing the
          // task removes these on the next sync, since the whole set is rebuilt.
          naggingReminders(reminder.at, notifPrefs.nagMinutes, now).forEach((at, i) => {
            all.push({
              id: notifId(`nag:${task.id}:${reminder.offset ?? 'abs'}:${i}`),
              title: task.title || translate(lang, 'notif.session'),
              body: translate(lang, 'notif.stillOpen'),
              at,
              channelId: CHANNELS.reminders,
              taskId: task.id,
              actions: true,
            });
          });
        }
      }
      // C26: warn before a deadline even when no reminder was set.
      const days = notifPrefs.deadlineWarningDays || 0;
      for (const { task, at } of deadlineWarnings(tasks, days, now)) {
        all.push({
          id: notifId(`deadline:${task.id}`),
          title: translate(lang, 'notif.deadlineTitle'),
          body: translate(lang, 'notif.deadlineBody', { title: task.title, n: days }),
          at,
          channelId: CHANNELS.reminders,
          taskId: task.id,
          actions: true,
        });
      }
    }

    if (habitRemindersEnabled) all.push(...habitReminders(habits, now.getTime(), lang));
    all.push(...summaryNotifications(tasks, sessions, lang, now));

    const scheduled = all
      .filter(n => !inQuietHours(n.at, notifPrefs))
      // The OS caps pending alarms; keep the soonest so nothing near-term is lost.
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .slice(0, 400);

    if (scheduled.length) {
      await LocalNotifications.schedule({
        notifications: scheduled.map(n => ({
          id: n.id,
          title: n.title,
          body: n.body,
          channelId: n.channelId,
          group: GROUP_REMINDERS,
          ...(n.actions ? { actionTypeId: 'REMINDER' } : {}),
          ...(n.taskId ? { extra: { taskId: n.taskId } } : {}),
          schedule: { at: n.at, allowWhileIdle: true },
        })),
      });
    }
  } catch {
    /* notifications are best-effort */
  }
}

export { SNOOZE_MINUTES };
