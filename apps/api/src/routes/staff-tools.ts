import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { IdParams, ModerationLogEntry, Recruiter, SuspendedUser } from '@team-impact/contracts';
import { users } from '../db/schema';
import type { ZodApp } from '../zod';
import { httpError } from './context';
import type { RealRouteDeps } from './deps';
import {
  findPerson,
  moderationLog,
  summaries,
  suspend,
  suspendedUsers,
  unsuspend,
} from './staff-support';

/**
 * Real routes for this area (migration phase 8): suspending and restoring recruiters, the
 * suspended-accounts list and the moderation log. Twin of `src/mock/routes/staff-tools.ts`.
 * Suspension is `users.status` plus a `moderation_actions` row, never a table of its own.
 *
 * Not ported: `POST /staff/recruiter-sign-ups/:id/decline`. The mock queues recruiter sign-ups
 * for staff approval, but Better Auth admits a recruiter on a registered company domain once their
 * email is verified (docs/real-api-migration.md, "signup.pendingRecruiters": decided in phase 1).
 */
export const registerStaffToolsRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db } = deps;
  const { requireRole } = deps.guards;

  const recruiters = async (onlyId?: string) => {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        title: users.jobTitle,
        companyId: users.orgId,
        status: users.status,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(
        and(
          eq(users.userType, 'recruiter'),
          isNotNull(users.orgId),
          isNull(users.deletedAt),
          onlyId ? eq(users.id, onlyId) : undefined,
        ),
      )
      .orderBy(asc(users.lastName), asc(users.id));
    const who = await summaries(
      db,
      rows.map((r) => r.id),
    );
    return rows.flatMap((r) => {
      const user = who.get(r.id);
      return user
        ? [
            {
              user,
              email: r.email,
              title: r.title,
              companyId: r.companyId!,
              suspended: r.status === 'suspended',
              joinedAt: r.createdAt.toISOString(),
            },
          ]
        : [];
    });
  };

  app.get(
    '/staff/recruiters',
    { schema: { response: { 200: z.array(Recruiter) } } },
    async (request) => {
      await requireRole(request, 'staff');
      return recruiters();
    },
  );

  const findRecruiter = async (id: string) => {
    const u = await findPerson(db, id);
    if (!u || u.role !== 'recruiter') throw httpError(404, 'No such recruiter');
    return u;
  };

  app.post(
    '/staff/recruiters/:id/suspend',
    { schema: { params: IdParams, response: { 200: Recruiter } } },
    async (request) => {
      const staff = await requireRole(request, 'staff');
      const u = await findRecruiter(request.params.id);
      const refused = await suspend(db, staff.id, u);
      if (refused) throw httpError(refused.status, refused.message);
      return (await recruiters(u.id))[0]!;
    },
  );

  app.post(
    '/staff/recruiters/:id/restore',
    { schema: { params: IdParams, response: { 200: Recruiter } } },
    async (request) => {
      const staff = await requireRole(request, 'staff');
      const u = await findRecruiter(request.params.id);
      await unsuspend(db, staff.id, u);
      return (await recruiters(u.id))[0]!;
    },
  );

  app.get(
    '/staff/suspended-users',
    { schema: { response: { 200: z.array(SuspendedUser) } } },
    async (request) => {
      await requireRole(request, 'staff');
      return suspendedUsers(db);
    },
  );

  app.post(
    '/staff/users/:id/unsuspend',
    { schema: { params: IdParams, response: { 200: z.array(SuspendedUser) } } },
    async (request) => {
      const staff = await requireRole(request, 'staff');
      const u = await findPerson(db, request.params.id);
      if (!u || !(await unsuspend(db, staff.id, u))) {
        throw httpError(404, 'That account isn’t suspended');
      }
      return suspendedUsers(db);
    },
  );

  app.get(
    '/staff/moderation/log',
    { schema: { response: { 200: z.array(ModerationLogEntry) } } },
    async (request) => {
      await requireRole(request, 'staff');
      return moderationLog(db);
    },
  );
};
