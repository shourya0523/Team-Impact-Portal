import { and, eq, ne, sql } from 'drizzle-orm';
import {
  CreateListRequest,
  IdParams,
  ListAthleteParams,
  ListEntryParams,
  RecruiterList,
  RecruiterListDetail,
  RecruiterNote,
  SetListNoteRequest,
  UpdateListRequest,
} from '@team-impact/contracts';
import type { Db } from '../db/client';
import { recruiterNotes, shortlistEntries, shortlists } from '../db/schema';
import { track } from '../events-log';
import { listAccess, listNameKey } from '../policy';
import type { ZodApp } from '../zod';
import { httpError, type Viewer } from './context';
import type { RealRouteDeps } from './deps';
import {
  companyList,
  type ListRow,
  listDetail,
  listSummaries,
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

  const touch = (tx: Db, list: ListRow) =>
    tx.update(shortlists).set({ updatedAt: new Date() }).where(eq(shortlists.id, list.id));

  /** The list again after a write, as `u` sees it. */
  const reread = async (u: Viewer, id: string) => listDetail(db, u, await companyList(db, u, id));

  app.post(
    '/lists',
    { schema: { body: CreateListRequest, response: { 201: RecruiterList } } },
    async (request, reply) => {
      const u = await recruiter(request);
      if (!u.companyId) throw httpError(404, 'No such list');
      if (await nameTaken(u, request.body.name)) {
        throw httpError(409, 'Your company has a list by that name');
      }
      const [created] = await db
        .insert(shortlists)
        .values({
          orgId: u.companyId,
          name: request.body.name,
          color: request.body.color,
          note: request.body.note || null,
          createdBy: u.id,
        })
        .returning({ id: shortlists.id });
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
        throw httpError(409, 'Your company has a list by that name');
      }
      await db
        .update(shortlists)
        .set({
          ...(b.name !== undefined ? { name: b.name } : {}),
          ...(b.color !== undefined ? { color: b.color } : {}),
          ...(b.note !== undefined ? { note: b.note || null } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(shortlists.id, list.id), eq(shortlists.orgId, list.orgId)));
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
};
