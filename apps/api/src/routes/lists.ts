import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt, ne, notExists, sql } from 'drizzle-orm';
import {
  CreateListRequest,
  DeckDecision,
  DeckDecisionParams,
  DeckPage,
  DeckQuery,
  IdParams,
  ListAthleteParams,
  ListEntryParams,
  RecruiterList,
  RecruiterListDetail,
  RecruiterNote,
  type RecruiterSearchFilters,
  searchFilters,
  SetListNoteRequest,
  UpdateListRequest,
} from '@team-impact/contracts';
import type { Db } from '../db/client';
import {
  cards,
  recruiterNotes,
  shortlistEntries,
  shortlistPasses,
  shortlists,
  users,
} from '../db/schema';
import { track } from '../events-log';
import { DECK_NOT_ELIGIBLE, deckDecisionProblem, listAccess, listNameKey } from '../policy';
import { INVALID_CURSOR } from './paginate';
import type { ZodApp } from '../zod';
import { httpError, type Viewer } from './context';
import type { RealRouteDeps } from './deps';
import {
  communityFilterRefusal,
  companyList,
  companyLists,
  filterConditions,
  findableThrough,
  latestNotes,
  listFilters,
  type ListRow,
  listDetail,
  listSummaries,
  onEmployerPortal,
  recruiterCards,
  recruiterVisibleIds,
  viewerSummary,
} from './recruiter';

/**
 * Real routes for recruiter list writes (migration phase 7, docs/real-api-migration.md): create,
 * rename, delete, add and remove athletes, and the company's note on each athlete. Twin of
 * `src/mock/routes/lists.ts`: same paths, contracts, status codes and messages. The reads
 * (`GET /lists`, `GET /lists/:id`) are the recruiter area's, as in the mock.
 *
 * Lists live in `shortlists` / `shortlist_entries`, notes in `recruiter_notes` (company-wide, kept
 * when a list goes). Every route finds the list with the recruiter's company in the WHERE
 * (`companyList`), so another company's list answers 404 whatever its id. Only athletes on the
 * employer portal for this recruiter ever go on a list (`recruiterVisibleIds`, in SQL).
 */
const NAME_TAKEN = 'Your company has a list by that name';
/** The deck's page size when none is asked for (the contract's default page). */
const DECK_LIMIT = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The unique index on a company's list names (migration 0010). */
const NAME_INDEX = 'shortlists_org_name_key';

/**
 * A Postgres unique violation (23505) on `constraint`, anywhere in the error's cause chain (Drizzle
 * wraps the driver's error). postgres-js names it `constraint_name`, PGlite `constraint`.
 */
export const isUniqueViolation = (error: unknown, constraint: string): boolean => {
  let e: unknown = error;
  for (let depth = 0; depth < 5 && e && typeof e === 'object'; depth++) {
    const x = e as {
      code?: unknown;
      constraint?: unknown;
      constraint_name?: unknown;
      cause?: unknown;
    };
    if (x.code === '23505' && (x.constraint ?? x.constraint_name) === constraint) return true;
    e = x.cause;
  }
  return false;
};

