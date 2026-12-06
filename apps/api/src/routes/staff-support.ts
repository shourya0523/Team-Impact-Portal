// =============================================================================================
// Shared by the staff and safety routes (`staff.ts`, `staff-admin.ts`, `staff-tools.ts`,
// `safety.ts`): user summaries, the moderation log, suspensions, ticket decisions, and the
// community / post / event views staff and reporters read. The real twins of the mock's
// `staff-tools.ts`, `safety.ts` and the moderation parts of `MockWorld`.
// =============================================================================================
import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
  type Actor,
  type CalendarEvent,
  type Community,
  type CommunityFacts as ContractCommunityFacts,
  can,
  type FeatureFlags,
  type ModerationAction,
  type ModerationLogEntry,
  type ModerationStatus,
  type Post,
  type StaffCommunity,
  type SuspendedUser,
  type Team,
  type UserSummary,
} from '@team-impact/contracts';
import type { Db } from '../db/client';
import {
  colleges,
  comments,
  communities,
  communityJoinRequests,
  events,
  memberships,
  moderationActions,
  posts,
  reactions,
  reports,
  blocks,
  rsvps,
  teams,
  users,
} from '../db/schema';
import { notifyPublished } from '../community/publish';
import { notify } from '../notify';
import { isLastActiveCoach, suspensionRefusal, teenOutsideTeam } from '../policy';
import { httpError } from '../zod';
import { teamIdsOf, type Viewer } from './context';
import { mediaUrl } from './media-url';

/** The database's moderation states as the contract names them (`pending` is `in_review`). */
export const MODERATION_OF = {
  pending: 'in_review',
  approved: 'approved',
  rejected: 'removed',
  removed: 'removed',
} as const satisfies Record<string, ModerationStatus>;

export const uniq = <T>(items: readonly T[]) => [...new Set(items)];

// People ------------------------------------------------------------------------------------------

/** `UserSummary` for each id, in one query. Unknown ids are left out. */
export const summaries = async (db: Db, ids: readonly (string | null)[]) => {
  const wanted = uniq(ids.filter((i): i is string => i !== null));
  const map = new Map<string, UserSummary>();
  if (wanted.length === 0) return map;
  const rows = await db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      role: users.userType,
    })
    .from(users)
    .where(inArray(users.id, wanted));
  for (const r of rows) map.set(r.id, { ...r, avatarUrl: null });
  return map;
};

const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;

// The moderation log ------------------------------------------------------------------------------

type Target = ModerationLogEntry['target'];
type Tx = Pick<Db, 'insert' | 'update' | 'select' | 'delete'>;

const DB_TARGET = {
  post: 'post',
  comment: 'comment',
  event: 'event',
  community: 'community',
  profile: 'user',
  user: 'user',
} as const;

/** The log's `target.kind` for a stored one. A person's stored kind is `user` for both. */
const logKind = (
  type: (typeof moderationActions.$inferSelect)['targetType'],
  action: ModerationAction,
): Target['kind'] =>
  type === 'user' || type === 'card'
    ? // A ticket decision is on a profile; warn, suspend and unsuspend are on the account.
      action === 'remove' || action === 'keep'
      ? 'profile'
      : 'user'
    : type;

/** Appends one entry to the moderation log. Every staff moderation action goes through here. */
export const logAction = async (
  tx: Tx,
  actorId: string,
  action: ModerationAction,
  target: Target,
  { ticketId = null, note = null }: { ticketId?: string | null; note?: string | null } = {},
) => {
  await tx.insert(moderationActions).values({
    actorId,
    // The contract's `keep` is stored as `dismiss`.
    action: action === 'keep' ? 'dismiss' : action,
    targetType: DB_TARGET[target.kind],
    targetId: target.id,
    ticketId,
    reason: note,
    contentSnapshot: { label: target.label.slice(0, 120) },
    // Not the transaction's start time, so entries made in one transaction still order.
    createdAt: sql`clock_timestamp()` as unknown as Date,
  });
};

