import { z } from 'zod';
import {
  College,
  CreateJoinRequest,
  FindTeamsQuery,
  IdParams,
  JoinRequest,
  searchFilters,
  TeamSummary,
} from '@team-impact/contracts';
import type { ZodApp } from '../../zod';
import { summaryOf } from '../fixtures';
import { joinRequestProblem } from '../../policy';
import { pendingChildren } from '../signup';
import { isTeamLive, withdrawJoinRequest } from '../team';
import type { MockWorld } from '../world';
import { httpError, type Guards } from './context';

/** Joining a team: colleges, teams, join requests. */
export const registerJoinRoutes = (
  app: ZodApp,
  world: MockWorld,
  { viewer, requireRole }: Guards,
) => {
  app.get('/colleges', { schema: { response: { 200: z.array(College) } } }, async (request) => {
    viewer(request);
    return world.colleges;
  });

  app.get(
    '/teams',
    { schema: { querystring: FindTeamsQuery, response: { 200: z.array(TeamSummary) } } },
    async (request) => {
      const u = viewer(request);
      const { collegeId, sport } = request.query;
      const teams = world.teams
        .filter(
          (t) =>
            isTeamLive(world, t.id) &&
            t.college.id === collegeId &&
            (!sport || t.sport.toLowerCase() === sport.toLowerCase()),
        )
        .map((t) => world.teamSummary(t.id));
      world.track(u.id, {
        name: 'search.run',
        properties: {
          searchId: world.newId(),
          surface: 'teams',
          filters: searchFilters(request.query),
          resultCount: teams.length,
        },
      });
      return teams;
    },
  );

  /**
   * One live team as the join screen shows it: its own name, colour and logo, so a link never has
   * to carry them. Anyone signed in; teams still waiting on their first coach are not found.
   */
  app.get(
    '/teams/:id',
    { schema: { params: IdParams, response: { 200: TeamSummary } } },
    async (request) => {
      viewer(request);
      const { id } = request.params;
      if (!isTeamLive(world, id)) throw httpError(404, 'We couldn’t find that team');
      return world.teamSummary(id);
    },
  );

  app.post(
    '/join-requests',
    { schema: { body: CreateJoinRequest, response: { 201: JoinRequest } } },
    async (request, reply) => {
      const u = requireRole(request, 'athlete', 'parent', 'teen');
      const body = request.body;
      const team = world.teams.find((t) => t.id === body.teamId && isTeamLive(world, t.id));
      // The rules are shared with the real route (`src/policy/team-join.ts`).
      const refused = joinRequestProblem({
        accountRole: u.role,
        requestRole: body.role,
        teamLive: !!team,
        onTeam: world.teamIdsOf(u.id).includes(body.teamId),
        // A parent already on the team can still ask the coach to add their children.
        addingChildren: body.role === 'parent' && (body.children?.length ?? 0) > 0,
        pendingForTeam: world.joinRequests.some(
          (r) => r.requester.id === u.id && r.teamId === body.teamId && r.status === 'pending',
        ),
        ...(body.role === 'athlete' ? { classYear: body.classYear } : {}),
      });
      if (refused || !team) throw httpError(refused!.status, refused!.message);
      const base = {
        id: world.newId(),
        teamId: team.id,
        requester: summaryOf(u),
        status: 'pending' as const,
        createdAt: new Date().toISOString(),
        decidedAt: null,
      };
      // Children are kept as first name, last initial and age: never a birth date or account.
      const created: JoinRequest =
        body.role === 'parent'
          ? {
              ...base,
              role: 'parent',
              relationship: body.relationship,
              children: pendingChildren(body.children),
            }
          : body.role === 'athlete'
            ? { ...base, role: 'athlete', classYear: body.classYear }
            : { ...base, role: 'teen' };
      world.joinRequests.push(created);
      world.track(u.id, {
        name: 'join_request.created',
        properties: { joinRequestId: created.id, teamId: team.id, role: created.role },
      });
      return reply.status(201).send(created);
    },
  );

  /** The requester withdraws their own request to team :id while it still waits on the coach. */
  app.delete(
    '/teams/:id/join-request',
    { schema: { params: IdParams } },
    async (request, reply) => {
      const u = requireRole(request, 'athlete', 'parent', 'teen');
      const result = withdrawJoinRequest(world, u, request.params.id);
      if ('error' in result) throw httpError(result.status, result.error);
      world.track(u.id, {
        name: 'join_request.withdrawn',
        properties: { joinRequestId: result.request.id, teamId: request.params.id },
      });
      return reply.status(204).send();
    },
  );
  // Coaches decide in routes/team.ts (`POST /join-requests/:id/decision`).
};
