import type { GTDTask, Project } from '../types.ts';
import { taskRule } from './taskTransitions.ts';
import { describeRule } from './recurrenceRule.ts';

/** Plain-text exports of the task list: CSV for spreadsheets (H14), Markdown for notes (H15). */

const CSV_COLUMNS = [
  'title', 'status', 'priority', 'project', 'tags', 'dueDate', 'dueTime',
  'durationMinutes', 'actualMinutes', 'context', 'notes', 'createdAt', 'completedAt',
] as const;

/**
 * Quote a CSV field.
 *
 * A leading `=`, `+`, `-` or `@` is prefixed with a quote as well: spreadsheets
 * treat those as formulas, so an exported task called "=cmd" would execute on
 * open rather than display.
 */
export function csvField(value: unknown): string {
  const text = value == null ? '' : String(value);
  const guarded = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

export function tasksToCsv(tasks: GTDTask[], projects: Project[] = []): string {
  const projectTitle = new Map(projects.map(p => [p.id, p.title]));
  const rows = [CSV_COLUMNS.join(',')];
  for (const task of tasks) {
    if (task.status === 'trash') continue;
    rows.push([
      task.title,
      task.status,
      task.priority,
      task.projectId ? projectTitle.get(task.projectId) ?? '' : '',
      (task.tags ?? []).join(' '),
      task.dueDate ?? '',
      task.dueTime ?? '',
      task.durationMinutes ?? '',
      task.actualMinutes ?? '',
      task.context ?? '',
      task.notes ?? '',
      task.createdAt,
      task.completedAt ?? '',
    ].map(csvField).join(','));
  }
  return rows.join('\r\n') + '\r\n';
}

/** Markdown checklist grouped by project, with subtasks nested underneath. */
export function tasksToMarkdown(
  tasks: GTDTask[],
  projects: Project[] = [],
  translateRule: (task: GTDTask) => string | undefined = () => undefined,
): string {
  const visible = tasks.filter(task => task.status !== 'trash' && !task.isArchived);
  const byProject = new Map<string, GTDTask[]>();
  for (const task of visible) {
    const key = task.projectId ?? '';
    (byProject.get(key) ?? byProject.set(key, []).get(key)!).push(task);
  }

  const lines: string[] = ['# Tasks', ''];
  const sections = [...byProject.entries()].sort((a, b) => {
    // Unfiled tasks last: they are the leftovers, not the headline.
    if (!a[0]) return 1;
    if (!b[0]) return -1;
    return a[0].localeCompare(b[0]);
  });

  for (const [projectId, items] of sections) {
    const project = projects.find(p => p.id === projectId);
    lines.push(`## ${project ? `${project.emoji ? `${project.emoji} ` : ''}${project.title}` : 'Inbox'}`, '');
    for (const task of items) {
      const meta = [
        task.dueDate ? `📅 ${task.dueDate}${task.dueTime ? ` ${task.dueTime}` : ''}` : null,
        task.priority <= 2 ? `P${task.priority}` : null,
        (task.tags ?? []).map(tag => `#${tag}`).join(' ') || null,
        translateRule(task) || null,
      ].filter(Boolean).join(' · ');
      const label = task.status === 'cancelled' ? `~~${task.title}~~` : task.title;
      lines.push(`- [${task.status === 'done' ? 'x' : ' '}] ${label}${meta ? ` — ${meta}` : ''}`);
      for (const subtask of task.subtasks ?? []) {
        lines.push(`  - [${subtask.done ? 'x' : ' '}] ${subtask.title}`);
      }
      if (task.notes) {
        // Indent so the note stays part of the list item rather than ending it.
        for (const noteLine of task.notes.split(/\r?\n/)) lines.push(`  > ${noteLine}`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** Human-readable recurrence for the Markdown export, using the app's own wording. */
export function ruleSummaryFor(task: GTDTask): string | undefined {
  const rule = taskRule(task);
  if (!rule) return undefined;
  const parts = describeRule(rule);
  // The Markdown export is language-neutral, so emit the rule's shape rather
  // than a translated sentence: "🔁 FREQ=WEEKLY;BYDAY=TU,TH" reads badly, but
  // the key alone is stable and greppable.
  return `🔁 ${parts.key.replace('rrule.', '')}${parts.vars.n && parts.vars.n !== 1 ? ` ×${parts.vars.n}` : ''}`;
}
