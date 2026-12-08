import { and, desc, eq, sql } from 'drizzle-orm';
import {
  AcceptTermsRequest,
  canBeTeamImpactAlum,
  canOfferMentoringOrHiring,
  CONSENT_FLAGS,
  CURRENT_TERMS_VERSION,
  Me,
  mustAcceptTerms,
  requiresTwoFactor,
  SignOutRequest,
  TermsStatus,
  UpdateMeRequest,
  withDefaults,
} from '@team-impact/contracts';
import type { Db } from '../db/client';
import { authSessions, authTwoFactors, consentRecords, deviceTokens, users } from '../db/schema';
import { termsAcceptProblem, termsFlags } from '../policy';
import { renameInNotifications } from '../notify';
import type { ZodApp } from '../zod';
import { renameCardDraft } from './cards';
import { httpError, teamIdsOf } from './context';
import type { RealRouteDeps } from './deps';
import { summaryOf } from './team-rows';

/** Better Auth's session cookie (`cookiePrefix: 'ti'`); `__Secure-` in production over HTTPS. */
const SESSION_COOKIES = ['ti.session_token', '__Secure-ti.session_token'] as const;

/**
 * The signed-in account as `Me`: their summary, email, teams, notification switches (stored
 * choices over the defaults) and when they joined. Shared with any route that answers `Me`
 * (`PUT /me/notification-prefs` in the notifications area). Undefined for an unknown id.
 */
export const meOf = async (db: Db, userId: string): Promise<Me | undefined> => {
  const [u] = await db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      userType: users.userType,
      image: users.image,
      email: users.email,
      notificationPrefs: users.notificationPrefs,
      createdAt: users.createdAt,
      twoFactorEnabled: users.twoFactorEnabled,
      openToMentoring: users.openToMentoring,
      openToHiring: users.openToHiring,
      teamImpactAlum: users.teamImpactAlum,
    })
    .from(users)
    .where(eq(users.id, userId));
  if (!u) return undefined;
  return {
    ...summaryOf(u),
    email: u.email,
    teamIds: await teamIdsOf(db, u.id),
    notificationPrefs: withDefaults(u.notificationPrefs),
    createdAt: u.createdAt.toISOString(),
    twoFactorEnabled: u.twoFactorEnabled,
    twoFactorRequired: requiresTwoFactor(u.userType),
    openToMentoring: u.openToMentoring,
    openToHiring: u.openToHiring,
    teamImpactAlum: u.teamImpactAlum,
    authenticatorEnabled: await hasAuthenticator(db, u.id),
  };
};

/** Whether the account has a confirmed authenticator app (an optional extra to emailed codes). */
const hasAuthenticator = async (db: Db, userId: string) => {
  const [row] = await db
    .select({ verified: authTwoFactors.verified })
    .from(authTwoFactors)
    .where(eq(authTwoFactors.userId, userId));
  return row?.verified === true;
};

/** The version of `userId`'s latest terms acceptance, or null if none is on record. */
export const latestTermsVersion = async (db: Db, userId: string): Promise<string | null> => {
  const [row] = await db
    .select({ version: consentRecords.termsVersion })
    .from(consentRecords)
    .where(
      and(
        eq(consentRecords.userId, userId),
        eq(consentRecords.flag, CONSENT_FLAGS.terms),
        eq(consentRecords.value, true),
      ),
    )
    .orderBy(desc(consentRecords.createdAt), desc(consentRecords.id))
    .limit(1);
  return row?.version ?? null;
};

/**
 * Real routes for the session area (migration phase 1, docs/real-api-migration.md): the signed-in
 * user, editing their plain profile, the terms gate and sign-out. Twin of
 * `src/mock/routes/session.ts`: same paths, contracts, status codes and messages.
 *
 * Mock-only: `POST /auth/dev-sign-in`. The real API signs in through Better Auth
 * (`POST /api/auth/sign-in/email`, docs/auth.md).
 */