/** Newest first. */
export const moderationLog = async (db: Db): Promise<ModerationLogEntry[]> => {
  const rows = await db
    .select()
    .from(moderationActions)
    .where(inArray(moderationActions.action, ['dismiss', 'remove', 'warn', 'suspend', 'unsuspend']))
    .orderBy(desc(moderationActions.createdAt), desc(moderationActions.id));
  const who = await summaries(
    db,
    rows.map((r) => r.actorId),
  );
  return rows.flatMap((r) => {
    const actor = r.actorId ? who.get(r.actorId) : undefined;
    if (!actor) return [];
    const action: ModerationAction = r.action === 'dismiss' ? 'keep' : (r.action as never);
    const label = (r.contentSnapshot as { label?: string } | null)?.label ?? '';
    return [
      {
        id: r.id,
        actor,
        action,
        target: { kind: logKind(r.targetType, action), id: r.targetId, label },
        ticketId: r.ticketId,
        note: r.reason,
        createdAt: r.createdAt.toISOString(),
      },
    ];
  });
};

// Suspensions -------------------------------------------------------------------------------------

/**
 * The names of the live teams `userId` is the only active coach of. Reads who is a coach from
 * `users.user_type`, as the mock does, and counts only active, undeleted accounts.
 */
export const soleCoachOf = async (db: Db, userId: string): Promise<string[]> => {
  const mine = await db
    .select({
      communityId: communities.id,
      teamId: teams.id,
      name: teams.displayName,
      status: teams.status,
    })
    .from(memberships)
    .innerJoin(communities, eq(communities.id, memberships.communityId))
    .innerJoin(teams, eq(teams.id, communities.teamId))
    .where(and(eq(memberships.userId, userId), eq(communities.kind, 'team')));
  if (mine.length === 0) return [];
  const coaches = await db
    .select({ communityId: memberships.communityId, userId: memberships.userId })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        inArray(
          memberships.communityId,
          mine.map((m) => m.communityId),
        ),
        eq(users.userType, 'coach'),
        eq(users.status, 'active'),
        isNull(users.deletedAt),
      ),
    );
  return uniq(
    mine
      .filter((t) =>
        isLastActiveCoach({
          teamLive: t.status === 'live',
          activeCoachIds: coaches
            .filter((c) => c.communityId === t.communityId)
            .map((c) => c.userId),
          userId,
          isCoachHere: true,
        }),
      )
      .map((t) => t.name),
  );
};

interface Person {
  id: string;
  role: UserSummary['role'];
  firstName: string;
  lastName: string;
  status: 'active' | 'suspended';
}

export const findPerson = async (db: Db, id: string): Promise<Person | undefined> => {
  const [row] = await db
    .select({
      id: users.id,
      role: users.userType,
      firstName: users.firstName,
      lastName: users.lastName,
      status: users.status,
    })
    .from(users)
    .where(and(eq(users.id, id), isNull(users.deletedAt)));
  return row;
};

/** Why `person` can't be suspended, or null. */
export const cannotSuspend = async (db: Db, person: Person) =>
  suspensionRefusal({
    role: person.role,
    name: fullName(person),
    soleCoachOf: person.role === 'coach' ? await soleCoachOf(db, person.id) : [],
  });

/**
 * Locks `person` out: `users.status` plus a `suspend` action, in one transaction. Better Auth's
 * `authenticate` deletes their sessions on their next request (identity/session.ts), so every
 * route refuses them from then on. Nothing happens (and nothing is logged) if already suspended.
 * Returns a refusal, or null.
 */
export const suspend = async (
  db: Db,
  staffId: string,
  person: Person,
  { reason = null, ticketId = null }: { reason?: string | null; ticketId?: string | null } = {},
) => {
  const refused = await cannotSuspend(db, person);
  if (refused) return refused;
  if (person.status === 'suspended') return null;
  await db.transaction(async (tx) => {
    await tx.update(users).set({ status: 'suspended' }).where(eq(users.id, person.id));
    await logAction(
      tx,
      staffId,
      'suspend',
      { kind: 'user', id: person.id, label: fullName(person) },
      { ticketId, note: reason },
    );
  });
  return null;
};

