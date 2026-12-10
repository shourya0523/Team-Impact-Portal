# Auth (TI-101)

Sign-in runs on [Better Auth](https://www.better-auth.com), an open-source library that runs inside
our Fastify API. There's no hosted provider: accounts, sessions and passwords live in our Postgres.
Our product rules are added through its hooks. Code: `apps/api/src/identity/`.

The mock API (`pnpm dev:mock`) keeps its passwordless dev sign-in. Real auth runs when the API runs
on the database. The clients tell them apart by `GET /config/flags`: `devSignIn` is true only on the
mock API, and only then do the portal and the app show their role picker.

## Endpoints

Better Auth serves everything under `/api/auth`. The ones the apps use:

| Call                                      | What it does                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/sign-up/email`            | Create an account. Body: `email`, `password` (12+ characters), `name` (first name), `lastName`, `accountType`, `birthDate` (`YYYY-MM-DD`; not sent for recruiters), `acceptTerms: true`, optionally `teamImpactAlum`, and for teens `parentAgreed: true`                                                          |
| `GET /api/auth/verify-email?token=…`      | The emailed link. Verifies, then redirects to the app or portal's `/verified` page                                                                                                                                                                                                                                |
| `POST /api/auth/sign-in/email`            | `email`, `password`. Sets the session cookie                                                                                                                                                                                                                                                                      |
| `POST /api/auth/sign-in/social`           | Google or Apple, when configured (see "Google and Sign in with Apple"). Body: `provider` (`google` or `apple`), `callbackURL`, `errorCallbackURL`; to create an account also `requestSignUp: true` and the sign-up answers; the native Apple flow sends `idToken: { token, nonce }` instead of getting a URL back |
| `GET /api/auth/callback/google`, `/apple` | Where the provider sends the person back (Apple posts a form; it is turned into this GET). Not called by the apps                                                                                                                                                                                                 |
| `POST /api/auth/sign-out`                 | Ends this session                                                                                                                                                                                                                                                                                                 |
| `GET /api/auth/get-session`               | Who is signed in (null if nobody)                                                                                                                                                                                                                                                                                 |
| `POST /api/auth/request-password-reset`   | `email`, `redirectTo`. Always answers 200                                                                                                                                                                                                                                                                         |
| `POST /api/auth/reset-password`           | `token`, `newPassword`. Signs out every device                                                                                                                                                                                                                                                                    |
| `POST /api/auth/change-password`          | Signed in: `currentPassword`, `newPassword`                                                                                                                                                                                                                                                                       |
| `POST /api/auth/revoke-sessions`          | Signed in: sign out on every device (`revoke-other-sessions` keeps this one)                                                                                                                                                                                                                                      |

Our own routes for the signed-in account, right after sign-in (`src/routes/session.ts`; same
paths and contract shapes as the mock API):

| Call                                                 | What it does                                                                                                                   |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `GET /me`                                            | The account as `Me` (role, names, email, team ids, notification settings, two-factor state), or 401. Never the birth date      |
| `GET /me/terms`                                      | `TermsStatus`: the version of their latest `terms` consent record, and whether it's current                                    |
| `POST /me/terms`                                     | `AcceptTermsRequest`: records the current version (a teen sends `parentAgreed: true` too)                                      |
| `PATCH /me`                                          | `UpdateMeRequest`: edit the plain profile (names, notification settings…); role, team and company are not editable             |
| `POST /auth/sign-out`                                | Ends the session like Better Auth's, and with the app's push `token` also stops pushes to this phone (works without a session) |
| `DELETE /me`                                         | Delete the account (docs/account-deletion.md)                                                                                  |
| `GET /invites/:token`, `POST /invites/:token/accept` | Coach invites (`src/routes/signup.ts`): preview, then accept (below)                                                           |

Errors from Better Auth come back as `{ code, message }`. The codes the apps should handle:

- `SIGNUP_REFUSED`: comes with a `field` (`birthDate`, `accountType`, `parentAgreed`, `email`, `acceptTerms`), so forms can show the message next to the field.
- `EMAIL_NOT_VERIFIED` (403): a fresh link has already been sent.
- `ACCOUNT_SUSPENDED` (403).
- `INVALID_EMAIL_OR_PASSWORD` (401): the same for a wrong password and an unknown email.
- `INVALID_REDIRECT` (400): a `callbackURL` or `redirectTo` outside our API, portal and app.
- `SIGNUP_REFUSED` can also come back on a social sign-in's callback, as `?error=SIGNUP_REFUSED&error_description=…` on the `errorCallbackURL` (no `field` there: a recruiter's company or an unverified provider email are only known at that point). `account_not_linked`, `signup_disabled` and `ACCOUNT_SUSPENDED` arrive the same way.
- `INVALID_TOKEN` (400): a reset link that is unknown, expired or already used.

## Rules we add (PRD §2, §3, §9)

Run in Better Auth's "before a user is created" hook, so no sign-up path can skip them. The rules
themselves are in `signup-rules.ts`:

- Under 13: refused, nothing stored. Children exist only as a profile their parent runs.
- 13 to 17: `accountType: 'teen'` only, with `parentAgreed: true`. 18 and over can't be teens.
- Anyone signs up as athlete, parent, teen, member or recruiter, and sign-up never needs a team
  (docs/open-community.md). Never staff or coach: coaches come in by invite, staff are created by
  the server (`staff:create`, below). Accepting an invite (`POST /invites/:token/accept`) creates a
  verified coach account directly (server-made, so this hook doesn't run; terms consent is
  recorded the same way) or adds the signed-in account to the team. Alumni is not a role: it is derived from an athlete's class year.
- Recruiters: adults by role (no birth date asked or kept), on a work email whose domain (or a
  parent domain) staff registered for an active company; personal email domains get
  `SIGNUP_REFUSED` on `email`. There is no approval queue: a partner-domain recruiter gets an
  account once the email is verified. The account is linked to that company (`users.org_id`).
- Consent: `terms` (and `parent_agreed` for teens) go into `consent_records` with the terms version.
- Google and Apple sign-up follow the same rules (below): the answers are checked twice, and nothing is stored when either check refuses.
- Email sign-up ignores any `image` sent; only a Google or Apple profile picture is kept.
- Account type, birth date, `status` and `org_id` are server-owned: no request can set them
  directly or change them later. Sign-up sends `accountType` and `birthDate`, which the hook checks
  and copies in.

Sign-in and every request also check the account: a suspended or deleted account, or a recruiter
whose company is suspended, is refused at once. A deleted account reads as "no such account".

## Two-factor sign-in (recruiters)

A recruiter on a registered company domain is admitted once their email is verified, with no
staff review. That is acceptable only because every recruiter sign-in also needs a second step,
from the moment the account exists: Better Auth's `twoFactor` plugin. Code:
`apps/api/src/identity/two-factor.ts`; who needs it is `TWO_FACTOR_ROLES` in contracts.

- **By default, an emailed code.** After the password, a 6-digit code goes to the account's own
  address. Why email: a recruiter's work inbox is already guarded by their employer (their SSO,
  their device rules), and there is nothing to set up, so no recruiter is ever held at a set-up
  screen. Codes are stored hashed, last 10 minutes and allow 5 tries each.
- **Optionally, an authenticator app** (TOTP, issuer "Team Impact"), which also gives ten
  single-use backup codes. It is set up and removed in the portal's Account page. Removing it
  falls back to emailed codes; backup codes only exist while an app is set up.
- **The trade-off:** whoever can read a recruiter's inbox can both reset their password and
  receive the code, so the email code protects against a leaked or guessed password, not against a
  taken-over inbox. The authenticator app is the answer for anyone who wants a second step that
  doesn't depend on the inbox.

| Call                                           | What it does                                                                                                                                                               |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/sign-in/email`                 | For a recruiter: `{ twoFactorRedirect: true, twoFactorMethods }` and no session. `['otp']`, or `['totp', 'otp']` with an authenticator app                                 |
| `POST /api/auth/two-factor/send-otp`           | Emails a code for the sign-in in progress (its 10-minute challenge cookie). 429 `CODE_RESEND_TOO_SOON` (with `retryAfterSeconds`) or `TOO_MANY_CODES` when asked too often |
| `POST /api/auth/two-factor/verify-otp`         | `code`: the emailed code. Finishes the sign-in and sets the session cookie                                                                                                 |
| `POST /api/auth/two-factor/verify-totp`        | `code`. Signed in, confirms an authenticator set-up. After a sign-in, finishes it with the app's code                                                                      |
| `POST /api/auth/two-factor/verify-backup-code` | `code`, in place of the app at sign-in. Each code works once                                                                                                               |
| `POST /api/auth/two-factor/enable`             | Signed in, recruiters only (`TWO_FACTOR_NOT_AVAILABLE` for anyone else): `password`. Returns `totpURI` (the QR code) and `backupCodes`; not used until confirmed           |
| `POST /api/auth/two-factor/disable`            | Signed in: `password`. For a recruiter, removes the authenticator app and its backup codes; two-factor itself stays on                                                     |

- **Always on.** A recruiter account is created with `users.two_factor_enabled` true (the create hook
  in `auth.ts`), migration 0015 turned it on for recruiters made before, and the database refuses a
  recruiter without it (`users_recruiter_two_factor_check`). `/two-factor/disable` can't turn it off
  for them (an update hook keeps it on). If a recruiter were ever found with it off, every route but
  `GET /me` answers **403 `two_factor_required`** and the portal shows only a page saying so: a
  safety net that a normal recruiter never meets.
- **Limits.** A code is sent only during a sign-in (never to a signed-in session), always to the
  account's own address, at most one per 30 seconds per sign-in and 10 per hour per account. With 5
  tries a code, that is at most 50 guesses an hour, each sign-in needing the password first. Ten wrong
  authenticator or backup codes in a row lock the code step for 15 minutes. No device is ever trusted:
  every sign-in asks. A suspended account is refused at the password step, as before.
- `GET /me` carries `twoFactorRequired`, `twoFactorEnabled` and `authenticatorEnabled`.
- **No Google or Apple for recruiters.** The plugin's challenge only follows `/sign-in/email` (and
  username and phone sign-in, which we don't use); there is no hook to make it challenge a social
  sign-in, so a Google or Apple sign-in would skip the second step. Recruiters therefore can't sign
  up with a provider (`SIGNUP_REFUSED`, field `accountType`) and a recruiter's provider sign-in is
  refused (`PASSWORD_SIGN_IN_REQUIRED`). A recruiter made with Google before this sets a password with
  "Forgot your password?".
- Authenticator secrets and backup codes are stored encrypted with `SESSION_SECRET`
  (`auth_two_factors`). Rotating that secret invalidates every recruiter's authenticator (they fall
  back to emailed codes once staff clear the rows).
