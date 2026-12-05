// =============================================================================================
// The signed-in account, on the real API (TI-101 follow-up): what the portal and the app load
// right after signing in. Same paths and contract shapes as the mock API (mock/routes/session.ts),
// so the clients don't care which one they talk to.
//
//   GET  /me        the account (`Me`), or 401 when signed out
//   GET  /me/terms  whether the legal text changed since they last accepted it (TI-107)
//   POST /me/terms  accept the current text again (a teen confirms a parent agreed, again)
//
// Every route starts with `authenticate` (session.ts), which re-reads the account on each request:
// a suspended or deleted account, or a recruiter whose company is suspended, is signed out there.
// Birth date is never returned, and nothing here touches health data (CLAUDE.md hard rules).
// =============================================================================================
import {
  AcceptTermsRequest,
  CONSENT_FLAGS,
  CURRENT_TERMS_VERSION,
  DEFAULT_NOTIFICATION_PREFS,
  Me,
  mustAcceptTerms,
  TermsStatus,
} from '@team-impact/contracts';
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../db/client';
import * as schema from '../db/schema';
import { httpError, type ZodTypeProvider } from '../zod';
import type { Authenticate } from './session';

export interface MeRoutesOptions {
  db: Db;
  authenticate: Authenticate;
}

/** Only an http(s) URL is an avatar; anything else stored in `image` shows initials instead. */
const avatarUrl = (image: string | null) => {
  if (!image) return null;
  try {
    const url = new URL(image);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
};

export const meRoutes = async (
  instance: FastifyInstance,
  { db, authenticate }: MeRoutesOptions,
) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  const currentUser = async (request: FastifyRequest) => {
    const user = await authenticate(request);
    if (!user) throw httpError(401, 'Sign in first.');
    return user;
  };

  /** The account as `Me`. Team ids come from the team communities they belong to. */
  const meOf = async (userId: string): Promise<Me> => {
    const [user] = await db
      .select({
        id: schema.users.id,
        firstName: schema.users.firstName,
        lastName: schema.users.lastName,
        userType: schema.users.userType,
        image: schema.users.image,
        email: schema.users.email,
        createdAt: schema.users.createdAt,
      })
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    // authenticate() just found this account, so it can only vanish in a race with erasure.
    if (!user) throw httpError(401, 'Sign in first.');

    const teams = await db
      .selectDistinct({ teamId: schema.communities.teamId })
      .from(schema.memberships)
      .innerJoin(schema.communities, eq(schema.communities.id, schema.memberships.communityId))
      .where(
        and(
          eq(schema.memberships.userId, userId),
          eq(schema.communities.kind, 'team'),
          isNotNull(schema.communities.teamId),
        ),
      );

    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.userType,
      avatarUrl: avatarUrl(user.image),
      email: user.email,
      teamIds: teams.map((t) => t.teamId!),
      // Not stored yet: notification settings arrive with notifications on the real API.
      notificationPrefs: DEFAULT_NOTIFICATION_PREFS,
      createdAt: user.createdAt.toISOString(),
    };
  };

  /** The version of their latest acceptance of the terms, if any (consent_records is append-only). */
  const termsStatus = async (userId: string): Promise<TermsStatus> => {
    const [latest] = await db
      .select({ version: schema.consentRecords.termsVersion, value: schema.consentRecords.value })
      .from(schema.consentRecords)
      .where(
        and(
          eq(schema.consentRecords.userId, userId),
          eq(schema.consentRecords.flag, CONSENT_FLAGS.terms),
        ),
      )
      .orderBy(desc(schema.consentRecords.createdAt), desc(schema.consentRecords.id))
      .limit(1);
    const accepted = latest?.value ? latest.version : null;
    return { current: CURRENT_TERMS_VERSION, accepted, mustAccept: mustAcceptTerms(accepted) };
  };

  app.get('/me', { schema: { response: { 200: Me } } }, async (request) =>
    meOf((await currentUser(request)).id),
  );

  app.get('/me/terms', { schema: { response: { 200: TermsStatus } } }, async (request) =>
    termsStatus((await currentUser(request)).id),
  );

  /** Accepting the current text again, recorded like a sign-up's acceptance (auth.ts). */
  app.post(
    '/me/terms',
    { schema: { body: AcceptTermsRequest, response: { 200: TermsStatus } } },
    async (request) => {
      const user = await currentUser(request);
      // The account type is server-owned and set from age at sign-up, so it decides.
      const teen = user.userType === 'teen';
      if (teen && request.body.parentAgreed !== true) {
        throw httpError(400, 'Confirm a parent or guardian agreed to the new terms.');
      }
      const flags = teen
        ? [CONSENT_FLAGS.terms, CONSENT_FLAGS.parentAgreed]
        : [CONSENT_FLAGS.terms];
      await db.insert(schema.consentRecords).values(
        flags.map((flag) => ({
          userId: user.id,
          flag,
          value: true,
          termsVersion: CURRENT_TERMS_VERSION,
        })),
      );
      return termsStatus(user.id);
    },
  );
};
