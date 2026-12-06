// =============================================================================================
// Social sign-in (Google and Sign in with Apple), as Better Auth providers.
//
// Sign-in with an existing account works from anywhere. A NEW account can only be made through
// the sign-up flow, which asks birth date, role (or a teen's parent agreement) and the terms
// first: the request then carries those answers plus `requestSignUp: true`. auth.ts checks them
// when the request arrives (before the provider is contacted) and again, with the provider's real
// email, when the account is created. Providers are `disableImplicitSignUp`, so a sign-in with no
// answers can never create an account.
// =============================================================================================
import { createPrivateKey, sign } from 'node:crypto';
import type { SocialProviders } from 'better-auth/social-providers';
import { z } from 'zod';

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
}

export interface AppleConfig {
  /** The Services ID, used by the web (redirect) flow. */
  clientId: string;
  teamId: string;
  keyId: string;
  /** The .p8 key's PEM text. `\n` written as two characters (as in an env var) is accepted. */
  privateKey: string;
  /** The app's bundle id: the audience of the ID tokens the iOS app posts (native sign-in). */
  appBundleId?: string;
}

export interface SocialConfig {
  google?: GoogleConfig;
  apple?: AppleConfig;
}

/** The answers as they travel in the OAuth state's server context. Checked again at creation. */
export const SignupContext = z.object({
  accountType: z.string(),
  /** Absent for recruiters, who give no birth date. */
  birthDate: z.string().optional(),
  acceptTerms: z.boolean(),
  parentAgreed: z.boolean().optional(),
  /** A former Team IMPACT kid (open community §4), self-declared. */
  teamImpactAlum: z.boolean().optional(),
});

/** The answer fields of a request body, whatever they hold (checkSelfSignup judges them). */
export const pickAnswers = (body: unknown) => {
  const source = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return {
    accountType: source.accountType,
    birthDate: source.birthDate,
    acceptTerms: source.acceptTerms,
    parentAgreed: source.parentAgreed,
    teamImpactAlum: source.teamImpactAlum,
  };
};

/** Origins the browser may be sent to for a provider's consent screen (routes.ts allowlist). */
export const AUTHORIZE_ORIGINS = ['https://accounts.google.com', 'https://appleid.apple.com'];

const base64url = (value: Buffer | string) => Buffer.from(value).toString('base64url');

/** Apple accepts a client secret for at most 6 months; ours lasts 30 days and is re-minted weekly. */
const APPLE_SECRET_LIFETIME_S = 30 * 24 * 60 * 60;
const APPLE_SECRET_REUSE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Apple's "client secret" is a short ES256 JWT signed with the team's .p8 key. Better Auth only
 * takes the finished string, so we sign it here. `now` is injectable for tests.
 */
export const appleClientSecret = (apple: AppleConfig, now = Date.now()) => {
  const iat = Math.floor(now / 1000);
  const header = { alg: 'ES256', kid: apple.keyId, typ: 'JWT' };
  const claims = {
    iss: apple.teamId,
    iat,
    exp: iat + APPLE_SECRET_LIFETIME_S,
    aud: 'https://appleid.apple.com',
    sub: apple.clientId,
  };
  const input = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const key = createPrivateKey(apple.privateKey.replaceAll(String.raw`\n`, '\n'));
  // A JWT wants the raw r||s signature, not DER.
  const signature = sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' });
  return `${input}.${base64url(signature)}`;
};

/** Verified only when the provider says exactly so (Apple sends the string "true"). */
const isTrue = (value: unknown) => value === true || value === 'true';

/**
 * The providers Better Auth should serve, for whichever are configured. `redirectURI` is spelled
 * out because the API may sit behind a path prefix its proxy strips (API_URL), which Better
 * Auth's own base URL can't express.
 */
export const buildSocialProviders = (config: SocialConfig, apiUrl: string): SocialProviders => {
  const providers: SocialProviders = {};
  const redirectURI = (id: string) => `${apiUrl.replace(/\/$/, '')}/api/auth/callback/${id}`;

  if (config.google) {
    providers.google = {
      clientId: config.google.clientId,
      clientSecret: config.google.clientSecret,
      redirectURI: redirectURI('google'),
      // Sign-in only, unless the request carries the sign-up answers (see auth.ts).
      disableImplicitSignUp: true,
      mapProfileToUser: (profile) => ({
        name: profile.given_name || profile.name,
        lastName: profile.family_name ?? '',
        emailVerified: isTrue(profile.email_verified),
      }),
    };
  }

  if (config.apple) {
    const apple = config.apple;
    let secret = { value: '', mintedAt: 0 };
    providers.apple = {
      clientId: apple.clientId,
      // Read on every use, so a long-running process never presents an expired secret.
      get clientSecret() {
        if (Date.now() - secret.mintedAt > APPLE_SECRET_REUSE_MS) {
          secret = { value: appleClientSecret(apple), mintedAt: Date.now() };
        }
        return secret.value;
      },
      appBundleIdentifier: apple.appBundleId,
      redirectURI: redirectURI('apple'),
      disableImplicitSignUp: true,
      // Better Auth already reads Apple's string "true"; this makes it explicit and strict.
      // `lastName` is required by our user table and Better Auth checks for it before our create
      // hook runs, so it is filled in here. Apple gives one full name, on first sign-in only.
      mapProfileToUser: (profile) => {
        const [first = '', ...rest] = (profile.name ?? '').trim().split(/\s+/);
        return {
          name: first,
          lastName: rest.join(' '),
          emailVerified: isTrue(profile.email_verified),
        };
      },
    };
  }
  return providers;
};