/** Lets `person` back in. False if they weren't suspended. */
export const unsuspend = async (db: Db, staffId: string, person: Person) => {
  if (person.status !== 'suspended') return false;
  await db.transaction(async (tx) => {
    await tx.update(users).set({ status: 'active' }).where(eq(users.id, person.id));
    // A team restored while its only coach was suspended was left waiting on a coach.
    if (person.role === 'coach') {
      const mine = await tx
        .select({ teamId: communities.teamId })
        .from(memberships)
        .innerJoin(communities, eq(communities.id, memberships.communityId))
        .where(and(eq(memberships.userId, person.id), eq(communities.kind, 'team')));
      const teamIds = mine.flatMap((m) => (m.teamId ? [m.teamId] : []));
      if (teamIds.length) {
        await tx
          .update(teams)
          .set({ status: 'live' })
          .where(and(inArray(teams.id, teamIds), eq(teams.status, 'invited')));
      }
    }
    await logAction(tx, staffId, 'unsuspend', {
      kind: 'user',
      id: person.id,
      label: fullName(person),
    });
  });
  return true;
};

/** Suspended accounts, newest suspension first. */
export const suspendedUsers = async (db: Db): Promise<SuspendedUser[]> => {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.status, 'suspended'), isNull(users.deletedAt)));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  // The latest `suspend` on each account says who, why and when; later ones win.
  const actions = await db
    .select()
    .from(moderationActions)
    .where(
      and(
        eq(moderationActions.targetType, 'user'),
        eq(moderationActions.action, 'suspend'),
        inArray(moderationActions.targetId, ids),
      ),
    )
    .orderBy(desc(moderationActions.createdAt), desc(moderationActions.id));
  const latest = new Map<string, (typeof actions)[number]>();
  for (const a of actions) if (!latest.has(a.targetId)) latest.set(a.targetId, a);
  const who = await summaries(db, [...ids, ...[...latest.values()].map((a) => a.actorId)]);
  return [...latest.values()].flatMap((a) => {
    const user = who.get(a.targetId);
    const by = a.actorId ? who.get(a.actorId) : undefined;
    return user && by
      ? [
          {
            user,
            reason: a.reason,
            suspendedBy: by,
            ticketId: a.ticketId,
            suspendedAt: a.createdAt.toISOString(),
          },
        ]
      : [];
  });
};

// Warnings and ticket decisions -------------------------------------------------------------------

const WHAT = {
  post: 'post',
  comment: 'comment',
  event: 'event',
  profile: 'profile',
  community: 'community',
} as const;

export const teamImpactCommunityId = async (db: Tx) => {
  const [home] = await db
    .select({ id: communities.id })
    .from(communities)
    .where(eq(communities.kind, 'team_impact'));
  return home?.id;
};

/**
 * Warns the author of a ticket's item. The notification shows as from Team Impact (no staff name)
 * and links to Team Impact's community, never back to the item, which may be gone. Warnings always
 * arrive, whatever the person's switches say.
 */
export const warn = async (
  tx: Db,
  staffId: string,
  author: Person,
  ticket: { id: string; kind: keyof typeof WHAT; preview: string },
  note: string | null,
) => {
  const home = await teamImpactCommunityId(tx);
  if (home) {
    // `notify` (src/notify.ts) is the one writer; warnings ignore the person's switches.
    await notify(tx, {
      userId: author.id,
      kind: 'warning',
      actorId: null,
      text: `Team Impact reviewed your ${WHAT[ticket.kind]} and is giving you a warning. Please keep to the community guidelines.`,
      target: { kind: 'community', id: home },
      communityId: home,
    });
  }
  await logAction(
    tx,
    staffId,
    'warn',
    { kind: 'user', id: author.id, label: fullName(author) },
    { ticketId: ticket.id, note },
  );
};

type TargetKind = 'post' | 'comment' | 'event' | 'profile' | 'community';

/** The account behind a ticket's item, or why there is none. */
export const authorOf = async (
  db: Db,
  target: { kind: TargetKind; id: string },
): Promise<{ authorId: string | null }> => {
  const first = async <T extends object>(q: Promise<T[]>) => (await q)[0];
  switch (target.kind) {
    case 'post':
      return {
        authorId:
          (await first(db.select({ a: posts.authorId }).from(posts).where(eq(posts.id, target.id))))
            ?.a ?? null,
      };
    case 'comment':
      return {
        authorId:
          (
            await first(
              db.select({ a: comments.authorId }).from(comments).where(eq(comments.id, target.id)),
            )
          )?.a ?? null,
      };
    case 'event':
      return {
        authorId:
          (
            await first(
              db.select({ a: events.hostId }).from(events).where(eq(events.id, target.id)),
            )
          )?.a ?? null,
      };
    case 'community':
      return {
        authorId:
          (
            await first(
              db
                .select({ a: communities.createdBy })
                .from(communities)
                .where(eq(communities.id, target.id)),
            )
          )?.a ?? null,
      };
    case 'profile':
      // A child's id is no account.
      return { authorId: target.id };
  }
};

