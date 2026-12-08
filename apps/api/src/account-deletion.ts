// =============================================================================================
// Account deletion (PRD §9, P3; TI-79). Apple requires it in the app. It happens in two steps:
//
//   1. DELETE /me hides the account at once: `users.deleted_at` is set, every session and push
//      token is removed, and the interest communities the person created pass to their
//      longest-standing member. Sign-in then answers as if there were no account (auth.ts).
//   2. After 30 days a daily job erases the row. Foreign keys cascade to everything the person
//      owned (card, media, posts, comments, a parent's children's profiles, consents, memberships,
//      blocks, …) and set null on records that outlive them (who invited or decided, and a
//      recruiter's lists and notes, which belong to their company). An erased athlete's entries on
//      recruiters' lists become "withdrawn", and the notes written about them are erased with them.
//
// Backups age out on their own; see docs/account-deletion.md for the windows.
// =============================================================================================
import { and, asc, eq, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from './db/client';
import * as schema from './db/schema';
import { deleteWaitingChildren } from './waiting-children';

/** How long a deleted account is kept, hidden, before it is erased (PRD §9). */
export const ERASE_AFTER_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Why an account can't be deleted in the app, as an HTTP status and message. */
export type DeletionRefusal = [status: 403 | 409, message: string];

/**
 * Whether `userId` is the only coach who can act for one of their live teams. A live team always
 * keeps at least one coach (PRD §3), so that coach must hand over before leaving. Suspended and
 * already-deleted coaches don't count, as in the mock (`isLastCoach`).
 */
const isLastCoach = async (db: Db, userId: string) => {
  const theirTeams = await db
    .select({ communityId: schema.memberships.communityId })
    .from(schema.memberships)
    .innerJoin(schema.communities, eq(schema.communities.id, schema.memberships.communityId))
    .innerJoin(schema.teams, eq(schema.teams.id, schema.communities.teamId))
    .where(
      and(
        eq(schema.memberships.userId, userId),
        eq(schema.memberships.role, 'coach'),
        eq(schema.teams.status, 'live'),
      ),
    );
  for (const { communityId } of theirTeams) {
    const [other] = await db
      .select({ id: schema.users.id })
      .from(schema.memberships)
      .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
      .where(
        and(
          eq(schema.memberships.communityId, communityId),
          eq(schema.memberships.role, 'coach'),
          ne(schema.users.id, userId),
          eq(schema.users.status, 'active'),
          isNull(schema.users.deletedAt),
        ),
      )
      .limit(1);
    if (!other) return true;
  }
  return false;
};

/**
 * Locks the coach memberships of every live team `userId` coaches, in id order, so two coaches of
 * one team deleting at once take turns: the second sees the first gone and is refused. Taking a
 * coach off a team (routes/team.ts `removeMember`) takes the same locks in the same order.
 */
export const lockCoachMemberships = async (db: Db, userId: string) => {
  const { memberships, communities, teams } = schema;
  const theirTeams = db
    .select({ id: memberships.communityId })
    .from(memberships)
    .innerJoin(communities, eq(communities.id, memberships.communityId))
    .innerJoin(teams, eq(teams.id, communities.teamId))
    .where(
      and(eq(memberships.userId, userId), eq(memberships.role, 'coach'), eq(teams.status, 'live')),
    );
  await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(inArray(memberships.communityId, theirTeams), eq(memberships.role, 'coach')))
    .orderBy(asc(memberships.id))
    .for('update');
};

const LAST_COACH: DeletionRefusal = [
  409,
  'You’re this team’s only coach. Ask Team Impact to add another coach first.',
];

/** Thrown to roll a deletion back when the re-check inside its transaction refuses it. */
class Refused extends Error {
  constructor(readonly refusal: DeletionRefusal) {
    super(refusal[1]);
  }
}

/**
 * Communities `userIds` created pass to their longest-standing remaining member, so an interest
 * community always names a creator who can act for it. Only an active account can inherit:
 * a suspended or deleted member can't act for it. A teen never does: the creator is shown to
 * everyone, recruiters included, and a teen's name never shows outside their team (CLAUDE.md).
 * With nobody left, the community stays with its creator: hidden now, erased with them
 * (`eraseDeletedAccounts`).
 */
const handOverCommunities = async (db: Db, userIds: string[]) => {
  const created = await db
    .select({ id: schema.communities.id })
    .from(schema.communities)
    .where(
      and(inArray(schema.communities.createdBy, userIds), eq(schema.communities.kind, 'interest')),
    );
  for (const { id } of created) {
    const [heir] = await db
      .select({ userId: schema.memberships.userId })
      .from(schema.memberships)
      .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
      .where(
        and(
          eq(schema.memberships.communityId, id),
          eq(schema.users.status, 'active'),
          isNull(schema.users.deletedAt),
          ne(schema.users.userType, 'teen'),
          // Not one of the people leaving (a list of one, or every account erased in a batch).
          ...userIds.map((u) => ne(schema.users.id, u)),
        ),
      )
      .orderBy(asc(schema.memberships.joinedAt))
      .limit(1);
    if (heir) {
      await db
        .update(schema.communities)
        .set({ createdBy: heir.userId })
        .where(eq(schema.communities.id, id));
    }
  }
};

