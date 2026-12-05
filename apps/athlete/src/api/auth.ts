import { expoClient } from '@better-auth/expo/client';
import { createAuthClient } from 'better-auth/react';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { Me, Role } from '@team-impact/contracts';
import { API_URL } from './config';

/**
 * Better Auth's client (real auth only; nothing calls it in the default mock mode). The API serves
 * it under `/api/auth`. On iOS and Android the `expoClient` plugin keeps the session cookie in the
 * secure store and `request()` sends it as a header; on web the browser's own cookie is used.
 * The server's cookies are prefixed `ti` (`advanced.cookiePrefix`), and the scheme is app.json's.
 */
export const authClient = createAuthClient({
  baseURL: `${API_URL}/api/auth`,
  plugins: [
    expoClient({
      scheme: 'teamimpact',
      storagePrefix: 'teamimpact',
      cookiePrefix: 'ti',
      storage: SecureStore,
    }),
  ],
});

/** Error codes the API sends (docs/auth.md), in words for people. */
const MESSAGES: Record<string, string> = {
  EMAIL_NOT_VERIFIED: 'Verify your email first. We have just sent you a fresh link.',
  ACCOUNT_SUSPENDED:
    'This account is suspended. Contact Team IMPACT if you think that is a mistake.',
  INVALID_EMAIL_OR_PASSWORD: 'That email and password do not match.',
  INVALID_TOKEN: 'This link has expired or was already used. Ask for a new one.',
  INVALID_REDIRECT: 'That link points somewhere we do not allow. Ask for a new one.',
};

type AuthError = { code?: string; status?: number; message?: string; field?: string };

/** An error thrown by the real auth calls: ready to show, with the field it belongs to if any. */
export class AuthProblem extends Error {
  constructor(
    message: string,
    readonly code?: string,
    /** For `SIGNUP_REFUSED`: `birthDate`, `accountType`, `parentAgreed`, `email` or `acceptTerms`. */
    readonly field?: string,
  ) {
    super(message);
  }
}

/** Better Auth's `{ code, message, status, field }` as an `AuthProblem`. */
export const authProblem = (error: unknown): AuthProblem => {
  const { code, status, message, field } = (error ?? {}) as AuthError;
  if (code && MESSAGES[code]) return new AuthProblem(MESSAGES[code], code, field);
  if (status === 429) return new AuthProblem('Too many tries. Wait a minute and try again.', code);
  return new AuthProblem(message || 'Something went wrong. Try again in a moment.', code, field);
};

/** What `get-session` returns for the user: our fields ride along (`name` is the first name). */
type AuthUser = {
  id: string;
  name: string;
  lastName?: string;
  email: string;
  userType?: Role;
  image?: string | null;
  createdAt: string | Date;
};

/**
 * TODO(real-api): switch to GET /me once ported. Until then the signed-in user comes from
 * `get-session`, which has no team memberships or notification settings, so `teamIds` and the
 * prefs are placeholders. Screens that need the full `Me` (team, notifications) stay empty in real
 * mode until `/me` exists.
 */
export const meFromAuthUser = (user: AuthUser): Me => ({
  id: user.id,
  firstName: user.name,
  lastName: user.lastName ?? '',
  role: user.userType ?? 'athlete',
  avatarUrl: user.image ?? null,
  email: user.email,
  teamIds: [],
  notificationPrefs: {
    approvals: true,
    replies: true,
    events: true,
    announcements: true,
    emailDigest: false,
  },
  createdAt: new Date(user.createdAt).toISOString(),
});

/** Who is signed in per Better Auth, or null. */
export const sessionMe = async (): Promise<Me | null> => {
  const { data } = await authClient.getSession();
  return data?.user ? meFromAuthUser(data.user as unknown as AuthUser) : null;
};

/** Email and password sign-in; returns who signed in. Throws an `AuthProblem`. */
export const signInWithPassword = async (email: string, password: string): Promise<Me> => {
  const { error } = await authClient.signIn.email({ email, password });
  if (error) throw authProblem(error);
  const me = await sessionMe();
  if (!me) throw new AuthProblem('Could not start your session. Try again.');
  return me;
};

/** Sends the reset email. The API always answers the same, so this never says if the address exists. */
export const requestPasswordReset = async (email: string, redirectTo: string): Promise<void> => {
  const { error } = await authClient.requestPasswordReset({ email, redirectTo });
  if (error) throw authProblem(error);
};

export const resetPassword = async (token: string, newPassword: string): Promise<void> => {
  const { error } = await authClient.resetPassword({ token, newPassword });
  if (error) throw authProblem(error);
};

/**
 * What `request()` adds for real auth. On iOS and Android the stored session goes out as a `cookie`
 * header and the platform's cookie jar stays out of it (`omit`); on web the browser's HttpOnly
 * cookie is sent as usual.
 */
export const nativeSession = async (): Promise<{
  credentials: RequestCredentials;
  headers: Record<string, string>;
}> => {
  if (Platform.OS === 'web') return { credentials: 'include', headers: {} };
  const cookie = await authClient.getCookie();
  return { credentials: 'omit', headers: cookie ? { cookie } : {} };
};
