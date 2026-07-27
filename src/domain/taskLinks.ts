import type { GTDTask } from '../types.ts';

/**
 * Links between tasks — dependencies and plain relations — plus subtask ordering.
 *
 * Dependencies are the part worth guarding: a cycle ("A waits for B, B waits for
 * A") makes both tasks permanently unstartable, and nothing in the UI would
 * explain why. All the graph rules live here so they can be tested directly.
 */

const isOpen = (task: GTDTask) => task.status !== 'done' && task.status !== 'trash' && !task.isArchived;

/** Blockers of `task` that are still open, in the order they were added. */
export function openBlockers(task: GTDTask, tasks: GTDTask[]): GTDTask[] {
  if (!task.blockedBy?.length) return [];
  const byId = new Map(tasks.map(t => [t.id, t]));
  return task.blockedBy
    .map(id => byId.get(id))
    .filter((t): t is GTDTask => !!t && isOpen(t));
}

/** Tasks this one is blocking — the reverse edge, derived rather than stored. */
export function blocking(taskId: string, tasks: GTDTask[]): GTDTask[] {
  return tasks.filter(t => isOpen(t) && t.blockedBy?.includes(taskId));
}

/**
 * Would making `taskId` depend on `blockerId` close a loop?
 *
 * Walks the existing dependency edges from the proposed blocker: if `taskId` is
 * reachable, adding the edge would make the pair mutually blocked forever.
 */
export function wouldCreateCycle(tasks: GTDTask[], taskId: string, blockerId: string): boolean {
  if (taskId === blockerId) return true;
  const byId = new Map(tasks.map(t => [t.id, t]));
  const seen = new Set<string>();
  const stack = [blockerId];
  while (stack.length) {
    const current = stack.pop()!;
    if (current === taskId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const next of byId.get(current)?.blockedBy ?? []) stack.push(next);
  }
  return false;
}

/** Add a dependency, refusing self-links, duplicates and cycles. */
export function addBlocker(tasks: GTDTask[], taskId: string, blockerId: string): GTDTask[] {
  if (!tasks.some(t => t.id === blockerId)) return tasks;
  if (wouldCreateCycle(tasks, taskId, blockerId)) return tasks;
  let changed = false;
  const updated = tasks.map(task => {
    if (task.id !== taskId) return task;
    const current = task.blockedBy ?? [];
    if (current.includes(blockerId)) return task;
    changed = true;
    return { ...task, blockedBy: [...current, blockerId] };
  });
  return changed ? updated : tasks;
}

export function removeBlocker(tasks: GTDTask[], taskId: string, blockerId: string): GTDTask[] {
  let changed = false;
  const updated = tasks.map(task => {
    if (task.id !== taskId || !task.blockedBy?.includes(blockerId)) return task;
    changed = true;
    const blockedBy = task.blockedBy.filter(id => id !== blockerId);
    return { ...task, blockedBy: blockedBy.length ? blockedBy : undefined };
  });
  return changed ? updated : tasks;
}

/**
 * Link or unlink two tasks as "related" (G19).
 *
 * The relation is symmetric, so both sides are written; storing one direction
 * would leave the link invisible from whichever task you happened to open.
 */
export function toggleRelated(tasks: GTDTask[], aId: string, bId: string): GTDTask[] {
  if (aId === bId) return tasks;
  if (!tasks.some(t => t.id === aId) || !tasks.some(t => t.id === bId)) return tasks;
  const a = tasks.find(t => t.id === aId)!;
  const linked = a.relatedIds?.includes(bId) ?? false;
  const apply = (task: GTDTask, otherId: string): GTDTask => {
    const current = task.relatedIds ?? [];
    if (linked) {
      const next = current.filter(id => id !== otherId);
      return { ...task, relatedIds: next.length ? next : undefined };
    }
    if (current.includes(otherId)) return task;
    return { ...task, relatedIds: [...current, otherId] };
  };
  return tasks.map(task =>
    task.id === aId ? apply(task, bId)
    : task.id === bId ? apply(task, aId)
    : task);
}

/** Drop every reference to a task that no longer exists. */
export function pruneLinks(tasks: GTDTask[]): GTDTask[] {
  const ids = new Set(tasks.map(t => t.id));
  let changed = false;
  const updated = tasks.map(task => {
    const blockedBy = task.blockedBy?.filter(id => ids.has(id));
    const relatedIds = task.relatedIds?.filter(id => ids.has(id));
    const blockersChanged = !!task.blockedBy && blockedBy!.length !== task.blockedBy.length;
    const relatedChanged = !!task.relatedIds && relatedIds!.length !== task.relatedIds.length;
    if (!blockersChanged && !relatedChanged) return task;
    changed = true;
    return {
      ...task,
      blockedBy: blockedBy?.length ? blockedBy : undefined,
      relatedIds: relatedIds?.length ? relatedIds : undefined,
    };
  });
  return changed ? updated : tasks;
}

type Subtask = NonNullable<GTDTask['subtasks']>[number];

/** Move a subtask to a new position (G6). Out-of-range indexes are a no-op. */
export function moveSubtask(subtasks: Subtask[], from: number, to: number): Subtask[] {
  if (from === to) return subtasks;
  if (from < 0 || from >= subtasks.length || to < 0 || to >= subtasks.length) return subtasks;
  const next = [...subtasks];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** True when a task has subtasks and every one of them is ticked (G3). */
export function allSubtasksDone(task: GTDTask): boolean {
  return !!task.subtasks?.length && task.subtasks.every(s => s.done);
}
