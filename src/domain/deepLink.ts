/**
 * The `nebulla://` vocabulary — one grammar for widgets (J1/J3), launcher
 * shortcuts (J9/J10), reminder notifications (C10) and the system share sheet
 * (J11/J12), so a new entry point never means a new parser.
 */

import type { AppView } from '../types';

export type DeepLink =
  | { kind: 'capture'; text?: string }
  | { kind: 'task'; id: string }
  | { kind: 'view'; view: AppView };

const VIEWS: Record<string, AppView> = {
  today: 'dashboard',
  calendar: 'week',
  manager: 'manager',
  goals: 'goals',
};

/** Longest thing worth pulling into a task title from a share. */
export const SHARED_TEXT_MAX = 200;

/**
 * Parse a deep link, or null if it means nothing to this app.
 *
 * Unknown hosts return null rather than falling back to some default screen:
 * being dropped somewhere arbitrary is more confusing than nothing happening.
 */
export function parseDeepLink(url: string | undefined | null): DeepLink | null {
  if (!url) return null;
  const path = url.replace(/^nebulla:\/\//i, '').trim();
  if (!path || path === url.trim()) {
    // No scheme of ours — an http(s) App Link or something else entirely.
    if (!/^nebulla:/i.test(url)) return null;
  }
  const [beforeHash] = path.split('#');
  const [route, query = ''] = beforeHash.split('?');
  const segments = route.split('/').filter(Boolean);
  const host = (segments[0] || '').toLowerCase();

  if (host === 'capture') {
    const text = new URLSearchParams(query).get('text');
    const cleaned = text ? text.replace(/\s+/g, ' ').trim().slice(0, SHARED_TEXT_MAX) : '';
    return cleaned ? { kind: 'capture', text: cleaned } : { kind: 'capture' };
  }

  if (host === 'task') {
    const id = segments[1];
    return id ? { kind: 'task', id } : null;
  }

  const view = VIEWS[host];
  return view ? { kind: 'view', view } : null;
}
