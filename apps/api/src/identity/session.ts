// =============================================================================================
// "Who is making this request?" for every real (non-mock) route.
//
// `Authenticate` is the seam the rest of the API uses (the upload routes, DELETE /me, …): a
// signed-in, allowed account, or null (answer 401). There is no dev-header or other stand-in.
//
// The session comes from Better Auth (cookie in browsers, the Expo app's stored cookie on phones),
// then the account is re-checked against the database, so a suspension, a deletion or a recruiter's
// company being suspended takes effect on the very next request. A blocked account's sessions are
// deleted there and then, so Better Auth's own endpoints (get-session) agree it is signed out.
// =============================================================================================
import { fromNodeHeaders } from 'better-auth/node';
import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Db } from '../db/client';
import * as schema from '../db/schema';
import { type Auth, signInBlock } from './auth';
import type { AccountType } from './signup-rules';
import { requiresTwoFactor } from './two-factor';

export interface SessionUser {
  id: string;
  userType: AccountType;
  /**
   * A recruiter found with two-factor sign-in off. Recruiters always have it (two-factor.ts, and
   * the database's users_recruiter_two_factor_check), so this is a safety net: they may read
   * `GET /me` and nothing else. Routes refuse them with 403 `two_factor_required`.
   */
  twoFactorPending: boolean;
}

/** The refusal for `SessionUser.twoFactorPending`; the guards (routes/context.ts) use it too. */
export const TWO_FACTOR_REQUIRED = {
  status: 403,
  code: 'two_factor_required',
  message: 'Two-factor sign-in is off for this account. Contact Team Impact to turn it back on.',
} as const;

export type Authenticate = (request: FastifyRequest) => Promise<SessionUser | null>;

export const sessionAuth =
  (auth: Auth, db: Db): Authenticate =>
  async (request) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!session) return null;

    const [row] = await db
      .select({
        status: schema.users.status,
        deletedAt: schema.users.deletedAt,
        userType: schema.users.userType,
        orgStatus: schema.orgs.status,
        twoFactorEnabled: schema.users.twoFactorEnabled,
      })
      .from(schema.users)
      .leftJoin(schema.orgs, eq(schema.orgs.id, schema.users.orgId))
      .where(eq(schema.users.id, session.user.id));
    if (signInBlock(row)) {
      await db.delete(schema.authSessions).where(eq(schema.authSessions.userId, session.user.id));
      return null;
    }

    return {
      id: session.user.id,
      userType: row!.userType,
      twoFactorPending: requiresTwoFactor(row!.userType) && !row!.twoFactorEnabled,
    };
  };
