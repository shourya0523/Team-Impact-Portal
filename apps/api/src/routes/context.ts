// =============================================================================================
// Shared context for the real (database) routes: who is asking, role checks, and paging.
//
// The real twin of `src/mock/routes/context.ts`. Every area module (`routes/<area>.ts`) gets a
// `RealRouteDeps` from the registry (`routes/index.ts`) and uses these instead of reading cookies
// or the session itself:
//
//   const { viewer, requireRole } = deps.guards;
//   app.get('/me', async (request) => toMe(await viewer(request)));
//   app.get('/staff/teams', async (request) => { await requireRole(request, 'staff'); ... });
//
// Refusals and messages are the mock's, word for word, so clients see the same errors on both:
// 401 "Sign in first", 403 for a suspended company, 403 for a suspended account, 403 for a role.
// The real API adds one the mock doesn't have: 403 `two_factor_required` for a recruiter who hasn't
// set up two-factor sign-in (the mock has no second factor; its recruiters count as set up).
// =============================================================================================
import { and, eq, gt } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Actor, Role } from '@team-impact/contracts';
import type { Db } from '../db/client';
import { authSessions, communities, memberships, orgs, users } from '../db/schema';
import { type Authenticate, TWO_FACTOR_REQUIRED } from '../identity/session';
import { httpError } from '../zod';

export { httpError };
export { paginate, type PageQuery, type Page } from './paginate';

/** The messages the mock guards use (`src/mock/routes/context.ts`). Keep them identical. */
export const GUARD_MESSAGES = {
  signIn: 'Sign in first',
  companySuspended: 'Your company’s access is suspended. Contact Team Impact.',
  accountSuspended: 'Your account is suspended. Contact Team Impact.',
  role: 'Not available for your role',
} as const;

/**
 * The signed-in account, as the routes need it: the fields the mock's `MockUser` carries, from
 * `users`. `companyId` is the recruiter's org (`users.org_id`), null for everyone else.
 */
export interface Viewer {
  id: string;
  role: Role;
  firstName: string;
  lastName: string;
  email: string;
  /** ISO timestamp, like the mock's. */
  createdAt: string;
  /** Recruiters only: their company (`orgs.id`). */
  companyId: string | null;
  /** Recruiter job title (`users.job_title`), the mock's `title`. */
  title: string | null;
  collegeId: string | null;
}

export interface ViewerOptions {
  /**
   * Let in a recruiter who hasn't set up two-factor sign-in yet. Only `GET /me` does, so the
   * portal can see that and send them to set it up; every other route refuses them.
   */
  beforeTwoFactor?: boolean;
}

export interface Guards {
  /**
   * The signed-in, allowed account, or throws 401/403 with the mock's message. A recruiter without
   * two-factor sign-in gets 403 `two_factor_required` (identity/two-factor.ts).
   */
  viewer: (request: FastifyRequest, options?: ViewerOptions) => Promise<Viewer>;
  /** `viewer`, then 403 "Not available for your role" unless their role is one of `roles`. */
  requireRole: (request: FastifyRequest, ...roles: Role[]) => Promise<Viewer>;
}

/** Better Auth's session cookie (`cookiePrefix: 'ti'`); `__Secure-` in production over HTTPS. */
const SESSION_COOKIES = ['ti.session_token', '__Secure-ti.session_token'];

/**
 * The session token in the request's cookie, unverified. Only used to explain a refusal (which
 * account was blocked); `authenticate` alone decides whether the request is signed in. The cookie
 * value is `<token>.<signature>`, and the token is the random secret that names the session row.
 */
const sessionToken = (request: FastifyRequest): string | null => {
  for (const name of SESSION_COOKIES) {
    const raw = request.cookies?.[name];
    if (!raw) continue;
    let value: string;
    try {
      value = decodeURIComponent(raw);
    } catch {
      return null;
    }
    const token = value.split('.')[0];
    if (token) return token;
  }
  return null;
};

