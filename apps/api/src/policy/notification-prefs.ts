import type { NotificationPrefs } from '@team-impact/contracts';

/** What every account gets until they change it (`users.notification_prefs` stores only changes). */
export const DEFAULT_PREFS: NotificationPrefs = {
  approvals: true,
  replies: true,
  events: true,
  announcements: true,
  emailDigest: false,
};

/**
 * An account's notification switches: their stored choices over the defaults. Unknown keys in the
 * stored value are dropped, so a stale column can't add a switch the contract doesn't have.
 */
export const prefsFrom = (stored: Partial<Record<string, unknown>> | null | undefined) => {
  const prefs = { ...DEFAULT_PREFS };
  for (const key of Object.keys(DEFAULT_PREFS) as (keyof NotificationPrefs)[]) {
    const value = stored?.[key];
    if (typeof value === 'boolean') prefs[key] = value;
  }
  return prefs;
};