/**
 * Applies a staff decision to the item: `remove` takes it down; `dismiss` keeps it, which approves
 * an item still held for its first review. An item approved here publishes now, so its readers are
 * told as if the screen had let it through (`notifyPublished`, the mock's `onApproved`).
 */
export const applyResolution = async (
  tx: Db,
  flags: FeatureFlags,
  target: { kind: TargetKind; id: string },
  resolution: 'remove' | 'dismiss',
) => {
  if (target.kind === 'profile') return;
  const item = { kind: target.kind, id: target.id };
  const table =
    item.kind === 'post'
      ? posts
      : item.kind === 'comment'
        ? comments
        : item.kind === 'event'
          ? events
          : communities;
  if (resolution === 'remove') {
    await tx.update(table).set({ status: 'removed' }).where(eq(table.id, item.id));
    return;
  }
  const approved = await tx
    .update(table)
    .set({ status: 'approved' })
    .where(and(eq(table.id, item.id), eq(table.status, 'pending')))
    .returning({ id: table.id });
  if (approved.length > 0) await notifyPublished(tx, flags, item);
};

// Communities -------------------------------------------------------------------------------------

const memberRoleOk = (viewer: Viewer) => viewer.role !== 'recruiter';

/**
 * Communities as `viewer` sees them, in creation order, with the staff-only opt-in count: the
 * real `MockWorld.community` / `staffCommunity`. Only those the viewer may see (`community.see`),
 * and `ids` narrows to some. Batched: a handful of queries however many communities there are.
 */
