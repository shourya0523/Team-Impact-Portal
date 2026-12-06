import { randomUUID } from 'node:crypto';
import { and, eq, isNull, notInArray, type SQL, sql } from 'drizzle-orm';
import {
  type PeopleFilters,
  PeoplePage,
  PeopleQuery,
  type PersonListing,
  searchFilters,
} from '@team-impact/contracts';
import { blocks, users } from '../db/schema';
import { track } from '../events-log';
import { summaryColumns, teamIdsFor, toSummary } from '../community/rows';
import {
  canUsePeopleDirectory,
  type DirectoryPersonFacts,
  directoryVisible,
  matchesPeopleFilters,
  PEOPLE_DIRECTORY_REFUSED,
  personIsAlumni,
  visibleTeamIds,
} from '../policy';
import type { ZodApp } from '../zod';
import { actorOf, httpError } from './context';
import type { RealRouteDeps } from './deps';
import { INVALID_CURSOR } from './paginate';
import { teamSummaries } from './profile-data';

/**
 * Real `GET /people` (open community §4), which replaces "Browse alumni". Twin of
 * `src/mock/routes/people.ts`: same contract, refusal and order (last name, then first name).
 *
 * The WHERE already leaves out everyone the directory never shows (teens, recruiters, suspended,
 * deleted, the viewer, anyone across a block) and applies the filters; `directoryVisible` and
 * `matchesPeopleFilters` (src/policy/people.ts) then check each row again. There is no staff
 * "hide from the directory" switch in the schema yet: suspension is the hide, as in the mock.
 *
 * Pages are keyset over (lower(last name), lower(first name), id); the cursor is opaque.
 */

/** `%text%` for ILIKE, with the user's `%`, `_` and `\` taken literally. */
const contains = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

type Key = [last: string, first: string, id: string];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const encodeKey = (key: Key) => Buffer.from(JSON.stringify(key), 'utf8').toString('base64url');

const decodeKey = (cursor: string): Key => {
  try {
    const key: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(key) &&
      key.length === 3 &&
      key.every((k) => typeof k === 'string') &&
      UUID.test(key[2] as string)
    ) {
      return key as Key;
    }
  } catch {
    // Not ours: answered below.
  }
  throw httpError(400, INVALID_CURSOR);
};

// Written out with their tables named: in a select list Drizzle leaves columns unqualified, which
// would make `id` ambiguous inside these subqueries.

/** The person's current published card, if any (the directory's `city`). */
const publishedCard = sql<string | null>`(
  select c.city from cards c
  where c.athlete_id = "users"."id" and c.status = 'published'
  order by c.season desc, c.version desc
  limit 1
)`;

/** The person's team sports, as one text for matching. */
const teamSports = sql<string | null>`(
  select string_agg(t.sport, ' ') from memberships m
  inner join communities co on co.id = m.community_id
  inner join teams t on t.id = co.team_id
  where m.user_id = "users"."id" and co.kind = 'team'
)`;

/** The filters in SQL, matching `matchesPeopleFilters`. */
const filterWhere = (f: Omit<PeopleFilters, 'cursor' | 'limit'>): SQL[] => {
  const where: SQL[] = [];
  if (f.q) {
    where.push(sql`(${users.firstName} || ' ' || ${users.lastName}) ilike ${contains(f.q)}`);
  }
  // Alumni from 1 July of the class year (`isAlumni`).
  if (f.alumni) {
    where.push(
      sql`${users.userType} = 'athlete' and ${users.gradYear} is not null
        and make_date(${users.gradYear}, 7, 1) <= current_date`,
    );
  }
  if (f.mentoring) where.push(eq(users.openToMentoring, true));
  if (f.hiring) where.push(eq(users.openToHiring, true));
  if (f.teamImpactAlum) where.push(eq(users.teamImpactAlum, true));
  if (f.sport) where.push(sql`${teamSports} ilike ${contains(f.sport)}`);
  if (f.city) where.push(sql`${publishedCard} ilike ${contains(f.city)}`);
  return where;
};

