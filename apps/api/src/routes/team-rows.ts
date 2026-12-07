// =============================================================================================
// Rows → contract shapes for the session, sign-up, join and team areas (and anyone else who needs
// a person or team summary). Everything here takes a list of ids and runs one query, so callers
// never look people or teams up one at a time.
// =============================================================================================
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Team, TeamMember, TeamSummary, UserSummary } from '@team-impact/contracts';
import type { Db } from '../db/client';
import { colleges, communities, memberships, teams, users } from '../db/schema';
import { teamCommunityName } from '../policy';
import { avatarUrlOf } from './avatar-url';
import { mediaUrl } from './media-url';

type MembershipSource = (typeof memberships.$inferInsert)['source'];

/** A `users` row as `UserSummary`. */
export const summaryOf = (u: {
  id: string;
  firstName: string;
  lastName: string;
  userType: UserSummary['role'];
  image: string | null;
}): UserSummary => ({
  id: u.id,
  firstName: u.firstName,
  lastName: u.lastName,
  role: u.userType,
  avatarUrl: avatarUrlOf(u.image),
});

const summaryColumns = {
  id: users.id,
  firstName: users.firstName,
  lastName: users.lastName,
  userType: users.userType,
  image: users.image,
};

/** Summaries of `ids`, in one query. Unknown ids are left out. */
export const userSummaries = async (
  db: Db,
  ids: readonly (string | null)[],
): Promise<Map<string, UserSummary>> => {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return new Map();
  const rows = await db.select(summaryColumns).from(users).where(inArray(users.id, wanted));
  return new Map(rows.map((r) => [r.id, summaryOf(r)]));
};

// Teams -------------------------------------------------------------------------------------------

const teamColumns = {
  id: teams.id,
  name: teams.displayName,
  collegeId: colleges.id,
  collegeName: colleges.name,
  sport: teams.sport,
  gender: teams.gender,
  division: teams.division,
  color: teams.color,
  logoMediaId: teams.logoMediaId,
  about: teams.about,
  status: teams.status,
  createdAt: teams.createdAt,
};

export type TeamRow = Awaited<ReturnType<typeof teamRows>>[number];

/** Teams by id, with their college. */
export const teamRows = (db: Db, ids: readonly string[]) =>
  ids.length
    ? db
        .select(teamColumns)
        .from(teams)
        .innerJoin(colleges, eq(colleges.id, teams.collegeId))
        .where(inArray(teams.id, [...new Set(ids)]))
    : Promise.resolve([]);

export const teamRow = async (db: Db, id: string): Promise<TeamRow | undefined> =>
  (await teamRows(db, [id]))[0];

/**
 * A team row as `TeamSummary`. The logo is a media row, read through `GET /media/:id` like every
 * file (`apiUrl` is `deps.links.apiUrl`, so the link keeps the `/api` prefix); null without one.
 */
export const teamSummaryOf = (t: TeamRow, apiUrl: string): TeamSummary => ({
  id: t.id,
  name: t.name,
  college: { id: t.collegeId, name: t.collegeName },
  sport: t.sport,
  gender: t.gender,
  division: t.division,
  color: t.color,
  logoUrl: mediaUrl(apiUrl, t.logoMediaId),
});

export const teamSummaries = async (db: Db, ids: readonly string[], apiUrl: string) =>
  new Map((await teamRows(db, ids)).map((t) => [t.id, teamSummaryOf(t, apiUrl)]));

/** The team's own community: where its members' memberships live. */
export const teamCommunityId = async (db: Db, teamId: string): Promise<string | undefined> => {
  const [row] = await db
    .select({ id: communities.id })
    .from(communities)
    .where(and(eq(communities.kind, 'team'), eq(communities.teamId, teamId)));
  return row?.id;
};

/**
 * The team's community, made now if the team has none yet. Every team should get one when staff
 * create it; teams made before that (the seed's invited and newer teams) get theirs from their
 * first member, so nobody is ever turned away for want of one. Undefined for an unknown team.
 */