const viewerColumns = {
  id: users.id,
  role: users.userType,
  firstName: users.firstName,
  lastName: users.lastName,
  email: users.email,
  createdAt: users.createdAt,
  companyId: users.orgId,
  title: users.jobTitle,
  collegeId: users.collegeId,
  status: users.status,
  deletedAt: users.deletedAt,
  orgStatus: orgs.status,
};

const toViewer = (row: Omit<Viewer, 'createdAt'> & { createdAt: Date }): Viewer => ({
  id: row.id,
  role: row.role,
  firstName: row.firstName,
  lastName: row.lastName,
  email: row.email,
  createdAt: row.createdAt.toISOString(),
  companyId: row.companyId,
  title: row.title,
  collegeId: row.collegeId,
});

export interface GuardDeps {
  db: Db;
  /** The real session check (`app.authenticate`, identity/session.ts). */
  authenticate: Authenticate;
}

export const realGuards = ({ db, authenticate }: GuardDeps): Guards => {
  const selectViewer = () =>
    db.select(viewerColumns).from(users).leftJoin(orgs, eq(orgs.id, users.orgId));

  const viewer = async (
    request: FastifyRequest,
    { beforeTwoFactor = false }: ViewerOptions = {},
  ): Promise<Viewer> => {
    // Read who the cookie names before `authenticate`, which deletes a blocked account's sessions,
    // so a suspension can be explained with the mock's 403 rather than a bare 401.
    const token = sessionToken(request);
    const [named] = token
      ? await db
          .select(viewerColumns)
          .from(authSessions)
          .innerJoin(users, eq(users.id, authSessions.userId))
          .leftJoin(orgs, eq(orgs.id, users.orgId))
          .where(and(eq(authSessions.token, token), gt(authSessions.expiresAt, new Date())))
      : [];

    const session = await authenticate(request);
    if (session) {
      if (session.twoFactorPending && !beforeTwoFactor) {
        throw httpError(
          TWO_FACTOR_REQUIRED.status,
          TWO_FACTOR_REQUIRED.message,
          TWO_FACTOR_REQUIRED.code,
        );
      }
      if (named && named.id === session.id) return toViewer(named);
      const [row] = await selectViewer().where(eq(users.id, session.id));
      if (row) return toViewer(row);
      throw httpError(401, GUARD_MESSAGES.signIn);
    }

    // A deleted account reads as no account at all (docs/auth.md).
    if (named && !named.deletedAt) {
      // Same order as the mock: the company first, then the account (PRD §9).
      if (named.role === 'recruiter' && named.orgStatus !== 'active') {
        throw httpError(403, GUARD_MESSAGES.companySuspended);
      }
      if (named.status !== 'active') throw httpError(403, GUARD_MESSAGES.accountSuspended);
    }
    throw httpError(401, GUARD_MESSAGES.signIn);
  };

  const requireRole = async (request: FastifyRequest, ...roles: Role[]) => {
    const u = await viewer(request);
    if (!roles.includes(u.role)) throw httpError(403, GUARD_MESSAGES.role);
    return u;
  };

  return { viewer, requireRole };
};

/**
 * The teams `userId` is on now: their memberships of team communities, any season. The real
 * `MockWorld.teamIdsOf`.
 */
export const teamIdsOf = async (db: Db, userId: string): Promise<string[]> => {
  const rows = await db
    .selectDistinct({ teamId: communities.teamId })
    .from(memberships)
    .innerJoin(communities, eq(communities.id, memberships.communityId))
    .where(and(eq(memberships.userId, userId), eq(communities.kind, 'team')));
  return rows.flatMap((r) => (r.teamId ? [r.teamId] : []));
};

/**
 * The `Actor` that `can()` (`@team-impact/contracts` policy) decides for. The real
 * `actorOf` in `src/mock/policy.ts`.
 */
export const actorOf = async (db: Db, v: Viewer): Promise<Actor> => ({
  id: v.id,
  role: v.role,
  teamIds: await teamIdsOf(db, v.id),
  companyId: v.companyId,
});
