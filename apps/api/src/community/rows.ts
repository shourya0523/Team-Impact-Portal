// =============================================================================================
// Lookups and shaping shared by the real community, post and event routes (`routes/communities.ts`,
// `community-create.ts`, `community-members.ts`, `posts.ts`, `events.ts`). The twin of the parts of
// `MockWorld` those mock routes use. Every query is batched over the rows of one response (no
// query per row); the rules themselves are `can()` (contracts) and `src/policy`.
// =============================================================================================
import { and, eq, inArray, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import {
  type Actor,
  type CalendarEvent,
  can,
  type Community,
  type CommunityFacts,
  type FeatureFlags,
  type ModerationStatus,
  type Post,
  type UserSummary,
} from '@team-impact/contracts';
import type { Db } from '../db/client';
import {
  blocks,
  comments,
  communities,
  communityJoinRequests,
  events,
  memberships,
  posts,
  reactions,
  reports,
  rsvps,
  users,
} from '../db/schema';
import { inTeamImpact, isUserMade, namesCreator, seesModerated, teenOutsideTeam } from '../policy';
import { actorOf, type Viewer } from '../routes/context';
import { httpError } from '../zod';

/** Who is asking, and what the rules need about them. Built once per request. */
export interface Ctx {
  db: Db;
  viewer: Viewer;
  actor: Actor;
  flags: FeatureFlags;
}

export const ctxFor = async (db: Db, viewer: Viewer, flags: FeatureFlags): Promise<Ctx> => ({
  db,
  viewer,
  actor: await actorOf(db, viewer),
  flags,
});

// Moderation ---------------------------------------------------------------------------------------

type DbStatus = (typeof posts.status.enumValues)[number];

/** The contract's status for a stored one. The mock never uses `rejected`; it reads as removed. */
export const moderationOf = (status: DbStatus): ModerationStatus =>
  status === 'approved' ? 'approved' : status === 'pending' ? 'in_review' : 'removed';

/** The stored status for the contract's. */
export const dbStatusOf = (m: ModerationStatus): DbStatus =>
  m === 'in_review' ? 'pending' : m === 'approved' ? 'approved' : 'removed';

// People -------------------------------------------------------------------------------------------

const HTTP_URL = /^https?:\/\//i;

export const summaryColumns = {
  id: users.id,
  firstName: users.firstName,
  lastName: users.lastName,
  role: users.userType,
  image: users.image,
};

type SummaryRow = { id: string; firstName: string; lastName: string; role: UserSummary['role'] };

export const toSummary = (u: SummaryRow & { image?: string | null }): UserSummary => ({
  id: u.id,
  firstName: u.firstName,
  lastName: u.lastName,
  role: u.role,
  avatarUrl: u.image && HTTP_URL.test(u.image) ? u.image : null,
});

/** Summaries of live (not deleted) accounts, by id. */
export const summariesOf = async (db: Db, ids: readonly (string | null)[]) => {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map<string, UserSummary>();
  const rows = await db
    .select(summaryColumns)
    .from(users)
    .where(and(inArray(users.id, wanted), isNull(users.deletedAt)));
  return new Map(rows.map((r) => [r.id, toSummary(r)]));
};

/** Team ids per user: memberships of team communities, any season (`teamIdsOf`, batched). */
export const teamIdsFor = async (db: Db, userIds: readonly string[]) => {
  const out = new Map<string, string[]>();
  if (!userIds.length) return out;
  const rows = await db
    .selectDistinct({ userId: memberships.userId, teamId: communities.teamId })
    .from(memberships)
    .innerJoin(communities, eq(communities.id, memberships.communityId))
    .where(and(inArray(memberships.userId, [...userIds]), eq(communities.kind, 'team')));
  for (const r of rows) if (r.teamId) out.set(r.userId, [...(out.get(r.userId) ?? []), r.teamId]);
  return out;
};

/** What the read rules need about each author: role, suspension, teams (teens), blocks with the viewer. */
export interface AuthorFacts {
  summary: UserSummary;
  role: UserSummary['role'];
  suspended: boolean;
  teamIds: string[];
  blocked: boolean;
}

export const authorFactsOf = async (ctx: Ctx, authorIds: readonly (string | null)[]) => {
  const ids = [...new Set(authorIds.filter((x): x is string => !!x))];
  const out = new Map<string, AuthorFacts>();
  if (!ids.length) return out;
  const me = ctx.viewer.id;
  const [rows, blockRows] = await Promise.all([
    ctx.db
      .select({ ...summaryColumns, status: users.status })
      .from(users)
      .where(and(inArray(users.id, ids), isNull(users.deletedAt))),
    ctx.db
      .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, me), inArray(blocks.blockedId, ids)),
          and(eq(blocks.blockedId, me), inArray(blocks.blockerId, ids)),
        ),
      ),
  ]);
  const blocked = new Set(blockRows.map((b) => (b.blockerId === me ? b.blockedId : b.blockerId)));
  const teens = rows.filter((r) => r.role === 'teen').map((r) => r.id);
  const teams = await teamIdsFor(ctx.db, teens);
  for (const r of rows) {
    out.set(r.id, {
      summary: toSummary(r),
      role: r.role,
      suspended: r.status !== 'active',
      teamIds: teams.get(r.id) ?? [],
      blocked: r.id !== me && blocked.has(r.id),
    });
  }
  return out;
};

