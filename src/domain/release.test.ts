import assert from 'node:assert/strict';
import { compareVersions, notesSince, RELEASE_NOTES, shouldShowWhatsNew } from './release.ts';
import { APP_VERSION } from '../version.ts';

// ── Version ordering ──
assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
assert.equal(compareVersions('1.2.0', '1.10.0'), -1, 'numeric, not lexicographic');
assert.equal(compareVersions('2.0.0', '1.9.9'), 1);
assert.equal(compareVersions('1.4.0', '1.4.0'), 0);
assert.equal(compareVersions('1.4', '1.4.0'), 0, 'a missing part is zero');
assert.equal(compareVersions('1.4', '1.4.1'), -1);
assert.equal(compareVersions('nonsense', '1.0.0'), 0, 'garbage is treated as equal, never as newer');

// ── When the panel appears ──
assert.equal(shouldShowWhatsNew('1.3.0', '1.4.0', true), true);
assert.equal(shouldShowWhatsNew('1.4.0', '1.4.0', true), false, 'already seen');
assert.equal(shouldShowWhatsNew('1.5.0', '1.4.0', true), false, 'a downgrade is not news');
// A fresh install has nothing to compare against, and mid-onboarding is the
// worst possible moment for a changelog.
assert.equal(shouldShowWhatsNew(null, '1.4.0', true), false);
assert.equal(shouldShowWhatsNew('1.3.0', '1.4.0', false), false);

// ── Which notes ──
{
  const notes = notesSince('1.3.0', '1.4.0');
  assert.ok(notes.length >= 1);
  assert.equal(notes[0].version, '1.4.0');
  assert.ok(notes[0].points.length > 0, 'a version with nothing to say should not be listed');
}
assert.deepEqual(notesSince('1.4.0', '1.4.0'), [], 'nothing new since the last look');
// Notes for unreleased versions never leak into a shipped build.
assert.deepEqual(notesSince('1.3.0', '1.0.0'), []);
// The shipped notes must match the version the app reports.
assert.ok(
  RELEASE_NOTES.some(note => note.version === APP_VERSION),
  'the current version needs an entry, or an update shows an empty panel',
);
for (const note of RELEASE_NOTES) {
  assert.match(note.version, /^\d+\.\d+\.\d+$/);
  assert.ok(note.points.every(point => point.startsWith('whatsNew.')), 'points are i18n keys');
}

console.log('release.test.ts ✓');