/**
 * Deletes `userId`'s account: hidden at once, erased after 30 days. Staff accounts are closed by
 * Team Impact, and a team's only coach must hand over first. Returns why it can't, or null.
 */
export const deleteAccount = async (
  db: Db,
  userId: string,
  now = new Date(),
): Promise<DeletionRefusal | null> => {
  const [user] = await db
    .select({ userType: schema.users.userType, deletedAt: schema.users.deletedAt })
    .from(schema.users)
    .where(eq(schema.users.id, userId));
  if (!user || user.deletedAt) return null; // already gone: deleting again changes nothing
  if (user.userType === 'staff') {
    return [403, 'Staff accounts are closed by Team Impact, not in the app'];
  }
  // Checked here to refuse without taking locks; checked again, locked, inside the transaction.
  if (await isLastCoach(db, userId)) return LAST_COACH;

  // Lock order: the users row, then the coach memberships of their teams, then requests, children
  // and media.
  try {
    await db.transaction(async (tx) => {
      await deleteInside(tx, userId, now);
    });
  } catch (error) {
    if (error instanceof Refused) return error.refusal;
    throw error;
  }
  return null;
};

/** `deleteAccount` inside its transaction. Throws `Refused` to roll back. */
const deleteInside = async (tx: Db, userId: string, now: Date) => {
  // Only the first deletion sets the time: two at once can't push the 30 days later. Updating
  // the row also locks it, so a join request being made now either lands first (and is
  // withdrawn below) or sees the account deleted (join.ts).
  const [marked] = await tx
    .update(schema.users)
    .set({ deletedAt: now })
    .where(and(eq(schema.users.id, userId), isNull(schema.users.deletedAt)))
    .returning({ id: schema.users.id });
  if (!marked) return; // deleted by a request a moment ago
  // Another coach of the same team may be deleting their account right now: with the team's
  // coach memberships locked, whoever comes second sees the first gone and is refused.
  await lockCoachMemberships(tx, userId);
  if (await isLastCoach(tx, userId)) throw new Refused(LAST_COACH);
  // Signed out everywhere, and no more pushes: these would otherwise last until the erase.
  await tx.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
  await tx.delete(schema.deviceTokens).where(eq(schema.deviceTokens.userId, userId));
  await handOverCommunities(tx, [userId]);
  // Requests still waiting on a coach are withdrawn, a parent's waiting children with them, as
  // if the person had withdrawn them first: no coach can approve them now. Locked, so a coach's
  // decision either lands first (and stands) or finds the request gone.
  const waiting = await tx
    .select({ id: schema.joinRequests.id })
    .from(schema.joinRequests)
    .where(and(eq(schema.joinRequests.userId, userId), eq(schema.joinRequests.status, 'pending')))
    .for('update');
  const ids = waiting.map((r) => r.id);
  await deleteWaitingChildren(tx, ids);
  if (ids.length) {
    await tx
      .delete(schema.joinRequests)
      .where(and(inArray(schema.joinRequests.id, ids), eq(schema.joinRequests.status, 'pending')));
  }
};

export interface ErasureResult {
  /** How many accounts were erased. */
  count: number;
  /**
   * Storage keys of the files those accounts owned (photos, resumes, children's photos): each
   * file's upload key and its final key. Their rows are gone, and `deleteFiles` (the bucket, in
   * server.ts) deleted the files before them.
   */
  storageKeys: string[];
}

/**
 * Storage keys of an account's files: its own, and every photo of its children (which go with it).
 * Child photos are owned by the parent who uploaded them, but match on the child too so none is
 * left behind. Both keys: the served copy, and the upload object (a signed PUT may have written it
 * again). Files from before the upload path have one key for both.
 */
const storageKeysOf = async (db: Db, userId: string) => {
  const media = await db
    .select({ uploadKey: schema.media.storageKey, finalKey: schema.media.finalKey })
    .from(schema.media)
    .where(
      or(
        eq(schema.media.ownerUserId, userId),
        inArray(
          schema.media.childId,
          db
            .select({ id: schema.children.id })
            .from(schema.children)
            .where(eq(schema.children.parentUserId, userId)),
        ),
      ),
    );
  return [
    ...new Set(media.flatMap((m) => (m.finalKey ? [m.uploadKey, m.finalKey] : [m.uploadKey]))),
  ];
};

/** Deleted at or before `cutoff`: due to be erased. */
const dueBy = (cutoff: Date) =>
  and(isNotNull(schema.users.deletedAt), lte(schema.users.deletedAt, cutoff));

/**
 * Erases every account deleted at least `days` before `now`, one account at a time. Its files go
 * first: the media rows are the only record of the keys, so they are kept until `deleteFiles` has
 * succeeded. If the bucket fails, that account is left as it is (rows and all) and the next daily
 * run tries again; deleting a key that is already gone is fine. Safe to run twice: an account
 * already erased simply isn't found.
 */
