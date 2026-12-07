import type { FastifyRequest } from 'fastify';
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
  searchFilters,
  SetListNoteRequest,
  UpdateListRequest,
} from '@team-impact/contracts';
import { deckDecisionProblem, listAccess, listNameKey } from '../../policy';
import type { ZodApp } from '../../zod';
import { deckPage, inDeck, listFiltersProblem } from '../deck';
import { type MockList, summaryOf } from '../fixtures';
import type { MockUser, MockWorld } from '../world';
import { httpError, type Guards } from './context';

/**
 * Recruiter list writes (R6): create, rename, refilter, delete, add and remove athletes, and the
 * company's note on each athlete; and each list's quick-review deck (open community §6). Lists
 * and notes are shared with everyone at the company. Only athletes recruiters can see (published,
 * open to recruiting, adult athletes) ever go on a list.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const registerListRoutes = (app: ZodApp, world: MockWorld, { requireRole }: Guards) => {
  const recruiter = (request: FastifyRequest) => requireRole(request, 'recruiter');

  /** A list at the recruiter's company; 404 otherwise, so other companies' lists stay unseen. */
  const listOf = (u: MockUser, id: string) => {
    const list = world.listsFor(u).find((l) => l.id === id);
    if (!list) throw httpError(404, 'No such list');
    return list;
  };
  const ownListOf = (u: MockUser, id: string) => {
    const list = listOf(u, id);
    // Once its owner's account is gone, the list is the whole company's to manage.
    if (listAccess(u, { companyId: list.companyId, ownerId: list.ownerId }) !== 'manage') {
      throw httpError(403, 'Only the list’s owner can do that');
    }
    return list;
  };
  const touch = (l: { updatedAt: string }) => (l.updatedAt = new Date().toISOString());

  const nameTaken = (u: MockUser, name: string, except?: string) =>
    world.lists.some(
      (l) =>
        l.companyId === u.companyId && l.id !== except && listNameKey(l.name) === listNameKey(name),
    );

  /**
   * On the employer portal at all (never a child, teen or athlete who isn't open to recruiting),
   * and not across a block with `u`.
   */
  const visibleAthlete = (athleteId: string, u: MockUser) => {
    const card = world.cards.find((c) => c.face.athleteId === athleteId);
    if (!card || !world.canReadCard(card, u)) throw httpError(404, 'No such athlete');
    return card;
  };

  app.post(
    '/lists',
    { schema: { body: CreateListRequest, response: { 201: RecruiterList } } },
    async (request, reply) => {
      const u = recruiter(request);
      if (nameTaken(u, request.body.name))
        throw httpError(409, 'Your company has a list by that name');
      const filterProblem = listFiltersProblem(world, request.body.filters);
      if (filterProblem) throw httpError(400, filterProblem);
      const now = new Date().toISOString();
      const list: MockList = {
        id: world.newId(),
        companyId: u.companyId!,
        name: request.body.name,
        color: request.body.color,
        note: request.body.note || null,
        ownerId: u.id,
        filters: request.body.filters,
        entries: [],
        passes: [],
        createdAt: now,
        updatedAt: now,
      };
      world.lists.push(list);
      return reply.status(201).send(world.list(list, u));
    },
  );

  app.patch(
    '/lists/:id',
    { schema: { params: IdParams, body: UpdateListRequest, response: { 200: RecruiterList } } },
    async (request) => {
      const u = recruiter(request);
      const list = ownListOf(u, request.params.id);
      const b = request.body;
      if (b.name !== undefined && nameTaken(u, b.name, list.id)) {
        throw httpError(409, 'Your company has a list by that name');
      }
      const filterProblem = b.filters ? listFiltersProblem(world, b.filters) : null;
      if (filterProblem) throw httpError(400, filterProblem);
      if (b.name !== undefined) list.name = b.name;
      // Replaced as a whole; `{}` clears them. Passes stay: they were decisions about this list.
      if (b.filters !== undefined) list.filters = b.filters;
      if (b.color !== undefined) list.color = b.color;
      if (b.note !== undefined) list.note = b.note || null;
      touch(list);
      return world.list(list, u);
    },
  );

  app.delete('/lists/:id', { schema: { params: IdParams } }, async (request, reply) => {
    const u = recruiter(request);
    const list = ownListOf(u, request.params.id);
    // Notes are company-wide and stay (see RecruiterNote).
    world.lists.splice(world.lists.indexOf(list), 1);
    return reply.status(204).send();
  });

  app.post(
    '/lists/:id/athletes/:athleteId',
    { schema: { params: ListAthleteParams, response: { 200: RecruiterListDetail } } },
    async (request) => {
      const u = recruiter(request);
      const list = listOf(u, request.params.id);
      const { athleteId } = request.params;
      visibleAthlete(athleteId, u);
      if (list.entries.some((e) => e.athleteId === athleteId)) {
        throw httpError(409, 'Already on this list');
      }
      list.entries.push({
        id: world.newId(),
        athleteId,
        addedById: u.id,
        addedAt: new Date().toISOString(),
      });
      touch(list);
      world.track(u.id, {
        name: 'list.athlete_saved',
        subjectId: athleteId,
        properties: { listId: list.id },
      });
      return world.listDetail(list, u);
    },
  );

  // By entry, not athlete: a "no longer available" entry is removed without naming who it was.
  app.delete(
    '/lists/:id/entries/:entryId',
    { schema: { params: ListEntryParams, response: { 200: RecruiterListDetail } } },
    async (request) => {
      const u = recruiter(request);
      const list = listOf(u, request.params.id);
      const before = list.entries.length;
      list.entries = list.entries.filter((e) => e.id !== request.params.entryId);
      if (list.entries.length === before) throw httpError(404, 'Not on this list');
      touch(list);
      return world.listDetail(list, u);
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
      const u = recruiter(request);
      const list = listOf(u, request.params.id);
      const { athleteId } = request.params;
      // An athlete off the employer portal, or across a block with `u`, gets the same answer as one
      // never saved, so the reply never confirms that a hidden athlete is on the list.
      const card = world.cards.find((c) => c.face.athleteId === athleteId);
      const onList = list.entries.some((e) => e.athleteId === athleteId);
      if (!onList || !card || !world.canReadCard(card, u)) {
        throw httpError(404, 'Not on this list');
      }
      const note = {
        id: world.newId(),
        athleteId,
        author: summaryOf(u),
        text: request.body.text,
        createdAt: new Date().toISOString(),
      };
      world.notes.push({ ...note, companyId: list.companyId });
      touch(list);
      return note;
    },
  );

  // Quick review: the list's deck (open community §6) -------------------------------------------

  const logDeckSearch = (u: MockUser, list: MockList, resultCount: number) => {
    const { communityId } = list.filters;
    if (!world.flags.identitySearch || !communityId) return;
    world.track(u.id, {
      name: 'search.identity_filter',
      properties: {
        searchId: world.newId(),
        filters: searchFilters(list.filters),
        resultCount,
        communityId,
        companyId: list.companyId,
      },
    });
  };

  /** The next cards to review: recruiter-visible, matching the list's filters, not yet decided. */
  app.get(
    '/lists/:id/deck',
    { schema: { params: IdParams, querystring: DeckQuery, response: { 200: DeckPage } } },
    async (request) => {
      const u = recruiter(request);
      const list = listOf(u, request.params.id);
      // Refused before anything is logged, like the real API: a cursor is an athlete id.
      const { cursor } = request.query;
      if (cursor !== undefined && !UUID.test(cursor)) {
        throw httpError(400, 'Invalid cursor. Start again from the first page.');
      }
      const page = deckPage(world, list, u, request.query);
      logDeckSearch(u, list, page.items.length);
      return page;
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
      const u = recruiter(request);
      const { id, athleteId } = request.params;
      const list = world.lists.find((l) => l.id === id);
      const access = list
        ? listAccess(u, { companyId: list.companyId, ownerId: list.ownerId })
        : 'none';
      if (!list || access === 'none') throw httpError(404, 'No such list');
      const eligible = inDeck(world, list, athleteId, u);
      logDeckSearch(u, list, Number(eligible));
      const problem = deckDecisionProblem(access, eligible);
      if (problem) throw httpError(problem.status, problem.message);
      world.track(u.id, {
        name: request.body.decision === 'save' ? 'list.athlete_saved' : 'list.athlete_passed',
        subjectId: athleteId,
        properties: { listId: id },
      });
      const now = new Date().toISOString();
      if (request.body.decision === 'save') {
        list.entries.push({ id: world.newId(), athleteId, addedById: u.id, addedAt: now });
        touch(list);
      } else {
        list.passes.push({ athleteId, recruiterId: u.id, createdAt: now });
      }
      return reply.status(204).send();
    },
  );
};
