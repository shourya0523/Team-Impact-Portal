# Auth (TI-101)

Sign-in runs on [Better Auth](https://www.better-auth.com), an open-source library that runs inside
our Fastify API. There's no hosted provider: accounts, sessions and passwords live in our Postgres.
Our product rules are added through its hooks. Code: `apps/api/src/identity/`.

The mock API (`pnpm dev:mock`) is unchanged and keeps its dev sign-in. Real auth runs when the API
runs on the database.

## Endpoints

Better Auth serves everything under `/api/auth`. The ones the apps use:

| Call                                      | What it does                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/sign-up/email`            | Create an account. Body: `email`, `password` (12+ characters), `name` (first name), `lastName`, `accountType`, `birthDate` (`YYYY-MM-DD`), `acceptTerms: true`, and for teens `parentAgreed: true`                                                                                                                |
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

Errors come back as `{ code, message }`. The codes the apps should handle:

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
  (docs/open-community.md). Never staff or coach: coaches come in by invite (TI-149), staff are
  created by the server. Alumni is not a role: it is derived from an athlete's class year.
- Recruiters: an adult on a work email whose domain (or a parent domain) staff registered for an
  active company. The account is linked to that company (`users.org_id`).
- Consent: `terms` (and `parent_agreed` for teens) go into `consent_records` with the terms version.
- Google and Apple sign-up follow the same rules (below): the answers are checked twice, and nothing is stored when either check refuses.
- Account type, birth date, `status` and `org_id` are server-owned: no request can set them
  directly or change them later. Sign-up sends `accountType` and `birthDate`, which the hook checks
  and copies in.

Sign-in and every request also check the account: a suspended or deleted account, or a recruiter
whose company is suspended, is refused at once. A deleted account reads as "no such account".

## Two-factor sign-in (recruiters)

A recruiter on a registered company domain is admitted once their email is verified, with no
staff review. That is acceptable only because recruiter accounts also need a second factor:
Better Auth's `twoFactor` plugin, with an authenticator app (TOTP, issuer "Team Impact") and ten
single-use backup codes. Code: `apps/api/src/identity/two-factor.ts`; who needs it is
`TWO_FACTOR_ROLES` in contracts.

| Call                                           | What it does                                                                                                                                       |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/two-factor/enable`             | Signed in: `password`. Returns `totpURI` (the QR code) and `backupCodes`. Not on yet                                                               |
| `POST /api/auth/two-factor/verify-totp`        | `code`. Signed in, confirms the set-up and turns it on. After a sign-in that answered `twoFactorRedirect`, finishes it and sets the session cookie |
| `POST /api/auth/two-factor/verify-backup-code` | `code`, in place of the app at sign-in. Each code works once                                                                                       |
| `POST /api/auth/two-factor/disable`            | Signed in: `password`. Turns it off (a recruiter is then held at the set-up again)                                                                 |

- Until a recruiter turns it on, every route but `GET /me` answers **403 `two_factor_required`**.
  `GET /me` carries `twoFactorRequired` and `twoFactorEnabled`, and the portal shows the set-up in
  place of every page while the first is true and the second false.
- Once on, `POST /api/auth/sign-in/email` answers `{ twoFactorRedirect: true, twoFactorMethods }`
  with no session; the session comes from `verify-totp` or `verify-backup-code` within 10 minutes.
  No device is ever trusted: every sign-in asks. Ten wrong codes in a row lock the code step for
  15 minutes. A suspended account is refused at the password step, as before.
- With it on, a recruiter can't sign in with Google or Apple (`PASSWORD_SIGN_IN_REQUIRED`): the
  plugin only asks for a code after a password sign-in. A recruiter who signed up with Google sets a
  password with "Forgot your password?".
- Secrets and backup codes are stored encrypted with `SESSION_SECRET` (`auth_two_factors`).
  Rotating that secret invalidates every recruiter's authenticator.
- A lost phone: a backup code signs in, then they can turn it off and set it up again. With no
  backup code left, staff clear it by deleting the `auth_two_factors` row and setting
  `users.two_factor_enabled` to false (no staff screen for it yet); the recruiter then sets it up
  again after a password sign-in.
- Staff don't need it yet: they also use the athlete app, which has no two-factor screens.
  Recommended for staff once it does (add `staff` to `TWO_FACTOR_ROLES`).
- The mock API has no second factor; its recruiters count as set up.

## Google and Sign in with Apple

Both are optional: a provider is served only when its settings are present (Settings, below).
Without them `/sign-in/social` answers 404 and a callback only redirects to Better Auth's error page.

**Signing in** with an existing account works from any screen: `POST /sign-in/social` with `provider`
and `callbackURL`. If the provider's email is verified and matches an account whose own email is
verified, the provider is linked to it (no second account). A provider that doesn't vouch for the
email, or an account whose email was never verified, is refused (`account_not_linked`). Suspended or
deleted accounts, and recruiters of a suspended company, are refused exactly as with a password.

**Creating an account** only happens through onboarding. The app asks birth date first (under-13s are
sent away before anything is stored), then role or a teen's parent agreement, and "Continue with
Google/Apple" is an option on the last step. That request carries `requestSignUp: true` and the same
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

- Apple's private-relay addresses (`@privaterelay.appleid.com`) work for athletes, parents and so on, and
  never pass the recruiter company check, which is intended.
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
- **Rate limits** per caller IP: 20 sign-ins and 20 sign-ups a minute (so a team can sign up
  together on one campus Wi-Fi), 3 verification or reset emails per 5 minutes, and Better Auth's
  defaults elsewhere. The IP comes from Fastify, trusting only our own
  proxy (`TRUST_PROXY`); any IP header the caller sends is replaced, so limits can't be dodged.
- **No account enumeration:** a taken email, an unknown email at sign-in and an unknown address at
  "forgot password" all answer like the real thing. Only the inbox owner learns anything.
- **Suspension and deletion take effect at once:** a blocked account's sessions are deleted the
  next time any of them is used.
- **No tokens in the logs:** request URLs are redacted before they are logged or echoed in a 404
  (`src/logging.ts`). The reset token in `/api/auth/reset-password/<token>` and every query value
  under `/api/auth` become `[redacted]`, as do `token`, `code` and `password` parameters elsewhere.
  A test reads the log through a full verify and reset and checks no token is in it.

## Sessions on each client

- **Portal and athlete app on web:** an HttpOnly, SameSite=Lax cookie (`ti.session_token`). Use
  Better Auth's client (`better-auth/react`) with `credentials: 'include'`.
- **Athlete app on iOS and Android:** Better Auth's Expo client (`@better-auth/expo`) keeps the
  session in `expo-secure-store` and sends it as a cookie header. The app's `teamimpact://` scheme
  is a trusted origin (Expo Go's `exp://` too, in development only).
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
  nothing.
- Rate limiting is Better Auth's own, on in production and kept in memory (per instance). Move it
  to Valkey when the API runs on more than one instance.

## Not done yet

- The apps' sign-in, verify and reset screens, wired to Better Auth's clients
- Coach invite acceptance (TI-149) and a staff-creation script
- Choosing an email provider (`SMTP_URL`), and SPF/DKIM for the sending domain
- Sign-in screens for Google and Apple in the athlete app and portal, and Apple credentials from the
  Apple developer account (Services ID, key)
- Phone sign-in and the school-plus-personal email idea, if they're in for the pilot
