import { Community, consentFlags, CreateCommunityRequest, IdParams } from '@team-impact/contracts';
import { createRefusal, leaveProblem, sameCommunityName } from '../../policy';
import type { ZodApp } from '../../zod';
import { BLOCKED_MESSAGE, screenNew, settleScreen, statusOf } from '../activity';
import type { MockCommunity } from '../fixtures';
import { actorOf } from '../policy';
import type { MockWorld } from '../world';
import { httpError, type Guards } from './context';
import { seenCommunity } from './posts';

/** Creating an interest community (general or care & resources, always open), and leaving one. */
export const registerCommunityCreateRoutes = (
  app: ZodApp,
  world: MockWorld,
  { viewer }: Guards,
) => {
  app.post(
    '/communities',
    { schema: { body: CreateCommunityRequest, response: { 201: Community } } },
    async (request, reply) => {
      const u = viewer(request);
      const { kind, category, name, about } = request.body;
      const refused = createRefusal(actorOf(world, u), kind);
      if (refused) throw httpError(refused.status, refused.message);
      // Names are unique per kind, ignoring case; held names count, removed ones don't.
      const refuseTaken = () => {
        const taken = world.communities.some(
          (c) => c.kind === kind && c.moderation !== 'removed' && sameCommunityName(c.name, name),
        );
        if (taken) throw httpError(409, 'A community with that name already exists');
      };
      // Checked before screening, so a taken name isn't sent out, and again after it: another
      // request may have taken the name while this one waited on the screen.
      refuseTaken();
      const verdict = await screenNew(world, u, { text: `${name}\n${about}` });
      refuseTaken();
      const now = new Date().toISOString();
      const created: MockCommunity = {
        id: world.newId(),
        kind: 'interest',
        category,
        official: false,
        name,
        about,
        // Name and description are screened like posts; while held, only staff and the
        // creator see it. Staff's own skip the screen and publish at once (`screenNew`).
        moderation: statusOf(verdict),
        createdAt: now,
        createdById: u.id,
        members: [{ userId: u.id, joinedAt: now, recruiterSearchOptIn: false }],
      };
      world.communities.push(created);
      settleScreen(world, { kind: 'community', id: created.id }, `${name}: ${about}`, verdict);
      if (verdict.outcome === 'block') throw httpError(422, BLOCKED_MESSAGE);
      return reply.status(201).send(world.community(created, u));
    },
  );

  app.post(
    '/communities/:id/leave',
    { schema: { params: IdParams, response: { 200: Community } } },
    async (request) => {
      const u = viewer(request);
      const c = seenCommunity(world, u, request.params.id);
      const problem = leaveProblem(
        { kind: c.kind, createdById: 'createdById' in c ? c.createdById : null },
        u.id,
      );
      if (problem) throw httpError(400, problem);
      if (c.kind !== 'interest') return world.community(c, u);
      // Dropping the membership drops the recruiter opt-in with it; rejoining starts it off.
      // Leaving ends any "findable through this community" opt-in, so record it going off.
      world.recordConsent(
        u.id,
        consentFlags.findableIn(c.id),
        c.members.find((m) => m.userId === u.id)?.recruiterSearchOptIn ?? false,
        false,
      );
      c.members = c.members.filter((m) => m.userId !== u.id);
      return world.community(c, u);
    },
  );
};
