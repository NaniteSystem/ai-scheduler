import assert from 'node:assert/strict';
import { buildIcs, calendarToIcs, escapeText, foldLine, parseIcs, sessionEvents, taskEvents, unfold } from './icalendar.ts';
import { csvField, tasksToCsv, tasksToMarkdown } from './exportFormats.ts';
import type { GTDTask, Project, Session } from '../types.ts';

const NOW = new Date(2026, 6, 27, 12, 0, 0);

const task = (id: string, patch: Partial<GTDTask> = {}): GTDTask => ({
  id, title: id, status: 'next-action', priority: 3,
  createdAt: '2026-07-01T00:00:00.000Z', ...patch,
});
const session = (id: string, patch: Partial<Session> = {}): Session => ({
  id, goalId: '', date: '2026-07-27', startHour: 9, startMinute: 30, durationMinutes: 60,
  title: id, description: '', tasks: [], sessionType: 'regular', status: 'planned', ...patch,
});

// ── Escaping ──
assert.equal(escapeText('a;b,c'), 'a\\;b\\,c');
assert.equal(escapeText('back\\slash'), 'back\\\\slash');
assert.equal(escapeText('line1\nline2'), 'line1\\nline2');
assert.equal(escapeText('line1\r\nline2'), 'line1\\nline2');

// ── Folding is by octets, not characters ──
assert.equal(foldLine('short'), 'short');
{
  const long = 'SUMMARY:' + 'a'.repeat(100);
  const folded = foldLine(long);
  assert.ok(folded.includes('\r\n '), 'long line is folded');
  const [first] = folded.split('\r\n');
  assert.equal(new TextEncoder().encode(first).length, 75);
  // Unfolding must reproduce the original exactly.
  assert.equal(unfold(folded).join(''), long);
}
{
  // Cyrillic is two octets per character: a naive character split would exceed
  // the limit and could cut a multi-byte sequence in half.
  const long = 'SUMMARY:' + 'я'.repeat(60);
  const folded = foldLine(long);
  for (const part of folded.split('\r\n')) {
    assert.ok(new TextEncoder().encode(part).length <= 75, 'every folded segment fits');
  }
  assert.equal(unfold(folded).join(''), long);
}

// ── Building ──
{
  const ics = buildIcs([{
    uid: 'u1', summary: 'Standup', date: '2026-07-27', startTime: '09:30', durationMinutes: 45,
  }], NOW);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.includes('VERSION:2.0'));
  assert.ok(ics.includes('DTSTART:20260727T093000'));
  assert.ok(ics.includes('DTEND:20260727T101500'), '45 minutes after 09:30');
  assert.ok(ics.includes('SUMMARY:Standup'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
  assert.ok(ics.endsWith('\r\n'), 'file ends with CRLF');
}
{
  // All-day DTEND is exclusive — a one-day event ends on the next date.
  const ics = buildIcs([{ uid: 'u2', summary: 'Holiday', date: '2026-07-27' }], NOW);
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20260727'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20260728'));
}
// Month/year rollover in the exclusive end date.
{
  const ics = buildIcs([{ uid: 'u3', summary: 'NYE', date: '2026-12-31' }], NOW);
  assert.ok(ics.includes('DTEND;VALUE=DATE:20270101'));
}

// ── Sessions ──
{
  const ics = buildIcs(sessionEvents([session('s1', { title: 'Gym' })]), NOW);
  assert.ok(ics.includes('SUMMARY:Gym'));
  assert.ok(ics.includes('UID:s1@nebulla'));
  assert.ok(ics.includes('DTSTART:20260727T093000'));
}
{
  // A materialized series exports once, anchored on its first date, with a rule.
  const rule = { freq: 'weekly' as const, interval: 1, byWeekday: [2, 4] };
  const series = [
    session('s1', { seriesId: 'sr', seriesAnchor: '2026-07-07', date: '2026-07-07', recurrenceRule: rule }),
    session('s2', { seriesId: 'sr', seriesAnchor: '2026-07-07', date: '2026-07-09', recurrenceRule: rule }),
    session('s3', { seriesId: 'sr', seriesAnchor: '2026-07-07', date: '2026-07-14', recurrenceRule: rule }),
  ];
  const ics = buildIcs(sessionEvents(series), NOW);
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 1, 'one event, not one per occurrence');
  assert.ok(ics.includes('RRULE:FREQ=WEEKLY;BYDAY=TU,TH'));
  assert.ok(ics.includes('DTSTART:20260707T093000'), 'anchored on the first occurrence');
}
{
  // All-day sessions export as DATE values.
  const ics = buildIcs(sessionEvents([session('s1', { allDay: true })]), NOW);
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20260727'));
}

// ── Tasks ──
{
  const ics = buildIcs(taskEvents([
    task('a', { title: 'Pay rent', dueDate: '2026-08-01' }),
    task('b', { title: 'Call', dueDate: '2026-08-02', dueTime: '14:00', durationMinutes: 30 }),
    task('c', { title: 'No date' }),
    task('d', { title: 'Deleted', dueDate: '2026-08-03', status: 'trash' }),
  ]), NOW);
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 2, 'undated and trashed tasks are skipped');
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20260801'));
  assert.ok(ics.includes('DTSTART:20260802T140000'));
  assert.ok(ics.includes('DTEND:20260802T143000'));
}

