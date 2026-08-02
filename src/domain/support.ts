/**
 * Getting help out of the app: the diagnostic block behind a bug report (R9),
 * the mail link behind "contact support" (R8) and the text behind "share the
 * app" (R14).
 */

/** Where support mail goes. Shipped in the bundle, so it is public by nature. */
export const SUPPORT_EMAIL = 'eightsimvols@gmail.com';

export interface DiagnosticInput {
  version: string;
  platform: string;
  language: string;
  storageStatus: string;
  counts: { tasks: number; sessions: number; projects: number; habits: number };
  lastError?: string;
}

/**
 * R9 — the technical block attached to a bug report.
 *
 * Counts, never content: how many tasks exist is useful for reproducing a
 * problem, what they say is the user's business and must not leave the device
 * inside a support message they did not read.
 */
export function diagnosticReport(input: DiagnosticInput, now: Date = new Date()): string {
  return [
    `Nebulla ${input.version}`,
    `Reported: ${now.toISOString()}`,
    `Platform: ${input.platform}`,
    `Language: ${input.language}`,
    `Storage: ${input.storageStatus}`,
    `Data: ${input.counts.tasks} tasks, ${input.counts.sessions} sessions, ${input.counts.projects} projects, ${input.counts.habits} habits`,
    ...(input.lastError ? [`Last error: ${input.lastError}`] : []),
  ].join('\n');
}

/**
 * A mailto: link. Subject and body arrive already translated — this layer only
 * knows how to escape them.
 *
 * encodeURIComponent leaves a handful of characters that some mail clients read
 * as query syntax, so those are escaped by hand; without it a body containing
 * "&" silently loses everything after it.
 */
export function supportMailto(subject: string, body: string, address: string = SUPPORT_EMAIL): string {
  const escape = (text: string) =>
    encodeURIComponent(text).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `mailto:${address}?subject=${escape(subject)}&body=${escape(body)}`;
}

/**
 * The body of a bug report: room to describe the problem first, diagnostics
 * below a separator so the technical block never displaces the description.
 */
export function bugReportBody(prompt: string, diagnostics: string): string {
  return `${prompt}\n\n\n---\n${diagnostics}`;
}
