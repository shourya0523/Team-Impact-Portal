import { twoFactorClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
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
  // Two-factor sign-in (recruiters): the sign-in screen handles the code step itself.
  plugins: [twoFactorClient()],
});

/** Error codes the API sends (docs/auth.md), in words for people. */
const MESSAGES: Record<string, string> = {
  EMAIL_NOT_VERIFIED: 'Verify your email first. We have just sent you a fresh link.',
  ACCOUNT_SUSPENDED:
    'This account is suspended. Contact Team Impact if you think that is a mistake.',
  INVALID_EMAIL_OR_PASSWORD: 'That email and password do not match.',
  INVALID_TOKEN: 'This link has expired or was already used. Ask for a new one.',
  INVALID_REDIRECT: 'That link points somewhere we do not allow. Ask for a new one.',
  INVALID_PASSWORD: 'That password is not right.',
  INVALID_CODE: 'That code is not right. Check your authenticator app and try again.',
  INVALID_BACKUP_CODE: 'That backup code is not right, or it was already used.',
  INVALID_TWO_FACTOR_COOKIE: 'Your sign-in timed out. Sign in again.',
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'Too many wrong codes. Sign in again.',
  ACCOUNT_TEMPORARILY_LOCKED: 'Too many wrong codes. Wait 15 minutes, then sign in again.',
  PASSWORD_SIGN_IN_REQUIRED:
    'Recruiters sign in with email, password and an authenticator app code.',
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

// Two-factor sign-in (recruiters must have it; apps/api/src/identity/two-factor.ts) ---------------

/** What an authenticator app needs, shown once while setting up. */
export type TwoFactorSetUp = {
  /** `otpauth://totp/Team Impact:<email>?secret=…`: the QR code's content. */
  totpURI: string;
  /** Single-use codes for when the phone is lost. Never shown again. */
  backupCodes: string[];
};

/** The key in a `totpURI`, for typing into an app by hand: base32, in groups of four. */
export const secretOf = (totpURI: string) =>
  (new URL(totpURI).searchParams.get('secret') ?? '').replace(/(.{4})(?=.)/g, '$1 ');

const throwIfError = (error: unknown) => {
  if (error) throw new Error(authErrorMessage(error));
};

/** Starts setting up an authenticator app; asks for the password again. Not on until confirmed. */
export const startTwoFactorSetUp = async (password: string): Promise<TwoFactorSetUp> => {
  const { data, error } = await authClient.twoFactor.enable({ password });
  throwIfError(error);
  if (!data || !('totpURI' in data) || !data.totpURI || !data.backupCodes) {
    throw new Error('Something went wrong. Try again in a moment.');
  }
  return { totpURI: data.totpURI, backupCodes: data.backupCodes };
};

/**
 * A code from the authenticator app: confirms the set-up when signed in, or finishes a sign-in
 * that asked for one.
 */
export const verifyAuthenticatorCode = async (code: string) => {
  const { error } = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, '') });
  throwIfError(error);
};

/** A backup code instead of the app, at sign-in. Each works once. */
export const verifyBackupCode = async (code: string) => {
  const { error } = await authClient.twoFactor.verifyBackupCode({ code: code.trim() });
  throwIfError(error);
};
