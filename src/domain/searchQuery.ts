import type { GTDTask, Project } from '../types.ts';

/**
 * Search query parsing and matching.
 *
 * `#tag` and `/project` are filters, everything else is free text. Keeping this
 * pure means the operators can be tested without a DOM, and the same parser
 * backs both the global overlay and the task list's filter bar.
 */

export interface ParsedQuery {
  /** Free-text terms, lowercased. All must match (AND). */
  terms: string[];
  /** Tag names from `#tag`, lowercased and without the sigil. */
  tags: string[];
  /** Project fragments from `/project` or `+project`, lowercased. */
  projects: string[];
}

export const EMPTY_QUERY: ParsedQuery = { terms: [], tags: [], projects: [] };

/** Is there anything to search for? A query of only sigils matches nothing useful. */
export const queryIsEmpty = (q: ParsedQuery) => !q.terms.length && !q.tags.length && !q.projects.length;

/**
 * Split a raw query into text, `#tags` and `/projects`.
 *
 * A bare sigil (`#` or `/` with nothing after it) is dropped rather than treated
 * as a filter — otherwise the results would empty out the moment someone types
 * the prefix, before they have typed what they are looking for.
 */
export function parseSearchQuery(raw: string): ParsedQuery {
  const terms: string[] = [];
  const tags: string[] = [];
  const projects: string[] = [];

  for (const token of raw.trim().split(/\s+/)) {
    if (!token) continue;
    const lower = token.toLowerCase();
    if (lower.startsWith('#')) {
      const name = lower.slice(1);
      if (name) tags.push(name);
    } else if (lower.startsWith('/') || lower.startsWith('+')) {
      const name = lower.slice(1);
      if (name) projects.push(name);
    } else {
      terms.push(lower);
    }
  }
  return { terms, tags, projects };
}

const contains = (haystack: string | undefined, needle: string) =>
  !!haystack && haystack.toLowerCase().includes(needle);

/**
 * Does a task satisfy the query?
 *
 * Terms are AND-ed across the task's text fields, tags must all be present, and
 * a project fragment must match the title of the task's project.
 */
export function matchTask(task: GTDTask, query: ParsedQuery, projects: Project[] = []): boolean {
  for (const term of query.terms) {
    const hit = contains(task.title, term)
      || contains(task.notes, term)
      || contains(task.description, term)
      || (task.tags || []).some(tag => tag.toLowerCase().includes(term));
    if (!hit) return false;
  }
  if (query.tags.length) {
    const own = (task.tags || []).map(tag => tag.toLowerCase());
    if (!query.tags.every(tag => own.some(name => name.includes(tag)))) return false;
  }
  if (query.projects.length) {
    const project = projects.find(p => p.id === task.projectId);
    const title = project?.title.toLowerCase() ?? '';
    if (!title || !query.projects.every(fragment => title.includes(fragment))) return false;
  }
  return true;
}

/**
 * Character ranges in `text` matching any of the query's free-text terms (F6).
 *
 * Overlapping hits are merged so a highlighted run is rendered once rather than
 * as nested spans.
 */
export function highlightRanges(text: string, terms: string[]): [number, number][] {
  const hay = text.toLowerCase();
  const raw: [number, number][] = [];
  for (const term of terms) {
    if (!term) continue;
    let from = 0;
    for (;;) {
      const at = hay.indexOf(term, from);
      if (at === -1) break;
      raw.push([at, at + term.length]);
      from = at + term.length;
    }
  }
  if (!raw.length) return raw;
  raw.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [raw[0]];
  for (const [start, end] of raw.slice(1)) {
    const last = merged[merged.length - 1];
    if (start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/** Every distinct tag in use, with how many open tasks carry it. */
export function collectTags(tasks: GTDTask[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const task of tasks) {
    if (task.status === 'trash' || task.isArchived) continue;
    for (const tag of task.tags || []) {
      const name = tag.trim();
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Tag suggestions for the partial word being typed (E8). */
export function suggestTags(tasks: GTDTask[], partial: string, limit = 6): string[] {
  const needle = partial.replace(/^#/, '').toLowerCase();
  return collectTags(tasks)
    .filter(({ name }) => !needle || name.toLowerCase().startsWith(needle))
    .slice(0, limit)
    .map(({ name }) => name);
}

/** Rename a tag across every task that carries it (E10). Case-insensitive match. */
export function renameTag(tasks: GTDTask[], from: string, to: string): GTDTask[] {
  const target = from.trim().toLowerCase();
  const next = to.trim();
  if (!target || !next) return tasks;
  let changed = false;
  const updated = tasks.map(task => {
    if (!task.tags?.some(tag => tag.toLowerCase() === target)) return task;
    changed = true;
    // Renaming onto an existing tag merges the two rather than duplicating it.
    const tags = [...new Set(task.tags.map(tag => tag.toLowerCase() === target ? next : tag))];
    return { ...task, tags };
  });
  return changed ? updated : tasks;
}

/** Strip a tag from every task, leaving the tasks themselves alone (E11). */
export function removeTag(tasks: GTDTask[], name: string): GTDTask[] {
  const target = name.trim().toLowerCase();
  if (!target) return tasks;
  let changed = false;
  const updated = tasks.map(task => {
    if (!task.tags?.some(tag => tag.toLowerCase() === target)) return task;
    changed = true;
    return { ...task, tags: task.tags.filter(tag => tag.toLowerCase() !== target) };
  });
  return changed ? updated : tasks;
}
