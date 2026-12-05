import { randomUUID } from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  isNull,
  ne,
  not,
  type SQL,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import { alias } from 'drizzle-orm/pg-core';
import {
  type Actor,
  AthleteSearchQuery,
  can,
  CardFace,
  type CardFacts,
  CardWithContact,
  type ContactSharing,
  type Division,
  type ExperienceEntry,
  IdParams,
  page,
  RecruiterList,
  RecruiterListDetail,
  type RecruiterNote,
  type Region,
  searchFilters,
  type TeamSummary,
  type TrackedEvent,
  type UserSummary,
} from '@team-impact/contracts';
import { colors } from '@team-impact/ui-tokens';
import type { Db } from '../db/client';
import {
  blocks,
  cards,
  colleges,
  communities,
  contactVisibility,
  memberships,
  recruiterNotes,
  shortlistEntries,
  shortlists,
  teams,
  users,
} from '../db/schema';
import { track } from '../events-log';
import { type ContactChoices, identityFilterRefusal, listAccess, visibleContact } from '../policy';
import type { ZodApp } from '../zod';
import { actorOf, httpError, paginate, type Viewer } from './context';
import type { RealRouteDeps } from './deps';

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
// Merge note: the profiles area (`routes/profile-data.ts` on its branch) has the same card model
// (live card = newest non-draft row; only `published` rows reach recruiters) and helpers that
// overlap with this section: `isCurrentCard` ~ `liveCards`, `facesOf` ~ `faceOf`, `factsOf` ~
// `cardFactsOf`, `contactChoicesOf` ~ `contactSharing`, `blockedWith` ~ `blockedBetween`. Switch
// to those at merge; keep `onEmployerPortal` as the recruiter WHERE on top of them.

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

/** Roles whose cards can reach the employer portal (contracts `recruiterVisible`). */
const RECRUITABLE_ROLES = ['athlete', 'alumni_athlete'] as const;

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

const cardColumns = {
  id: cards.id,
  athleteId: users.id,
  season: cards.season,
  status: cards.status,
  position: cards.position,
  gradYear: cards.gradYear,
  major: cards.major,
  region: cards.region,
  city: cards.city,
  payload: cards.payload,
  firstName: users.firstName,
  lastName: users.lastName,
  hometown: users.hometown,
  role: users.userType,
  userStatus: users.status,
  openToRecruiting: users.openToRecruiting,
};

type CardRow = {
  id: string;
  athleteId: string;
  season: string;
  status: string;
  position: string | null;
  gradYear: number | null;
  major: string | null;
  region: string | null;
  city: string | null;
  payload: unknown;
  firstName: string;
  lastName: string;
  hometown: string | null;
  role: Viewer['role'];
  userStatus: string;
  openToRecruiting: boolean;
};

/** What `cards.payload` holds (db/seed/fixtures.ts, the profiles area). */
interface CardPayload {
  teamId?: string | null;
  jerseyNumber?: string | null;
  hometown?: string | null;
  experience?: ExperienceEntry[];
  skills?: string[];
  lookingFor?: string | null;
  photoUrl?: string | null;
}

const payloadOf = (row: CardRow): CardPayload =>
  row.payload && typeof row.payload === 'object' ? (row.payload as CardPayload) : {};

/** The facts `can()` decides on. `blocked` comes from the query. */
const factsOf = (row: CardRow, blocked: boolean): CardFacts => ({
  athleteId: row.athleteId,
  ownerRole: row.role,
  teamId: payloadOf(row).teamId ?? null,
  published: row.status === 'published',
  openToRecruiting: row.openToRecruiting,
  ownerSuspended: row.userStatus !== 'active',
  blocked,
});

/** Team summaries for a set of team ids, in one query. */
const teamSummaries = async (db: Db, teamIds: string[]): Promise<Map<string, TeamSummary>> => {
  const ids = [...new Set(teamIds)];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: teams.id,
      name: teams.displayName,
      collegeId: colleges.id,
      collegeName: colleges.name,
      sport: teams.sport,
      gender: teams.gender,
      division: teams.division,
      color: teams.color,
    })
    .from(teams)
    .innerJoin(colleges, eq(colleges.id, teams.collegeId))
    .where(inArray(teams.id, ids));
  return new Map(
    rows.map((t) => [
      t.id,
      {
        id: t.id,
        name: t.name,
        college: { id: t.collegeId, name: t.collegeName },
        sport: t.sport,
        // The database also allows `coed`, which the contract doesn't have yet.
        gender: t.gender as TeamSummary['gender'],
        division: t.division as Division,
        color: t.color,
        // Team logos have no public URL yet (`logo_storage_key` is read through the teams area).
        logoUrl: null,
      },
    ]),
  );
};

/** Card faces for rows, with their teams loaded in one query. */
const facesOf = async (db: Db, rows: CardRow[]): Promise<CardFace[]> => {
  const teamsById = await teamSummaries(
    db,
    rows.flatMap((r) => (payloadOf(r).teamId ? [payloadOf(r).teamId!] : [])),
  );
  return rows.map((row) => {
    const p = payloadOf(row);
    return {
      id: row.id,
      athleteId: row.athleteId,
      season: Number.parseInt(row.season, 10),
      team: p.teamId ? (teamsById.get(p.teamId) ?? null) : null,
      photoUrl: p.photoUrl ?? null,
      firstName: row.firstName,
      lastName: row.lastName,
      jerseyNumber: p.jerseyNumber ?? null,
      position: row.position,
      classYear: row.gradYear as number,
      major: row.major as string,
      hometown: p.hometown ?? row.hometown,
      city: row.city,
      region: row.region as Region | null,
      experience: p.experience ?? [],
      skills: p.skills ?? [],
      lookingFor: p.lookingFor ?? null,
    };
  });
};

