import type { GTDTask, Session } from '../types.ts';
import { toRRule } from './recurrenceRule.ts';
import { sessionRule } from './recurrence.ts';
import { atTime } from './reminders.ts';

/**
 * RFC 5545 export and import.
 *
 * Only the subset the app actually owns: timed and all-day events, a summary,
 * a description, and a recurrence rule. Anything else in an imported file is
 * skipped rather than guessed at.
 */

const PRODID = '-//Nebulla//Scheduler//EN';

/** Escape the characters RFC 5545 reserves inside a text value. */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, ch) => (ch === 'n' || ch === 'N' ? '\n' : ch));
}

/**
 * Fold a content line to 75 octets, as the spec requires.
 *
 * The limit is octets, not characters, so a naive character split would break a
 * multi-byte name mid-sequence and produce a file some parsers reject.
 */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;

  const out: string[] = [];
  let current = '';
  let bytes = 0;
  // First line allows 75 octets; continuations start with a space that counts.
  let limit = 75;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > limit) {
      out.push(current);
      current = '';
      bytes = 0;
      limit = 74;
    }
    current += char;
    bytes += size;
  }
  if (current) out.push(current);
  return out.join('\r\n ');
}

const pad = (n: number) => String(n).padStart(2, '0');
const dateValue = (key: string) => key.replace(/-/g, '');
const dateTimeValue = (d: Date) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

export interface IcsEvent {
  uid: string;
  summary: string;
  description?: string;
  /** 'yyyy-MM-dd' */
  date: string;
  /** 'HH:MM'; absent for an all-day event. */
  startTime?: string;
  durationMinutes?: number;
  rrule?: string;
}

function eventLines(event: IcsEvent, stamp: string): string[] {
  const lines = [
    'BEGIN:VEVENT',
    `UID:${event.uid}`,
    `DTSTAMP:${stamp}`,
  ];
  if (event.startTime) {
    const start = atTime(event.date, event.startTime)!;
    const end = new Date(start.getTime() + Math.max(0, event.durationMinutes ?? 60) * 60_000);
    lines.push(`DTSTART:${dateTimeValue(start)}`, `DTEND:${dateTimeValue(end)}`);
  } else {
    // An all-day DTEND is exclusive, so a single day ends on the following one.
    const [y, m, d] = event.date.split('-').map(Number);
    const next = new Date(y, m - 1, d + 1);
    lines.push(
      `DTSTART;VALUE=DATE:${dateValue(event.date)}`,
      `DTEND;VALUE=DATE:${dateValue(`${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`)}`,
    );
  }
  lines.push(`SUMMARY:${escapeText(event.summary)}`);
  if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
  if (event.rrule) lines.push(`RRULE:${event.rrule}`);
  lines.push('END:VEVENT');
  return lines;
}

/** Wrap events into a complete .ics document. */
export function buildIcs(events: IcsEvent[], now: Date = new Date()): string {
  const stamp = `${dateTimeValue(now)}`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    ...events.flatMap(event => eventLines(event, stamp)),
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/** Calendar sessions as .ics events. Recurring series produce one event with a RRULE. */
export function sessionEvents(sessions: Session[]): IcsEvent[] {
  const seenSeries = new Set<string>();
  const events: IcsEvent[] = [];
  for (const session of sessions) {
    // A materialized series would otherwise export every occurrence twice: once
    // as its own event and again through the rule.
    if (session.seriesId) {
      if (seenSeries.has(session.seriesId)) continue;
      seenSeries.add(session.seriesId);
    }
    const rule = sessionRule(session);
    events.push({
      uid: `${session.id}@nebulla`,
      summary: session.title || 'Session',
      description: session.description || undefined,
      date: session.seriesAnchor && session.seriesId ? session.seriesAnchor : session.date,
      startTime: session.allDay ? undefined : `${pad(session.startHour)}:${pad(session.startMinute || 0)}`,
      durationMinutes: session.durationMinutes,
      rrule: rule ? toRRule(rule) : undefined,
    });
  }
  return events;
}

/** Tasks with a due date as all-day (or timed) .ics events. */
export function taskEvents(tasks: GTDTask[]): IcsEvent[] {
  const events: IcsEvent[] = [];
  for (const task of tasks) {
    if (!task.dueDate || task.status === 'trash' || task.isArchived) continue;
    events.push({
      uid: `${task.id}@nebulla`,
      summary: task.title,
      description: task.notes || undefined,
      date: task.dueDate,
      startTime: task.dueTime,
      durationMinutes: task.durationMinutes ?? 60,
    });
  }
  return events;
}

/** Sessions and dated tasks as one calendar document — what the export button writes. */
export function calendarToIcs(sessions: Session[], tasks: GTDTask[], now: Date = new Date()): string {
  return buildIcs([...sessionEvents(sessions), ...taskEvents(tasks)], now);
}

/** Reverse the 75-octet folding: a line starting with space or tab continues the previous one. */
export function unfold(text: string): string[] {
  const raw = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of raw) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length) {
      out[out.length - 1] += line.slice(1);
    } else {
      out.push(line);
    }
  }
  return out;
}

