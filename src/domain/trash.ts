import type { GTDTask, Session } from '../types';

/** How long a deleted task stays recoverable before it is purged for good. */
export const TRASH_RETENTION_DAYS = 30;

const DAY_MS = 86_400_000;

/** When was this task thrown away? Falls back to the last edit for tasks
 *  trashed before `trashedAt` existed, so old installs still expire. */
export function trashedTime(task: GTDTask): number {
  const stamp = task.trashedAt || task.updatedAt || task.createdAt;
  const ms = stamp ? Date.parse(stamp) : NaN;
  return Number.isNaN(ms) ? 0 : ms;
}

/** Days until this task is purged; 0 once it is due. */
export function daysUntilPurge(task: GTDTask, now: number = Date.now()): number {
  const elapsed = now - trashedTime(task);
  return Math.max(0, Math.ceil((TRASH_RETENTION_DAYS * DAY_MS - elapsed) / DAY_MS));
}

export const isTrashed = (task: GTDTask) => task.status === 'trash';

/**
 * Drop every reference the rest of the store still holds to purged tasks.
 *
 * A hard delete has to clean up after itself: a session left pointing at a
 * task id that no longer exists renders as a ghost block and breaks the
 * task↔calendar sync pass on the next load.
 */
function detachSessions(sessions: Session[], removed: Set<string>): Session[] {
  if (!removed.size) return sessions;
  let changed = false;
  const next = sessions.map(session => {
    if (!session.taskId || !removed.has(session.taskId)) return session;
    changed = true;
    const { taskId, ...rest } = session;
    return rest as Session;
  });
  return changed ? next : sessions;
}

interface PurgeResult { gtdTasks: GTDTask[]; sessions: Session[]; purged: number }

function purgeWhere(
  gtdTasks: GTDTask[],
  sessions: Session[],
  doomed: (task: GTDTask) => boolean,
): PurgeResult {
  const removed = new Set<string>();
  for (const task of gtdTasks) if (isTrashed(task) && doomed(task)) removed.add(task.id);
  if (!removed.size) return { gtdTasks, sessions, purged: 0 };
  return {
    gtdTasks: gtdTasks.filter(task => !removed.has(task.id)),
    sessions: detachSessions(sessions, removed),
    purged: removed.size,
  };
}

/** Permanently delete one task from the trash. A task not in the trash is left
 *  alone — permanent deletion is only ever reachable via the trash screen. */
export function purgeTask(gtdTasks: GTDTask[], sessions: Session[], id: string): PurgeResult {
  return purgeWhere(gtdTasks, sessions, task => task.id === id);
}

/** Permanently delete everything currently in the trash. */
export function emptyTrash(gtdTasks: GTDTask[], sessions: Session[]): PurgeResult {
  return purgeWhere(gtdTasks, sessions, () => true);
}

/**
 * Purge trash older than the retention window.
 *
 * Without this the trash only ever grows: `deleteTask` flips a status and
 * nothing removes the row, so localStorage fills up until writes start
 * throwing. Runs on every app start.
 */
export function purgeExpiredTrash(
  gtdTasks: GTDTask[],
  sessions: Session[],
  now: number = Date.now(),
): PurgeResult {
  const cutoff = now - TRASH_RETENTION_DAYS * DAY_MS;
  return purgeWhere(gtdTasks, sessions, task => trashedTime(task) <= cutoff);
}
