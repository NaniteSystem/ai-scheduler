/**
 * I14 — what the app actually does with what you put into it.
 *
 * Kept as i18n keys next to the code rather than as a link to a page nobody
 * hosts, and written from the behaviour in this repository: no accounts, no
 * analytics, local storage only, and one outbound request that exists solely
 * because the AI features cannot run on the device.
 *
 * If any of that changes, this list has to change in the same commit.
 */
export const PRIVACY_POINTS = [
  'privacy.local',
  'privacy.noAccount',
  'privacy.noAnalytics',
  'privacy.ai',
  'privacy.notifications',
  'privacy.backups',
  'privacy.support',
  'privacy.delete',
] as const;
