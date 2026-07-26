import type { GTDStatus, GTDTask, RecurrenceRule, RecurringPattern, Session } from '../types.ts';
import { createId } from './id.ts';
import { dateKey, fromLegacyPattern, nextOccurrence, occurrences } from './recurrenceRule.ts';

export interface TaskSessionState {
  gtdTasks: GTDTask[];
  sessions: Session[];
}

/** The rule a task repeats by, upgrading a legacy flat pattern on the fly. */
export function taskRule(task: GTDTask): RecurrenceRule | undefined {
  if (task.recurrenceRule) return task.recurrenceRule;
  if (task.recurring) return fromLegacyPattern(task.recurring, task.recurFromCompletion);
  return undefined;
}

/** Does this task repeat? Checks both the structured rule and the legacy field —
 *  testing `task.recurring` alone silently misses every rule-based task. */
export const isRecurring = (task: GTDTask): boolean => !!task.recurrenceRule || !!task.recurring;

/** Does the rule still fire on `date`? Used by the planners to lay out repeats. */
export function recurringFiresOn(task: GTDTask, date: Date): boolean {
  const rule = taskRule(task);
  if (!rule) return false;
  const anchor = (task.scheduledDate || task.dueDate || task.createdAt).slice(0, 10);
  const key = dateKey(date);
  if (key < anchor) return false;
  // A single-date lookup only needs the window around that date.
  return occurrences(rule, anchor, 1, key)[0] === key;
}

/**
 * Next future occurrence for a recurring task, or null once the series has run
 * out (an `until` date or occurrence `count` was reached).
 *
 * A `fromCompletion` rule re-anchors on today, which is what makes "every 3 days
 * after I finish it" drift with actual behaviour instead of tracking a fixed
 * calendar. Everything else stays anchored on the original due date so a late
 * completion doesn't shift the whole series.
 */
export function nextDueDate(
  base: string | undefined,
  rule: RecurrenceRule | RecurringPattern,
  today: Date = new Date(),
): string | null {
  const r = typeof rule === 'string' ? fromLegacyPattern(rule) : rule;
  const todayKey = dateKey(today);
  const anchor = r.fromCompletion || !base ? todayKey : base;
  // Never propose a date in the past: a task completed weeks late should land on
  // its next upcoming slot, not on one that already went by.
  const cursor = anchor > todayKey ? anchor : todayKey;
  return nextOccurrence(r, anchor, cursor);
}

export function linkedTaskId(session: Session, tasks: GTDTask[]): string | undefined {
  return session.taskId || tasks.find(task => task.sessionId === session.id)?.id;
}

/** Canonical task status transition, including recurrence and linked calendar time. */
export function transitionTaskStatus(
  state: TaskSessionState,
  taskId: string,
  status: GTDStatus,
  patch: Partial<GTDTask> = {},
  now: Date = new Date(),
  idFactory: (prefix: string) => string = createId,
): TaskSessionState {
  const original = state.gtdTasks.find(task => task.id === taskId);
  if (!original) return state;

  const timestamp = now.toISOString();
  const completedAt = status === 'done' ? (original.completedAt || timestamp) : undefined;
  // A task only remains scheduled while its reservation exists in the calendar.
  // Moving it back to Inbox/Next/Later must not leave a ghost time block behind.
  const unschedule = status !== 'scheduled' && status !== 'done' && !!linkedSessionIdForTask(original, state.sessions);
  const tasks = state.gtdTasks.map(task => task.id === taskId
    ? {
        ...task,
        ...patch,
        ...(unschedule ? { sessionId: undefined, scheduledDate: undefined } : {}),
        status,
        processedAt: timestamp,
        updatedAt: timestamp,
        completedAt,
      }
    : task);
  const sessions = status === 'done'
    ? state.sessions.map(session => session.taskId === taskId || session.id === original.sessionId
      ? { ...session, status: 'done' as const }
      : session)
    : unschedule
      ? state.sessions.filter(session => session.taskId !== taskId && session.id !== original.sessionId)
    : state.sessions;

  const rule = taskRule(original);
  if (status !== 'done' || original.status === 'done' || !rule) {
    return { gtdTasks: tasks, sessions };
  }

  // A bounded series (until / count) eventually stops producing dates. When it
  // does, completing the last occurrence simply finishes the task instead of
  // spawning an orphan with no due date.
  const dueDate = nextDueDate(original.dueDate, rule, now);
  if (!dueDate) return { gtdTasks: tasks, sessions };

  const next: GTDTask = {
    ...original,
    id: idFactory('task'),
    sessionId: undefined,
    status: 'next-action',
    createdAt: timestamp,
    updatedAt: timestamp,
    processedAt: undefined,
    completedAt: undefined,
    scheduledDate: undefined,
    dueDate,
    remindAt: original.remindAt && original.dueDate
      ? `${dueDate}T${original.remindAt.slice(11, 16) || '09:00'}`
      : undefined,
    todayFocusDate: undefined,
    isTodayFocus: undefined,
    completedPomodoros: 0,
    subtasks: (original.subtasks || []).map(subtask => ({ ...subtask, done: false })),
  };
  return { gtdTasks: [next, ...tasks], sessions };
}