export const registerSessionRoutes = (app: ZodApp, { db, guards }: RealRouteDeps): void => {
  const { viewer } = guards;

  const me = async (userId: string) => {
    const found = await meOf(db, userId);
    if (!found) throw httpError(401, 'Sign in first');
    return found;
  };

  /**
   * Ends this session and, when the app sends its push token, stops pushes to this phone. Holding
   * the token is proof of the phone, so this works without a session: a suspended or expired user
   * can still stop pushes to the phone they're signing out of. Better Auth's own
   * `POST /api/auth/sign-out` ends the session too; this one also drops the phone.
   */
  app.post('/auth/sign-out', { schema: { body: SignOutRequest } }, async (request, reply) => {
    const token = request.body?.token;
    if (token) await db.delete(deviceTokens).where(eq(deviceTokens.token, token));
    for (const name of SESSION_COOKIES) {
      const raw = request.cookies?.[name];
      if (raw) {
        let session: string | undefined;
        try {
          session = decodeURIComponent(raw).split('.')[0];
        } catch {
          session = undefined;
        }
        if (session) await db.delete(authSessions).where(eq(authSessions.token, session));
      }
      reply.clearCookie(name, { path: '/' });
    }
    return reply.status(204).send();
  });

  // Read even by a recruiter whose two-factor sign-in is somehow off (the `two_factor_required`
  // safety net, routes/context.ts), so the portal can say why nothing else loads.
  app.get('/me', { schema: { response: { 200: Me } } }, async (request) =>
    me((await viewer(request, { beforeTwoFactor: true })).id),
  );

  /**
   * The owner edits their plain profile (name, notification switches) and their community flags:
   * open to mentoring and hiring (adults but staff), Team IMPACT alum (everyone but staff). Role,
   * team and company aren't editable: the contract doesn't accept them. Card names come from
   * `users`, so a rename reaches the card with no second write.
   */
  app.patch(
    '/me',
    { schema: { body: UpdateMeRequest, response: { 200: Me } } },
    async (request) => {
      const u = await viewer(request);
      const { firstName, lastName, notificationPrefs } = request.body;
      const { openToMentoring, openToHiring, teamImpactAlum } = request.body;
      // Checked before anything changes, so a refused request changes nothing (the mock's words;
      // users_open_to_check and users_team_impact_alum_check back this up).
      const offers = openToMentoring !== undefined || openToHiring !== undefined;
      if (offers && !canOfferMentoringOrHiring(u.role)) {
        throw httpError(403, 'Only adults can offer mentoring or hiring');
      }
      if (teamImpactAlum !== undefined && !canBeTeamImpactAlum(u.role)) {
        throw httpError(403, 'Staff accounts can’t be marked as Team IMPACT alumni');
      }
      const prefs = notificationPrefs && Object.keys(notificationPrefs).length;
      const flags = {
        ...(openToMentoring !== undefined ? { openToMentoring } : {}),
        ...(openToHiring !== undefined ? { openToHiring } : {}),
        ...(teamImpactAlum !== undefined ? { teamImpactAlum } : {}),
      };
      const renaming = firstName !== undefined || lastName !== undefined;
      if (renaming || prefs || Object.keys(flags).length) {
        await db.transaction(async (tx) => {
          // The name as stored now, locked: the notifications are renamed from exactly this.
          const [before] = renaming
            ? await tx
                .select({ firstName: users.firstName, lastName: users.lastName })
                .from(users)
                .where(eq(users.id, u.id))
                .for('no key update')
            : [];
          await tx
            .update(users)
            .set({
              ...flags,
              ...(firstName !== undefined ? { firstName } : {}),
              ...(lastName !== undefined ? { lastName } : {}),
              // Merged in the database, so two edits to different switches can't undo each other.
              ...(prefs
                ? {
                    notificationPrefs: sql`${users.notificationPrefs} || ${JSON.stringify(
                      notificationPrefs,
                    )}::jsonb`,
                  }
                : {}),
            })
            .where(eq(users.id, u.id));
          if (before) {
            await renameInNotifications(tx, u.id, before, {
              firstName: firstName ?? before.firstName,
              lastName: lastName ?? before.lastName,
            });
          }
        });
      }
      if (renaming) {
        // A name waiting in an unpublished card draft follows the account's new name.
        await renameCardDraft(db, u.id, {
          firstName: firstName ?? u.firstName,
          lastName: lastName ?? u.lastName,
        });
      }
      return me(u.id);
    },
  );

  const termsStatus = async (userId: string): Promise<TermsStatus> => {
    const accepted = await latestTermsVersion(db, userId);
    return { current: CURRENT_TERMS_VERSION, accepted, mustAccept: mustAcceptTerms(accepted) };
  };

  /** Whether the legal text changed since this account last accepted it (TI-107). */
  app.get('/me/terms', { schema: { response: { 200: TermsStatus } } }, async (request) =>
    termsStatus((await viewer(request)).id),
  );

  /** Accepting the current text again, recorded like a sign-up's acceptance (append-only). */
  app.post(
    '/me/terms',
    { schema: { body: AcceptTermsRequest, response: { 200: TermsStatus } } },
    async (request) => {
      const u = await viewer(request);
      const refused = termsAcceptProblem(u.role, request.body.parentAgreed);
      if (refused) throw httpError(refused.status, refused.message);
      await db.insert(consentRecords).values(
        termsFlags(u.role).map((flag) => ({
          userId: u.id,
          flag,
          value: true,
          termsVersion: CURRENT_TERMS_VERSION,
        })),
      );
      return termsStatus(u.id);
    },
  );
};
