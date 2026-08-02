/** "What's new" after an update (R5). */

export interface ReleaseNote {
  version: string;
  /** i18n keys, so the notes read in the user's language. */
  points: string[];
}

/**
 * Notes shown after an update, newest first.
 *
 * Kept as keys rather than prose so the list stays translatable, and short: a
 * changelog dump is something people close, not read.
 */
export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '1.4.0',
    points: ['whatsNew.1_4_0.a', 'whatsNew.1_4_0.b', 'whatsNew.1_4_0.c', 'whatsNew.1_4_0.d'],
  },
];

/** Compare two dotted versions. Missing parts count as 0, so "1.4" < "1.4.1". */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i] ?? 0;
    const y = right[i] ?? 0;
    if (Number.isNaN(x) || Number.isNaN(y)) return 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * Should the "what's new" panel appear?
 *
 * Never on a first run: someone who has just installed the app has not updated
 * anything, and a list of changes they never saw the "before" of is noise.
 */
export function shouldShowWhatsNew(seenVersion: string | null, current: string, onboarded: boolean): boolean {
  if (!onboarded) return false;
  if (!seenVersion) return false;
  return compareVersions(seenVersion, current) < 0;
}

/** Notes newer than what the user last saw, newest first. */
export function notesSince(seenVersion: string | null, current: string): ReleaseNote[] {
  return RELEASE_NOTES
    .filter(note => compareVersions(note.version, current) <= 0)
    .filter(note => !seenVersion || compareVersions(seenVersion, note.version) < 0)
    .sort((a, b) => compareVersions(b.version, a.version));
}
