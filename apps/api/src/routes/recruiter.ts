import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, ilike, inArray, isNull, ne, not, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { alias } from 'drizzle-orm/pg-core';
import {
  type Actor,
  AthleteSearchQuery,
  can,
  CardFace,
  type CardFacts,
  CardWithContact,
  IdParams,
  page,
  RecruiterList,
  RecruiterListDetail,
  type RecruiterNote,
  RecruiterSearchFilters,
  searchFilters,
  type TrackedEvent,
  type UserSummary,
} from '@team-impact/contracts';
import { colors } from '@team-impact/ui-tokens';
import type { Db } from '../db/client';
import {
  blocks,
  cards,
  communities,
  memberships,
  orgs,
  recruiterNotes,
  shortlistEntries,
  shortlists,
  users,
} from '../db/schema';
import { track } from '../events-log';
import { identityFilterRefusal, listAccess, visibleContact } from '../policy';
import type { ZodApp } from '../zod';
import { actorOf, httpError, paginate, teamIdsOf, type Viewer } from './context';
import type { RealRouteDeps } from './deps';
import {
  type CardOwner,
  cardFactsOf,
  type CardRow,
  contactSharingOf,
  faceOf,
  payloadOf,
  teamSummaries,
} from './profile-data';

/**
 * Real routes for the recruiter area (migration phase 7, docs/real-api-migration.md): athlete
 * search, identity search (flagged, logged) and `GET /cards/:id`. Twin of
 * `src/mock/routes/recruiter.ts` (whose `GET /lists` and `GET /lists/:id` live in `./lists.ts`
 * here, with the rest of the lists): same paths, contracts, status codes and messages.
 *
 * The hard rule (CLAUDE.md): a recruiter only ever reaches adult athletes with a published card
 * and open-to-recruiting on, who aren't suspended, deleted or across a block. `onEmployerPortal`
 * puts that in every recruiter query's WHERE, so a child, teen or hidden athlete's row never comes
 * back at all, even for a guessed id; `can('card.read')` then checks each row again.
 */

// Cards --------------------------------------------------------------------------------------------
// The card model and its shapes are the profiles area's (`routes/profile-data.ts`: `faceOf`,
// `cardFactsOf`, `contactSharingOf`, `teamSummaries`): the live card is the newest non-draft row,
// and only `published` rows reach recruiters. What is recruiter-only here is the WHERE:
// `onEmployerPortal`, which keeps every other row out of the query in the first place.

const newer = alias(cards, 'newer_card');

/**
 * `cards` is the athlete's current card: no newer non-draft row (season, version) of theirs.
 * Drafts are work in progress and never count; an unpublished current card hides older ones.
 */
const isCurrentCard: SQL = sql`not exists (
  select 1 from ${cards} as ${newer}
  where ${newer.athleteId} = ${cards.athleteId}
    and ${newer.status} <> 'draft'
    and (${newer.season}, ${newer.version}, ${newer.createdAt}, ${newer.id})
      > (${cards.season}, ${cards.version}, ${cards.createdAt}, ${cards.id})
)`;

/** The viewer and the card's owner (`users`) blocked each other, either way. */
const blockedWith = (viewerId: string): SQL => sql`exists (
  select 1 from ${blocks}
  where (${blocks.blockerId} = ${viewerId} and ${blocks.blockedId} = ${users.id})
     or (${blocks.blockerId} = ${users.id} and ${blocks.blockedId} = ${viewerId})
)`;

/** Roles whose cards can reach the employer portal (contracts `recruiterVisible`): current and
 * alumni athletes alike, since alumni is a status, not a role. */
const RECRUITABLE_ROLES = ['athlete'] as const;

/**
 * On the employer portal for recruiter `viewerId`, in SQL, over `cards` joined to `users` on the
 * card's athlete. Never a child (they have no `users` row), never a teen (role and birth date),
 * never anyone not open to recruiting, suspended, deleted or across a block.
 */
