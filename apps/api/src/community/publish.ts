// =============================================================================================
// Screening and publishing new posts, comments, events and communities on the real API (CLAUDE.md:
// staff skip the screen; everyone else is screened; allow → published, hold → `pending` for staff,
// block → `removed`; a screen error holds, never publishes). The twin of `screenNew`,
// `settleScreen` and `publish` in `mock/activity.ts`.
//
// `notifyPublished(db, flags, target)` sends what follows from an item being published. The
// routes here call it when the screen allows an item; staff tools call it when staff keep a held
// one (`dismiss`), so both paths notify alike.
// =============================================================================================
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { can, type FeatureFlags, type NotificationKind } from '@team-impact/contracts';
import type { Db } from '../db/client';
import {
  blocks,
  comments,
  communities,
  events,
  memberships,
  moderationTickets,
  notifications,
  posts,
  users,
} from '../db/schema';
import type { Screen, ScreenInput, Verdict } from '../moderation';
import { ALLOWED } from '../moderation';
import { type NewNotification, notify } from '../notify';
import {
  inTeamImpact,
  isUserMade,
  prefersNotification,
  silencedByBlock,
  skipsScreening,
  teenOutsideTeam,
} from '../policy';
import { type Role, withDefaults } from '@team-impact/contracts';
import { moderationOf, teamIdsFor } from './rows';

/** What the author is told when the screen blocks what they wrote (422). The mock's, word for word. */
export const BLOCKED_MESSAGE =
  'This goes against the community guidelines, so it wasn’t posted. Team Impact has been told.';

const HELD_ON_ERROR: Verdict = { outcome: 'hold', flags: [] };

/**
 * The screen's verdict on a new item, before it's stored. Staff content is never sent out. The
 * screen already fails closed; a throw here holds too, so nothing auto-publishes on an error.
 */
export const screenNew = async (screen: Screen, role: Role, input: ScreenInput) => {
  if (skipsScreening(role)) return ALLOWED;
  try {
    return await screen(input);
  } catch {
    return HELD_ON_ERROR;
  }
};

const STATUS_OF = { allow: 'approved', hold: 'pending', block: 'removed' } as const;

/** The stored status for a verdict. */
export const statusOf = (verdict: Verdict) => STATUS_OF[verdict.outcome];

/** What was published: a post, comment, event or community. */
export type Target = { kind: 'post' | 'comment' | 'event' | 'community'; id: string };

/**
 * Act on a verdict once the item is stored with `statusOf(verdict)`: allowed items publish (and
 * notify); held ones open a ticket for staff; blocked ones leave a ticket already resolved as
 * removed, so staff see what was stopped and can still warn or suspend its author.
 */
export const settleScreen = async (
  db: Db,
  flags: FeatureFlags,
  target: Target,
  preview: string,
  verdict: Verdict,
) => {
  if (verdict.outcome === 'allow') return notifyPublished(db, flags, target);
  const blocked = verdict.outcome === 'block';
  await db.insert(moderationTickets).values({
    targetType: target.kind,
    targetId: target.id,
    preview: preview.slice(0, 280),
    flags: verdict.flags,
    status: blocked ? 'resolved' : 'open',
    resolution: blocked ? 'remove' : null,
    resolvedAt: blocked ? new Date() : null,
  });
};

/**
 * Many notifications with one actor (or none), batched: one query for the readers' switches, one
 * for blocks with the actor, one insert. The rules are `notify`'s (src/notify.ts) and src/policy.
 */
export const notifyMany = async (
  db: Db,
  readerIds: readonly string[],
  n: Omit<NewNotification, 'userId'>,
) => {
  if (!readerIds.length) return;
  const actorId = n.actorId ?? null;
  const kind: NotificationKind = n.kind;
  const [prefs, blockRows] = await Promise.all([
    db
      .select({ id: users.id, prefs: users.notificationPrefs })
      .from(users)
      .where(inArray(users.id, [...readerIds])),
    actorId
      ? db
          .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId })
          .from(blocks)
          .where(
            or(
              and(eq(blocks.blockedId, actorId), inArray(blocks.blockerId, [...readerIds])),
              and(eq(blocks.blockerId, actorId), inArray(blocks.blockedId, [...readerIds])),
            ),
          )
      : Promise.resolve([]),
  ]);
  const blocked = new Set(
    blockRows.map((b) => (b.blockerId === actorId ? b.blockedId : b.blockerId)),
  );
  const rows = prefs
    .filter((r) => prefersNotification(kind, withDefaults(r.prefs)))
    .filter((r) => !silencedByBlock(kind, blocked.has(r.id)))
    .map((r) => ({
      userId: r.id,
      kind,
      actorId,
      text: n.text,
      targetKind: n.target.kind,
      targetId: n.target.id,
      communityId: n.communityId,
    }));
  if (rows.length) await db.insert(notifications).values(rows);
};

