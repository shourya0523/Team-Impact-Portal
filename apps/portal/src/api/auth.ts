/**
 * Real sign-in (TI-101): Better Auth's endpoints on the API, under `/api/auth`. The portal calls
 * the API as `/api/*` (Vite's proxy in development, App Platform's ingress on staging, both strip
 * `/api`), so these paths start `/api/api/auth`. No host is hard-coded.
 *
 * The session lives in an HttpOnly cookie the browser sends with `credentials: 'include'`; no
 * response body ever carries a token. Errors here come back as `{ code, message, field? }`
 * (docs/auth.md), not the API's usual `{ error }` shape, so they get their own error class.
 */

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

const AUTH = '/api/api/auth';

const call = async <T>(path: string, body?: unknown): Promise<T> => {
  const res = await fetch(`${AUTH}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    // Fastify refuses an empty JSON body, so even body-less calls send `{}`.
    body: JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  const data = (text ? JSON.parse(text) : null) as {
    code?: string;
    message?: string;
    field?: string;
  } | null;
  if (!res.ok) {
    throw new AuthError(res.status, data?.code, data?.message ?? res.statusText, data?.field);
  }
  return data as T;
};

/** The portal's own address, for links the API sends back here. */
const here = (path: string) => `${window.location.origin}${path}`;

export interface RecruiterSignUp {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  /** `YYYY-MM-DD`; only checked for age, never shown. */
  birthDate: string;
}

export const auth = {
  /** Sets the session cookie; the caller then loads `/me`. */
  signIn: (email: string, password: string) => call<unknown>('/sign-in/email', { email, password }),

  /**
   * Recruiters only: staff are created by the server and coaches come by invite (TI-149). The
   * work email's domain must belong to a partner company. Nobody is signed in until the emailed
   * link is opened; the API then sends the browser to the portal's `/verified`.
   */
  signUpRecruiter: ({ firstName, ...rest }: RecruiterSignUp) =>
    call<unknown>('/sign-up/email', {
      ...rest,
      name: firstName,
      accountType: 'recruiter',
      acceptTerms: true,
    }),

  signOut: () => call<unknown>('/sign-out'),

  /** Always answers the same, whether or not the address has an account. */
  requestPasswordReset: (email: string) =>
    call<unknown>('/request-password-reset', { email, redirectTo: here('/reset-password') }),

  /** From the emailed link. Signs the account out everywhere. */
  resetPassword: (token: string, newPassword: string) =>
    call<unknown>('/reset-password', { token, newPassword }),
};

/**
 * What to show for a refused auth call. Sign-in never says whether the email exists: a wrong
 * password and an unknown address read the same.
 */
export const authMessage = (e: unknown): string => {
  if (!(e instanceof AuthError)) {
    return 'Can’t reach Team Impact right now. Check your connection and try again.';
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