/** Ids among `itemIds` the viewer reported: hidden for the reporter straight away. */
export const reportedBy = async (db: Db, viewerId: string, itemIds: readonly string[]) => {
  if (!itemIds.length) return new Set<string>();
  const rows = await db
    .select({ id: reports.targetId })
    .from(reports)
    .where(and(eq(reports.reporterId, viewerId), inArray(reports.targetId, [...itemIds])));
  return new Set(rows.map((r) => r.id));
};

/**
 * Whether the viewer reads one post, comment or event in `c` (a community they read): its
 * moderation, a teen's name outside their team, blocks, their own reports and suspended authors.
 * The mock's `canSeePost` / `commentsFor` / `hiddenFor`.
 */
export const readsItem = (
  ctx: Ctx,
  item: { id: string; authorId: string | null; moderation: ModerationStatus; official?: boolean },
  c: Pick<CommunityRow, 'kind' | 'teamId'>,
  authors: Map<string, AuthorFacts>,
  reported: Set<string>,
  { teenRule = true }: { teenRule?: boolean } = {},
) => {
  const author = item.authorId ? authors.get(item.authorId) : undefined;
  if (!author || !seesModerated(item, ctx.viewer.id)) return false;
  if (teenRule && teenOutsideTeam(author, { kind: c.kind, teamId: c.teamId })) return false;
  return can(ctx.actor, 'content.read', {
    authorId: item.authorId!,
    official: item.official,
    staffInTeamImpact: author.role === 'staff' && c.kind === 'team_impact',
    blocked: author.blocked,
    reportedByActor: reported.has(item.id),
    authorSuspended: author.suspended,
  });
};

// Communities ----------------------------------------------------------------------------------------

export type CommunityRow = typeof communities.$inferSelect;

/** A community row with the viewer's membership. */
export interface Seen {
  row: CommunityRow;
  /** Null if the viewer isn't in it. Team Impact's: everyone but recruiters, since they joined. */
  mine: { joinedAt: Date; recruiterSearchOptIn: boolean } | null;
}

export const factsOf = (ctx: Ctx, s: Seen): CommunityFacts => ({
  kind: s.row.kind,
  moderation: moderationOf(s.row.status),
  medicalEnabled: ctx.flags.medicalCommunities,
  isMember: !!s.mine,
  ...(s.row.kind === 'interest' ? { official: s.row.official } : {}),
  ...(isUserMade(s.row.kind)
    ? { private: s.row.private, createdById: s.row.createdBy ?? undefined }
    : {}),
});