export const registerListRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db } = deps;
  const recruiter = (request: Parameters<RealRouteDeps['guards']['viewer']>[0]) =>
    deps.guards.requireRole(request, 'recruiter');

  /** The list, if `u` may rename or delete it: its owner, or anyone once the owner has gone. */
  const ownList = async (u: Viewer, id: string) => {
    const list = await companyList(db, u, id);
    if (listAccess(u, { companyId: list.orgId, ownerId: list.ownerId }) !== 'manage') {
      throw httpError(403, 'Only the list’s owner can do that');
    }
    return list;
  };

  const nameTaken = async (u: Viewer, name: string, except?: string) => {
    const [taken] = await db
      .select({ id: shortlists.id })
      .from(shortlists)
      .where(
        and(
          eq(shortlists.orgId, u.companyId!),
          sql`lower(btrim(${shortlists.name})) = ${listNameKey(name)}`,
          except ? ne(shortlists.id, except) : undefined,
        ),
      )
      .limit(1);
    return taken !== undefined;
  };

  /**
   * Runs a write that may set a list's name. Two requests can both pass `nameTaken` at once; the
   * unique index (`shortlists_org_name_key`, migration 0010) then refuses the second, which gets
   * the same 409 as the check.
   */
  const savingName = async <T>(write: () => Promise<T>): Promise<T> => {
    try {
      return await write();
    } catch (error) {
      if (isUniqueViolation(error, NAME_INDEX)) throw httpError(409, NAME_TAKEN);
      throw error;
    }
  };

  /** Why a list can't have these filters (a community filter follows identity search), or null. */
  const filtersProblem = (filters: RecruiterSearchFilters) =>
    filters.communityId
      ? communityFilterRefusal(db, deps.flags.identitySearch, filters.communityId)
      : Promise.resolve(null);

  /**
   * The list's deck in SQL (`deckEligible`): on the employer portal for `u`, matching the list's
   * filters, neither on the list nor passed for it. With identity search off, a saved community
   * filter is ignored so the deck still works.
   */
  const deckWhere = (u: Viewer, list: ListRow) => {
    const filters = listFilters(list);
    return and(
      onEmployerPortal(u.id),
      ...filterConditions(filters),
      deps.flags.identitySearch && filters.communityId
        ? findableThrough(filters.communityId)
        : undefined,
      notExists(
        db
          .select({ one: sql`1` })
          .from(shortlistEntries)
          .where(
            and(
              eq(shortlistEntries.shortlistId, list.id),
              eq(shortlistEntries.athleteId, users.id),
            ),
          ),
      ),
      notExists(
        db
          .select({ one: sql`1` })
          .from(shortlistPasses)
          .where(
            and(eq(shortlistPasses.shortlistId, list.id), eq(shortlistPasses.athleteId, users.id)),
          ),
      ),
    )!;
  };

  const touch = (tx: Db, list: ListRow) =>
    tx.update(shortlists).set({ updatedAt: new Date() }).where(eq(shortlists.id, list.id));

  /** The list again after a write, as `u` sees it. */
  const reread = async (u: Viewer, id: string) =>
    listDetail(db, u, await companyList(db, u, id), deps.links.apiUrl);

  app.post(
    '/lists',
    { schema: { body: CreateListRequest, response: { 201: RecruiterList } } },
    async (request, reply) => {
      const u = await recruiter(request);
      if (!u.companyId) throw httpError(404, 'No such list');
      if (await nameTaken(u, request.body.name)) {
        throw httpError(409, NAME_TAKEN);
      }
      const filterProblem = await filtersProblem(request.body.filters);
      if (filterProblem) throw httpError(400, filterProblem);
      const [created] = await savingName(() =>
        db
          .insert(shortlists)
          .values({
            orgId: u.companyId!,
            name: request.body.name,
            color: request.body.color,
            note: request.body.note || null,
            filterJson: request.body.filters,
            createdBy: u.id,
          })
          .returning({ id: shortlists.id }),
      );
      const [summary] = await listSummaries(db, u, [await companyList(db, u, created!.id)]);
      return reply.status(201).send(summary!);
    },
  );

  app.patch(
    '/lists/:id',
    { schema: { params: IdParams, body: UpdateListRequest, response: { 200: RecruiterList } } },
    async (request) => {
      const u = await recruiter(request);
      const list = await ownList(u, request.params.id);
      const b = request.body;
      if (b.name !== undefined && (await nameTaken(u, b.name, list.id))) {
        throw httpError(409, NAME_TAKEN);
      }
      const filterProblem = b.filters ? await filtersProblem(b.filters) : null;
      if (filterProblem) throw httpError(400, filterProblem);
      await savingName(() =>
        db
          .update(shortlists)
          .set({
            ...(b.name !== undefined ? { name: b.name } : {}),
            ...(b.color !== undefined ? { color: b.color } : {}),
            ...(b.note !== undefined ? { note: b.note || null } : {}),
            // Replaced as a whole; `{}` clears them. Passes stay: they were decisions about this list.
            ...(b.filters !== undefined ? { filterJson: b.filters } : {}),
            updatedAt: new Date(),
          })
          .where(and(eq(shortlists.id, list.id), eq(shortlists.orgId, list.orgId))),
      );
      const [summary] = await listSummaries(db, u, [await companyList(db, u, list.id)]);
      return summary!;
    },
  );

  app.delete('/lists/:id', { schema: { params: IdParams } }, async (request, reply) => {
    const u = await recruiter(request);
    const list = await ownList(u, request.params.id);
    // Entries go with the list; notes are company-wide and stay (see RecruiterNote).
    await db
      .delete(shortlists)
      .where(and(eq(shortlists.id, list.id), eq(shortlists.orgId, list.orgId)));
    return reply.status(204).send();
  });

  app.post(
    '/lists/:id/athletes/:athleteId',
    { schema: { params: ListAthleteParams, response: { 200: RecruiterListDetail } } },
    async (request) => {
      const u = await recruiter(request);
      const list = await companyList(db, u, request.params.id);
      const { athleteId } = request.params;
      // On the employer portal for `u` at all: never a child, teen, hidden or blocked athlete.
      if (!(await recruiterVisibleIds(db, u.id, [athleteId])).has(athleteId)) {
        throw httpError(404, 'No such athlete');
      }
      await db.transaction(async (tx) => {
        const added = await tx
          .insert(shortlistEntries)
          .values({ shortlistId: list.id, athleteId, addedBy: u.id })
          .onConflictDoNothing({
            target: [shortlistEntries.shortlistId, shortlistEntries.athleteId],
          })
          .returning({ id: shortlistEntries.id });
        if (added.length === 0) throw httpError(409, 'Already on this list');
        await touch(tx, list);
        await track(tx, u.id, {
          name: 'list.athlete_saved',
          subjectId: athleteId,
          properties: { listId: list.id },
        });
      });
      return reread(u, list.id);
    },
  );

  // By entry, not athlete: a "no longer available" entry is removed without naming who it was.
  app.delete(
    '/lists/:id/entries/:entryId',
    { schema: { params: ListEntryParams, response: { 200: RecruiterListDetail } } },
    async (request) => {
      const u = await recruiter(request);
      const list = await companyList(db, u, request.params.id);
      await db.transaction(async (tx) => {
        const removed = await tx
          .delete(shortlistEntries)
          .where(
            and(
              eq(shortlistEntries.id, request.params.entryId),
              eq(shortlistEntries.shortlistId, list.id),
            ),
          )
          .returning({ id: shortlistEntries.id });
        if (removed.length === 0) throw httpError(404, 'Not on this list');
        await touch(tx, list);
      });
      return reread(u, list.id);
    },
  );

  app.put(
    '/lists/:id/athletes/:athleteId/note',
    {
      schema: {
        params: ListAthleteParams,
        body: SetListNoteRequest,
        response: { 200: RecruiterNote },
      },
    },
    async (request) => {
      const u = await recruiter(request);
      const list = await companyList(db, u, request.params.id);
      const { athleteId } = request.params;
      // An athlete off the employer portal, or across a block with `u`, gets the same answer as one
      // never saved, so the reply never confirms that a hidden athlete is on the list.
      const [entry] = await db
        .select({ id: shortlistEntries.id })
        .from(shortlistEntries)
        .where(
          and(
            eq(shortlistEntries.shortlistId, list.id),
            eq(shortlistEntries.athleteId, athleteId),
            eq(shortlistEntries.status, 'active'),
          ),
        );
      if (!entry || !(await recruiterVisibleIds(db, u.id, [athleteId])).has(athleteId)) {
        throw httpError(404, 'Not on this list');
      }
      const note = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(recruiterNotes)
          .values({ orgId: list.orgId, athleteId, authorId: u.id, body: request.body.text })
          .returning({ id: recruiterNotes.id, createdAt: recruiterNotes.createdAt });
        await touch(tx, list);
        return row!;
      });
      return {
        id: note.id,
        athleteId,
        author: viewerSummary(u),
        text: request.body.text,
        createdAt: note.createdAt.toISOString(),
      };
    },
  );

  // Quick review: the list's deck (open community §6) -------------------------------------------

  const logDeckSearch = async (u: Viewer, list: ListRow, resultCount: number) => {
    const filters = listFilters(list);
    if (!deps.flags.identitySearch || !filters.communityId) return;
    await track(db, u.id, {
      name: 'search.identity_filter',
      properties: {
        searchId: randomUUID(),
        filters: searchFilters(filters),
        resultCount,
        communityId: filters.communityId,
        companyId: list.orgId,
      },
    });
  };

  /**
   * The next cards to review: recruiter-visible, matching the list's filters, not yet decided. In
   * athlete-id order from after `cursor` (the last athlete id of the previous page), keyed on the
   * athlete rather than an offset so saving or passing a card doesn't shift the next page.
   */
  app.get(
    '/lists/:id/deck',
    { schema: { params: IdParams, querystring: DeckQuery, response: { 200: DeckPage } } },
    async (request) => {
      const u = await recruiter(request);
      const list = await companyList(db, u, request.params.id);
      const { cursor, limit = DECK_LIMIT } = request.query;
      if (cursor !== undefined && !UUID.test(cursor)) throw httpError(400, INVALID_CURSOR);
      const rows = await db
        .select({ id: users.id })
        .from(cards)
        .innerJoin(users, eq(users.id, cards.athleteId))
        .where(and(deckWhere(u, list), cursor ? gt(users.id, cursor) : undefined))
        .orderBy(asc(users.id))
        .limit(limit + 1);
      const ids = rows.slice(0, limit).map((r) => r.id);
      const [shown, notes] = await Promise.all([
        recruiterCards(db, u, ids, deps.links.apiUrl),
        latestNotes(db, list.orgId, ids),
      ]);
      const items = ids.flatMap((id) => {
        const card = shown.get(id);
        return card ? [{ card, latestNote: notes.get(id) ?? null }] : [];
      });
      await logDeckSearch(u, list, items.length);
      return { items, nextCursor: rows.length > limit ? ids.at(-1)! : null };
    },
  );

  /**
   * Swipe right saves the athlete to the list; swipe left passes them for this list only. Either
   * way they leave this deck. Refused (409) for a card no longer in it, so a stale deck can't add
   * someone who no longer matches.
   */
  app.post(
    '/lists/:id/deck/:athleteId',
    { schema: { params: DeckDecisionParams, body: DeckDecision } },
    async (request, reply) => {
      const u = await recruiter(request);
      const { id, athleteId } = request.params;
      const [list] = await companyLists(db, u, id);
      const access = list
        ? listAccess(u, { companyId: list.orgId, ownerId: list.ownerId })
        : 'none';
      if (!list || access === 'none') throw httpError(404, 'No such list');
      const eligible =
        (
          await db
            .select({ id: users.id })
            .from(cards)
            .innerJoin(users, eq(users.id, cards.athleteId))
            .where(and(deckWhere(u, list), eq(users.id, athleteId)))
            .limit(1)
        ).length > 0;
      // Record the eligibility check even if it ends in a 409.
      await logDeckSearch(u, list, Number(eligible));
      const problem = deckDecisionProblem(access, eligible);
      if (problem) throw httpError(problem.status, problem.message);
      const decision = request.body.decision;
      await db.transaction(async (tx) => {
        if (decision === 'save') {
          const added = await tx
            .insert(shortlistEntries)
            .values({ shortlistId: list.id, athleteId, addedBy: u.id })
            .onConflictDoNothing({
              target: [shortlistEntries.shortlistId, shortlistEntries.athleteId],
            })
            .returning({ id: shortlistEntries.id });
          if (added.length === 0) throw httpError(409, DECK_NOT_ELIGIBLE);
          await touch(tx, list);
        } else {
          const passed = await tx
            .insert(shortlistPasses)
            .values({ shortlistId: list.id, athleteId, recruiterId: u.id })
            .onConflictDoNothing({
              target: [shortlistPasses.shortlistId, shortlistPasses.athleteId],
            })
            .returning({ id: shortlistPasses.id });
          if (passed.length === 0) throw httpError(409, DECK_NOT_ELIGIBLE);
        }
        await track(tx, u.id, {
          name: decision === 'save' ? 'list.athlete_saved' : 'list.athlete_passed',
          subjectId: athleteId,
          properties: { listId: list.id },
        });
      });
      return reply.status(204).send();
    },
  );
};
