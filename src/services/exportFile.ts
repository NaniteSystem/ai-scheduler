import type { GTDTask, Project, Session } from '../types';
import { calendarToIcs } from '../domain/icalendar';
import { ruleSummaryFor, tasksToCsv, tasksToMarkdown } from '../domain/exportFormats';

import { saveTextFile, type SaveResult } from './saveFile';
import { serializeBackup } from './backup';

const download = (text: string, filename: string, mime: string): Promise<SaveResult> =>
  saveTextFile(text, filename, mime);

const stamp = () => new Date().toISOString().slice(0, 10);

/** Calendar sessions and dated tasks as one .ics file (B29/H16). */
export function downloadIcs(sessions: Session[], tasks: GTDTask[]): Promise<SaveResult> {
  return download(calendarToIcs(sessions, tasks), `nebulla-calendar-${stamp()}.ics`, 'text/calendar');
}

/** Task list as CSV for spreadsheets (H14). */
export function downloadCsv(tasks: GTDTask[], projects: Project[]): Promise<SaveResult> {
  // A BOM makes Excel read the file as UTF-8 instead of the local codepage,
  // which is the difference between "Привет" and mojibake.
  return download('﻿' + tasksToCsv(tasks, projects), `nebulla-tasks-${stamp()}.csv`, 'text/csv');
}

/** Task list as a Markdown checklist (H15). */
export function downloadMarkdown(tasks: GTDTask[], projects: Project[]): Promise<SaveResult> {
  return download(tasksToMarkdown(tasks, projects, ruleSummaryFor), `nebulla-tasks-${stamp()}.md`, 'text/markdown');
}

/** Full JSON backup (H1). Lives here rather than in backup.ts so the
 *  serialization stays testable without pulling the native plugins in. */
export function downloadBackup(state: Record<string, unknown>): Promise<SaveResult> {
  return download(
    serializeBackup(state),
    `nebulla-backup-${new Date().toISOString().slice(0, 10)}.json`,
    'application/json',
  );
}
