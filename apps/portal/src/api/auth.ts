import { createAuthClient } from 'better-auth/react';
import type { Me, Role } from '@team-impact/contracts';
import { API_BASE } from './client';

/**
 * Which sign-in the portal uses, set per build with `VITE_AUTH`: `real` is Better Auth email and
 * password against the real API; anything else (the default) is the mock API's dev sign-in, so
 * `pnpm dev:mock` is unchanged.
 */
export const REAL_AUTH = import.meta.env.VITE_AUTH === 'real';

/**
 * Better Auth's client. Same origin as the portal, under the API's `/api` mount (the Vite proxy in
 * development and App Platform's routing in staging both strip it), so the real endpoints are
 * `/api/api/auth/*` from the browser. The session is an HttpOnly cookie: `credentials: 'include'`.
 */
export const authClient = createAuthClient({
  baseURL: `${window.location.origin}${API_BASE}/api/auth`,
  fetchOptions: { credentials: 'include' },
});

/** Error codes the API sends (docs/auth.md), in words for people. */
const MESSAGES: Record<string, string> = {
  EMAIL_NOT_VERIFIED: 'Verify your email first. We have just sent you a fresh link.',
  ACCOUNT_SUSPENDED:
    'This account is suspended. Contact Team Impact if you think that is a mistake.',
  INVALID_EMAIL_OR_PASSWORD: 'That email and password do not match.',
  INVALID_TOKEN: 'This link has expired or was already used. Ask for a new one.',
  INVALID_REDIRECT: 'That link points somewhere we do not allow. Ask for a new one.',
};

/** Better Auth's `{ code, message, status }` in one line for the form. */
export const authErrorMessage = (error: unknown): string => {
  const { code, status, message } = (error ?? {}) as {
    code?: string;
    status?: number;
    message?: string;
  };
  if (code && MESSAGES[code]) return MESSAGES[code];
  if (status === 429) return 'Too many tries. Wait a minute and try again.';
  return message || 'Something went wrong. Try again in a moment.';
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
 * `get-session`, which has no team memberships or notification settings, so those are placeholders
 * and nothing in the portal may rely on them.
 */
export const meFromAuthUser = (user: AuthUser): Me => ({
  id: user.id,
  firstName: user.name,
  lastName: user.lastName ?? '',
  role: user.userType ?? 'recruiter',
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

/** A refusal from sign-up: the message, and the input it belongs to when the API names one. */
export type SignUpRefusal = { message: string; field?: string };

/** `SIGNUP_REFUSED` carries a `field` (`birthDate`, `accountType`, `email`, `acceptTerms`, ...). */
export const signUpRefusal = (error: unknown): SignUpRefusal => {
  const { code, field, message } = (error ?? {}) as {
    code?: string;
    field?: string;
    message?: string;
  };
  if (code === 'SIGNUP_REFUSED' && field) return { field, message: message ?? 'Check this field.' };
  return { message: authErrorMessage(error) };
};

export type RecruiterSignUp = {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  birthDate: string;
};

/**
 * Real recruiter sign-up: `POST /api/auth/sign-up/email`. Nobody is signed in afterwards (the
 * email has to be verified first). Resolves to the refusal, or null when the account was made.
 */
export const signUpRecruiter = async (body: RecruiterSignUp): Promise<SignUpRefusal | null> => {
  const { error } = await authClient.$fetch('/sign-up/email', {
    method: 'POST',
    body: {
      email: body.email,
      password: body.password,
      name: body.firstName,
      lastName: body.lastName,
      accountType: 'recruiter',
      birthDate: body.birthDate,
      acceptTerms: true,
    },
  });
  return error ? signUpRefusal(error) : null;
};
