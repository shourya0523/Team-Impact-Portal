import { twoFactorClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import { API_BASE } from './client';

/**
 * Real sign-in (TI-101). Which sign-in the portal shows is the API's call, not the build's: the
 * mock API reports `flags.devSignIn` and keeps its role picker; against the real API it is email
 * and password through this client (docs/auth.md).
 *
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
  INVALID_EMAIL_OR_PASSWORD: 'That email and password don’t match an account.',
  PASSWORD_TOO_SHORT: 'Use at least 12 characters.',
  PASSWORD_TOO_LONG: 'Use at most 128 characters.',
  INVALID_TOKEN: 'This link has expired or was already used. Ask for a new one.',
  INVALID_REDIRECT: 'That link points somewhere we do not allow. Ask for a new one.',
  INVALID_PASSWORD: 'That password is not right.',
  INVALID_CODE: 'That code is not right. Check it and try again.',
  INVALID_BACKUP_CODE: 'That backup code is not right, or it was already used.',
  OTP_HAS_EXPIRED: 'That code has expired. Send a new one.',
  INVALID_TWO_FACTOR_COOKIE: 'Your sign-in timed out. Sign in again.',
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'Too many wrong tries. Send a new code.',
  ACCOUNT_TEMPORARILY_LOCKED: 'Too many wrong codes. Wait 15 minutes, then sign in again.',
  TOO_MANY_CODES: 'Too many codes asked for. Wait a while, then sign in again.',
  PASSWORD_SIGN_IN_REQUIRED:
    'Recruiters sign in with their work email and password, then a code we email them.',
  TWO_FACTOR_NOT_AVAILABLE: 'Two-factor sign-in is for recruiter accounts.',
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

/** `SIGNUP_REFUSED` carries a `field` (`email`, `accountType`, `acceptTerms`, ...). */
export const signUpRefusal = (error: unknown): SignUpRefusal => {
  const { code, field, message } = (error ?? {}) as {
    code?: string;
    field?: string;
    message?: string;
  };
  if (code === 'SIGNUP_REFUSED' && field) return { field, message: message ?? 'Check this field.' };
  // Length is the only password rule; say so next to the password.
  if (code === 'PASSWORD_TOO_SHORT' || code === 'PASSWORD_TOO_LONG') {
    return { field: 'password', message: authErrorMessage(error) };
  }
  return { message: authErrorMessage(error) };
};

export type RecruiterSignUp = {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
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
      acceptTerms: true,
    },
  });
  return error ? signUpRefusal(error) : null;
};

// Two-factor sign-in (recruiters always have it; apps/api/src/identity/two-factor.ts) -------------

/** The second steps a sign-in can offer: an emailed code (`otp`), and an authenticator app. */
export type SecondStep = 'otp' | 'totp';

/** `e•••@company.com`: enough to recognise the inbox without spelling it out. */
export const maskEmail = (email: string) => {
  const at = email.lastIndexOf('@');
  if (at < 1) return email;
  return `${email[0]}•••${email.slice(at)}`;
};

const throwIfError = (error: unknown) => {
  if (error) throw new Error(authErrorMessage(error));
};

/** A code the API won't send yet: how long to wait before Resend works. */
export class ResendWait extends Error {
  constructor(
    message: string,
    readonly seconds: number,
  ) {
    super(message);
  }
}

/**
 * Emails a sign-in code to the account being signed in (its own address). Throws `ResendWait`
 * when asked again too soon, or an Error with a message for anything else.
 */
export const sendEmailCode = async () => {
  const { error } = await authClient.twoFactor.sendOtp();
  if (!error) return;
  const { code, retryAfterSeconds } = error as { code?: string; retryAfterSeconds?: number };
  if (code === 'CODE_RESEND_TOO_SOON' && retryAfterSeconds) {
    throw new ResendWait(authErrorMessage(error), retryAfterSeconds);
  }
  throwIfError(error);
};

/** The emailed code, to finish signing in. */
export const verifyEmailCode = async (code: string) => {
  const { error } = await authClient.twoFactor.verifyOtp({ code: code.replace(/\s/g, '') });
  throwIfError(error);
};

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

/** Starts setting up an authenticator app; asks for the password again. Not used until confirmed. */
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

/**
 * Removes the authenticator app and its backup codes (password again). Two-factor sign-in stays
 * on for recruiters: sign-in goes back to emailed codes.
 */
export const removeAuthenticator = async (password: string) => {
  const { error } = await authClient.twoFactor.disable({ password });
  throwIfError(error);
};
