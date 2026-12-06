/**
 * Real sign-in (TI-101), through Better Auth on the API (docs/auth.md).
 *
 * - Web: the session is an HttpOnly cookie the browser keeps; calls go with credentials.
 * - iOS and Android: Better Auth's Expo client keeps the session cookie in `expo-secure-store`
 *   (the device keychain) and sends it as a `cookie` header, with the app's `teamimpact://` origin.
 *   It is registered with `./client.ts` below, so every API call carries it.
 *
 * Better Auth serves `/api/auth/*` on the API; `EXPO_PUBLIC_API_URL` already ends in the API's base
 * (`…/api` on staging), so the client is given the full auth URL and adds nothing to it.
 *
 * Which sign-in the app shows is the API's call: the mock API reports `flags.devSignIn` and keeps
 * `/auth/dev-sign-in` (navigation/role.tsx); nothing here is used then.
 */
import { expoClient } from '@better-auth/expo/client';
import { createAuthClient } from 'better-auth/react';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { Me } from '@team-impact/contracts';
import { request, setSessionHeaders } from './client';
import { API_URL } from './config';

export const authClient = createAuthClient({
  baseURL: `${API_URL}/api/auth`,
  fetchOptions: { credentials: 'include' },
  plugins: [
    expoClient({
      scheme: 'teamimpact',
      storagePrefix: 'teamimpact',
      // Our session cookie is `ti.session_token` (the API's cookiePrefix), not `better-auth.…`.
      cookiePrefix: 'ti',
      storage: SecureStore,
    }),
  ],
});

// Native: send the stored session with every API call (web uses the browser's cookie).
if (Platform.OS !== 'web') {
  setSessionHeaders(async () => {
    const cookie = await authClient.getCookie();
    return cookie ? { cookie } : null;
  });
}

/** Error codes the API sends (docs/auth.md), in words for people. */
const MESSAGES: Record<string, string> = {
  EMAIL_NOT_VERIFIED: 'Verify your email first. We have just sent you a fresh link.',
  ACCOUNT_SUSPENDED:
    'This account is suspended. Contact Team IMPACT if you think that is a mistake.',
  INVALID_EMAIL_OR_PASSWORD: 'That email and password don’t match an account.',
  INVALID_TOKEN: 'This link has expired or was already used. Ask for a new one.',
  INVALID_REDIRECT: 'That link points somewhere we do not allow. Ask for a new one.',
  PASSWORD_TOO_SHORT: 'Use at least 12 characters.',
  PASSWORD_TOO_LONG: 'Use at most 128 characters.',
};

const OFFLINE = 'You seem to be offline. Check your connection and try again.';

type AuthError = { code?: string; status?: number; message?: string; field?: string };

/** An error thrown by the real auth calls: ready to show, with the field it belongs to if any. */
export class AuthProblem extends Error {
  constructor(
    message: string,
    readonly code?: string,
    /**
     * For `SIGNUP_REFUSED`: `birthDate`, `accountType`, `parentAgreed`, `email` or `acceptTerms`;
     * `password` for a password of the wrong length.
     */
    readonly field?: string,
  ) {
    super(message);
  }
}

/** Better Auth's `{ code, message, status, field }` as an `AuthProblem`. */
export const authProblem = (error: unknown): AuthProblem => {
  const { code, status, message, field } = (error ?? {}) as AuthError;
  if (code === 'PASSWORD_TOO_SHORT' || code === 'PASSWORD_TOO_LONG') {
    return new AuthProblem(MESSAGES[code]!, code, 'password');
  }
  if (code && MESSAGES[code]) return new AuthProblem(MESSAGES[code], code, field);
  if (status === 429) return new AuthProblem('Too many tries. Wait a minute and try again.', code);
  return new AuthProblem(message || 'Something went wrong. Try again in a moment.', code, field);
};

/**
 * Runs an auth call: its refusal as an `AuthProblem`, and a call that never reached the API (no
 * network) as one saying so, instead of the platform's "Network request failed".
 */
export const authCall = async <T extends { error: unknown }>(call: Promise<T>): Promise<T> => {
  let result: T;
  try {
    result = await call;
  } catch {
    throw new AuthProblem(OFFLINE);
  }
  if (result.error) throw authProblem(result.error);
  return result;
};

/** Email and password sign-in; returns who signed in. Throws an `AuthProblem`. */
export const signInWithPassword = async (email: string, password: string): Promise<Me> => {
  await authCall(authClient.signIn.email({ email, password }));
  // The full account (teams, notification settings) is the API's `GET /me`, as in mock mode.
  return request<Me>('/me').catch(() => {
    throw new AuthProblem('Could not start your session. Try again.');
  });
};

/** Sends the reset email. The API always answers the same, so this never says if the address exists. */
export const requestPasswordReset = async (email: string, redirectTo: string): Promise<void> => {
  await authCall(authClient.requestPasswordReset({ email, redirectTo }));
};

/** From the emailed link. Signs the account out everywhere. */
export const resetPassword = async (token: string, newPassword: string): Promise<void> => {
  await authCall(authClient.resetPassword({ token, newPassword }));
};

/** Ends this device's session; on native also forgets the stored cookie. */
export const signOutOfAuth = async (): Promise<void> => {
  await authCall(authClient.signOut());
};
