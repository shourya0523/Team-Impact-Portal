// =============================================================================================
// Signing in as a demo persona (docs/demo-mode-plan.md).
//
// A Better Auth plugin endpoint, so the session is made exactly as a normal sign-in makes it: the
// same table, the session-create hook (suspended or deleted accounts still can't get in), the
// same signed `ti.session_token` cookie. It skips the password and the recruiters' two-factor step
// on purpose: the persona accounts are seeded fixtures whose emails we must never write to.
//
// It is only installed in demo mode (auth.ts), and never reachable over HTTP: a hook refuses
// /api/auth/demo/* (`addPersonaGuard`, ./routes.ts). Only the demo routes call it, through
// `auth.api.demoSignInAs`, after checking the caller's demo login and that the account is a
// sample person (@demo.invalid).
// =============================================================================================
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';

export const demoPlugin = () =>
  ({
    id: 'team-impact-demo',
    endpoints: {
      demoSignInAs: createAuthEndpoint(
        '/demo/sign-in-as',
        { method: 'POST', body: z.object({ userId: z.string() }) },
        async (ctx) => {
          const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
          if (!user) {
            throw new APIError('NOT_FOUND', { message: 'That persona isn’t in the demo data.' });
          }
          const session = await ctx.context.internalAdapter.createSession(user.id);
          if (!session) {
            throw new APIError('INTERNAL_SERVER_ERROR', { message: 'Couldn’t sign in.' });
          }
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ userId: user.id });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;
