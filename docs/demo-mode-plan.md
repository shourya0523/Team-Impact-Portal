# Plan: demo accounts on staging (real API)

Written 10 Dec 2026, on `main` at `ab956ce`. **Superseded in part:** the demo was built on staging
itself, not a second app with its own database. Staging is loaded once with the sample data, its
addresses moved to `@demo.invalid` and with no passwords; normal sign-in stays on beside the demo
login at `/demo`; there is no Reset demo. `docs/deploy-demo.md` describes what was built. The
sections below on a separate app, its own database and reseeding on every start are the earlier
plan.

**Goal.** Someone we give a demo login to opens a staging URL, signs in, picks who they want to be
(the persona picker), and lands in that view with sample data. Nothing they do reaches a real
account, a real inbox or the staging database testers use.

## What decides the design

1. **`pnpm db:seed` wipes every table** before loading the fixtures (`apps/api/src/db/seed/index.ts`).
   So the demo can't share staging's database. It needs its own database, and an API pointed at it.
2. **Fixture accounts use real domains.** Maya is `@teamimpact.org`, Dana and the athletes are
   `@tufts.edu`, Elena is `@northbeam.com`. A demo that sends email would send verification links,
   coach invites and recruiters' sign-in codes to addresses that may belong to real people. The demo
   API must never send email or push.
3. **Every seeded password is `team-impact-dev`, and it's in the repo** (`DEV_PASSWORD_HASH` in
   `db/seed/fixtures.ts`). On a public URL anyone could sign in as staff Maya with it (staff don't
   have two-factor yet). Password sign-in must be off in the demo.
4. **Recruiters must pass two-factor** (`identity/two-factor.ts`, `users_recruiter_two_factor_check`).
   Elena's code would be emailed to `elena.ward@northbeam.com`. The persona picker has to create
   the session itself, without the password and two-factor steps, and only in the demo.
5. **Personas live in two clients.** The portal only admits `recruiter` and `staff`
   (`PORTAL_ROLES` in `apps/portal/src/session.tsx`). Athlete, parent, teen, coach and member live in
   the athlete app, which can be exported for the web (`expo export --platform web`) but isn't hosted
   anywhere yet.

## Flow

```
<demo host>/sign-in
  1. Demo login: email + password                    → POST /api/demo/sign-in      (sets ti_demo cookie)
  2. "Who do you want to be?" persona picker         → POST /api/demo/personas/:id (needs ti_demo;
                                                         creates a real Better Auth session)
  3. Recruiter or staff → portal home.  Athlete, parent, teen, coach, member → athlete web app (/app).
     Every screen shows a "Demo · sample data" pill, "Switch persona" and "Reset demo".
```

## Pieces

### 1. Demo mode in the API (`apps/api/src/demo/`, new)

**Env (`env.ts`).**

- `DEMO_MODE` (stringbool, default off).
- `DEMO_ACCOUNTS`: a secret holding `email:argon2hash;email:argon2hash` (`;`, since argon2 hashes
  contain commas). It lives in the platform
  store, not the database, so a reseed doesn't remove the logins.
- Rules:
  - `DEMO_MODE` refuses `MOCK_API`.
  - `DEMO_MODE` requires the database name in `DATABASE_URL` to contain `demo`. This is a guard
    against ever pointing it at staging or production, where the persona route would let anyone in.
  - With `DEMO_MODE`, `SMTP_URL` is no longer required in production, and is refused if set.
  - With `DEMO_MODE`, `PUSH_SENDER` is forced to `log`.

**Mail and push.** With `DEMO_MODE`, `app.ts` always uses `createLogMailer`, and push uses the log
sender. Nothing leaves the API.

**The demo login (`ti_demo`).**

- `POST /demo/sign-in { email, password }`:
  - Checks the password with argon2 against `DEMO_ACCOUNTS`.
  - Unknown email and wrong password get the same answer.
  - Rate limited, per IP behind `TRUST_PROXY`.
  - Sets a signed, HttpOnly, SameSite=Lax `ti_demo` cookie: account id, 8-hour expiry.
