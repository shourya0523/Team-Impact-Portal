import {
  AcceptTermsRequest,
  canBeTeamImpactAlum,
  canOfferMentoringOrHiring,
  CONSENT_FLAGS,
  CURRENT_TERMS_VERSION,
  DevSignInRequest,
  Me,
  mustAcceptTerms,
  SignOutRequest,
  TermsStatus,
  UpdateMeRequest,
} from '@team-impact/contracts';
import { termsAcceptProblem } from '../../policy';
import { prefsOf } from '../activity';
import { renameCard } from '../profiles';
import type { ZodApp } from '../../zod';
import { NEWCOMERS, SIGN_IN_AS } from '../fixtures';
import { latestTermsVersion } from '../signup';
import type { MockWorld } from '../world';
import { httpError, SESSION_COOKIE, type Guards } from './context';

/**
 * Session: dev sign-in, sign-out, the signed-in user, editing their plain profile and the terms
 * they've accepted.
 */
export const registerSessionRoutes = (app: ZodApp, world: MockWorld, { viewer }: Guards) => {
  app.post(
    '/auth/dev-sign-in',
    { schema: { body: DevSignInRequest, response: { 200: Me } } },
    async (request, reply) => {
      const { role, newcomer } = request.body;
      const u = newcomer ? NEWCOMERS[role] : SIGN_IN_AS[role];
      if (!u) throw httpError(400, 'Only athletes, parents, teens and members can be newcomers');
      reply.setCookie(SESSION_COOKIE, u.id, {
        signed: true,
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
      });
      return world.me(u);
    },
  );

  app.post('/auth/sign-out', { schema: { body: SignOutRequest } }, async (request, reply) => {
    // Holding the token is proof of the phone, so this works without a session: a suspended
    // or expired user can still stop pushes to the phone they're signing out of.
    const token = request.body?.token;
    if (token) {
      const i = world.devices.findIndex((d) => d.token === token);
      if (i !== -1) world.devices.splice(i, 1);
    }
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.status(204).send();
  });

  app.get('/me', { schema: { response: { 200: Me } } }, async (request) =>
    world.me(viewer(request)),
  );

  const termsStatus = (userId: string): TermsStatus => {
    const accepted = latestTermsVersion(world.signup, userId);
    return { current: CURRENT_TERMS_VERSION, accepted, mustAccept: mustAcceptTerms(accepted) };
  };

  /** Whether the legal text changed since this account last accepted it (TI-107). */
  app.get('/me/terms', { schema: { response: { 200: TermsStatus } } }, async (request) =>
    termsStatus(viewer(request).id),
  );

  /** Accepting the current text again, recorded like a sign-up's acceptance. */
  app.post(
    '/me/terms',
    { schema: { body: AcceptTermsRequest, response: { 200: TermsStatus } } },
    async (request) => {
      const u = viewer(request);
      // The mock keeps no birth dates, so the teen role decides (it is set from age at sign-up).
      const teen = u.role === 'teen';
      const refused = termsAcceptProblem(u.role, request.body.parentAgreed);
      if (refused) throw httpError(refused.status, refused.message);
      const row = {
        userId: u.id,
        value: true,
        termsVersion: CURRENT_TERMS_VERSION,
        createdAt: new Date().toISOString(),
      };
      world.signup.consents.push({ ...row, flag: CONSENT_FLAGS.terms });
      if (teen) world.signup.consents.push({ ...row, flag: CONSENT_FLAGS.parentAgreed });
      return termsStatus(u.id);
    },
  );

  /**
   * The owner edits their plain profile (name; the photo comes with uploads) and their community
   * flags: open to mentoring and hiring (adults but staff), Team IMPACT alum (everyone but staff).
   * Role, team and company aren't editable here: the contract doesn't accept them.
   */
  app.patch(
    '/me',
    { schema: { body: UpdateMeRequest, response: { 200: Me } } },
    async (request) => {
      const u = viewer(request);
      const { firstName, lastName, notificationPrefs } = request.body;
      const { openToMentoring, openToHiring, teamImpactAlum } = request.body;
      // Checked before anything changes, so a refused request changes nothing.
      const offers = openToMentoring !== undefined || openToHiring !== undefined;
      if (offers && !canOfferMentoringOrHiring(u.role)) {
        throw httpError(403, 'Only adults can offer mentoring or hiring');
      }
      if (teamImpactAlum !== undefined && !canBeTeamImpactAlum(u.role)) {
        throw httpError(403, 'Staff accounts can’t be marked as Team IMPACT alumni');
      }
      if (openToMentoring !== undefined) u.openToMentoring = openToMentoring;
      if (openToHiring !== undefined) u.openToHiring = openToHiring;
      if (teamImpactAlum !== undefined) u.teamImpactAlum = teamImpactAlum;
      const oldName = `${u.firstName} ${u.lastName}`;
      if (firstName !== undefined) u.firstName = firstName;
      if (lastName !== undefined) u.lastName = lastName;
      // Their notifications follow the new name, as on the real API (`renameInNotifications`).
      const newName = `${u.firstName} ${u.lastName}`;
      for (const n of world.notifications) {
        if (n.actorId === u.id && n.text.startsWith(`${oldName} `)) {
          n.text = newName + n.text.slice(oldName.length);
        }
      }
      if (firstName !== undefined || lastName !== undefined) renameCard(world, u);
      if (notificationPrefs) {
        world.notificationPrefs.set(u.id, { ...prefsOf(world, u.id), ...notificationPrefs });
      }
      return world.me(u);
    },
  );
};
