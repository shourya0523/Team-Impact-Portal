import argon2 from 'argon2';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AcceptCoachInviteBody,
  CONSENT_FLAGS,
  CoachInvitePreview,
  IdParams,
  InviteParams,
  Me,
  PendingRecruiter,
  QrCodeParams,
  QrCodePreview,
  QrJoinResult,
  QrShortCode,
  Recruiter,
} from '@team-impact/contracts';
import type { Db } from '../db/client';
import {
  authAccounts,
  children,
  coachInvites,
  consentRecords,
  joinCodes,
  joinRequests,
  teams,
  users,
} from '../db/schema';
import { findCoachInvite } from '../coach-invites';
import { track } from '../events-log';
import { inviteAcceptance, qrCodeProblem, scanAnswersRequest, scanRoleProblem } from '../policy';
import type { ZodApp } from '../zod';
import { GUARD_MESSAGES, httpError, type Viewer } from './context';
import type { RealRouteDeps } from './deps';
import { meOf } from './session';
import { addTeamMember, teamRow, teamSummaryOf, userSummaries } from './team-rows';

/** argon2id, 64 MiB / 3 passes / 4 lanes: the same settings Better Auth hashes with (identity/auth.ts). */
const ARGON2 = { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 4 } as const;

/** Better Auth's email sign-in, mounted by `identity/routes.ts`. */
const SIGN_IN_PATH = '/api/auth/sign-in/email';

/**
 * Real routes for joining without a coach's approval step (migration phase 1): team QR codes and
 * coach invites. Twin of `src/mock/routes/signup.ts`: same paths, contracts, status codes and
 * messages.
 *
 * Mock-only, and deliberately not here:
 *   - `POST /auth/sign-up`: Better Auth's `/api/auth/sign-up/email` signs people up, with the age
 *     and role rules in its create hook (`src/identity`), and email verification before sign-in.
 *   - `POST /auth/recruiter-sign-up`: also Better Auth's sign-up. Recruiters on a partner domain
 *     get an account straight away (after verifying their email); there is no pending queue.
 *   - `POST /auth/dev-sign-in`: the mock's password-free sign-in.
 * `GET /staff/recruiter-sign-ups` and its approve route stay registered so the portal's staff page
 * works, but with no pending queue the list is always empty and approving finds nothing.
 */