const NOBODY: ContactSharing = { email: false, phone: false, linkedin: false };

/** Each athlete's contact choices (`contact_visibility`), in one query. Missing means off. */
const contactChoicesOf = async (
  db: Db,
  athleteIds: string[],
): Promise<Map<string, ContactChoices>> => {
  const choices = new Map<string, ContactChoices>();
  if (athleteIds.length === 0) return choices;
  const rows = await db
    .select({
      userId: contactVisibility.userId,
      scope: contactVisibility.scope,
      channel: contactVisibility.channel,
      visible: contactVisibility.visible,
    })
    .from(contactVisibility)
    .where(inArray(contactVisibility.userId, [...new Set(athleteIds)]));
  for (const r of rows) {
    const c = choices.get(r.userId) ?? { recruiters: { ...NOBODY }, families: { ...NOBODY } };
    c[r.scope === 'recruiter' ? 'recruiters' : 'families'][r.channel] = r.visible;
    choices.set(r.userId, c);
  }
  return choices;
};

// At merge: the card's shared email is `users.contact_email` (profiles area, 0008), not the login.
const contactColumns = {
  email: users.email,
  phone: users.phone,
  linkedinUrl: users.linkedinUrl,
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
): Promise<Map<string, CardWithContact>> => {
  const ids = [...new Set(athleteIds)];
  if (ids.length === 0 || v.role !== 'recruiter') return new Map();
  const rows = await db
    .select({ ...cardColumns, ...contactColumns })
    .from(cards)
    .innerJoin(users, eq(users.id, cards.athleteId))
    .where(and(inArray(users.id, ids), onEmployerPortal(v.id)));
  const actor = recruiterActor(v);
  const visible = rows.filter((r) => can(actor, 'card.read', factsOf(r, false)));
  const [faces, choices] = await Promise.all([
    facesOf(db, visible),
    contactChoicesOf(
      db,
      visible.map((r) => r.athleteId),
    ),
  ]);
  return new Map(
    visible.map((r, i) => [
      r.athleteId,
      {
        ...faces[i]!,
        contact: visibleContact(
          actor,
          factsOf(r, false),
          r,
          choices.get(r.athleteId) ?? { recruiters: NOBODY, families: NOBODY },
        ),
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

const toList = (l: ListRow, athleteCount: number): RecruiterList => ({
  id: l.id,
  companyId: l.orgId,
  name: l.name,
  color: l.color ?? DEFAULT_LIST_COLOR,
  note: l.note,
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
const latestNotes = async (db: Db, orgId: string, athleteIds: string[]) => {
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
export const listDetail = async (db: Db, v: Viewer, l: ListRow): Promise<RecruiterListDetail> => {
  const entries = await entriesOf(db, [l.id]);
  const shown = await recruiterCards(
    db,
    v,
    entries.flatMap((e) => liveAthlete(e) ?? []),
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
        const [c] = flags.identitySearch
          ? await db
              .select({
                id: communities.id,
                kind: communities.kind,
                official: communities.official,
                private: communities.private,
                moderation: communities.status,
              })
              .from(communities)
              .where(eq(communities.id, q.communityId))
          : [];
        // Only official interest communities are filters; team, medical and private ones never are.
        const refusal = identityFilterRefusal(flags.identitySearch, c ?? null);
        if (refusal || !c || !u.companyId) {
          throw httpError(400, refusal ?? 'Only official communities can be used as filters');
        }
        // Only members who opted in to being found through it (PRD §7).
        where.push(
          exists(
            db
              .select({ one: sql`1` })
              .from(memberships)
              .where(
                and(
                  eq(memberships.communityId, c.id),
                  eq(memberships.userId, users.id),
                  eq(memberships.recruiterSearchOptIn, true),
                ),
              ),
          ),
        );
        identity = { communityId: c.id, companyId: u.companyId };
      }

      if (q.region) where.push(eq(cards.region, q.region));
      if (q.city) where.push(ilike(cards.city, contains(q.city)));
      if (q.sport) where.push(ilike(cards.sport, contains(q.sport)));
      if (q.major) where.push(ilike(cards.major, contains(q.major)));
      if (q.classYear) where.push(eq(cards.gradYear, q.classYear));
      if (q.division) where.push(eq(cards.division, q.division));
      if (q.experience) where.push(sql`${experienceText} ilike ${contains(q.experience)}`);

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
      const items = await facesOf(db, rows);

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
          .select({
            ...cardColumns,
            ...contactColumns,
            blocked: blockedWith(u.id).mapWith(Boolean),
          })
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
      const facts = factsOf(row, row.blocked);
      if (!can(actor, 'card.read', facts)) throw httpError(404, 'No such card');
      const [[face], choices] = await Promise.all([
        facesOf(db, [row]),
        contactChoicesOf(db, [row.athleteId]),
      ]);
      const contact = visibleContact(
        actor,
        facts,
        row,
        choices.get(row.athleteId) ?? { recruiters: NOBODY, families: NOBODY },
      );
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
      return listDetail(db, u, await companyList(db, u, request.params.id));
    },
  );
};
