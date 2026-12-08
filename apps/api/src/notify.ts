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
// Whether the reader may still see the community is decided when the list is read, see
// `routes/notifications.ts`. Push is not sent here: every stored row is also the push outbox, and
// the worker in `push/outbox.ts` sends it once this transaction has committed (a rolled-back row
// is never pushed), checking the reader's channel and the community again then. `push: false`
// stores the row without a push (staff unticking push on an announcement).
// =============================================================================================
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import {
  type Actor,
  can,
  type FeatureFlags,
  NOTIFICATION_PREF,
  type NotificationKind,
  withDefaults,
} from '@team-impact/contracts';
import type { Db } from './db/client';
import { blocks, communities, memberships, notifications, users } from './db/schema';
import { SILENCED_BY_BLOCKS } from './policy';

export interface NewNotification {
  /** The reader. */
  userId: string;
  kind: NotificationKind;
  /** Who caused it; null for announcements. */
  actorId?: string | null;
  /** One line, ready to show. */
  text: string;
  target: { kind: 'post' | 'event' | 'community'; id: string };
  /** The community it is about, so the list can drop it once the reader can no longer see it. */
  communityId: string;
  /** False stores the in-app row only (the mock's `NotifyOptions.push`). Default true. */
  push?: boolean;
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
  if (actorId && SILENCED_BY_BLOCKS.has(n.kind)) {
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
      ...(n.push === false ? { pushState: 'skipped' as const } : {}),
    })
    .returning({ id: notifications.id });
  return stored!.id;
};

/**
 * The community ids, among `ids`, that `actor` may still see (the mock's `canReceive`). The in-app
 * list asks this each time it's read; the push worker asks it once, just before sending.
 */
export const visibleCommunities = async (
  db: Db,
  flags: FeatureFlags,
  actor: Actor,
  ids: string[],
): Promise<string[]> => {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      id: communities.id,
      kind: communities.kind,
      status: communities.status,
      official: communities.official,
      createdBy: communities.createdBy,
      teamId: communities.teamId,
      member: sql<boolean>`exists (select 1 from ${memberships} m where m.community_id = ${communities.id} and m.user_id = ${actor.id})`,
    })
    .from(communities)
    .where(inArray(communities.id, ids));
  return rows
    .filter((c) =>
      can(actor, 'community.see', {
        kind: c.kind,
        // The table says pending / rejected where the contract says in_review / removed.
        moderation:
          c.status === 'pending' ? 'in_review' : c.status === 'rejected' ? 'removed' : c.status,
        isMember:
          c.kind === 'team'
            ? !!c.teamId && actor.teamIds.includes(c.teamId)
            : c.kind === 'team_impact'
              ? actor.role !== 'recruiter'
              : c.member,
        ...(c.kind === 'interest' ? { official: c.official } : {}),
        ...(c.kind === 'interest' ? { createdById: c.createdBy ?? undefined } : {}),
      }),
    )
    .map((c) => c.id);
};

/**
 * After `userId` renames: their stored notification texts that start with their old name start
 * with the new one, so the texts always hold the account's current name. Reading them then needs
 * only that name to leave it out once the account is deleted (`notificationTextFor`, both the list
 * and the push worker). Run in the rename's transaction.
 */
export const renameInNotifications = async (
  db: Db,
  userId: string,
  from: { firstName: string; lastName: string },
  to: { firstName: string; lastName: string },
) => {
  const oldName = `${from.firstName} ${from.lastName}`;
  const newName = `${to.firstName} ${to.lastName}`;
  if (oldName === newName) return;
  await db
    .update(notifications)
    // The whole name and the space after it, never the start of a longer one; lengths counted by
    // Postgres in characters (a JS length counts UTF-16 units, which differ past the basic plane).
    .set({
      text: sql`${newName} || substr(${notifications.text}, char_length(${oldName}) + 1)`,
    })
    .where(
      and(
        eq(notifications.actorId, userId),
        sql`starts_with(${notifications.text}, ${`${oldName} `})`,
      ),
    );
};