export const onEmployerPortal = (viewerId: string): SQL =>
  and(
    eq(cards.status, 'published'),
    isCurrentCard,
    inArray(users.userType, [...RECRUITABLE_ROLES]),
    eq(users.openToRecruiting, true),
    eq(users.status, 'active'),
    isNull(users.deletedAt),
    // Belt and braces: an adult by birth date too, whatever the role says.
    sql`${users.dob} <= current_date - interval '18 years'`,
    not(blockedWith(viewerId)),
  )!;

/** A card row and what its owner's account adds to it: name, policy facts and contact values. */
const cardColumns = {
  card: cards,
  owner: {
    firstName: users.firstName,
    lastName: users.lastName,
    role: users.userType,
    userType: users.userType,
    teamImpactAlum: users.teamImpactAlum,
    orgId: users.orgId,
    status: users.status,
    openToRecruiting: users.openToRecruiting,
    // The email an athlete shares on their card, not their login (0008).
    email: users.contactEmail,
    phone: users.phone,
    linkedinUrl: users.linkedinUrl,
  },
};

type Row = {
  card: CardRow;
  owner: CardOwner & {
    role: Viewer['role'];
    orgId: string | null;
    status: string;
    openToRecruiting: boolean;
    email: string | null;
    phone: string | null;
    linkedinUrl: string | null;
  };
};

/**
 * The facts `can()` decides on. `blocked` comes from the query; `teamIds` are the owner's teams
 * (a teen's card is only for their team). Rows on the employer portal are adult athletes, so
 * recruiter callers pass none.
 */
const factsOf = (r: Row, blocked: boolean, teamIds: readonly string[] = []): CardFacts =>
  cardFactsOf(
    r.card,
    {
      role: r.owner.role,
      openToRecruiting: r.owner.openToRecruiting,
      suspended: r.owner.status !== 'active',
      teamIds,
    },
    blocked,
  );

/** Live card faces for rows (the account's current name), with their teams in one query. */
const facesOf = async (db: Db, rows: Row[], apiUrl: string): Promise<CardFace[]> => {
  const teamsById = await teamSummaries(
    db,
    rows.flatMap((r) => payloadOf(r.card).teamId ?? []),
    apiUrl,
  );
  // A recruiter's card shows their company.
  const orgIds = [
    ...new Set(rows.flatMap((r) => (r.owner.role === 'recruiter' && r.owner.orgId) || [])),
  ];
  const companies = new Map(
    orgIds.length === 0
      ? []
      : (
          await db
            .select({ id: orgs.id, name: orgs.name })
            .from(orgs)
            .where(inArray(orgs.id, orgIds))
        ).map((o) => [o.id, o]),
  );
  return rows.map((r) => {
    const teamId = payloadOf(r.card).teamId;
    const company = r.owner.orgId ? (companies.get(r.owner.orgId) ?? null) : null;
    return faceOf(r.card, r.owner, teamId ? (teamsById.get(teamId) ?? null) : null, true, company);
  });
};

/** A recruiter as the `Actor` `can()` takes. Recruiters are on no team. */
const recruiterActor = (v: Viewer): Actor => ({
  id: v.id,
  role: v.role,
  teamIds: [],
  companyId: v.companyId,
});

/**
 * The cards recruiter `v` may open, with the contacts shared with recruiters, for the athletes in
 * `athleteIds` (lists). Anyone off the employer portal for `v` is simply missing from the map.
 * Three queries whatever the number of athletes.
 */
export const recruiterCards = async (
  db: Db,
  v: Viewer,
  athleteIds: string[],
  apiUrl: string,
): Promise<Map<string, CardWithContact>> => {
  const ids = [...new Set(athleteIds)];
  if (ids.length === 0 || v.role !== 'recruiter') return new Map();
  const rows = await db
    .select(cardColumns)
    .from(cards)
    .innerJoin(users, eq(users.id, cards.athleteId))
    .where(and(inArray(users.id, ids), onEmployerPortal(v.id)));
  const actor = recruiterActor(v);
  const visible = rows.filter((r) => can(actor, 'card.read', factsOf(r, false)));
  const [faces, choices] = await Promise.all([
    facesOf(db, visible, apiUrl),
    contactSharingOf(
      db,
      visible.map((r) => r.card.athleteId!),
    ),
  ]);
  return new Map(
    visible.map((r, i) => [
      r.card.athleteId!,
      {
        ...faces[i]!,
        contact: visibleContact(actor, factsOf(r, false), r.owner, choices.get(r.card.athleteId!)!),
      },
    ]),
  );
};