export const loadCommunities = async (
  db: Db,
  viewer: Viewer,
  actor: Actor,
  medicalEnabled: boolean,
  ids?: readonly string[],
): Promise<(StaffCommunity & { id: string; readable: boolean })[]> => {
  if (ids && ids.length === 0) return [];
  const rows = await db
    .select()
    .from(communities)
    .where(ids ? inArray(communities.id, [...ids]) : undefined)
    .orderBy(asc(communities.createdAt), asc(communities.id));
  if (rows.length === 0) return [];
  const communityIds = rows.map((c) => c.id);

  const [counts, mine, optIns, requests, makers, nonRecruiters] = await Promise.all([
    db
      .select({
        communityId: memberships.communityId,
        n: sql<number>`count(distinct ${memberships.userId})::int`,
      })
      .from(memberships)
      .where(inArray(memberships.communityId, communityIds))
      .groupBy(memberships.communityId),
    db
      .select({
        communityId: memberships.communityId,
        joinedAt: sql<Date>`min(${memberships.joinedAt})`.mapWith(memberships.joinedAt),
        optIn: sql<boolean>`bool_or(${memberships.recruiterSearchOptIn})`,
      })
      .from(memberships)
      .where(and(eq(memberships.userId, viewer.id), inArray(memberships.communityId, communityIds)))
      .groupBy(memberships.communityId),
    db
      .select({
        communityId: memberships.communityId,
        n: sql<number>`count(distinct ${memberships.userId})::int`,
      })
      .from(memberships)
      .where(
        and(
          inArray(memberships.communityId, communityIds),
          eq(memberships.recruiterSearchOptIn, true),
        ),
      )
      .groupBy(memberships.communityId),
    db
      .select({
        communityId: communityJoinRequests.communityId,
        requestedAt: communityJoinRequests.requestedAt,
      })
      .from(communityJoinRequests)
      .where(
        and(
          eq(communityJoinRequests.userId, viewer.id),
          eq(communityJoinRequests.status, 'pending'),
          inArray(communityJoinRequests.communityId, communityIds),
        ),
      ),
    summaries(
      db,
      rows.map((c) => c.createdBy),
    ),
    rows.some((c) => c.kind === 'team_impact')
      ? db
          .select({ n: sql<number>`count(*)::int` })
          .from(users)
          .where(and(ne(users.userType, 'recruiter'), isNull(users.deletedAt)))
      : Promise.resolve([{ n: 0 }]),
  ]);
  const count = new Map(counts.map((c) => [c.communityId, c.n]));
  const joined = new Map(mine.map((m) => [m.communityId, m]));
  const optInCount = new Map(optIns.map((c) => [c.communityId, c.n]));
  const requested = new Map(requests.map((r) => [r.communityId, r.requestedAt]));

  const out: (StaffCommunity & { id: string; readable: boolean })[] = [];
  for (const c of rows) {
    const moderation = MODERATION_OF[c.status];
    const m = joined.get(c.id);
    const isMember =
      c.kind === 'team'
        ? !!c.teamId && actor.teamIds.includes(c.teamId)
        : c.kind === 'team_impact'
          ? memberRoleOk(viewer)
          : !!m;
    const facts: ContractCommunityFacts = {
      kind: c.kind,
      moderation,
      medicalEnabled,
      isMember,
      ...(c.kind === 'interest' ? { official: c.official } : {}),
      ...(c.kind === 'interest' || c.kind === 'medical'
        ? { private: c.private, ...(c.createdBy ? { createdById: c.createdBy } : {}) }
        : {}),
    };
    if (!can(actor, 'community.see', facts)) continue;
    const base = {
      id: c.id,
      name: c.name,
      about: c.about,
      memberCount: c.kind === 'team_impact' ? (nonRecruiters[0]?.n ?? 0) : (count.get(c.id) ?? 0),
      moderation,
      createdAt: c.createdAt.toISOString(),
    };
    const joinedAt =
      c.kind === 'team_impact'
        ? memberRoleOk(viewer)
          ? { joinedAt: viewer.createdAt }
          : null
        : m
          ? { joinedAt: m.joinedAt.toISOString() }
          : null;
    const maker = c.createdBy ? makers.get(c.createdBy) : undefined;
    const asked = requested.get(c.id);
    const userMade = {
      createdBy: maker!,
      private: c.private,
      myJoinRequest: asked ? { requestedAt: asked.toISOString() } : null,
    };
    let community: Community;
    switch (c.kind) {
      case 'team':
        community = { ...base, kind: 'team', teamId: c.teamId!, myMembership: joinedAt };
        break;
      case 'team_impact':
        community = { ...base, kind: 'team_impact', myMembership: joinedAt };
        break;
      case 'medical':
        // Only the creator is told it's theirs: the creator is always a member (PRD §5).
        community = {
          ...base,
          kind: 'medical',
          ...userMade,
          createdBy: c.createdBy === viewer.id ? maker! : null,
          myMembership: joinedAt,
        };
        break;
      case 'interest':
        community = {
          ...base,
          kind: 'interest',
          ...userMade,
          official: c.official,
          myMembership: joinedAt && { ...joinedAt, recruiterSearchOptIn: m?.optIn ?? false },
        };
        break;
    }
    out.push({
      id: c.id,
      community,
      recruiterSearchOptInCount: c.kind === 'interest' ? (optInCount.get(c.id) ?? 0) : null,
      readable: can(actor, 'community.read', facts),
    });
  }
  return out;
};

/** One community as staff see it, or 404 "No such community". */
export const staffCommunityOr404 = async (
  db: Db,
  viewer: Viewer,
  actor: Actor,
  medicalEnabled: boolean,
  id: string,
) => {
  const [found] = await loadCommunities(db, viewer, actor, medicalEnabled, [id]);
  if (!found) throw httpError(404, 'No such community');
  return found;
};

// Teams -------------------------------------------------------------------------------------------