export const ensureTeamCommunity = async (db: Db, teamId: string) => {
  const existing = await teamCommunityId(db, teamId);
  if (existing) return existing;
  const t = await teamRow(db, teamId);
  if (!t) return undefined;
  await db
    .insert(communities)
    .values({
      kind: 'team',
      teamId,
      name: teamCommunityName(t.collegeName, t.name),
      about: 'The team, its families and coaches.',
      // Named by staff, not by its members: nothing to screen.
      status: 'approved',
    })
    .onConflictDoNothing({ target: communities.teamId });
  return teamCommunityId(db, teamId);
};

/** A team with its member count (people on it, any season), or undefined. */
export const teamOf = async (db: Db, teamId: string, apiUrl: string): Promise<Team | undefined> => {
  const t = await teamRow(db, teamId);
  if (!t) return undefined;
  const [count] = await db
    .select({ n: sql<number>`count(distinct ${memberships.userId})::int` })
    .from(memberships)
    .innerJoin(communities, eq(communities.id, memberships.communityId))
    .where(and(eq(communities.kind, 'team'), eq(communities.teamId, teamId)));
  return {
    ...teamSummaryOf(t, apiUrl),
    about: t.about,
    status: t.status,
    memberCount: count?.n ?? 0,
    createdAt: t.createdAt.toISOString(),
  };
};

// Members -----------------------------------------------------------------------------------------

/** One row per person on the team (any season counts; the earliest membership wins). */
export const teamMemberships = async (db: Db, teamId: string) => {
  const rows = await db
    .select({
      userId: memberships.userId,
      source: memberships.source,
      joinedAt: memberships.joinedAt,
      addedBy: memberships.addedBy,
      joinCodeId: memberships.joinCodeId,
    })
    .from(memberships)
    .innerJoin(communities, eq(communities.id, memberships.communityId))
    .where(and(eq(communities.kind, 'team'), eq(communities.teamId, teamId)))
    .orderBy(asc(memberships.joinedAt));
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(r.userId) && seen.add(r.userId));
};

const JOINED_VIA: Partial<Record<MembershipSource, TeamMember['joinedVia']>> = {
  join_code: 'qr_code',
  coach_invite: 'coach_invite',
  coach_added: 'coach_invite',
};

/** How the contract names a membership's source; requests and imports read as a request. */
export const joinedVia = (source: MembershipSource): TeamMember['joinedVia'] =>
  JOINED_VIA[source] ?? 'join_request';

/** Whether `userId` is on the team now. */
export const onTeam = async (db: Db, teamId: string, userId: string) => {
  const [row] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .innerJoin(communities, eq(communities.id, memberships.communityId))
    .where(
      and(
        eq(memberships.userId, userId),
        eq(communities.kind, 'team'),
        eq(communities.teamId, teamId),
      ),
    )
    .limit(1);
  return !!row;
};

/**
 * Puts `userId` on the team once (every way onto a team comes here); false if they were already
 * on it. Coaches get the `coach` membership role, which the last-coach rule reads.
 */
export const addTeamMember = async (
  db: Db,
  m: {
    teamId: string;
    userId: string;
    role: UserSummary['role'];
    source: MembershipSource;
    joinedAt?: Date;
    addedBy?: string | null;
    joinCodeId?: string | null;
  },
) => {
  const communityId = await ensureTeamCommunity(db, m.teamId);
  if (!communityId || (await onTeam(db, m.teamId, m.userId))) return false;
  await db.insert(memberships).values({
    userId: m.userId,
    communityId,
    role: m.role === 'coach' ? 'coach' : 'member',
    source: m.source,
    joinedAt: m.joinedAt ?? new Date(),
    addedBy: m.addedBy ?? null,
    joinCodeId: m.joinCodeId ?? null,
  });
  return true;
};