export const eraseDeletedAccounts = async (
  db: Db,
  {
    now = new Date(),
    days = ERASE_AFTER_DAYS,
    deleteFiles,
    log,
  }: {
    now?: Date;
    days?: number;
    deleteFiles?: (keys: string[]) => Promise<void>;
    /** Where an account that couldn't be erased is reported (it waits for the next run). */
    log?: Pick<FastifyBaseLogger, 'error'>;
  } = {},
): Promise<ErasureResult> => {
  const cutoff = new Date(now.getTime() - days * DAY_MS);
  const due = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(dueBy(cutoff))
    .orderBy(asc(schema.users.deletedAt), asc(schema.users.id));
  const result: ErasureResult = { count: 0, storageKeys: [] };

  // One account's failure (its files, a query, the delete) never holds up the others: it is
  // reported and left for the next daily run.
  for (const { id } of due) {
    try {
      const keys = await storageKeysOf(db, id);
      if (deleteFiles && keys.length) await deleteFiles(keys);
      const erased = await db.transaction(async (tx) => {
        // Still due (nothing brought it back meanwhile), and locked while it goes.
        const [still] = await tx
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(and(eq(schema.users.id, id), dueBy(cutoff)))
          .for('update');
        if (!still) return false;
        // A file that landed since the keys were read would lose its only record to the cascade:
        // leave the account for the next run, which deletes it with the rest. None can land after
        // this read: a media insert needs a key-share lock on the users row locked above.
        const current = await storageKeysOf(tx, id);
        if (current.some((k) => !keys.includes(k))) return false;
        await eraseRows(tx, [id]);
        return true;
      });
      if (!erased) continue;
      result.count += 1;
      result.storageKeys.push(...keys);
    } catch (error) {
      log?.error({ err: error, userId: id }, 'Erasing a deleted account failed; next run retries');
    }
  }
  return result;
};

/** Everything of `ids` that the erase removes or changes, then the accounts themselves. */
const eraseRows = async (tx: Db, ids: string[]) => {
  // On recruiters' lists the athlete becomes "profile withdrawn" (athlete_id goes null with the
  // erase), and what recruiters wrote about them goes: it is about the person being erased.
  const entries = await tx
    .update(schema.shortlistEntries)
    .set({ status: 'withdrawn' })
    .where(inArray(schema.shortlistEntries.athleteId, ids))
    .returning({ id: schema.shortlistEntries.id });
  if (entries.length) {
    await tx.delete(schema.shortlistNotes).where(
      inArray(
        schema.shortlistNotes.shortlistEntryId,
        entries.map((e) => e.id),
      ),
    );
  }

  // A community still theirs gets one last chance at an heir (someone may have joined since);
  // otherwise it is erased with them, posts and all.
  await handOverCommunities(tx, ids);
  await tx
    .delete(schema.communities)
    .where(
      and(inArray(schema.communities.createdBy, ids), eq(schema.communities.kind, 'interest')),
    );

  // Notifications they caused outlive them (actor_id goes null) but keep their text, which starts
  // with their name: it becomes "Someone", as the list already shows it (routes/notifications.ts).
  const { notifications: n, users: u } = schema;
  const name = sql`${u.firstName} || ' ' || ${u.lastName}`;
  await tx
    .update(n)
    .set({ text: sql`'Someone' || substr(${n.text}, char_length(${name}) + 1)` })
    .from(u)
    .where(
      and(
        eq(u.id, n.actorId),
        inArray(u.id, ids),
        // The whole name and the space after it, never the start of a longer one.
        sql`starts_with(${n.text}, ${name} || ' ')`,
      ),
    );

  // Their children before the cascade reaches media: the cascade deletes media rows first, but
  // a staff takedown locks a child and then its photo, so locking the children now keeps the
  // order everywhere (children, then media) and the two can't deadlock.
  await tx
    .select({ id: schema.children.id })
    .from(schema.children)
    .where(inArray(schema.children.parentUserId, ids))
    .for('update');
  await tx.delete(schema.users).where(inArray(schema.users.id, ids));
};

/**
 * Erases due accounts on start-up, then daily, inside the API (no host scheduler needed), like
 * events-log retention. Returns a function that stops it.
 */
export const scheduleAccountErasure = (
  db: Db,
  { log, deleteFiles }: { log: FastifyBaseLogger; deleteFiles?: (keys: string[]) => Promise<void> },
): (() => void) => {
  const run = () =>
    eraseDeletedAccounts(db, { deleteFiles, log }).then(
      ({ count, storageKeys }) => {
        log.info({ count }, 'Erased deleted accounts');
        // Without a bucket there's nothing to delete from; say so rather than drop it silently.
        if (!deleteFiles && storageKeys.length) {
          log.warn(
            { count: storageKeys.length },
            'Erased accounts left files with no storage to delete',
          );
        }
      },
      (error: unknown) => log.error(error, 'Erasing deleted accounts failed'),
    );
  void run();
  const timer = setInterval(run, DAY_MS);
  timer.unref();
  return () => clearInterval(timer);
};
