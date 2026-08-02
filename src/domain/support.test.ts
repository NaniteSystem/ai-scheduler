import assert from 'node:assert/strict';
import { bugReportBody, diagnosticReport, SUPPORT_EMAIL, supportMailto } from './support.ts';

// ── Diagnostics ──
{
  const report = diagnosticReport({
    version: '1.4.0', platform: 'android', language: 'ru', storageStatus: 'ok',
    counts: { tasks: 42, sessions: 7, projects: 3, habits: 2 },
    lastError: 'invalid-habit-groups',
  }, new Date('2026-08-01T12:00:00.000Z'));

  assert.ok(report.includes('Nebulla 1.4.0'));
  assert.ok(report.includes('Platform: android'));
  assert.ok(report.includes('Storage: ok'));
  assert.ok(report.includes('42 tasks, 7 sessions, 3 projects, 2 habits'));
  assert.ok(report.includes('Last error: invalid-habit-groups'));
  assert.ok(report.includes('2026-08-01T12:00:00.000Z'));
}
{
  // No error to report, no line about one.
  const report = diagnosticReport({
    version: '1.4.0', platform: 'web', language: 'en', storageStatus: 'ok',
    counts: { tasks: 0, sessions: 0, projects: 0, habits: 0 },
  }, new Date('2026-08-01T12:00:00.000Z'));
  assert.ok(!report.includes('Last error'));
  // Counts, never content: nothing a user typed may appear here.
  assert.ok(!/title|note|task-\w+/i.test(report.replace(/\d+ tasks/, '')));
}

// ── mailto ──
{
  const link = supportMailto('Nebulla — help', 'line one\nline two');
  assert.ok(link.startsWith(`mailto:${SUPPORT_EMAIL}?`));
  assert.ok(link.includes('subject=Nebulla%20%E2%80%94%20help'), 'non-ASCII survives encoding');
  assert.ok(link.includes('line%20one%0Aline%20two'), 'newlines are encoded, not dropped');
}
{
  // "&" and "#" would truncate the body in clients that parse the query.
  const link = supportMailto('a&b', 'before & after # hash');
  assert.ok(!/subject=a&b/.test(link));
  assert.ok(link.includes('a%26b'));
  assert.ok(link.includes('%26') && link.includes('%23'));
}
{
  // Characters encodeURIComponent leaves alone but mail clients mishandle.
  const link = supportMailto('s', "it's (a) *test*!");
  for (const raw of ["'", '(', ')', '*', '!']) assert.ok(!link.includes(raw), `${raw} must be escaped`);
}
assert.ok(supportMailto('s', 'b', 'other@example.com').startsWith('mailto:other@example.com?'));

// ── Bug report body ──
{
  const body = bugReportBody('What went wrong?', 'Nebulla 1.4.0');
  assert.ok(body.indexOf('What went wrong?') < body.indexOf('Nebulla 1.4.0'), 'description comes first');
  assert.ok(body.includes('\n---\n'), 'diagnostics sit below a separator');
}

console.log('support.test.ts ✓');