// ── One file for both ──
{
  // The export button writes a single document; sessions and dated tasks have to
  // land inside the same VCALENDAR or half of it is invisible to the importer.
  const ics = calendarToIcs(
    [session('s1', { title: 'Gym' })],
    [task('a', { title: 'Pay rent', dueDate: '2026-08-01' })],
    NOW,
  );
  assert.equal(ics.match(/BEGIN:VCALENDAR/g)?.length, 1);
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 2);
  assert.deepEqual(parseIcs(ics).map(e => e.summary).sort(), ['Gym', 'Pay rent']);
}
// With nothing to export the document is still well-formed.
assert.deepEqual(parseIcs(calendarToIcs([], [], NOW)), []);

// ── Round-trip ──
{
  const original = buildIcs([
    { uid: 'u1', summary: 'Standup; daily, short', description: 'line1\nline2', date: '2026-07-27', startTime: '09:30', durationMinutes: 45 },
    { uid: 'u2', summary: 'Holiday', date: '2026-08-01' },
  ], NOW);
  const parsed = parseIcs(original);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].summary, 'Standup; daily, short', 'escaped punctuation survives');
  assert.equal(parsed[0].description, 'line1\nline2');
  assert.equal(parsed[0].date, '2026-07-27');
  assert.equal(parsed[0].startTime, '09:30');
  assert.equal(parsed[0].durationMinutes, 45);
  assert.equal(parsed[1].summary, 'Holiday');
  assert.equal(parsed[1].startTime, undefined, 'all-day has no start time');
}

// ── Parsing real-world shapes ──
{
  // CRLF, folded lines, an unknown component, and a UTC stamp.
  const text = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VTIMEZONE',
    'TZID:Europe/Berlin',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    'UID:abc',
    'SUMMARY:A very long summary that has been fol',
    ' ded across two lines',
    'DTSTART:20260727T090000',
    'DTEND:20260727T100000',
    'RRULE:FREQ=DAILY;COUNT=5',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const parsed = parseIcs(text);
  assert.equal(parsed.length, 1, 'VTIMEZONE is ignored');
  assert.equal(parsed[0].summary, 'A very long summary that has been folded across two lines');
  assert.equal(parsed[0].durationMinutes, 60);
  assert.equal(parsed[0].rrule, 'FREQ=DAILY;COUNT=5');
}
{
  // An event without a summary is incomplete and must not be imported.
  const text = 'BEGIN:VEVENT\r\nUID:x\r\nDTSTART:20260727T090000\r\nEND:VEVENT';
  assert.deepEqual(parseIcs(text), []);
}
// Garbage in, empty out — never a throw.
assert.deepEqual(parseIcs(''), []);
assert.deepEqual(parseIcs('not a calendar at all'), []);

// ── CSV ──
assert.equal(csvField('plain'), 'plain');
assert.equal(csvField('has,comma'), '"has,comma"');
assert.equal(csvField('has"quote'), '"has""quote"');
assert.equal(csvField('multi\nline'), '"multi\nline"');
assert.equal(csvField(null), '');
// Formula injection: a leading =/+/-/@ is neutralised before a spreadsheet runs it.
assert.equal(csvField('=SUM(A1)'), "'=SUM(A1)");
assert.equal(csvField('+1'), "'+1");
assert.equal(csvField('-cmd'), "'-cmd");
assert.equal(csvField('@ref'), "'@ref");
{
  const projects: Project[] = [{
    id: 'p1', title: 'Launch', outcome: '', color: '#000', status: 'active',
    health: 'unknown', createdAt: '2026-07-01T00:00:00.000Z',
  }];
  const csv = tasksToCsv([
    task('a', { title: 'Ship it', projectId: 'p1', tags: ['work'], dueDate: '2026-08-01', dueTime: '10:00' }),
    task('b', { title: 'Deleted', status: 'trash' }),
  ], projects);
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines.length, 2, 'header plus one row; trashed is skipped');
  assert.ok(lines[0].startsWith('title,status,priority,project'));
  assert.ok(lines[1].includes('Ship it'));
  assert.ok(lines[1].includes('Launch'));
  assert.ok(lines[1].includes('10:00'));
}

// ── Markdown ──
{
  const projects: Project[] = [{
    id: 'p1', title: 'Launch', emoji: '🚀', outcome: '', color: '#000', status: 'active',
    health: 'unknown', createdAt: '2026-07-01T00:00:00.000Z',
  }];
  const md = tasksToMarkdown([
    task('a', { title: 'Ship it', projectId: 'p1', dueDate: '2026-08-01', priority: 1,
      subtasks: [{ id: 's', title: 'Tag build', done: true }] }),
    task('b', { title: 'Unfiled thing', notes: 'a note' }),
    task('c', { title: 'Done thing', projectId: 'p1', status: 'done' }),
  ], projects);
  assert.ok(md.includes('## 🚀 Launch'));
  assert.ok(md.includes('- [ ] Ship it — 📅 2026-08-01 · P1'));
  assert.ok(md.includes('  - [x] Tag build'), 'subtasks are nested');
  assert.ok(md.includes('- [x] Done thing'));
  assert.ok(md.includes('  > a note'), 'notes are quoted inside the item');
  // Unfiled tasks come last, under Inbox.
  assert.ok(md.indexOf('## 🚀 Launch') < md.indexOf('## Inbox'));
}

console.log('icalendar.test.ts ✓');