- A lost phone: sign in with an emailed code (or a backup code), then remove the app in Account and
  set it up again. Nothing for staff to do.
- Staff don't need it yet: they also use the athlete app, which has no two-factor screens.
  Recommended for staff once it does (add `staff` to `TWO_FACTOR_ROLES`).
- The mock API's recruiters have two-factor on, but its dev sign-in has no second step and it serves
  no `/api/auth`: the code screen and the authenticator settings run against the real API (the
  portal shows them whenever `/config/flags` doesn't report `devSignIn`).

## Google and Sign in with Apple

Both are optional: a provider is served only when its settings are present (Settings, below).
Without them `/sign-in/social` answers 404 and a callback only redirects to Better Auth's error page.

**Signing in** with an existing account works from any screen: `POST /sign-in/social` with `provider`
and `callbackURL`. If the provider's email is verified and matches an account whose own email is
verified, the provider is linked to it (no second account). A provider that doesn't vouch for the
email, or an account whose email was never verified, is refused (`account_not_linked`). Suspended or
deleted accounts, and recruiters of a suspended company, are refused exactly as with a password.

**Creating an account** only happens through onboarding. The intended flow (not built in either
client yet, see "Not done yet") asks birth date first (under-13s are sent away before anything is
stored), then role or a teen's parent agreement, with "Continue with Google/Apple" as an option on
the last step. That request carries `requestSignUp: true` and the same
answers as email sign-up (`accountType`, `birthDate`, `acceptTerms`, `parentAgreed`):

1. **When the request arrives** (a Better Auth `hooks.before` in `auth.ts`): `checkSelfSignup` runs on the
   answers, with the email-based rules skipped (the email isn't known yet). A refusal is the usual
   `SIGNUP_REFUSED` with its `field`, before the person is sent to the provider. If they pass, they are
   attached with `addOAuthServerContext`, so they ride the signed OAuth state across the redirect.
   `additionalData` is never read: a client can put anything there.
2. **When the account is created** (`databaseHooks.user.create.before`): the answers are read from the
   server context (redirect flow) or from the request body (native Apple ID token, where the account is
   made in the same request), and the FULL `checkSelfSignup` runs with the provider's real email,
   including the recruiter company-domain check. No answers, or answers that don't parse, means no
   account and nothing stored. The provider must also say the email is verified (exactly `true`; Apple's
   string `"true"` counts). Consent records are written as for email sign-up.

Notes:

- Recruiters never sign up or sign in with Google or Apple (see "Two-factor sign-in"): the request
  is refused before the person is sent to the provider, and the create hook refuses again.
- Apple's private-relay addresses (`@privaterelay.appleid.com`) work for athletes, parents and so on.
- Apple sends the name only on a person's first sign-in. It is used to create the account (first word
  is the first name, the rest the last name); later sign-ins never need it. With no name at all, the
  first name falls back to the start of the email address and the app should ask for the real one.
- Google gives `given_name` and `family_name`.
- Provider tokens are stored encrypted in `auth_accounts`. Linking uses Better Auth's defaults
  (`trustedProviders` is deliberately empty: a "trusted" provider would link even without a verified email).
- Web: Google returns by GET. Apple returns a cross-site `form_post` POST (its cookies aren't sent, so
  the Lax state cookie is missing); Better Auth re-issues it as a GET to itself, which does carry them.
  The API accepts the form body for that (`routes.ts`) and trusts `https://appleid.apple.com` as an origin.
- Native: Apple on iOS posts the ID token from `expo-apple-authentication` (`idToken: { token, nonce }`,
  audience `APPLE_APP_BUNDLE_ID`). Android and web Google use the redirect flow through Better Auth's
  `expo-authorization-proxy`, which `routes.ts` limits to Google's and Apple's sign-in pages.
- **App Review (guideline 4.8):** an iOS app that offers Google must offer Sign in with Apple too. Don't
  ship Google in the iOS app without Apple (configured and working) next to it.

Provider setup: Google, an OAuth client with authorized redirect URI `<API_URL>/api/auth/callback/google`.
Apple, a Services ID with return URL `<API_URL>/api/auth/callback/apple` and a Sign in with Apple key
(`.p8`); the app's bundle id for the native flow.

**Apple's client secret** is a JWT signed with the `.p8` key, and Apple lets it live at most 6 months.
Nothing needs rotating by hand: the API signs a 30-day secret itself and mints a new one weekly while it
runs. What does need care is the key: keep `APPLE_PRIVATE_KEY` in the platform secret store, and if the
key is revoked or replaced in the Apple developer account, update `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY`.

## What else protects it

- **Passwords**: argon2id (64 MiB, 3 passes, 4 lanes), salted and one-way, stored in
  `auth_accounts.password`. 12 to 128 characters.
- **Only the endpoints we use are on.** Better Auth's update-user, change-email, delete-user,
  revoke-session and update-session are switched off, as are link-social and the other social account
  endpoints (`disabledPaths`). Social sign-in and its callback are on only when Google or Apple is configured. Profile edits and account deletion are our own routes, with our rules
  (account deletion: `docs/account-deletion.md`).
- **No session token ever appears in a response body**, only in the HttpOnly cookie, so a script
  injected into a page can't read it. The Expo client stores the session from the Set-Cookie header.
- **Links can't be turned into phishing links:** any `callbackURL` or `redirectTo` must point at
  our API, portal, athlete app or the `teamimpact://` scheme, or the request is refused.
- **Requests from other websites are refused** (Better Auth's origin check, plus SameSite=Lax).
- **Rate limits** per caller IP: 20 sign-ins, 20 sign-ups and 20 social sign-ins a minute (so a team can sign up
  together on one campus Wi-Fi), 3 verification or reset emails per 5 minutes, and Better Auth's
  defaults elsewhere. The IP comes from Fastify, trusting only our own
  proxy (`TRUST_PROXY`); any IP header the caller sends is replaced, so limits can't be dodged.
- **No account enumeration:** a taken email, an unknown email at sign-in and an unknown address at
  "forgot password" all answer like the real thing. Only the inbox owner learns anything.
- **Suspension and deletion take effect at once:** a blocked account's sessions are deleted the
  next time any of them is used.
- **No tokens in the logs:** request URLs are redacted before they are logged or echoed in a 404
  (`src/logging.ts`). The reset token in `/api/auth/reset-password/<token>` and every query value
  under `/api/auth` become `[redacted]`, as does the token in a coach invite's `/invites/<token>`,
  and so do `token`, `code` and `password` parameters elsewhere.
  A test reads the log through a full verify and reset and checks no token is in it.

## Sessions on each client

- **Portal:** an HttpOnly, SameSite=Lax cookie (`ti.session_token`). It calls the endpoints above
  through Better Auth's client (with its two-factor plugin) and `credentials: 'include'`
  (`apps/portal/src/api/auth.ts`), under its own origin's `/api` base, so from the browser they are
  `/api/api/auth/...`. No host is hard-coded.
- **Athlete app on web:** the same cookie, through Better Auth's client (`better-auth/react`).
- **Athlete app on iOS and Android:** Better Auth's Expo client (`@better-auth/expo`) keeps the
  session in `expo-secure-store` and sends it as a cookie header, on its own calls and, through
  `setSessionHeaders` in `src/api/client.ts`, on every other API call (`apps/athlete/src/api/auth.ts`).
  The client is told the cookie prefix is `ti`. The app's `teamimpact://` scheme is a trusted
  origin (Expo Go's `exp://` too, in development only).
- **Where emailed links land:** `/verified` and `/reset-password?token=…` on the portal (recruiters
  and staff) or the athlete app's web URL (everyone else). Both clients have both screens. On
  staging the athlete app isn't hosted, so its links land on the portal, which handles any account.
- Sessions last 14 days from last use. There is no session cache, so sign-out, a password reset
  or a suspension takes effect on the next request.

Our own routes call `app.authenticate(request)`, which returns `{ id, userType }` or null (answer
401). The upload routes (`apps/api/src/routes/media.ts`) use it too; there is no dev-header
stand-in on the real API.

## Settings

See `.env.example`: `API_URL`, `PORTAL_URL`, `ATHLETE_APP_URL`, `SMTP_URL`, `MAIL_FROM`,
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, `APPLE_CLIENT_ID` (the Services ID),
`APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (the `.p8` text; `\n` is accepted for newlines) and
optionally `APPLE_APP_BUNDLE_ID`, `TRUST_PROXY` (1 on DigitalOcean App Platform, 0 when the API is reached directly), plus the
existing `SESSION_SECRET`, which signs cookies and tokens. Without `SMTP_URL`, emails (links
included) print in the API log, so the log mailer is for development only. Production refuses to
start without `SMTP_URL`, `API_URL`, `PORTAL_URL` or `ATHLETE_APP_URL`, so emailed links can't
point at localhost, and without `TRUST_PROXY` set to 1 or more, so the rate limits don't treat every
caller as the proxy's one IP.
Setting only part of a provider (say a Google client ID without its secret) stops the API at startup.

## Trade-offs to know

- Better Auth stores session tokens in `auth_sessions` as they are, not hashed. Anyone who can read
  the database could take over a session, so database access must stay tight.
- Verification links are signed tokens valid for 24 hours, not one-time. Verifying twice changes
  nothing. Reset links last 30 minutes and work once.
- Rate limiting is Better Auth's own, on in production and kept in memory (per instance). Move it
  to Valkey when the API runs on more than one instance.

## Staff accounts

Staff never sign up. `staff:create` (`src/identity/staff.ts`) makes or promotes one by email:

```bash
DATABASE_URL='postgres://…' pnpm --filter @team-impact/api staff:create -- \
  --email maya@teamimpact.org --first Maya --last Chen
```

- A new address becomes a verified staff account. The password is asked for on the terminal (no
  echo, typed twice) or read from the first line of stdin, never taken as a flag, so it stays out
  of shell history. Nothing is emailed; hand the password over in person and have them change it
  with "Forgot your password?" if you like.
- An existing account that verified its email is promoted and keeps its password
  (`--set-password` replaces it). One that never verified may be someone else holding the address,
  so it is only promoted with a new password, which replaces theirs.
- Promotion drops a recruiter's company link and two-factor set-up (staff don't use it yet) and
  ends the account's sessions. Staff are adults by role, so no birth date is needed; one given with
  `--birth-date` (or already on a promoted account) must be 18 or over. The output names only the
  user id, never the email or password.
- Only `DATABASE_URL` is needed. Against staging: DigitalOcean → Databases →
  `team-impact-staging-db` → Settings → Trusted sources, add your own IP; copy the connection
  string from Connection details (it ends in `sslmode=require`) into `DATABASE_URL` in your shell,
  run the command, then remove your IP from Trusted sources. Never paste the string into chat,
  tickets or a committed file.

## Not done yet

- Choosing an email provider for production (`SMTP_URL`), and SPF/DKIM for its sending domain
  (staging sends through Resend from `no-reply@updates.teamimpact.app`, docs/deploy-staging.md)
- Sign-in screens for Google and Apple in the athlete app and portal, and Apple credentials from the
  Apple developer account (Services ID, key)
- Phone sign-in and the school-plus-personal email idea, if they're in for the pilot