/** Teams in the contract's shape, with their member counts, in one pass. */
export const loadTeams = async (
  db: Db,
  apiUrl: string,
  teamIds?: readonly string[],
): Promise<Team[]> => {
  if (teamIds && teamIds.length === 0) return [];
  const rows = await db
    .select({ team: teams, college: colleges, communityId: communities.id })
    .from(teams)
    .innerJoin(colleges, eq(colleges.id, teams.collegeId))
    .leftJoin(communities, eq(communities.teamId, teams.id))
    .where(teamIds ? inArray(teams.id, [...teamIds]) : undefined)
    .orderBy(asc(teams.createdAt), asc(teams.id));
  const communityIds = rows.flatMap((r) => (r.communityId ? [r.communityId] : []));
  const counts = communityIds.length
    ? await db
        .select({
          communityId: memberships.communityId,
          n: sql<number>`count(distinct ${memberships.userId})::int`,
        })
        .from(memberships)
        .where(inArray(memberships.communityId, communityIds))
        .groupBy(memberships.communityId)
    : [];
  const count = new Map(counts.map((c) => [c.communityId, c.n]));
  return rows.map(({ team: t, college, communityId }) => ({
    id: t.id,
    name: t.displayName,
    college: { id: college.id, name: college.name },
    sport: t.sport,
    gender: t.gender,
    division: t.division,
    color: t.color,
    logoUrl: mediaUrl(apiUrl, t.logoMediaId),
    about: t.about,
    status: t.status,
    memberCount: communityId ? (count.get(communityId) ?? 0) : 0,
    createdAt: t.createdAt.toISOString(),
  }));
};

// Posts and events as a reader sees them ------------------------------------------------------------

interface Item {
  id: string;
  authorId: string;
  communityId: string;
  official?: boolean;
}

/**
 * The items `viewer` may read, by `content.read` (blocks, their own reports, a suspended author)
 * and the teen rule. One batch of lookups for the whole list. `communityKind` / `teamId` say where
 * each item lives.
 */
export const readableItems = async (
  db: Db,
  viewer: Viewer,
  actor: Actor,
  items: readonly Item[],
  place: ReadonlyMap<string, { kind: Community['kind']; teamId: string | null }>,
): Promise<Set<string>> => {
  if (items.length === 0) return new Set();
  const authorIds = uniq(items.map((i) => i.authorId));
  const [authors, blocked, reported] = await Promise.all([
    db
      .select({ id: users.id, role: users.userType, status: users.status })
      .from(users)
      .where(inArray(users.id, authorIds)),
    db
      .select({ a: blocks.blockerId, b: blocks.blockedId })
      .from(blocks)
      .where(
        sql`(${blocks.blockerId} = ${viewer.id} and ${inArray(blocks.blockedId, authorIds)}) or (${blocks.blockedId} = ${viewer.id} and ${inArray(blocks.blockerId, authorIds)})`,
      ),
    db
      .select({ id: reports.targetId })
      .from(reports)
      .where(
        and(
          eq(reports.reporterId, viewer.id),
          inArray(
            reports.targetId,
            items.map((i) => i.id),
          ),
        ),
      ),
  ]);
  const author = new Map(authors.map((a) => [a.id, a]));
  const blockedWith = new Set(blocked.map((b) => (b.a === viewer.id ? b.b : b.a)));
  const reportedIds = new Set(reported.map((r) => r.id));
  const authorTeams = new Map<string, string[]>();
  for (const a of authors) {
    if (a.role === 'teen') authorTeams.set(a.id, await teamIdsOf(db, a.id));
  }
  const visible = new Set<string>();
  for (const i of items) {
    const a = author.get(i.authorId);
    const where = place.get(i.communityId);
    if (!a || !where) continue;
    if (teenOutsideTeam({ role: a.role, teamIds: authorTeams.get(a.id) ?? [] }, where)) continue;
    const readable = can(actor, 'content.read', {
      authorId: i.authorId,
      official: i.official,
      staffInTeamImpact: a.role === 'staff' && where.kind === 'team_impact',
      blocked: i.authorId !== viewer.id && blockedWith.has(i.authorId),
      reportedByActor: reportedIds.has(i.id),
      authorSuspended: a.status === 'suspended',
    });
    if (readable) visible.add(i.id);
  }
  return visible;
};

type PostRow = typeof posts.$inferSelect;
type PostPayload = {
  kind?: 'post' | 'announcement' | 'opportunity';
  text?: string;
  imageUrl?: string | null;
  official?: boolean;
  opportunity?: Extract<Post, { kind: 'opportunity' }>['opportunity'];
};

export const payloadOf = (p: PostRow): PostPayload => (p.payload ?? {}) as PostPayload;

