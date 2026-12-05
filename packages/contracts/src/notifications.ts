import { z } from 'zod';
import { Id, PageQuery, Timestamp } from './common';
import { type NotificationPrefs, UserSummary } from './users';

/**
 * In-app notifications (PRD §5, P1). Each kind maps to one switch in `Me.notificationPrefs`, and
 * nothing is generated while that switch is off. Nothing is generated for content until it has
 * passed moderation, and a notification about a community the reader can no longer see (removed,
 * or medical while the medical switch is off) is not listed.
 *
 * - `join_approved`: the creator of a private community let you in, or a coach approved your
 *   request to join their team.
 * - `reply`: an approved comment on your post.
 * - `event`: an approved event in a community you belong to.
 * - `announcement`: a Team Impact announcement.
 * - `warning`: staff warned you about something you posted. Always sent: no switch turns it off.
 */
export const NOTIFICATION_KINDS = [
  'join_approved',
  'reply',
  'event',
  'announcement',
  'warning',
] as const;
export const NotificationKind = z.enum(NOTIFICATION_KINDS);
export type NotificationKind = z.infer<typeof NotificationKind>;

/** Which preference switch governs each kind. Warnings have none: they always arrive. */
export const NOTIFICATION_PREF: Record<
  Exclude<NotificationKind, 'warning'>,
  keyof Omit<NotificationPrefs, 'emailDigest'>
> = {
  join_approved: 'approvals',
  reply: 'replies',
  event: 'events',
  announcement: 'announcements',
};

/** What each switch means until the person touches it (a missing key). */
export const DEFAULT_PREFS: NotificationPrefs = {
  approvals: true,
  replies: true,
  events: true,
  announcements: true,
  emailDigest: false,
};

/** Stored switches (possibly `{}`) laid over `DEFAULT_PREFS`. Non-boolean values are ignored. */
export const withDefaults = (
  stored: Readonly<Record<string, unknown>> | null | undefined,
): NotificationPrefs => {
  const out = { ...DEFAULT_PREFS };
  for (const key of Object.keys(DEFAULT_PREFS) as (keyof NotificationPrefs)[]) {
    const v = stored?.[key];
    if (typeof v === 'boolean') out[key] = v;
  }
  return out;
};

export const Notification = z.object({
  id: Id,
  kind: NotificationKind,
  /** Who caused it; null for announcements, which show as from Team Impact. */
  actor: UserSummary.nullable(),
  /** One line, ready to show: "Dana Rivera replied to your post". */
  text: z.string(),
  /** Where tapping it goes. */
  target: z.object({ kind: z.enum(['post', 'event', 'community']), id: Id }),
  read: z.boolean(),
  createdAt: Timestamp,
});
export type Notification = z.infer<typeof Notification>;

/** `GET /notifications`: newest first, a page at a time (`cursor` from the last `nextCursor`). */
export const NotificationQuery = PageQuery;
export type NotificationQuery = z.input<typeof NotificationQuery>;

/** One page of notifications, plus how many are unread across all pages (the bell's badge). */
export const NotificationList = z.object({
  items: z.array(Notification),
  /** Pass back as `cursor` for the next page; null on the last. */
  nextCursor: z.string().nullable(),
  /** Every unread notification the reader may see, not just those on this page. */
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationList = z.infer<typeof NotificationList>;

/** Mark these read; with no `ids`, mark everything read. */
export const MarkNotificationsReadRequest = z.object({ ids: z.array(Id).min(1).optional() });
export type MarkNotificationsReadRequest = z.infer<typeof MarkNotificationsReadRequest>;

/**
 * An Expo push token, as the phone reports it: `ExponentPushToken[…]` (or the newer
 * `ExpoPushToken[…]`). Anything else is refused, so an account can't fill the table with junk.
 */
export const DeviceToken = z
  .string()
  .max(200)
  .regex(/^Expo(nent)?PushToken\[[^\]\s]+\]$/, 'Not an Expo push token');

/** Phones one account can have registered at once; registering another drops the oldest. */
export const MAX_DEVICES_PER_USER = 10;

/**
 * Registers the signed-in user's phone for push notifications. A phone belongs to whoever signed in
 * on it last: a token already registered to anyone moves to this user. Past
 * `MAX_DEVICES_PER_USER`, the user's oldest phone is dropped.
 */
export const RegisterDeviceRequest = z.object({
  token: DeviceToken,
  platform: z.enum(['ios', 'android']),
});
export type RegisterDeviceRequest = z.infer<typeof RegisterDeviceRequest>;

/**
 * `DELETE /me/devices`. The token goes in the body, not the path: paths end up in access logs,
 * proxies and error trackers, and a token alone is enough to push to that phone.
 */
export const UnregisterDeviceRequest = z.object({ token: DeviceToken });
export type UnregisterDeviceRequest = z.infer<typeof UnregisterDeviceRequest>;
