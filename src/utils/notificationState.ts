/**
 * Rebuild flags for the notification layer, kept in their own module so the
 * store can invalidate without importing the notification code (which imports
 * the store — the cycle would otherwise resolve during module init).
 *
 * Android caches both of these server-side: a channel's sound and vibration are
 * fixed when it is created, and an action type's button labels are fixed when it
 * is registered. Changing the preference behind either one requires recreating
 * it, so the setter marks it stale and the next sync rebuilds it.
 */

let channelsStale = true;
let actionsStale = true;

export const channelsNeedRebuild = () => channelsStale;
export const markChannelsBuilt = () => { channelsStale = false; };
export const invalidateChannels = () => { channelsStale = true; };

export const actionsNeedRebuild = () => actionsStale;
export const markActionsBuilt = () => { actionsStale = false; };
export const invalidateReminderActions = () => { actionsStale = true; };
