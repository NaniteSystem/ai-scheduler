import type { GTDTask, Project } from '../types.ts';

/**
 * Plain-text rendering of a task for the clipboard and the share sheet
 * (Q29–Q31).
 *
 * Deliberately readable rather than structured: what lands in a chat message or
 * a note should be a sentence someone can act on, not a serialized record.
 */
export function taskToText(task: GTDTask, projects: Project[] = []): string {
  const lines: string[] = [task.title];
  const meta: string[] = [];

  const project = projects.find(item => item.id === task.projectId);
  if (project) meta.push(`${project.emoji ? `${project.emoji} ` : ''}${project.title}`);
  if (task.dueDate) meta.push(task.dueTime ? `${task.dueDate} ${task.dueTime}` : task.dueDate);
  if (task.deadline) meta.push(`⚑ ${task.deadline}`);
  if (task.priority <= 2) meta.push(`P${task.priority}`);
  for (const tag of task.tags ?? []) meta.push(`#${tag}`);
  if (meta.length) lines.push(meta.join(' · '));

  if (task.notes?.trim()) lines.push('', task.notes.trim());

  const subtasks = task.subtasks ?? [];
  if (subtasks.length) {
    lines.push('');
    for (const subtask of subtasks) lines.push(`- [${subtask.done ? 'x' : ' '}] ${subtask.title}`);
  }
  return lines.join('\n');
}