function linkedSessionIdForTask(task: GTDTask, sessions: Session[]): string | undefined {
  return task.sessionId || sessions.find(session => session.taskId === task.id)?.id;
}

/** Update a session and synchronize its explicitly linked task through one path. */
export function transitionSession(
  state: TaskSessionState,
  sessionId: string,
  patch: Partial<Session>,
  now: Date = new Date(),
): TaskSessionState {
  const before = state.sessions.find(session => session.id === sessionId);
  if (!before) return state;
  const after = { ...before, ...patch };
  const taskId = linkedTaskId(after, state.gtdTasks);
  let next: TaskSessionState = {
    sessions: state.sessions.map(session => session.id === sessionId ? after : session),
    gtdTasks: state.gtdTasks,
  };
  if (!taskId) return next;

  const timestamp = now.toISOString();
  next = {
    ...next,
    gtdTasks: next.gtdTasks.map(task => task.id !== taskId ? task : {
      ...task,
      sessionId,
      title: after.title || task.title,
      description: after.description || task.description,
      durationMinutes: after.durationMinutes || task.durationMinutes,
      scheduledDate: after.date || task.scheduledDate,
      status: task.status === 'done' || task.status === 'trash' ? task.status : 'scheduled',
      updatedAt: timestamp,
    }),
  };

  if (after.status === 'done' && before.status !== 'done') {
    return transitionTaskStatus(next, taskId, 'done', {}, now);
  }
  if (before.status === 'done' && after.status !== 'done') {
    const task = next.gtdTasks.find(item => item.id === taskId);
    if (task?.status === 'done' && !isRecurring(task)) {
      next = {
        ...next,
        gtdTasks: next.gtdTasks.map(item => item.id === taskId
          ? { ...item, status: 'scheduled', completedAt: undefined, updatedAt: timestamp }
          : item),
      };
    }
  }
  return next;
}

/** Delete time allocations without silently deleting a user's original task. */
export function removeSessions(state: TaskSessionState, sessionIds: Set<string>, now: Date = new Date()): TaskSessionState {
  if (!sessionIds.size) return state;
  const removed = state.sessions.filter(session => sessionIds.has(session.id));
  if (!removed.length) return state;
  const linkedTaskIds = new Set(removed.map(session => linkedTaskId(session, state.gtdTasks)).filter(Boolean) as string[]);
  const timestamp = now.toISOString();

  const gtdTasks = state.gtdTasks
    .filter(task => !(task.sessionId && sessionIds.has(task.sessionId) && task.id === `t-${task.sessionId}`))
    .map(task => {
      if (!linkedTaskIds.has(task.id) && !(task.sessionId && sessionIds.has(task.sessionId))) return task;
      return {
        ...task,
        sessionId: undefined,
        scheduledDate: undefined,
        status: task.status === 'scheduled' ? 'next-action' as const : task.status,
        updatedAt: timestamp,
      };
    });

  return { sessions: state.sessions.filter(session => !sessionIds.has(session.id)), gtdTasks };
}