/** The athletes in `athleteIds` on the employer portal for recruiter `viewerId` (list counts). */
export const recruiterVisibleIds = async (
  db: Db,
  viewerId: string,
  athleteIds: string[],
): Promise<Set<string>> => {
  const ids = [...new Set(athleteIds)];
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: users.id })
    .from(cards)
    .innerJoin(users, eq(users.id, cards.athleteId))
    .where(and(inArray(users.id, ids), onEmployerPortal(viewerId)));
  return new Set(rows.map((r) => r.id));
};

// Search -------------------------------------------------------------------------------------------

/** `%text%` for ILIKE, with the user's `%`, `_` and `\` taken literally. */
const contains = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** The role and organisation of every experience entry, as the mock matches them. */
const experienceText: SQL = sql`(
  select string_agg(coalesce(e->>'role', '') || ' ' || coalesce(e->>'organization', ''), ' ')
  from jsonb_array_elements(
    case when jsonb_typeof(${cards.payload}->'experience') = 'array'
      then ${cards.payload}->'experience' else '[]'::jsonb end
  ) as e
)`;

/**
 * Why `communityId` can't be a search or list filter, or null when it can (`identityFilterRefusal`:
 * behind the flag, official approved interest communities of either category only).
 */
export const communityFilterRefusal = async (
  db: Db,
  identitySearch: boolean,
  communityId: string,
): Promise<string | null> => {
  const [c] = identitySearch
    ? await db
        .select({
          kind: communities.kind,
          official: communities.official,
          moderation: communities.status,
        })
        .from(communities)
        .where(eq(communities.id, communityId))
    : [];
  return identityFilterRefusal(identitySearch, c ?? null);
};

/**
 * The card's owner (`users`) opted in to being found through official interest community
 * `communityId` (PRD §7). Only members who opted in ever match a community filter.
 */
export const findableThrough = (communityId: string): SQL =>
  sql`exists (
    select 1 from ${memberships}
    inner join ${communities} on ${communities.id} = ${memberships.communityId}
    where ${memberships.communityId} = ${communityId}
      and ${memberships.userId} = ${users.id}
      and ${memberships.recruiterSearchOptIn}
      and ${communities.kind} = 'interest'
      and ${communities.official}
      and ${communities.status} = 'approved'
  )`;

/**
 * The search filters other than the community, in SQL over `cards`: text filters
 * case-insensitively anywhere in the field, the rest exactly (`matchesSearchFilters`).
 */
export const filterConditions = (q: RecruiterSearchFilters): SQL[] => {
  const where: SQL[] = [];
  if (q.region) where.push(eq(cards.region, q.region));
  if (q.city) where.push(ilike(cards.city, contains(q.city)));
  if (q.sport) where.push(ilike(cards.sport, contains(q.sport)));
  if (q.major) where.push(ilike(cards.major, contains(q.major)));
  if (q.classYear) where.push(eq(cards.gradYear, q.classYear));
  if (q.division) where.push(eq(cards.division, q.division));
  if (q.experience) where.push(sql`${experienceText} ilike ${contains(q.experience)}`);
  return where;
};

// Lists (reads) ------------------------------------------------------------------------------------
// `GET /lists` and `GET /lists/:id` are the mock recruiter area's; the writes are in ./lists.ts,
// which shares these readers.

const owner = alias(users, 'list_owner');
const adder = alias(users, 'entry_adder');
const author = alias(users, 'note_author');

/** A `UserSummary`, or null for an account that's gone (deleted or pending erasure). */
const summaryOf = (u: {
  id: string | null;
  firstName: string | null;
  lastName: string | null;
  role: Viewer['role'] | null;
}): UserSummary | null =>
  u.id && u.firstName !== null && u.lastName !== null && u.role
    ? { id: u.id, firstName: u.firstName, lastName: u.lastName, role: u.role, avatarUrl: null }
    : null;

