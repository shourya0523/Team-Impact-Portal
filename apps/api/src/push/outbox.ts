// =============================================================================================
// The push outbox: sends each stored notification to its reader's phones through a `PushSender`
// (./sender.ts). Mock twin: the push half of `notify` in mock/activity.ts (`world.pushOutbox`).
//
// Why an outbox and not "send after commit": `notify` (src/notify.ts) runs inside the transaction
// that made the content at most of its call sites (team joins, community approvals, staff
// warnings), and there is no after-commit hook to hang a send on. So the `notifications` row is
// the outbox: it carries `push_state = 'pending'` and the worker below picks it up once it is
// committed. That gives us, with no new table and no queue service:
//   - nothing is sent inside an open transaction, and a rolled-back row is never pushed;
//   - a slow, failing or unreachable Expo never touches the request that caused the notification;
//   - pushes survive a restart, and several API instances never send the same row (a row is
//     claimed with `FOR UPDATE SKIP LOCKED` and leased by moving `push_next_at` ahead);
//   - `notify` stays the single place that applies preference switches and block rules: a row
//     that was never stored is never pushed.
// At send time the worker checks again what may have changed in between, like the mock does once
// when it pushes: the reader's channel (`channel_preference` push or both), that the account can
// still hold a session (`signInBlock`: not deleted or suspended, and a recruiter's company not
// suspended), that no block now stands between the reader and the actor (`silencedByBlock`, as the
// in-app list), that a teen's reply isn't sent once they've left the team (`formerTeenReply`, as
// the in-app list), and that the reader can still see the community. A community the worker can't find gets
// a generic text (`pushTextFor`, src/policy).
// =============================================================================================
import { and, asc, eq, inArray, lte, or, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { FeatureFlags, NotificationKind } from '@team-impact/contracts';
import type { Db } from '../db/client';
import { blocks, communities, deviceTokens, notifications, orgs, users } from '../db/schema';
import { signInBlock } from '../identity/auth';
import { visibleCommunities } from '../notify';
import { teamIdsFor } from '../community/rows';
import { formerTeenReply, notificationTextFor, pushTextFor, silencedByBlock } from '../policy';
import { teamIdsOf } from '../routes/context';
import type { PushMessage, PushSender, PushTicket } from './sender';

/** Notifications claimed per pass. Phones per reader are capped (10), so a pass is ≤ 10 requests. */
export const PUSH_CLAIM = 100;
/** How long a claimed row is left alone before another pass may take it again (a crashed send). */
const LEASE_SECONDS = 120;
/** Tries before a row is given up on as `failed`. Retries wait the lease, then 2, 4, 8 minutes… */
export const MAX_PUSH_ATTEMPTS = 5;
/** Older than this, a pending push is dropped: a late lock-screen buzz is worse than none. */
const MAX_AGE_MINUTES = 60;

/** A community the worker can't find: never a team's, so a teen's reply to it isn't sent. */
const NOWHERE = { kind: 'interest', teamId: null } as const;

/** Lock-screen title of every push. */
export const PUSH_TITLE = 'Team Impact';

export interface DrainResult {
  claimed: number;
  sent: number;
  skipped: number;
  failed: number;
  /** Left pending for a later pass (the provider was unreachable). */
  retrying: number;
  /** Phones Expo says are gone (`DeviceNotRegistered`), deleted from `device_tokens`. */
  removedTokens: number;
}

export interface DrainOptions {
  sender: PushSender;
  flags: FeatureFlags;
  log: Pick<FastifyBaseLogger, 'warn' | 'error'>;
  limit?: number;
}

type Row = {
  id: string;
  userId: string;
  kind: NotificationKind;
  actorId: string | null;
  text: string;
  targetKind: 'post' | 'event' | 'community';
  targetId: string;
  communityId: string | null;
  attempts: number;
  createdAt: Date;
};

/** One pass: claim due rows, decide, send, record. Never throws for a sender failure. */
export const drainPushes = async (
  db: Db,
  { sender, flags, log, limit = PUSH_CLAIM }: DrainOptions,
): Promise<DrainResult> => {
  const result: DrainResult = {
    claimed: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    retrying: 0,
    removedTokens: 0,
  };

  // Claim: lease the rows by moving `push_next_at` ahead, in one statement, so it commits at once
  // and nothing below runs inside a transaction.
  const due = db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.pushState, 'pending'), lte(notifications.pushNextAt, sql`now()`)))
    .orderBy(asc(notifications.pushNextAt))
    .limit(limit)
    .for('update', { skipLocked: true });
  const claimed: Row[] = await db
    .update(notifications)
    .set({
      pushAttempts: sql`${notifications.pushAttempts} + 1`,
      pushNextAt: sql`now() + make_interval(secs => ${LEASE_SECONDS})`,
    })
    .where(inArray(notifications.id, due))
    .returning({
      id: notifications.id,
      userId: notifications.userId,
      kind: notifications.kind,
      actorId: notifications.actorId,
      text: notifications.text,
      targetKind: notifications.targetKind,
      targetId: notifications.targetId,
      communityId: notifications.communityId,
      attempts: notifications.pushAttempts,
      createdAt: notifications.createdAt,
    });
  result.claimed = claimed.length;
  if (!claimed.length) return result;

  const userIds = [...new Set(claimed.map((r) => r.userId))];
  const communityIds = [...new Set(claimed.flatMap((r) => (r.communityId ? [r.communityId] : [])))];
  const actorIds = [...new Set(claimed.flatMap((r) => (r.actorId ? [r.actorId] : [])))];
  const [readers, places, phones, blocked] = await Promise.all([
    db
      .select({
        id: users.id,
        status: users.status,
        deletedAt: users.deletedAt,
        userType: users.userType,
        orgStatus: orgs.status,
        channel: users.channelPreference,
        orgId: users.orgId,
      })
      .from(users)
      .leftJoin(orgs, eq(orgs.id, users.orgId))
      .where(inArray(users.id, userIds)),
    communityIds.length
      ? db
          .select({ id: communities.id, kind: communities.kind, teamId: communities.teamId })
          .from(communities)
          .where(inArray(communities.id, communityIds))
      : Promise.resolve([]),
    db
      .select({ userId: deviceTokens.userId, token: deviceTokens.token })
      .from(deviceTokens)
      .where(inArray(deviceTokens.userId, userIds)),
    // Blocks between readers and actors, either way, as they stand now.
    actorIds.length
      ? db
          .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId })
          .from(blocks)
          .where(
            or(
              and(inArray(blocks.blockerId, userIds), inArray(blocks.blockedId, actorIds)),
              and(inArray(blocks.blockerId, actorIds), inArray(blocks.blockedId, userIds)),
            ),
          )
      : Promise.resolve([]),
  ]);
  const blockPairs = new Set(
    blocked.flatMap((b) => [`${b.blockerId}:${b.blockedId}`, `${b.blockedId}:${b.blockerId}`]),
  );
  const placeOf = new Map(places.map((c) => [c.id, c]));
  // Teen actors and the teams they're on now: a teen's reply goes once they've left the team, as
  // in the in-app list (`formerTeenReply`).
  // Actors as they are now: a teen's teams (below), and a deleted account's name, which the push
  // leaves out as the in-app list does (`notificationTextFor`).
  const actors = actorIds.length
    ? await db
        .select({
          id: users.id,
          userType: users.userType,
          firstName: users.firstName,
          lastName: users.lastName,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(inArray(users.id, actorIds))
    : [];
  const actorOf = new Map(actors.map((a) => [a.id, a]));
  const teenActors = actors.filter((a) => a.userType === 'teen');
  const teenTeams = await teamIdsFor(
    db,
    teenActors.map((t) => t.id),
  );
  const actorFacts = (actorId: string | null) =>
    actorId && teenActors.some((t) => t.id === actorId)
      ? { role: 'teen' as const, teamIds: teenTeams.get(actorId) ?? [] }
      : null;

  // Which communities each reader can still see, asked once per reader.
  const visibleTo = new Map<string, Set<string>>();
  for (const u of readers) {
    const mine = [
      ...new Set(
        claimed.flatMap((r) => (r.userId === u.id && r.communityId ? [r.communityId] : [])),
      ),
    ];
    const actor = {
      id: u.id,
      role: u.userType,
      teamIds: await teamIdsOf(db, u.id),
      companyId: u.orgId,
    };
    visibleTo.set(u.id, new Set(await visibleCommunities(db, flags, actor, mine)));
  }
  const readerOf = new Map(readers.map((u) => [u.id, u]));
  const tooOld = Date.now() - MAX_AGE_MINUTES * 60_000;

  const skipped: string[] = [];
  const messages: PushMessage[] = [];
  for (const r of claimed) {
    const u = readerOf.get(r.userId);
    const tokens = phones.filter((p) => p.userId === r.userId).map((p) => p.token);
    const sendable =
      r.createdAt.getTime() >= tooOld &&
      !!u &&
      // The rule that ends sessions: deleted, suspended, or a recruiter whose company is.
      !signInBlock(u) &&
      // A block made since the row was stored silences it, as the in-app list does.
      !silencedByBlock(r.kind, !!r.actorId && blockPairs.has(`${r.userId}:${r.actorId}`)) &&
      (u.channel === 'push' || u.channel === 'both') &&
      !!r.communityId &&
      !!visibleTo.get(u.id)?.has(r.communityId) &&
      !formerTeenReply(r.kind, actorFacts(r.actorId), placeOf.get(r.communityId) ?? NOWHERE) &&
      tokens.length > 0;
    if (!sendable) {
      skipped.push(r.id);
      continue;
    }
    const text = notificationTextFor(r.text, (r.actorId && actorOf.get(r.actorId)) || null);
    const body = pushTextFor(text, placeOf.get(r.communityId!) ?? null);
    for (const to of tokens) {
      messages.push({
        to,
        title: PUSH_TITLE,
        body,
        data: { notificationId: r.id, target: { kind: r.targetKind, id: r.targetId } },
      });
    }
  }

  let tickets: PushTicket[];
  try {
    tickets = messages.length ? await sender.send(messages) : [];
  } catch (error) {
    // Ids only: the error text could carry a token or the push text.
    log.error({ err: error, notifications: messages.length }, 'Push sender threw');
    tickets = messages.map(() => ({ status: 'error', message: 'sender threw', transient: true }));
  }

  // Per notification: sent if any of its phones got it or Expo answered for it; retried only when
  // every one of its messages failed with the request as a whole.
  const outcome = new Map<string, { ok: boolean; transientOnly: boolean }>();
  const deadTokens = new Set<string>();
  messages.forEach((m, i) => {
    const t = tickets[i] ?? { status: 'error', message: 'no ticket', transient: true };
    const o = outcome.get(m.data.notificationId) ?? { ok: false, transientOnly: true };
    if (t.status === 'ok') {
      o.ok = true;
      o.transientOnly = false;
    } else {
      if (!t.transient) o.transientOnly = false;
      if (t.details?.error === 'DeviceNotRegistered') deadTokens.add(m.to);
      else
        log.warn(
          { notificationId: m.data.notificationId, code: t.details?.error ?? t.message },
          'Push not accepted',
        );
    }
    outcome.set(m.data.notificationId, o);
  });

  const sent: string[] = [];
  const failed: string[] = [];
  const retry: { id: string; attempts: number }[] = [];
  for (const r of claimed) {
    const o = outcome.get(r.id);
    if (!o) continue;
    if (o.ok || !o.transientOnly) sent.push(r.id);
    else if (r.attempts >= MAX_PUSH_ATTEMPTS) failed.push(r.id);
    else retry.push({ id: r.id, attempts: r.attempts });
  }

  // Record. Each update stands alone: a failure here leaves the row leased, and it comes back.
  const setState = async (ids: string[], pushState: 'sent' | 'skipped' | 'failed') => {
    if (ids.length)
      await db.update(notifications).set({ pushState }).where(inArray(notifications.id, ids));
  };
  await setState(sent, 'sent');
  await setState(skipped, 'skipped');
  await setState(failed, 'failed');
  for (const { id, attempts } of retry) {
    // Back off: 2, 4, 8, 16 minutes after the first, second, … failed try.
    const minutes = 2 ** attempts;
    await db
      .update(notifications)
      .set({ pushNextAt: sql`now() + make_interval(mins => ${minutes})` })
      .where(eq(notifications.id, id));
  }
  if (deadTokens.size) {
    const gone = await db
      .delete(deviceTokens)
      .where(inArray(deviceTokens.token, [...deadTokens]))
      .returning({ id: deviceTokens.id });
    result.removedTokens = gone.length;
  }
  if (failed.length) log.error({ notifications: failed }, 'Push gave up after repeated failures');

  result.sent = sent.length;
  result.skipped = skipped.length;
  result.failed = failed.length;
  result.retrying = retry.length;
  return result;
};

export interface PushWorker {
  /** Runs one pass now (and waits for it). Passes never overlap. */
  drain: () => Promise<DrainResult | null>;
  /** Stops the timer and waits for a pass in flight (the app's `onClose`). */
  stop: () => Promise<void>;
}

/**
 * Drains the outbox every `intervalMs` (0: never on its own; tests call `drain`). Errors are
 * logged and the next tick tries again; a pass still running when the timer fires is not doubled.
 */
export const startPushWorker = (
  db: Db,
  options: DrainOptions & { intervalMs: number },
): PushWorker => {
  let running: Promise<DrainResult | null> | null = null;
  const drain = () =>
    (running ??= drainPushes(db, options)
      .catch((error: unknown) => {
        options.log.error({ err: error }, 'Push outbox pass failed');
        return null;
      })
      .finally(() => {
        running = null;
      }));
  const timer = options.intervalMs > 0 ? setInterval(() => void drain(), options.intervalMs) : null;
  timer?.unref();
  return {
    drain,
    stop: async () => {
      if (timer) clearInterval(timer);
      await running;
    },
  };
};