export const seesCommunity = (ctx: Ctx, s: Seen) =>
  can(ctx.actor, 'community.see', factsOf(ctx, s));
export const readsCommunity = (ctx: Ctx, s: Seen) =>
  can(ctx.actor, 'community.read', factsOf(ctx, s));

/** Community rows matching `where`, each with the viewer's membership. */
export const loadCommunities = async (ctx: Ctx, where?: SQL) => {
  const rows = await ctx.db.select().from(communities).where(where);
  if (!rows.length) return [];
  const mine = await ctx.db
    .select({
      communityId: memberships.communityId,
      joinedAt: sql<Date>`min(${memberships.joinedAt})`.mapWith(memberships.joinedAt),
      optIn: sql<boolean>`bool_or(${memberships.recruiterSearchOptIn})`,
    })
    .from(memberships)
    .where(
      and(
        eq(memberships.userId, ctx.viewer.id),
        inArray(
          memberships.communityId,
          rows.map((r) => r.id),
        ),
      ),
    )
    .groupBy(memberships.communityId);
  const byId = new Map(mine.map((m) => [m.communityId, m]));
  return rows.map((row): Seen => {
    if (row.kind === 'team_impact') {
      return {
        row,
        mine: inTeamImpact(ctx.viewer.role)
          ? { joinedAt: new Date(ctx.viewer.createdAt), recruiterSearchOptIn: false }
          : null,
      };
    }
    const m = byId.get(row.id);
    return {
      row,
      mine: m ? { joinedAt: new Date(m.joinedAt), recruiterSearchOptIn: !!m.optIn } : null,
    };
  });
};

/** The community if the viewer may know it exists; otherwise 404, never "it exists". */
export const seenCommunity = async (ctx: Ctx, id: string) => {
  const [s] = await loadCommunities(ctx, eq(communities.id, id));
  if (!s || !seesCommunity(ctx, s)) throw httpError(404, 'No such community');
  return s;
};

/**
 * Communities whose posts and events reach the viewer's home feed and events list: every one they
 * read, medical and private ones included (PRD v2.3). Only candidates are loaded: theirs, Team
 * Impact's, and official interest ones (what recruiters read); `can()` decides on each.
 */
export const homeCommunities = async (ctx: Ctx) => {
  const mine = ctx.db
    .select({ id: memberships.communityId })
    .from(memberships)
    .where(eq(memberships.userId, ctx.viewer.id));
  const candidates = await loadCommunities(
    ctx,
    or(
      inArray(communities.id, mine),
      eq(communities.kind, 'team_impact'),
      and(eq(communities.kind, 'interest'), eq(communities.official, true)),
    ),
  );
  return new Map(candidates.filter((s) => readsCommunity(ctx, s)).map((s) => [s.row.id, s]));
};