export const viewerSummary = (v: Viewer): UserSummary => summaryOf(v)!;

/** The route's colour for a list stored without one. */
const DEFAULT_LIST_COLOR = colors.brand;

const listColumns = {
  id: shortlists.id,
  orgId: shortlists.orgId,
  name: shortlists.name,
  color: shortlists.color,
  note: shortlists.note,
  createdAt: shortlists.createdAt,
  updatedAt: shortlists.updatedAt,
  filterJson: shortlists.filterJson,
  ownerId: owner.id,
  ownerFirstName: owner.firstName,
  ownerLastName: owner.lastName,
  ownerRole: owner.userType,
};

export type ListRow = Awaited<ReturnType<typeof companyLists>>[number];

/**
 * The lists at `v`'s company (all of them, or the one `listId` names), with their owners. The
 * company is in the WHERE: another company's list never comes back, whatever its id.
 */
export const companyLists = async (db: Db, v: Viewer, listId?: string) => {
  if (v.role !== 'recruiter' || !v.companyId) return [];
  const rows = await db
    .select(listColumns)
    .from(shortlists)
    // A departed owner (deleted, even before erasure) leaves the list to the whole company.
    .leftJoin(owner, and(eq(owner.id, shortlists.createdBy), isNull(owner.deletedAt)))
    .where(and(eq(shortlists.orgId, v.companyId), listId ? eq(shortlists.id, listId) : undefined))
    .orderBy(asc(shortlists.createdAt), asc(shortlists.id));
  return rows.filter((l) => listAccess(v, { companyId: l.orgId, ownerId: l.ownerId }) !== 'none');
};

/** One list at `v`'s company, or 404 "No such list" (another company's lists stay unseen). */
export const companyList = async (db: Db, v: Viewer, listId: string): Promise<ListRow> => {
  const [list] = await companyLists(db, v, listId);
  if (!list) throw httpError(404, 'No such list');
  return list;
};

/** Every entry on `listIds`, oldest first, with who added it. One query. */
const entriesOf = async (db: Db, listIds: string[]) =>
  listIds.length === 0
    ? []
    : db
        .select({
          id: shortlistEntries.id,
          listId: shortlistEntries.shortlistId,
          athleteId: shortlistEntries.athleteId,
          status: shortlistEntries.status,
          addedAt: shortlistEntries.addedAt,
          adderId: adder.id,
          adderFirstName: adder.firstName,
          adderLastName: adder.lastName,
          adderRole: adder.userType,
        })
        .from(shortlistEntries)
        .leftJoin(adder, and(eq(adder.id, shortlistEntries.addedBy), isNull(adder.deletedAt)))
        .where(inArray(shortlistEntries.shortlistId, listIds))
        .orderBy(asc(shortlistEntries.addedAt), asc(shortlistEntries.id));

/** An entry whose athlete may be shown at all: still an account, not withdrawn. */
const liveAthlete = (e: { athleteId: string | null; status: string }) =>
  e.status === 'active' ? e.athleteId : null;

/** A list's saved filters, read back through the contract (anything it no longer accepts drops). */
export const listFilters = (l: { filterJson: unknown }): RecruiterSearchFilters => {
  const parsed = RecruiterSearchFilters.safeParse(l.filterJson ?? {});
  return parsed.success ? parsed.data : {};
};

const toList = (l: ListRow, athleteCount: number): RecruiterList => ({
  id: l.id,
  companyId: l.orgId,
  name: l.name,
  color: l.color ?? DEFAULT_LIST_COLOR,
  note: l.note,
  filters: listFilters(l),
  owner: summaryOf({
    id: l.ownerId,
    firstName: l.ownerFirstName,
    lastName: l.ownerLastName,
    role: l.ownerRole,
  }),
  athleteCount,
  createdAt: l.createdAt.toISOString(),
  updatedAt: l.updatedAt.toISOString(),
});