export const registerSignupRoutes = (app: ZodApp, { db, guards, links }: RealRouteDeps): void => {
  const { viewer, requireRole } = guards;

  /** The signed-in user, or null: invite and QR previews work signed out. */
  const maybeViewer = async (request: FastifyRequest): Promise<Viewer | null> => {
    try {
      return await viewer(request);
    } catch {
      return null;
    }
  };

  // Team QR codes: the fast lane -------------------------------------------------------------------

  /** A code by its token or its typed-in short code, with its team's status. */
  const findQrCode = async (tokenOrShortCode: string) => {
    const short = QrShortCode.safeParse(tokenOrShortCode);
    const [row] = await db
      .select({ code: joinCodes, teamStatus: teams.status })
      .from(joinCodes)
      .innerJoin(teams, eq(teams.id, joinCodes.teamId))
      .where(
        or(
          eq(joinCodes.code, tokenOrShortCode),
          short.success ? eq(joinCodes.shortCode, short.data) : undefined,
        ),
      )
      .limit(1);
    return row && { ...row.code, teamStatus: row.teamStatus };
  };

  /** A code anyone can still use (rules in `src/policy/team-join.ts`, shared with the mock). */
  const liveCode = async (tokenOrShortCode: string) => {
    const code = await findQrCode(tokenOrShortCode);
    const refused = qrCodeProblem(code);
    if (refused || !code) throw httpError(refused!.status, refused!.message);
    return code;
  };

  const teamSummary = async (teamId: string) => {
    const t = await teamRow(db, teamId);
    if (!t) throw httpError(404, 'No such team');
    return teamSummaryOf(t, links.apiUrl);
  };

  app.get(
    '/qr/:code',
    { schema: { params: QrCodeParams, response: { 200: QrCodePreview } } },
    async (request) => {
      const code = await liveCode(request.params.code);
      const [team, people] = await Promise.all([
        teamSummary(code.teamId),
        userSummaries(db, [code.createdBy]),
      ]);
      const sharedBy = code.createdBy ? people.get(code.createdBy) : undefined;
      // A code whose maker's account is gone isn't shown to coaches either.
      if (!sharedBy) throw httpError(404, 'That code isn’t a Team IMPACT team code');
      return { team, sharedBy, expiresAt: code.expiresAt.toISOString() };
    },
  );

  app.post(
    '/qr/:code/join',
    { schema: { params: QrCodeParams, response: { 201: QrJoinResult } } },
    async (request, reply) => {
      // Only people who could ask to join can scan in; coaches are invited, others never join.
      const u = await requireRole(request, 'athlete', 'parent', 'teen');
      const code = await liveCode(request.params.code);
      const refused = scanRoleProblem(u.role);
      if (refused) throw httpError(refused.status, refused.message);
      const joinedAt = new Date();
      await db.transaction(async (tx) => {
        // Lock order, as a coach's approval (team.ts) and deleteAccount: the account first, then
        // the team and code, then the waiting request, then the membership. A lock on a live
        // account: deleting it updates `deleted_at`, which this blocks, so a deletion running now
        // either commits first (refused here) or waits, then takes the person off the team with
        // their account. FOR NO KEY UPDATE, as a join request takes it (join.ts): the two take
        // turns, so a request can't land unseen while this adds the membership. It doesn't
        // conflict with the membership insert's foreign-key check. Already on the team rolls the
        // answer back.
        const [live] = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.id, u.id), isNull(users.deletedAt)))
          .for('no key update');
        if (!live) throw httpError(401, GUARD_MESSAGES.signIn);
        // The code's rules again, locked: the team row first (archiving updates it before it
        // revokes the team's codes), then the code (revoking updates it). An archive or a
        // revocation since the check above either commits first and refuses this, or waits.
        const [team] = await tx
          .select({ status: teams.status })
          .from(teams)
          .where(eq(teams.id, code.teamId))
          .for('share');
        const [still] = await tx
          .select()
          .from(joinCodes)
          .where(eq(joinCodes.id, code.id))
          .for('share');
        const late = qrCodeProblem(still && team && { ...still, teamStatus: team.status });
        if (late) throw httpError(late.status, late.message);
        await answerWaitingRequest(tx, u, code.teamId, joinedAt);
        const added = await addTeamMember(tx, {
          teamId: code.teamId,
          userId: u.id,
          role: u.role,
          source: 'join_code',
          joinedAt,
          joinCodeId: code.id,
        });
        if (!added) throw httpError(409, 'You’re already on this team');
        await track(tx, u.id, {
          name: 'qr_code.redeemed',
          properties: { teamId: code.teamId, qrCodeId: code.id },
        });
      });
      return reply
        .status(201)
        .send({ team: await teamSummary(code.teamId), joinedAt: joinedAt.toISOString() });
    },
  );

  // Coach invites ----------------------------------------------------------------------------------

  /**
   * An invite that can still be opened and accepted, or the mock's refusal for it: 404 for an
   * unknown token, 410 for one used, withdrawn or expired, or whose team is archived
   * (`findCoachInvite`, shared with the staff routes).
   */
  const openInvite = async (token: string) => {
    const found = await findCoachInvite(db, token);
    if (!found) throw httpError(404, 'No such invite');
    if (found.state !== 'valid' || found.problem) {
      const refused = found.problem ?? { status: 410, message: 'This invite can’t be used' };
      throw httpError(refused.status, refused.message);
    }
    return found.invite;
  };

  const accountFor = async (email: string) => {
    const [row] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = lower(${email})`)
      .limit(1);
    return row;
  };

  app.get(
    '/invites/:token',
    { schema: { params: InviteParams, response: { 200: CoachInvitePreview } } },
    async (request) => {
      const invite = await openInvite(request.params.token);
      const [team, people, account] = await Promise.all([
        teamSummary(invite.teamId),
        userSummaries(db, [invite.invitedBy]),
        accountFor(invite.email),
      ]);
      const invitedBy = invite.invitedBy ? people.get(invite.invitedBy) : undefined;
      // Invites whose sender's account is gone aren't listed for staff or coaches either.
      if (!invitedBy) throw httpError(404, 'No such invite');
      return {
        team,
        email: invite.email,
        invitedBy,
        expiresAt: invite.expiresAt.toISOString(),
        hasAccount: !!account,
      };
    },
  );

  app.post(
    '/invites/:token/accept',
    { schema: { params: InviteParams, body: AcceptCoachInviteBody, response: { 200: Me } } },
    async (request, reply) => {
      const invite = await openInvite(request.params.token);
      const signedIn = await maybeViewer(request);
      const fresh = request.body.newAccount;
      // Shared with the mock (`src/policy/team-join.ts`).
      const who = inviteAcceptance({
        inviteEmail: invite.email,
        signedIn,
        emailHasAccount: !!(await accountFor(invite.email)),
        newAccount: !!fresh,
      });
      if (typeof who === 'object') throw httpError(who.status, who.message);
      // Hashed before the transaction: argon2 takes a while and holds no rows.
      const passwordHash = fresh ? await argon2.hash(fresh.password, ARGON2) : null;

      const coachId = await db.transaction(async (tx) => {
        // Guarded, so two people racing to accept one invite can't both use it.
        const [used] = await tx
          .update(coachInvites)
          .set({ acceptedAt: new Date() })
          .where(
            and(
              eq(coachInvites.id, invite.id),
              isNull(coachInvites.acceptedAt),
              isNull(coachInvites.revokedAt),
            ),
          )
          .returning({ id: coachInvites.id });
        if (!used) throw httpError(410, 'This invite has already been used');

        let id: string;
        if (who === 'signed_in') {
          id = signedIn!.id;
        } else {
          // Made by the server, like staff accounts by script: Better Auth's sign-up hook (which
          // only lets athletes, parents, teens and recruiters sign themselves up) isn't involved.
          // The invite link went to this address, so it counts as verified.
          const now = new Date();
          const [created] = await tx
            .insert(users)
            .values({
              userType: 'coach',
              email: invite.email,
              emailVerified: true,
              emailVerifiedAt: now,
              firstName: fresh!.firstName,
              lastName: fresh!.lastName,
            })
            .returning({ id: users.id });
          id = created!.id;
          await tx.insert(authAccounts).values({
            userId: id,
            accountId: id,
            providerId: 'credential',
            password: passwordHash,
          });
          await tx.insert(consentRecords).values({
            userId: id,
            flag: CONSENT_FLAGS.terms,
            value: true,
            termsVersion: fresh!.termsVersion,
          });
          await track(tx, id, { name: 'user.signed_up', properties: { role: 'coach' } });
        }
        // Whoever sent the invite (staff or a coach) is who added them (C4).
        await addTeamMember(tx, {
          teamId: invite.teamId,
          userId: id,
          role: 'coach',
          source: 'coach_invite',
          addedBy: invite.invitedBy,
        });
        // A team's first coach makes it live: it shows in the join search from now on.
        await tx
          .update(teams)
          .set({ status: 'live' })
          .where(and(eq(teams.id, invite.teamId), eq(teams.status, 'invited')));
        // Who added whom (PRD §3): the inviter did, by sending the invite the new coach accepted.
        await track(tx, invite.invitedBy, {
          name: 'coach.added',
          subjectId: id,
          properties: { teamId: invite.teamId, via: 'invite', inviteId: invite.id },
        });
        return id;
      });

      if (who === 'new_account') await signIn(request, reply, invite.email, fresh!.password);
      const me = await meOf(db, coachId);
      if (!me) throw httpError(404, 'No such user');
      return me;
    },
  );

  // Recruiters -------------------------------------------------------------------------------------

  /**
   * Recruiters sign up through Better Auth and never wait for staff, so there is nothing to list
   * or approve. Kept so the portal's staff page answers as it does on the mock.
   */
  app.get(
    '/staff/recruiter-sign-ups',
    { schema: { response: { 200: z.array(PendingRecruiter) } } },
    async (request) => {
      await requireRole(request, 'staff');
      return [];
    },
  );

  app.post(
    '/staff/recruiter-sign-ups/:id/approve',
    { schema: { params: IdParams, response: { 200: Recruiter } } },
    async (request) => {
      await requireRole(request, 'staff');
      throw httpError(404, 'No such sign-up');
    },
  );
};

/**
 * A scan answers the scanner's own waiting request for the team. A parent's request that adds
 * children stays with the coach: children only ever join through an approval.
 */
const answerWaitingRequest = async (db: Db, u: Viewer, teamId: string, at: Date) => {
  const waiting = await db
    .select({ id: joinRequests.id })
    .from(joinRequests)
    .where(
      and(
        eq(joinRequests.userId, u.id),
        eq(joinRequests.teamId, teamId),
        eq(joinRequests.status, 'pending'),
      ),
    )
    .orderBy(asc(joinRequests.id))
    .for('update');
  if (!waiting.length) return;
  const ids = waiting.map((r) => r.id);
  const kids = await db
    .select({ joinRequestId: children.joinRequestId })
    .from(children)
    .where(inArray(children.joinRequestId, ids));
  const answered = ids.filter((id) =>
    scanAnswersRequest({
      role: u.role,
      childCount: kids.filter((k) => k.joinRequestId === id).length,
    }),
  );
  if (!answered.length) return;
  await db
    .update(joinRequests)
    .set({ status: 'approved', decidedAt: at })
    .where(and(inArray(joinRequests.id, answered), eq(joinRequests.status, 'pending')));
};

/**
 * Signs a coach who just made their account in, through Better Auth's own email sign-in, so the
 * session and its cookie are exactly what signing in later gives. Its Set-Cookie headers are
 * copied onto this reply.
 */
const signIn = async (
  request: FastifyRequest,
  reply: FastifyReply,
  email: string,
  password: string,
) => {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  for (const key of ['origin', 'user-agent', 'referer'] as const) {
    const value = request.headers[key];
    if (typeof value === 'string') headers[key] = value;
  }
  const res = await request.server.inject({
    method: 'POST',
    url: SIGN_IN_PATH,
    headers,
    remoteAddress: request.ip,
    payload: JSON.stringify({ email, password }),
  });
  if (res.statusCode !== 200) {
    request.log.warn({ status: res.statusCode }, 'coach invite: sign-in after accepting failed');
    return;
  }
  const cookies = res.headers['set-cookie'];
  for (const cookie of Array.isArray(cookies) ? cookies : cookies ? [cookies] : []) {
    reply.header('set-cookie', cookie);
  }
};
