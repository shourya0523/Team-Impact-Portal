import { and, eq, ne, sql } from 'drizzle-orm';
import { Community, consentFlags, CreateCommunityRequest, IdParams } from '@team-impact/contracts';
import { BLOCKED_MESSAGE, screenNew, settleScreen, statusOf } from '../community/publish';
import { ctxFor, loadCommunities, seenCommunity, shapeCommunity } from '../community/rows';
import type { Db } from '../db/client';
import { communities, communityJoinRequests, consentRecords, memberships } from '../db/schema';
import { createRefusal, leaveProblem } from '../policy';
import type { ZodApp } from '../zod';
import { httpError } from './context';
import type { RealRouteDeps } from './deps';

const NAME_TAKEN = 'A community with that name already exists';

/** Postgres's unique-violation code, from either driver (possibly wrapped by Drizzle). */
const isUniqueViolation = (e: unknown): boolean => {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === '23505' || err?.cause?.code === '23505';
};

/**
 * Names are unique per kind, ignoring case; held names count, removed ones don't. The database's
 * `communities_kind_name_key` index says the same (migration 0009), so a race still ends in 409.
 */
const nameTaken = async (db: Db, kind: 'interest' | 'medical', name: string) => {
  const [hit] = await db
    .select({ id: communities.id })
    .from(communities)
    .where(
      and(
        eq(communities.kind, kind),
        ne(communities.status, 'removed'),
        sql`lower(${communities.name}) = lower(${name.trim()})`,
      ),
    )
    .limit(1);
  return !!hit;
};

/**
 * Real routes for creating and leaving communities (migration phase 4, docs/real-api-migration.md).
 * Twin of `src/mock/routes/community-create.ts`: same paths, contracts, status codes and messages.
 */
export const registerCommunityCreateRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, flags, guards, screen } = deps;

  app.post(
    '/communities',
    { schema: { body: CreateCommunityRequest, response: { 201: Community } } },
    async (request, reply) => {
      const ctx = await ctxFor(db, await guards.viewer(request), flags);
      const { kind, name, about } = request.body;
      // With the medical switch off the kind doesn't exist anywhere (PRD §11): a 400, not a 403.
      const refused = createRefusal(ctx.actor, kind, flags.medicalCommunities);
      if (refused) throw httpError(refused.status, refused.message);
      // Checked before screening, so a taken name isn't sent out, and again after it: another
      // request may have taken the name while this one waited on the screen.
      if (await nameTaken(db, kind, name)) throw httpError(409, NAME_TAKEN);
      // Name and description are screened like posts; staff's own skip the screen.
      const verdict = await screenNew(screen, ctx.viewer.role, { text: `${name}\n${about}` });
      if (await nameTaken(db, kind, name)) throw httpError(409, NAME_TAKEN);

      let id: string;
      try {
        id = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(communities)
            .values({
              kind,
              name,
              about,
              private: request.body.private,
              official: false,
              status: statusOf(verdict),
              createdBy: ctx.viewer.id,
            })
            .returning({ id: communities.id });
          // The creator joins at once and stays (PRD §11).
          await tx
            .insert(memberships)
            .values({ userId: ctx.viewer.id, communityId: created!.id, source: 'signup' });
          await settleScreen(
            tx,
            flags,
            { kind: 'community', id: created!.id },
            `${name}: ${about}`,
            verdict,
          );
          return created!.id;
        });
      } catch (e) {
        if (isUniqueViolation(e)) throw httpError(409, NAME_TAKEN);
        throw e;
      }
      if (verdict.outcome === 'block') throw httpError(422, BLOCKED_MESSAGE);
      const [created] = await loadCommunities(ctx, eq(communities.id, id));
      return reply.status(201).send(await shapeCommunity(ctx, created!));
    },
  );

  app.post(
    '/communities/:id/leave',
    { schema: { params: IdParams, response: { 200: Community } } },
    async (request) => {
      const ctx = await ctxFor(db, await guards.viewer(request), flags);
      const s = await seenCommunity(ctx, request.params.id);
      const problem = leaveProblem(
        { kind: s.row.kind, createdById: s.row.createdBy },
        ctx.viewer.id,
      );
      if (problem) throw httpError(400, problem);
      await db.transaction(async (tx) => {
        // Leaving ends any "findable through this community" opt-in, so record it going off.
        if (s.mine?.recruiterSearchOptIn) {
          await tx.insert(consentRecords).values({
            userId: ctx.viewer.id,
            flag: consentFlags.findableIn(s.row.id),
            value: false,
          });
        }
        await tx
          .delete(memberships)
          .where(and(eq(memberships.userId, ctx.viewer.id), eq(memberships.communityId, s.row.id)));
        await tx
          .delete(communityJoinRequests)
          .where(
            and(
              eq(communityJoinRequests.userId, ctx.viewer.id),
              eq(communityJoinRequests.communityId, s.row.id),
              eq(communityJoinRequests.status, 'pending'),
            ),
          );
      });
      return shapeCommunity(ctx, await seenCommunity(ctx, s.row.id));
    },
  );
};