/** Lists as `v` sees them: counts only athletes `v` can see now. Three queries for any number. */
export const listSummaries = async (db: Db, v: Viewer, lists: ListRow[]) => {
  const entries = await entriesOf(
    db,
    lists.map((l) => l.id),
  );
  const visible = await recruiterVisibleIds(
    db,
    v.id,
    entries.flatMap((e) => liveAthlete(e) ?? []),
  );
  return lists.map((l) =>
    toList(l, entries.filter((e) => e.listId === l.id && visible.has(liveAthlete(e) ?? '')).length),
  );
};

/** The company's newest note on each athlete, whoever wrote it, even if they've since left. */
export const latestNotes = async (db: Db, orgId: string, athleteIds: string[]) => {
  if (athleteIds.length === 0) return new Map<string, RecruiterNote>();
  const rows = await db
    .selectDistinctOn([recruiterNotes.athleteId], {
      id: recruiterNotes.id,
      athleteId: recruiterNotes.athleteId,
      text: recruiterNotes.body,
      createdAt: recruiterNotes.createdAt,
      authorId: author.id,
      authorFirstName: author.firstName,
      authorLastName: author.lastName,
      authorRole: author.userType,
    })
    .from(recruiterNotes)
    // A note whose author was erased has no one to name, and the contract needs an author.
    .innerJoin(author, eq(author.id, recruiterNotes.authorId))
    .where(and(eq(recruiterNotes.orgId, orgId), inArray(recruiterNotes.athleteId, athleteIds)))
    .orderBy(recruiterNotes.athleteId, desc(recruiterNotes.createdAt), desc(recruiterNotes.id));
  return new Map(
    rows.map((n) => [
      n.athleteId,
      {
        id: n.id,
        athleteId: n.athleteId,
        author: summaryOf({
          id: n.authorId,
          firstName: n.authorFirstName,
          lastName: n.authorLastName,
          role: n.authorRole,
        })!,
        text: n.text,
        createdAt: n.createdAt.toISOString(),
      },
    ]),
  );
};

/**
 * A list with its entries as `v` sees them. Anyone off the employer portal for `v` (or withdrawn)
 * is "no longer available": no card, name, id or note. Five queries for any list size.
 */
export const listDetail = async (
  db: Db,
  v: Viewer,
  l: ListRow,
  apiUrl: string,
): Promise<RecruiterListDetail> => {
  const entries = await entriesOf(db, [l.id]);
  const shown = await recruiterCards(
    db,
    v,
    entries.flatMap((e) => liveAthlete(e) ?? []),
    apiUrl,
  );
  const notes = await latestNotes(db, l.orgId, [...shown.keys()]);
  return {
    ...toList(l, entries.filter((e) => shown.has(liveAthlete(e) ?? '')).length),
    entries: entries.map((e) => {
      const base = {
        id: e.id,
        addedBy: summaryOf({
          id: e.adderId,
          firstName: e.adderFirstName,
          lastName: e.adderLastName,
          role: e.adderRole,
        }),
        addedAt: e.addedAt.toISOString(),
      };
      const card = shown.get(liveAthlete(e) ?? '');
      if (!card) return { ...base, available: false as const };
      return {
        ...base,
        available: true as const,
        card,
        latestNote: notes.get(card.athleteId) ?? null,
      };
    }),
  };
};