/**
 * Who belongs to community `c` (not recruiters reading it), with their roles, in one query:
 * a team's and user-made ones' memberships, everyone but recruiters for Team Impact's. Then
 * `community.see`, so nobody hears about a community they can't see.
 */
const membersOf = async (
  db: Db,
  flags: FeatureFlags,
  c: typeof communities.$inferSelect,
  exceptId: string | null,
) => {
  const live = isNull(users.deletedAt);
  const rows =
    c.kind === 'team_impact'
      ? await db.select({ id: users.id, role: users.userType }).from(users).where(live)
      : await db
          .selectDistinct({ id: users.id, role: users.userType })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(and(eq(memberships.communityId, c.id), live));
  return rows.filter(
    (u) =>
      u.id !== exceptId &&
      (c.kind !== 'team_impact' || inTeamImpact(u.role)) &&
      can({ id: u.id, role: u.role, teamIds: [] }, 'community.see', {
        kind: c.kind,
        moderation: moderationOf(c.status),
        isMember: true,
        ...(c.kind === 'interest' ? { official: c.official } : {}),
        ...(isUserMade(c.kind) ? { createdById: c.createdBy ?? undefined } : {}),
      }),
  );
};

/** Everyone who reads `c`: its members, plus recruiters where recruiters read. */
const readersOf = async (
  db: Db,
  flags: FeatureFlags,
  c: typeof communities.$inferSelect,
  exceptId: string | null,
) => {
  const members = await membersOf(db, flags, c, exceptId);
  const recruitersRead = c.kind === 'team_impact' || (c.kind === 'interest' && c.official);
  if (!recruitersRead) return members;
  const recruiters = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.userType, 'recruiter'), isNull(users.deletedAt)));
  return [...members, ...recruiters.filter((r) => r.id !== exceptId)];
};

const name = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;

/**
 * Notifications that follow from an item being published (by the screen allowing it, or staff
 * keeping it): an announcement tells every reader of its community but its author; a comment tells
 * the post's author; an event tells the community's members but its host. Communities and plain
 * posts tell nobody. Call it after the item is stored as approved, inside the same transaction if
 * there is one.
 */
export const notifyPublished = async (db: Db, flags: FeatureFlags, target: Target) => {
  if (target.kind === 'post') {
    const [p] = await db.select().from(posts).where(eq(posts.id, target.id));
    if (!p || (p.payload as { kind?: string }).kind !== 'announcement') return;
    const [c] = await db.select().from(communities).where(eq(communities.id, p.communityId));
    if (!c) return;
    const text = (p.payload as { text?: string }).text ?? '';
    const readers = await readersOf(db, flags, c, p.authorId);
    await notifyMany(
      db,
      readers.map((r) => r.id),
      {
        kind: 'announcement',
        actorId: null,
        text: `Team Impact: ${text.slice(0, 120)}`,
        target: { kind: 'post', id: p.id },
        communityId: c.id,
      },
    );
  } else if (target.kind === 'comment') {
    const [row] = await db
      .select({
        postAuthorId: posts.authorId,
        postId: posts.id,
        communityId: posts.communityId,
        authorId: comments.authorId,
        authorRole: users.userType,
        firstName: users.firstName,
        lastName: users.lastName,
        kind: communities.kind,
        teamId: communities.teamId,
      })
      .from(comments)
      .innerJoin(posts, eq(posts.id, comments.postId))
      .innerJoin(communities, eq(communities.id, posts.communityId))
      .innerJoin(users, eq(users.id, comments.authorId))
      .where(eq(comments.id, target.id));
    if (!row || row.postAuthorId === row.authorId) return;
    // A teen's name never shows outside a team they're on now: not even in a notification about
    // a comment that was screened after they left the team (the comment itself stays hidden).
    if (row.authorRole === 'teen') {
      const teamIds = (await teamIdsFor(db, [row.authorId])).get(row.authorId) ?? [];
      if (teenOutsideTeam({ role: 'teen', teamIds }, row)) return;
    }
    await notify(db, {
      userId: row.postAuthorId,
      kind: 'reply',
      actorId: row.authorId,
      text: `${name(row)} replied to your post`,
      target: { kind: 'post', id: row.postId },
      communityId: row.communityId,
    });
  } else if (target.kind === 'event') {
    const [row] = await db
      .select({ e: events, c: communities, firstName: users.firstName, lastName: users.lastName })
      .from(events)
      .innerJoin(communities, eq(communities.id, events.communityId))
      .innerJoin(users, eq(users.id, events.hostId))
      .where(eq(events.id, target.id));
    if (!row) return;
    const members = await membersOf(db, flags, row.c, row.e.hostId);
    await notifyMany(
      db,
      members.map((m) => m.id),
      {
        kind: 'event',
        actorId: row.e.hostId,
        text: `${name(row)} added ${row.e.title} in ${row.c.name}`,
        target: { kind: 'event', id: row.e.id },
        communityId: row.c.id,
      },
    );
  }
};
