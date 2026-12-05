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
 * The mock API (`flags.devSignIn`) has none of this: it keeps `/auth/dev-sign-in`.
 */
import { expoClient } from '@better-auth/expo/client';
import { createAuthClient } from 'better-auth/react';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { SelfSignupRole } from '@team-impact/contracts';
import { API_URL, setSessionHeaders } from './client';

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

/** A refused auth call. `field` names the form field a `SIGNUP_REFUSED` is about. */
export class AuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

type Result = {
  error: { status: number; code?: string; message?: string; field?: unknown } | null;
};

const orThrow = async (call: Promise<Result>) => {
  const { error } = await call;
  if (error) {
    const field = typeof error.field === 'string' ? error.field : undefined;
    throw new AuthError(error.status, error.code, error.message ?? 'Something went wrong', field);
  }
};

export interface AppSignUp {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  /** `YYYY-MM-DD`: the API checks the age again (under 13 refused, 13 to 17 teens only). */
  birthDate: string;
  role: SelfSignupRole;
  /** Teens only: a parent or guardian agreed (PRD §3). */
  parentAgreed?: true;
}

export const auth = {
  signIn: (email: string, password: string) =>
    orThrow(authClient.signIn.email({ email, password }) as Promise<Result>),

  /** Doesn't sign in: the emailed link has to be opened first. */
  signUp: ({ firstName, role, ...rest }: AppSignUp) =>
    orThrow(
      authClient.signUp.email({
        ...rest,
        name: firstName,
        accountType: role,
        acceptTerms: true,
      } as Parameters<typeof authClient.signUp.email>[0]) as Promise<Result>,
    ),

  /** Ends this device's session; on native also forgets the stored cookie. */
  signOut: () => orThrow(authClient.signOut() as Promise<Result>),

  /** The same answer whether or not the address has an account. */
  requestPasswordReset: (email: string, redirectTo: string) =>
    orThrow(authClient.requestPasswordReset({ email, redirectTo }) as Promise<Result>),

  resetPassword: (token: string, newPassword: string) =>
    orThrow(authClient.resetPassword({ token, newPassword }) as Promise<Result>),
};

/** What to show for a refused auth call; sign-in never says whether the email exists. */
export const authMessage = (e: unknown): string => {
  if (!(e instanceof AuthError)) {
    return 'You seem to be offline. Check your connection and try again.';
  }
  if (e.status === 429) return 'Too many tries. Wait a minute, then try again.';
  switch (e.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
      return 'That email and password don’t match an account.';
    case 'EMAIL_NOT_VERIFIED':
      return 'Verify your email first. We’ve sent you a fresh link.';
    case 'INVALID_TOKEN':
      return 'That link has expired or was already used. Ask for a new one.';
    case 'PASSWORD_TOO_SHORT':
      return 'Use at least 12 characters.';
    case 'PASSWORD_TOO_LONG':
      return 'Use at most 128 characters.';
    default:
      return e.message || 'Something went wrong. Try again.';
  }
};
