# Auth (TI-101)

Sign-in runs on [Better Auth](https://www.better-auth.com), an open-source library that runs inside
our Fastify API. There's no hosted provider: accounts, sessions and passwords live in our Postgres.
Our product rules are added through its hooks. Code: `apps/api/src/identity/`.

The mock API (`pnpm dev:mock`) keeps its passwordless dev sign-in. Real auth runs when the API runs
on the database. The clients tell them apart by `GET /config/flags`: `devSignIn` is true only on the
mock API, and only then do the portal and the app show their role picker.

## Endpoints

Better Auth serves everything under `/api/auth`. The ones the apps use:

| Call                                    | What it does                                                                                                                                                                                       |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/sign-up/email`          | Create an account. Body: `email`, `password` (12+ characters), `name` (first name), `lastName`, `accountType`, `birthDate` (`YYYY-MM-DD`), `acceptTerms: true`, and for teens `parentAgreed: true` |
| `GET /api/auth/verify-email?token=…`    | The emailed link. Verifies, then redirects to the app or portal's `/verified` page                                                                                                                 |
| `POST /api/auth/sign-in/email`          | `email`, `password`. Sets the session cookie                                                                                                                                                       |
| `POST /api/auth/sign-out`               | Ends this session                                                                                                                                                                                  |
| `GET /api/auth/get-session`             | Who is signed in (null if nobody)                                                                                                                                                                  |
| `POST /api/auth/request-password-reset` | `email`, `redirectTo`. Always answers 200                                                                                                                                                          |
| `POST /api/auth/reset-password`         | `token`, `newPassword`. Signs out every device                                                                                                                                                     |
| `POST /api/auth/change-password`        | Signed in: `currentPassword`, `newPassword`                                                                                                                                                        |
| `POST /api/auth/revoke-sessions`        | Signed in: sign out on every device (`revoke-other-sessions` keeps this one)                                                                                                                       |

Our own routes for the signed-in account, right after sign-in (`src/identity/me.ts`; same paths and
contract shapes as the mock API):

| Call             | What it does                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------- |
| `GET /me`        | The account as `Me` (role, names, email, team ids), or 401. Never the birth date            |
| `GET /me/terms`  | `TermsStatus`: the version of their latest `terms` consent record, and whether it's current |
| `POST /me/terms` | `AcceptTermsRequest`: records the current version (a teen sends `parentAgreed: true` too)   |

Notification settings aren't stored yet, so `/me` returns the defaults.

Errors from Better Auth come back as `{ code, message }`. The codes the apps should handle:

- `SIGNUP_REFUSED`: comes with a `field` (`birthDate`, `accountType`, `parentAgreed`, `email`, `acceptTerms`), so forms can show the message next to the field.
- `EMAIL_NOT_VERIFIED` (403): a fresh link has already been sent.
- `ACCOUNT_SUSPENDED` (403).
- `INVALID_EMAIL_OR_PASSWORD` (401): the same for a wrong password and an unknown email.
- `INVALID_REDIRECT` (400): a `callbackURL` or `redirectTo` outside our API, portal and app.
- `INVALID_TOKEN` (400): a reset link that is unknown, expired or already used.

## Rules we add (PRD §2, §3, §9)

Run in Better Auth's "before a user is created" hook, so no sign-up path can skip them. The rules
themselves are in `signup-rules.ts`:

- Under 13: refused, nothing stored. Children exist only as a profile their parent runs.
- 13 to 17: `accountType: 'teen'` only, with `parentAgreed: true`. 18 and over can't be teens.
- Anyone signs up as athlete, parent, teen, alumni or recruiter. Never staff or coach: coaches
  come in by invite (TI-149), staff are created by the server.
- Recruiters: an adult on a work email whose domain (or a parent domain) staff registered for an
  active company. The account is linked to that company (`users.org_id`).
- Consent: `terms` (and `parent_agreed` for teens) go into `consent_records` with the terms version.
- Account type, birth date, `status` and `org_id` are server-owned: no request can set them
  directly or change them later. Sign-up sends `accountType` and `birthDate`, which the hook checks
  and copies in.

Sign-in and every request also check the account: a suspended or deleted account, or a recruiter
whose company is suspended, is refused at once. A deleted account reads as "no such account".

## What else protects it

- **Passwords**: argon2id (64 MiB, 3 passes, 4 lanes), salted and one-way, stored in
  `auth_accounts.password`. 12 to 128 characters.
- **Only the endpoints we use are on.** Better Auth's update-user, change-email, delete-user,
  revoke-session, update-session and the social sign-in endpoints are switched off
  (`disabledPaths`). Profile edits and account deletion are our own routes, with our rules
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

- **Portal:** an HttpOnly, SameSite=Lax cookie (`ti.session_token`). It calls the endpoints above
  with plain `fetch` and `credentials: 'include'` (`apps/portal/src/api/auth.ts`), relative to its
  `/api` base, so from the browser they are `/api/api/auth/...`. No host is hard-coded.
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
`TRUST_PROXY` (1 on DigitalOcean App Platform, 0 when the API is reached directly), plus the
existing `SESSION_SECRET`, which signs cookies and tokens. Without `SMTP_URL`, emails (links
included) print in the API log, so the log mailer is for development only. Production refuses to
start without `SMTP_URL`, `API_URL`, `PORTAL_URL` or `ATHLETE_APP_URL`, so emailed links can't
point at localhost, and without `TRUST_PROXY` set to 1 or more, so the rate limits don't treat every
caller as the proxy's one IP.

## Trade-offs to know

- Better Auth stores session tokens in `auth_sessions` as they are, not hashed. Anyone who can read
  the database could take over a session, so database access must stay tight.
- Verification links are signed tokens valid for 24 hours, not one-time. Verifying twice changes
  nothing.
- Rate limiting is Better Auth's own, on in production and kept in memory (per instance). Move it
  to Valkey when the API runs on more than one instance.

## Staff accounts

Staff never sign up. `staff:create` (`src/identity/staff.ts`) makes or promotes one by email:

```bash
DATABASE_URL='postgres://…' pnpm --filter @team-impact/api staff:create -- \
  --email maya@teamimpact.org --first Maya --last Chen --birth-date 1990-05-01
```

- A new address becomes a verified staff account. The password is asked for on the terminal (no
  echo, typed twice) or read from the first line of stdin, never taken as a flag, so it stays out
  of shell history. Nothing is emailed; hand the password over in person and have them change it
  with "Forgot your password?" if you like.
- An existing account that verified its email is promoted and keeps its password
  (`--set-password` replaces it). One that never verified may be someone else holding the address,
  so it is only promoted with a new password, which replaces theirs.
- Promotion drops a recruiter's company link and ends the account's sessions. Staff must be 18 or
  over. The output names only the user id, never the email or password.
- Only `DATABASE_URL` is needed. Against staging: DigitalOcean → Databases →
  `team-impact-staging-db` → Settings → Trusted sources, add your own IP; copy the connection
  string from Connection details (it ends in `sslmode=require`) into `DATABASE_URL` in your shell,
  run the command, then remove your IP from Trusted sources. Never paste the string into chat,
  tickets or a committed file.

## Not done yet

- Coach invite acceptance (TI-149) on the real API: the invite screen still needs the mock
- Notification settings (`/me` returns the defaults) and the device-token routes, so signing out on
  the real API doesn't yet unregister the phone's push token
- SPF/DKIM for the sending domain beyond staging
- Phone sign-in and the school-plus-personal email idea, if they're in for the pilot
