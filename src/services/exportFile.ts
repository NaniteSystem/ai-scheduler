import type { GTDTask, Project, Session } from '../types';
import { calendarToIcs } from '../domain/icalendar';
import { ruleSummaryFor, tasksToCsv, tasksToMarkdown } from '../domain/exportFormats';

/** Trigger a browser download for generated text. */
function download(text: string, filename: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const stamp = () => new Date().toISOString().slice(0, 10);

/** Calendar sessions and dated tasks as one .ics file (B29/H16). */
export function downloadIcs(sessions: Session[], tasks: GTDTask[]): void {
  download(calendarToIcs(sessions, tasks), `nebulla-calendar-${stamp()}.ics`, 'text/calendar');
}

/** Task list as CSV for spreadsheets (H14). */
export function downloadCsv(tasks: GTDTask[], projects: Project[]): void {
  // A BOM makes Excel read the file as UTF-8 instead of the local codepage,
  // which is the difference between "Привет" and mojibake.
  download('﻿' + tasksToCsv(tasks, projects), `nebulla-tasks-${stamp()}.csv`, 'text/csv');
}

/** Task list as a Markdown checklist (H15). */
export function downloadMarkdown(tasks: GTDTask[], projects: Project[]): void {
  download(tasksToMarkdown(tasks, projects, ruleSummaryFor), `nebulla-tasks-${stamp()}.md`, 'text/markdown');
}
