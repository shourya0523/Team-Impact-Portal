// =============================================================================================
// Two-factor sign-in for recruiters (docs/auth.md, docs/real-api-migration.md).
//
// A recruiter on a partner company's domain is let in as soon as their email is verified, with no
// staff approval. That is acceptable only because their account is also locked behind a second
// factor: an authenticator app (TOTP), with one-time backup codes for a lost phone.
//
// Better Auth's `twoFactor` plugin does the cryptography and the sign-in step:
//   - POST /api/auth/two-factor/enable (password) → `totpURI` for the QR code, and backup codes
//   - POST /api/auth/two-factor/verify-totp (code) → confirms the app; `two_factor_enabled` = true
//   - from then on, POST /api/auth/sign-in/email answers `{ twoFactorRedirect: true }` with no
//     session, and the session is only made by verify-totp or verify-backup-code
//
// What we add: until a recruiter has turned it on, every route but `GET /me` refuses them with
// 403 `two_factor_required` (routes/context.ts), so the portal sends them to set it up. And once
// it is on, a recruiter can't sign in with Google or Apple: the plugin only asks for the second
// factor after a password sign-in, so a social sign-in would skip it (auth.ts, session hook).
//
// A lost phone: one of the backup codes signs in, and then the recruiter can turn two-factor off
// and set it up again with their password. Without a backup code, staff have to clear it.
// =============================================================================================
import { twoFactor } from 'better-auth/plugins/two-factor';

/** Who needs it: `TWO_FACTOR_ROLES` in contracts (recruiters; staff aren't required yet). */
export { requiresTwoFactor, TWO_FACTOR_ROLES } from '@team-impact/contracts';

/** The name authenticator apps show next to the code. */
export const TWO_FACTOR_ISSUER = 'Team Impact';

export const twoFactorPlugin = () =>
  twoFactor({
    issuer: TWO_FACTOR_ISSUER,
    // Its table, `twoFactor`, is mapped to `auth_two_factors` in auth.ts (db/schema/auth.ts).
    // Ten single-use backup codes, stored encrypted (the plugin's defaults, spelled out).
    backupCodeOptions: { amount: 10, length: 10, storeBackupCodes: 'encrypted' },
    // No "trust this device for 30 days": every sign-in asks for a code.
    trustDeviceMaxAge: 0,
    // Ten minutes to type the code after the password.
    twoFactorCookieMaxAge: 10 * 60,
    // Ten wrong codes in a row lock the second step for 15 minutes (the plugin's default).
    accountLockout: { enabled: true, maxFailedAttempts: 10, durationSeconds: 15 * 60 },
  });