/** Every community in the shape the API returns, counted and named in a few batched queries. */
export const shapeCommunities = async (ctx: Ctx, list: readonly Seen[]): Promise<Community[]> => {
  if (!list.length) return [];
  const ids = list.map((s) => s.row.id);
  const userMade = list.filter((s) => isUserMade(s.row.kind));
  const needsTeamImpact = list.some((s) => s.row.kind === 'team_impact');
  const [counts, teamImpactCount, creators, requests] = await Promise.all([
    ctx.db
      .select({
        communityId: memberships.communityId,
        n: sql<number>`count(distinct ${memberships.userId})`.mapWith(Number),
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(inArray(memberships.communityId, ids), isNull(users.deletedAt)))
      .groupBy(memberships.communityId),
    needsTeamImpact
      ? ctx.db
          .select({ n: sql<number>`count(*)`.mapWith(Number) })
          .from(users)
          .where(and(ne(users.userType, 'recruiter'), isNull(users.deletedAt)))
      : Promise.resolve([{ n: 0 }]),
    summariesOf(
      ctx.db,
      userMade.map((s) => s.row.createdBy),
    ),
    userMade.length
      ? ctx.db
          .select({
            communityId: communityJoinRequests.communityId,
            requestedAt: communityJoinRequests.requestedAt,
          })
          .from(communityJoinRequests)
          .where(
            and(
              eq(communityJoinRequests.userId, ctx.viewer.id),
              eq(communityJoinRequests.status, 'pending'),
              inArray(
                communityJoinRequests.communityId,
                userMade.map((s) => s.row.id),
              ),
            ),
          )
      : Promise.resolve([]),
  ]);
  const countOf = new Map(counts.map((c) => [c.communityId, c.n]));
  const requestOf = new Map(requests.map((r) => [r.communityId, r.requestedAt]));

  return list.flatMap((s): Community[] => {
    const { row } = s;
    const base = {
      id: row.id,
      name: row.name,
      about: row.about,
      memberCount: row.kind === 'team_impact' ? teamImpactCount[0]!.n : (countOf.get(row.id) ?? 0),
      moderation: moderationOf(row.status),
      createdAt: row.createdAt.toISOString(),
    };
    const joined = s.mine && { joinedAt: s.mine.joinedAt.toISOString() };
    switch (row.kind) {
      case 'team':
        return [{ ...base, kind: 'team', teamId: row.teamId!, myMembership: joined }];
      case 'team_impact':
        return [{ ...base, kind: 'team_impact', myMembership: joined }];
      case 'medical':
      case 'interest': {
        const creator = row.createdBy ? creators.get(row.createdBy) : undefined;
        const requestedAt = requestOf.get(row.id);
        const made = {
          private: row.private,
          myJoinRequest: requestedAt ? { requestedAt: requestedAt.toISOString() } : null,
        };
        if (row.kind === 'medical') {
          const named =
            creator && namesCreator({ kind: row.kind, createdById: row.createdBy }, ctx.viewer.id);
          return [
            {
              ...base,
              kind: 'medical',
              ...made,
              createdBy: named ? creator : null,
              myMembership: joined,
            },
          ];
        }
        // An interest community always names its creator; one whose creator's account is gone
        // (and not yet handed on, account-deletion.ts) can't be shown in that shape.
        if (!creator) return [];
        return [
          {
            ...base,
            kind: 'interest',
            ...made,
            createdBy: creator,
            official: row.official,
            myMembership: s.mine && {
              joinedAt: s.mine.joinedAt.toISOString(),
              recruiterSearchOptIn: s.mine.recruiterSearchOptIn,
            },
          },
        ];
      }
    }
  });
};

export const shapeCommunity = async (ctx: Ctx, s: Seen): Promise<Community> => {
  const [shaped] = await shapeCommunities(ctx, [s]);
  if (!shaped) throw httpError(404, 'No such community');
  return shaped;
};

// Posts ----------------------------------------------------------------------------------------------

export type PostRow = typeof posts.$inferSelect;

interface PostPayload {
  kind?: Post['kind'];
  text?: string;
  imageUrl?: string | null;
  official?: boolean;
  opportunity?: Extract<Post, { kind: 'opportunity' }>['opportunity'];
}

export const payloadOf = (p: Pick<PostRow, 'payload' | 'type'>) => {
  const payload = (p.payload ?? {}) as PostPayload;
  const kind: Post['kind'] = payload.kind ?? (p.type === 'announcement' ? 'announcement' : 'post');
  return { ...payload, kind, text: payload.text ?? '', official: payload.official ?? false };
};

/**
 * Approved comments per post that the counts show: not a teen's outside their team. The heuristic
 * scores on these, and each post reports its own. Two queries for any number of posts.
 */
export const commentCounts = async (
  db: Db,
  postsIn: readonly { id: string; communityId: string }[],
  communityOf: (communityId: string) => Pick<CommunityRow, 'kind' | 'teamId'> | undefined,
) => {
  const counts = new Map<string, number>();
  if (!postsIn.length) return counts;
  const ids = postsIn.map((p) => p.id);
  const live = and(
    inArray(comments.postId, ids),
    eq(comments.status, 'approved'),
    isNull(users.deletedAt),
  );
  const [grown, teen] = await Promise.all([
    db
      .select({ postId: comments.postId, n: sql<number>`count(*)`.mapWith(Number) })
      .from(comments)
      .innerJoin(users, eq(users.id, comments.authorId))
      .where(and(live, ne(users.userType, 'teen')))
      .groupBy(comments.postId),
    db
      .select({ postId: comments.postId, authorId: comments.authorId })
      .from(comments)
      .innerJoin(users, eq(users.id, comments.authorId))
      .where(and(live, eq(users.userType, 'teen'))),
  ]);
  for (const r of grown) counts.set(r.postId, r.n);
  if (teen.length) {
    const teams = await teamIdsFor(db, [...new Set(teen.map((t) => t.authorId))]);
    const communityIdOf = new Map(postsIn.map((p) => [p.id, p.communityId]));
    for (const t of teen) {
      const c = communityOf(communityIdOf.get(t.postId)!);
      if (!c) continue;
      const author = { role: 'teen' as const, teamIds: teams.get(t.authorId) ?? [] };
      if (teenOutsideTeam(author, { kind: c.kind, teamId: c.teamId })) continue;
      counts.set(t.postId, (counts.get(t.postId) ?? 0) + 1);
    }
  }
  return counts;
};

/** Stored posts in the shape the API returns, counting comments and rallies for these only. */
export const shapePosts = async (
  ctx: Ctx,
  rows: readonly PostRow[],
  communityOf: (communityId: string) => CommunityRow,
  authors: Map<string, AuthorFacts>,
): Promise<Post[]> => {
  if (!rows.length) return [];
  const ids = rows.map((p) => p.id);
  const [counts, rallied] = await Promise.all([
    commentCounts(ctx.db, rows, communityOf),
    ctx.db
      .select({ postId: reactions.postId })
      .from(reactions)
      .where(
        and(
          eq(reactions.userId, ctx.viewer.id),
          eq(reactions.kind, 'like'),
          inArray(reactions.postId, ids),
        ),
      ),
  ]);
  const mine = new Set(rallied.map((r) => r.postId));
  return rows.map((p): Post => {
    const c = communityOf(p.communityId);
    const payload = payloadOf(p);
    const shared = {
      id: p.id,
      author: authors.get(p.authorId)!.summary,
      community: { id: c.id, name: c.name, kind: c.kind },
      text: payload.text,
      imageUrl: payload.imageUrl ?? null,
      official: payload.official,
      likeCount: p.likeCount,
      commentCount: counts.get(p.id) ?? 0,
      likedByMe: mine.has(p.id),
      moderation: moderationOf(p.status),
      createdAt: p.createdAt.toISOString(),
    };
    return payload.kind === 'opportunity' && payload.opportunity
      ? { ...shared, kind: 'opportunity', opportunity: payload.opportunity }
      : { ...shared, kind: payload.kind === 'announcement' ? 'announcement' : 'post' };
  });
};

/** One post as the viewer reads it, or 404. The mock's `readablePost`. */
export const readablePost = async (ctx: Ctx, postId: string) => {
  const [p] = await ctx.db.select().from(posts).where(eq(posts.id, postId));
  const [s] = p ? await loadCommunities(ctx, eq(communities.id, p.communityId)) : [];
  if (!p || !s || !readsCommunity(ctx, s)) throw httpError(404, 'No such post');
  const [authors, reported] = await Promise.all([
    authorFactsOf(ctx, [p.authorId]),
    reportedBy(ctx.db, ctx.viewer.id, [p.id]),
  ]);
  const item = { ...p, moderation: moderationOf(p.status), official: payloadOf(p).official };
  if (!readsItem(ctx, item, s.row, authors, reported)) throw httpError(404, 'No such post');
  return { p, s, authors };
};

export const viewOfPost = async (ctx: Ctx, found: Awaited<ReturnType<typeof readablePost>>) => {
  const [view] = await shapePosts(ctx, [found.p], () => found.s.row, found.authors);
  return view!;
};

// Events ---------------------------------------------------------------------------------------------

export type EventRow = typeof events.$inferSelect;

/**
 * Approved events in `readable` (communities the viewer reads), plus their own while they wait for
 * review, hidden and blocked ones left out, soonest first. The mock's `eventsFor`.
 */
export const eventsIn = async (
  ctx: Ctx,
  readable: Map<string, Seen>,
  only?: { eventId: string },
): Promise<{ e: EventRow; s: Seen; host: AuthorFacts }[]> => {
  if (!readable.size) return [];
  const rows = await ctx.db
    .select()
    .from(events)
    .where(
      and(
        inArray(events.communityId, [...readable.keys()]),
        only ? eq(events.id, only.eventId) : undefined,
        or(
          eq(events.status, 'approved'),
          and(eq(events.status, 'pending'), eq(events.hostId, ctx.viewer.id)),
        ),
      ),
    )
    .orderBy(events.startsAt, events.id);
  const [hosts, reported] = await Promise.all([
    authorFactsOf(
      ctx,
      rows.map((e) => e.hostId),
    ),
    reportedBy(
      ctx.db,
      ctx.viewer.id,
      rows.map((e) => e.id),
    ),
  ]);
  return rows.flatMap((e) => {
    const s = readable.get(e.communityId)!;
    const item = { id: e.id, authorId: e.hostId, moderation: moderationOf(e.status) };
    // Teens can't host, so the teen rule (posts and comments) doesn't apply, as in the mock.
    if (!readsItem(ctx, item, s.row, hosts, reported, { teenRule: false })) return [];
    return [{ e, s, host: hosts.get(e.hostId!)! }];
  });
};

export const shapeEvents = async (
  ctx: Ctx,
  list: readonly { e: EventRow; s: Seen; host: AuthorFacts }[],
): Promise<CalendarEvent[]> => {
  if (!list.length) return [];
  const mine = await ctx.db
    .select({ eventId: rsvps.eventId, state: rsvps.state })
    .from(rsvps)
    .where(
      and(
        eq(rsvps.userId, ctx.viewer.id),
        inArray(
          rsvps.eventId,
          list.map(({ e }) => e.id),
        ),
      ),
    );
  const rsvpOf = new Map(mine.map((r) => [r.eventId, r.state]));
  return list.map(({ e, s, host }) => ({
    id: e.id,
    title: e.title,
    details: e.details,
    startsAt: e.startsAt.toISOString(),
    endsAt: e.endsAt?.toISOString() ?? null,
    location: e.location ?? '',
    host: host.summary,
    community: { id: s.row.id, name: s.row.name, kind: s.row.kind },
    goingCount: e.goingCount,
    myRsvp: rsvpOf.get(e.id) ?? null,
    moderation: moderationOf(e.status),
    createdAt: e.createdAt.toISOString(),
  }));
};

/** One event the viewer can read, or 404. The mock's `readableEvent`. */
export const readableEvent = async (ctx: Ctx, eventId: string) => {
  const [row] = await ctx.db
    .select({ communityId: events.communityId })
    .from(events)
    .where(eq(events.id, eventId));
  const [s] = row ? await loadCommunities(ctx, eq(communities.id, row.communityId)) : [];
  if (!s || !readsCommunity(ctx, s)) throw httpError(404, 'No such event');
  const [found] = await eventsIn(ctx, new Map([[s.row.id, s]]), { eventId });
  if (!found) throw httpError(404, 'No such event');
  return found;
};