export const registerPeopleRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, guards } = deps;

  app.get(
    '/people',
    { schema: { querystring: PeopleQuery, response: { 200: PeoplePage } } },
    async (request) => {
      const u = await guards.viewer(request);
      if (!canUsePeopleDirectory(u)) throw httpError(403, PEOPLE_DIRECTORY_REFUSED);
      const { cursor, limit = 20, ...filters } = request.query;
      const actor = await actorOf(db, u);

      const lastKey = sql<string>`lower("users"."last_name")`;
      const firstKey = sql<string>`lower("users"."first_name")`;
      const base = and(
        isNull(users.deletedAt),
        eq(users.status, 'active'),
        notInArray(users.userType, ['teen', 'recruiter']),
        sql`${users.id} <> ${u.id}`,
        sql`not exists (
          select 1 from ${blocks}
          where (${blocks.blockerId} = ${u.id} and ${blocks.blockedId} = ${users.id})
             or (${blocks.blockerId} = ${users.id} and ${blocks.blockedId} = ${u.id})
        )`,
        ...filterWhere(filters),
      )!;
      const after = cursor ? decodeKey(cursor) : null;

      const [counted] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(users)
        .where(base);
      const rows = await db
        .select({
          user: summaryColumns,
          gradYear: users.gradYear,
          openToMentoring: users.openToMentoring,
          openToHiring: users.openToHiring,
          teamImpactAlum: users.teamImpactAlum,
          city: publishedCard,
          sports: teamSports,
          lastKey,
          firstKey,
        })
        .from(users)
        .where(
          and(
            base,
            after
              ? sql`(${lastKey}, ${firstKey}, ${users.id}) > (${after[0]}, ${after[1]}, ${after[2]}::uuid)`
              : undefined,
          ),
        )
        .orderBy(lastKey, firstKey, users.id)
        .limit(limit + 1);
      const pageRows = rows.slice(0, limit);
      const teamsOf = await teamIdsFor(
        db,
        pageRows.map((r) => r.user.id),
      );

      // The rules once more, on the rows themselves (src/policy/README.md).
      const listed = pageRows.flatMap((r) => {
        const teamIds = teamsOf.get(r.user.id) ?? [];
        const facts: DirectoryPersonFacts = {
          id: r.user.id,
          role: r.user.role,
          teamIds,
          classYear: r.user.role === 'athlete' ? r.gradYear : null,
          sports: r.sports ? [r.sports] : [],
          city: r.city,
          firstName: r.user.firstName,
          lastName: r.user.lastName,
          openToMentoring: r.openToMentoring,
          openToHiring: r.openToHiring,
          teamImpactAlum: r.teamImpactAlum,
          suspended: false,
          hiddenByStaff: false,
          blocked: false,
        };
        return directoryVisible(actor, facts) && matchesPeopleFilters(facts, filters)
          ? [{ r, facts }]
          : [];
      });
      const shownTeams = listed.map(({ r, facts }) =>
        visibleTeamIds(
          { id: r.user.id, role: r.user.role, teamIds: facts.teamIds },
          { id: u.id, role: u.role, teamIds: actor.teamIds },
        ),
      );
      const summaries = await teamSummaries(db, shownTeams.flat(), deps.links.apiUrl);
      const items: PersonListing[] = listed.map(({ r, facts }, i) => ({
        user: toSummary(r.user),
        teams: shownTeams[i]!.flatMap((id) => summaries.get(id) ?? []),
        classYear: facts.classYear,
        city: facts.city,
        alumni: personIsAlumni(facts),
        openToMentoring: facts.openToMentoring,
        openToHiring: facts.openToHiring,
        teamImpactAlum: facts.teamImpactAlum,
      }));

      await track(db, u.id, {
        name: 'search.run',
        properties: {
          searchId: randomUUID(),
          surface: 'people',
          filters: searchFilters(filters),
          resultCount: counted?.n ?? 0,
        },
      });
      const last = pageRows.at(-1);
      return {
        items,
        nextCursor:
          rows.length > limit && last
            ? encodeKey([last.lastKey, last.firstKey, last.user.id])
            : null,
      };
    },
  );
};