/** Split `KEY;PARAM=X:value` into its parts. */
function splitProperty(line: string): { name: string; params: Record<string, string>; value: string } | null {
  const colon = line.indexOf(':');
  if (colon === -1) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const [name, ...paramParts] = head.split(';');
  const params: Record<string, string> = {};
  for (const part of paramParts) {
    const eq = part.indexOf('=');
    if (eq > 0) params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).toUpperCase();
  }
  return { name: name.toUpperCase(), params, value };
}

/** Parse `20260727` or `20260727T143000[Z]` into a date key and optional time. */
function parseDateValue(value: string, isDateOnly: boolean): { date: string; time?: string } | null {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!match) return null;
  const [, y, m, d, hh, mm, , zulu] = match;
  const date = `${y}-${m}-${d}`;
  if (isDateOnly || !hh) return { date };
  if (zulu) {
    // A UTC stamp has to be converted before it can be shown as a local time.
    const utc = new Date(Date.UTC(+y, +m - 1, +d, +hh, +mm));
    return {
      date: `${utc.getFullYear()}-${pad(utc.getMonth() + 1)}-${pad(utc.getDate())}`,
      time: `${pad(utc.getHours())}:${pad(utc.getMinutes())}`,
    };
  }
  return { date, time: `${hh}:${mm}` };
}

/**
 * Read the VEVENTs out of an .ics file (B30).
 *
 * Malformed events are skipped rather than failing the whole import — calendar
 * files in the wild routinely carry components this app has no use for.
 */
export function parseIcs(text: string): IcsEvent[] {
  const events: IcsEvent[] = [];
  let current: Partial<IcsEvent> & { endDate?: string; endTime?: string } | null = null;

  for (const line of unfold(text)) {
    const trimmed = line.trim();
    if (trimmed === 'BEGIN:VEVENT') { current = {}; continue; }
    if (trimmed === 'END:VEVENT') {
      if (current?.summary && current.date) {
        const durationMinutes = (() => {
          if (!current.startTime || !current.endDate || !current.endTime) return undefined;
          const start = atTime(current.date, current.startTime);
          const end = atTime(current.endDate, current.endTime);
          if (!start || !end) return undefined;
          const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
          return minutes > 0 ? minutes : undefined;
        })();
        events.push({
          uid: current.uid || `${current.date}-${current.summary}`,
          summary: current.summary,
          description: current.description,
          date: current.date,
          startTime: current.startTime,
          durationMinutes,
          rrule: current.rrule,
        });
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const prop = splitProperty(trimmed);
    if (!prop) continue;
    switch (prop.name) {
      case 'UID': current.uid = prop.value.trim(); break;
      case 'SUMMARY': current.summary = unescapeText(prop.value).trim(); break;
      case 'DESCRIPTION': current.description = unescapeText(prop.value).trim() || undefined; break;
      case 'RRULE': current.rrule = prop.value.trim(); break;
      case 'DTSTART': {
        const parsed = parseDateValue(prop.value, prop.params.VALUE === 'DATE');
        if (parsed) { current.date = parsed.date; current.startTime = parsed.time; }
        break;
      }
      case 'DTEND': {
        const parsed = parseDateValue(prop.value, prop.params.VALUE === 'DATE');
        if (parsed) { current.endDate = parsed.date; current.endTime = parsed.time; }
        break;
      }
    }
  }
  return events;
}