export const registerRecruiterRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, flags } = deps;
  const { viewer, requireRole } = deps.guards;

  app.get(
    '/search/athletes',
    { schema: { querystring: AthleteSearchQuery, response: { 200: page(CardFace) } } },
    async (request) => {
      const u = await requireRole(request, 'recruiter');
      const q = request.query;
      const where: SQL[] = [onEmployerPortal(u.id)];
      let identity: { communityId: string; companyId: string } | undefined;

      if (q.communityId) {
        const refusal = await communityFilterRefusal(db, flags.identitySearch, q.communityId);
        if (refusal || !u.companyId) {
          throw httpError(400, refusal ?? 'Only official communities can be used as filters');
        }
        where.push(findableThrough(q.communityId));
        identity = { communityId: q.communityId, companyId: u.companyId };
      }
      where.push(...filterConditions(q));

      const filter = and(...where);
      const [counted] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(cards)
        .innerJoin(users, eq(users.id, cards.athleteId))
        .where(filter);
      const actor = recruiterActor(u);
      const results = await paginate({
        createdAt: cards.createdAt,
        id: cards.id,
        cursor: q.cursor,
        limit: q.limit,
        fetch: ({ where: after, orderBy, limit, cursorKey }) =>
          db
            .select({ ...cardColumns, cursorKey })
            .from(cards)
            .innerJoin(users, eq(users.id, cards.athleteId))
            .where(and(filter, after))
            .orderBy(...orderBy)
            .limit(limit),
        map: (row) => row,
      });
      // The rule once more, on the rows themselves (src/policy/README.md).
      const rows = results.items.filter((r) => can(actor, 'card.read', factsOf(r, false)));
      const items = await facesOf(db, rows, deps.links.apiUrl);

      // The search, then who it showed (PRD §12). An identity search is logged as one, not as
      // both, and must be logged: if the log can't be written, the search fails.
      const searchId = randomUUID();
      const search = { searchId, filters: searchFilters(q), resultCount: counted?.n ?? 0 };
      const events: TrackedEvent[] = [
        identity
          ? { name: 'search.identity_filter', properties: { ...search, ...identity } }
          : { name: 'search.run', properties: { ...search, surface: 'athletes' } },
        ...items.map((face, position) => ({
          name: 'search.result_shown' as const,
          subjectId: face.athleteId,
          properties: { searchId, position },
        })),
      ];
      await track(db, u.id, events);
      return { items, nextCursor: results.nextCursor };
    },
  );

  app.get(
    '/cards/:id',
    { schema: { params: IdParams, response: { 200: CardWithContact } } },
    async (request) => {
      const u = await viewer(request);
      const athleteId = request.params.id;
      const own = u.id === athleteId;
      const where = [eq(cards.athleteId, athleteId), isNull(users.deletedAt)];
      // A recruiter's query can't return anyone off the employer portal at all.
      if (u.role === 'recruiter') where.push(onEmployerPortal(u.id));
      const select = () =>
        db
          .select({ ...cardColumns, blocked: blockedWith(u.id).mapWith(Boolean) })
          .from(cards)
          .innerJoin(users, eq(users.id, cards.athleteId));
      let [row] = await select().where(and(...where, ne(cards.status, 'draft'), isCurrentCard));
      // The athlete's own card before it was ever published.
      if (!row && own) {
        [row] = await select()
          .where(and(...where))
          .orderBy(desc(cards.season), desc(cards.version), desc(cards.createdAt))
          .limit(1);
      }
      if (!row) throw httpError(404, 'No such card');

      const actor = u.role === 'recruiter' ? recruiterActor(u) : await actorOf(db, u);
      // A teen's card is only for their own team (open community §3).
      const ownerTeamIds = row.owner.role === 'teen' ? await teamIdsOf(db, athleteId) : [];
      const facts = factsOf(row, row.blocked, ownerTeamIds);
      if (!can(actor, 'card.read', facts)) throw httpError(404, 'No such card');
      const [[face], choices] = await Promise.all([
        facesOf(db, [row], deps.links.apiUrl),
        contactSharingOf(db, [athleteId]),
      ]);
      const contact = visibleContact(actor, facts, row.owner, choices.get(athleteId)!);
      return { ...face!, contact };
    },
  );

  app.get('/lists', { schema: { response: { 200: z.array(RecruiterList) } } }, async (request) => {
    const u = await requireRole(request, 'recruiter');
    return listSummaries(db, u, await companyLists(db, u));
  });

  app.get(
    '/lists/:id',
    { schema: { params: IdParams, response: { 200: RecruiterListDetail } } },
    async (request) => {
      const u = await requireRole(request, 'recruiter');
      return listDetail(db, u, await companyList(db, u, request.params.id), deps.links.apiUrl);
    },
  );
};