/** Posts in the contract's shape for `viewer`, with comment and rally counts for these only. */
export const toPosts = async (
  db: Db,
  viewer: Viewer,
  rows: readonly PostRow[],
  place: ReadonlyMap<string, { name: string; kind: Community['kind'] }>,
): Promise<Post[]> => {
  if (rows.length === 0) return [];
  const postIds = rows.map((p) => p.id);
  const [who, commentCounts, likes, mine] = await Promise.all([
    summaries(
      db,
      rows.map((p) => p.authorId),
    ),
    db
      .select({ postId: comments.postId, n: sql<number>`count(*)::int` })
      .from(comments)
      .where(and(inArray(comments.postId, postIds), eq(comments.status, 'approved')))
      .groupBy(comments.postId),
    db
      .select({ postId: reactions.postId, n: sql<number>`count(*)::int` })
      .from(reactions)
      .where(and(inArray(reactions.postId, postIds), eq(reactions.kind, 'like')))
      .groupBy(reactions.postId),
    db
      .select({ postId: reactions.postId })
      .from(reactions)
      .where(
        and(
          inArray(reactions.postId, postIds),
          eq(reactions.userId, viewer.id),
          eq(reactions.kind, 'like'),
        ),
      ),
  ]);
  const commentCount = new Map(commentCounts.map((c) => [c.postId, c.n]));
  const likeCount = new Map(likes.map((c) => [c.postId, c.n]));
  const liked = new Set(mine.map((m) => m.postId));
  return rows.flatMap((p) => {
    const author = who.get(p.authorId);
    const c = place.get(p.communityId);
    if (!author || !c) return [];
    const payload = payloadOf(p);
    const shared = {
      id: p.id,
      author,
      community: { id: p.communityId, name: c.name, kind: c.kind },
      text: payload.text ?? '',
      imageUrl: payload.imageUrl ?? null,
      official: payload.official ?? false,
      likeCount: likeCount.get(p.id) ?? 0,
      commentCount: commentCount.get(p.id) ?? 0,
      likedByMe: liked.has(p.id),
      moderation: MODERATION_OF[p.status],
      createdAt: p.createdAt.toISOString(),
    };
    const kind = payload.kind ?? (p.type === 'announcement' ? 'announcement' : 'post');
    return [
      kind === 'opportunity' && payload.opportunity
        ? { ...shared, kind, opportunity: payload.opportunity }
        : {
            ...shared,
            kind: kind === 'announcement' ? ('announcement' as const) : ('post' as const),
          },
    ];
  });
};

type EventRow = typeof events.$inferSelect;

/** Events in the contract's shape for `viewer`. Events with no host (a deleted account) are left out. */
export const toEvents = async (
  db: Db,
  viewer: Viewer,
  rows: readonly EventRow[],
  place: ReadonlyMap<string, { name: string; kind: Community['kind'] }>,
): Promise<CalendarEvent[]> => {
  if (rows.length === 0) return [];
  const ids = rows.map((e) => e.id);
  const [who, going, mine] = await Promise.all([
    summaries(
      db,
      rows.map((e) => e.hostId),
    ),
    db
      .select({ eventId: rsvps.eventId, n: sql<number>`count(*)::int` })
      .from(rsvps)
      .where(and(inArray(rsvps.eventId, ids), eq(rsvps.state, 'going')))
      .groupBy(rsvps.eventId),
    db
      .select({ eventId: rsvps.eventId, state: rsvps.state })
      .from(rsvps)
      .where(and(inArray(rsvps.eventId, ids), eq(rsvps.userId, viewer.id))),
  ]);
  const goingCount = new Map(going.map((g) => [g.eventId, g.n]));
  const myRsvp = new Map(mine.map((m) => [m.eventId, m.state]));
  return rows.flatMap((e) => {
    const host = e.hostId ? who.get(e.hostId) : undefined;
    const c = place.get(e.communityId);
    if (!host || !c) return [];
    return [
      {
        id: e.id,
        title: e.title,
        details: e.details,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt?.toISOString() ?? null,
        location: e.location ?? '',
        host,
        community: { id: e.communityId, name: c.name, kind: c.kind },
        goingCount: goingCount.get(e.id) ?? 0,
        myRsvp: myRsvp.get(e.id) ?? null,
        moderation: MODERATION_OF[e.status],
        createdAt: e.createdAt.toISOString(),
      },
    ];
  });
};
