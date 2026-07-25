# Nebulla changelog

This project uses Semantic Versioning (`MAJOR.MINOR.PATCH`). A version is raised only after explicit user approval or a direct request to issue a new version.

## Unreleased

Critical-defect pass from the feature audit (`docs/FEATURE-AUDIT-2026-07-26.md`).

- **Reminders now fire on time on Android 12+.** `SCHEDULE_EXACT_ALARM` was never
  declared, so the OS silently downgraded every reminder to an inexact alarm it
  could defer by ~15 minutes. Settings warns when the permission is missing and
  links to the system screen that grants it.
- **The trash is a real 30-day window.** Deleted tasks were only flagged, never
  removed, so localStorage grew without bound. Expired trash is purged on launch,
  and the archive gained per-item "delete forever" plus "empty trash".
- **A full localStorage no longer loses data silently.** Persist failures used to
  be swallowed, leaving edits that vanished on the next launch; the app now warns
  and offers an immediate backup export.
- **The focus timer records real minutes** against a task (`actualMinutes`),
  instead of only counting completed pomodoros.
- **Correct plural forms** in Russian, English and Japanese — "1 задача /
  2 задачи / 5 задач" rather than one interpolated string for every count.
- **Accessibility**: restored the keyboard focus ring (58 controls were hiding it
  via `focus:outline-none`), labelled icon-only buttons, and gave task, habit and
  session checkboxes a spoken checked/unchecked state.
- Added a "send a test notification" diagnostic in Settings.

## 1.4.0 — 2026-07-15

- Reworked primary navigation around Manage and Profile.
- Improved task capture, GTD flow, upcoming tasks and bulk rescheduling.
- Added flexible Pomodoro links, Android home-screen widgets and native voice-recognition fixes.
- Refreshed the visual system and mobile navigation.

## Version policy

- **MAJOR**: a breaking product or data-model change.
- **MINOR**: a user-visible, meaningful feature release.
- **PATCH**: fixes and small, non-breaking refinements.