- `POST /demo/sign-out`: clears `ti_demo` and the persona session.
- When `DEMO_MODE` is on, an `onRequest` hook refuses everything but `/health`, `/config/flags` and
  `/demo/sign-in` with 401 when there's no valid `ti_demo` cookie. Better Auth's routes and media
  are included, so a leaked persona session cookie is useless without a demo login.

**Personas.**

- `GET /demo/personas` returns a fixed list built from fixture emails: who, role, one line of what
  they can do, and which client they open (portal or `/app`).
  - Default list: recruiter Elena, staff Maya, coach Dana, athlete Jordan, parent Lisa, teen Noah
    and member Chris (today's `SIGN_IN_AS`).
  - Optionally a newcomer athlete (Leo, on no team) to show joining a team.
- `POST /demo/personas/:id`:
  - Looks the user up by email.
  - Creates a session with Better Auth's internal adapter and sets the `ti.session_token` cookie
    through Better Auth's cookie helper.
  - Wrap it as a small Better Auth plugin endpoint (`createAuthEndpoint`) so it uses the same
    signing, cookie names and session hooks as a normal sign-in.
  - It skips the password and two-factor steps on purpose. That's only safe because of the
    `DEMO_MODE` rules and the `ti_demo` gate above.
  - The Better Auth version is 1.7.12; check the exact helper names (`internalAdapter.createSession`,
    `setSessionCookie`) when building.

**What's switched off in demo mode**, so the world stays as seeded and no one gets in another way.
Each refuses with 403 `demo_mode`:

- password sign-in (`/auth/sign-in/email`), sign-up, social sign-in;
- forgot/reset password;
- `DELETE /me`;
- two-factor setup.

Coach invites stay on: the invite is created and its link only reaches the API log, because the
mailer is the log mailer.

**Flags.** `/config/flags` adds `demo: true`, derived from how the API runs (like `devSignIn` in
`app.ts`), never from env flags passed in.

**Bundling.** Add `src/demo/seed.ts` to `build.mjs`, giving `dist/seed.js`, so the demo can reseed
in production without `tsx`. It runs the same `fixtureRows()` as `pnpm db:seed`.

### 2. Reset

The world is one shared Postgres database, so everyone demoing at once sees each other's changes,
for example a saved list or a resolved ticket.

- `POST /demo/reset` (any demo login): runs the seed in-process (truncate + fixtures, about a
  second), then signs everyone out, because sessions are wiped with the tables.
- The demo app reseeds on every deploy: `run_command` is `migrate.js && seed.js && server.js`.
- A nightly reseed: an App Platform scheduled job running `node dist/seed.js` if the account has
  scheduled jobs, otherwise a GitHub Actions cron calling `POST /demo/reset` with a dedicated demo
  login.

Per-prospect worlds (one database or schema each) are not in this plan. If two prospects must not
see each other, run a second demo app. The old Proxy-per-request idea only worked for the in-memory
mock.

### 3. Clients

**Portal.**

- `SignInPage`: when `flags.demo`, show the demo login form, then the persona picker, instead of
  `PasswordSignIn`.
  - The picker reuses the `CHOICES` card layout from `DevSignInPage`, fed by `GET /demo/personas`.
  - Picking an athlete-app persona sends the browser to `/app` after the session is set.
- `Layout.tsx`, when `flags.demo`:
  - a "Demo · sample data" `InfoPill` in the top bar;
  - "Switch persona", which signs out of the persona only and goes back to the picker;
  - "Reset demo", which asks in the shared `Confirm` panel first.
- `<meta name="robots" content="noindex">` in demo builds (`VITE_DEMO=1`, set only on the demo app).

**Athlete app (web).**

- Exported with `expo export --platform web` and served at `/app` on the same host. Being on the
  same origin means the session cookie and `/api` calls work as they do on the portal
  (`apps/athlete/src/api/auth.ts`: web uses the browser's cookie).
- Needs Expo's base URL set to `/app` for that build.
- When `flags.demo`, the welcome screen sends people to the portal's `/sign-in` (one picker, one
  place), and the Me tab gets the same "Switch persona" and "Reset demo".

### 4. Hosting: a second App Platform app, `team-impact-demo`

Same repo and branch as staging, its own hostname, and its own cookies.

- **Database.** A second database, `demo`, in the existing `team-impact-staging-db` cluster. This
  costs nothing extra; the `DEMO_MODE` rule requires the name.
- **`.do/demo.yaml`.**
  - `api` service:
    - `DEMO_MODE=1`, `NODE_ENV=production`, `TRUST_PROXY=1`.
    - Secrets: `SESSION_SECRET` (its own, not staging's) and `DEMO_ACCOUNTS`.
    - Both feature flags on.
    - No SMTP or Expo token.
    - `OPENAI_API_KEY` left out, so new posts wait in the staff queue. That doubles as the moderation
      demo for Maya, and nothing is sent to OpenAI.
  - `portal` static site built with `VITE_DEMO=1`.
  - `athlete` static site from the Expo web export, routed at `/app`.
- **Uploads.** A separate Spaces bucket, `team-impact-demo` (covered by the existing Spaces
  subscription), so photo uploads work and never land in staging's bucket. Resume reading needs no
  bucket: the file is never stored.
- **`deploy-demo.sh`**, alongside `deploy-staging.sh`: secrets prompted, temporary spec file.
- **Cost.** One more `apps-s-1vcpu-1gb` service; static sites are free.

### 5. A demo login per prospect

`pnpm --filter @team-impact/api demo:account <email>` prints a fresh random password once, and the
`email:hash` line to add to `DEMO_ACCOUNTS`. No plaintext is stored anywhere. Revoking means removing
the line and redeploying.

### 6. Tests

- `env.ts`:
  - `DEMO_MODE` with `MOCK_API` is refused.
  - `DEMO_MODE` with a database name without `demo` is refused.
  - `DEMO_MODE` with `SMTP_URL` is refused.
  - Production with `DEMO_MODE` doesn't require SMTP.
- Gate:
  - Every route but the three open ones answers 401 without `ti_demo`.
  - Wrong password and unknown email get the same answer.
  - The rate limit applies.
- Personas:
  - Each persona gets a working session whose `GET /me` matches the fixture user.
  - Elena's session works without a two-factor step.
  - Without `DEMO_MODE` the route doesn't exist.
- Switched off: password sign-in, sign-up, reset and `DELETE /me` answer 403 `demo_mode`, and a
  coach invite reaches only the log mailer.
- Reset: a write is gone after `POST /demo/reset`, and old sessions stop working.
- Portal: with `flags.demo`, the form, then the picker, then the right home. Without it, unchanged.

## Order of work

1. API demo mode: env rules, log mailer and push, `ti_demo` gate, personas, switched-off routes,
   flag, tests.
2. Seed entry point and `POST /demo/reset`.
3. Portal: demo sign-in, picker, pill, switch persona, reset, noindex.
4. `.do/demo.yaml`, `deploy-demo.sh`, the `demo` database and bucket; create the app and 2–3 demo
   logins. The demo works for the recruiter and staff personas from here.
5. Athlete web export at `/app` and its demo bits, for the other five personas.
6. Nightly reseed.

## Open questions

1. **Which personas?** Steps 1–4 give recruiter and staff. Athlete, parent, teen, coach and member
   need step 5.
2. **Hostname:** a `demo.` subdomain on our domain, or the App Platform default URL.
3. **Concurrency:** is a shared world (with Reset) fine, or will several prospects demo at once and
   need separate apps?
4. **Moderation in the demo:** leave OpenAI off (new posts wait for staff, which shows the queue),
   or give the demo its own key so posts appear at once?
5. **Fixture domains:** keep the real-looking `tufts.edu` / `northbeam.com` addresses (no mail is
   ever sent), or switch the fixtures to `example.org`-style domains for everyone? Changing them
   touches the mock API, the tests and the demo recordings.
