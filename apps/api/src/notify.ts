// =============================================================================================
// The one writer of in-app notifications for the real API. Every area that tells someone
// something (a join is approved, a comment lands, an event is added, an announcement goes out,
// staff warn a user) calls `notify` and never inserts into `notifications` itself, so the
// preference switches and block rules live in one place. Mock twin: `notify` in mock/activity.ts.
//
//   await notify(db, {
//     userId: post.authorId,
//     kind: 'reply',
//     actorId: commenter.id,
//     text: `${name} replied to your post`,
//     target: { kind: 'post', id: post.id },
//     communityId: post.communityId,
//   });
//
// Call it only for content that has passed moderation, and inside the transaction that made the
// content when there is one (any `Db`, including a transaction, works). It stores nothing when the
// reader switched that kind off, or when a block between the reader and the actor silences it.
// Whether the reader may still see the community is decided when the list is read (a push can't
// be taken back; a list row can), see `routes/notifications.ts`. Push sending is not part of
// this: it will read these rows later.
// =============================================================================================
import { and, eq, or } from 'drizzle-orm';
import {
  NOTIFICATION_PREF,
  type NotificationKind,
  type NotificationPrefs,
} from '@team-impact/contracts';
import type { Db } from './db/client';
import { blocks, notifications, users } from './db/schema';

/** What each switch means when the user has never touched it (a missing key). */
export const DEFAULT_PREFS: NotificationPrefs = {
  approvals: true,
  replies: true,
  events: true,
  announcements: true,
  emailDigest: false,
};

/** The stored switches (`users.notification_prefs`, possibly `{}`) over the defaults. */
export const withDefaults = (
  stored: Record<string, boolean> | null | undefined,
): NotificationPrefs => {
  const out = { ...DEFAULT_PREFS };
  for (const key of Object.keys(DEFAULT_PREFS) as (keyof NotificationPrefs)[]) {
    const v = stored?.[key];
    if (typeof v === 'boolean') out[key] = v;
  }
  return out;
};

/**
 * Kinds that are about another person's own activity, so a block between the reader and that
 * person silences them (PRD §9). Join approvals, warnings and announcements still arrive.
 */
export const SILENCED_BY_BLOCKS: readonly NotificationKind[] = ['reply', 'event'];

export interface NewNotification {
  /** The reader. */
  userId: string;
  kind: NotificationKind;
  /** Who caused it; null for announcements and for a medical community's creator, who stays unnamed. */
  actorId?: string | null;
  /** One line, ready to show. */
  text: string;
  target: { kind: 'post' | 'event' | 'community'; id: string };
  /** The community it is about, so the list can drop it once the reader can no longer see it. */
  communityId: string;
}

/** Store one notification. Returns its id, or null when the reader's switches say not to. */
export const notify = async (db: Db, n: NewNotification): Promise<string | null> => {
  const actorId = n.actorId ?? null;

  // Staff warnings always arrive; every other kind follows the reader's switch.
  if (n.kind !== 'warning') {
    const [row] = await db
      .select({ prefs: users.notificationPrefs })
      .from(users)
      .where(eq(users.id, n.userId));
    if (!row || !withDefaults(row.prefs)[NOTIFICATION_PREF[n.kind]]) return null;
  }

  // Nothing about someone the reader blocked (or who blocked them).
  if (actorId && SILENCED_BY_BLOCKS.includes(n.kind)) {
    const [block] = await db
      .select({ id: blocks.id })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, n.userId), eq(blocks.blockedId, actorId)),
          and(eq(blocks.blockerId, actorId), eq(blocks.blockedId, n.userId)),
        ),
      )
      .limit(1);
    if (block) return null;
  }

  const [stored] = await db
    .insert(notifications)
    .values({
      userId: n.userId,
      kind: n.kind,
      actorId,
      text: n.text,
      targetKind: n.target.kind,
      targetId: n.target.id,
      communityId: n.communityId,
    })
    .returning({ id: notifications.id });
  return stored!.id;
};
