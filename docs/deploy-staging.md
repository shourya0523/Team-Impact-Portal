# Staging: the real API on DigitalOcean (TI-5)

How to stand up the API on the database (not `MOCK_API`) with the portal, on DigitalOcean App
Platform, following Stack decisions §2. The app is described by `.do/app.yaml`; the steps below
create what it needs. They are written so a browser agent can follow them in the web consoles.

## What you get, and what you don't yet

One hostname, `https://<app>.ondigitalocean.app`:

- `/` is the portal (static build).
- `/api/*` is the API, with `/api` stripped before it reaches Fastify (the same shape as the Vite
  proxy in development). So health is `/api/health` and sign-in is `/api/api/auth/sign-in/email`.

The real API serves every area the clients use: Better Auth under `/api/auth` (sign-up, email
verification, sign-in, two-factor, password reset, sign-out) plus the ported routes in
`apps/api/src/routes` (session, sign-up, teams and joining, profiles, people directory, cards,
uploads, communities, feed, posts, events, notifications, recruiter search and lists with their
swipe deck, staff tools), `/health`, `/config/flags` and `POST /events`. The portal and the athlete
app sign in with email and password against it (docs/auth.md); the passwordless dev sign-in exists
only on the mock API and is never shown here. `pnpm dev:mock` is still there for screen work.

Staging also hosts the demo: demo logins at `/demo` that sign in as sample people, and the athlete
app's web build at `/app` for them (`docs/deploy-demo.md`).

Never turn `MOCK_API` on in a deployed environment: it serves fixture data and lets anyone sign in
as any role without a password.

Other gaps: the athlete app's emailed links land on the portal for now.
Email goes through Resend from `no-reply@updates.teamimpact.app`, a domain verified there, so
verification and reset links reach any address.

## Before the browser agent starts (a person does these)

1. Merge the branch that adds `.do/app.yaml` and `apps/api/src/migrate.ts` into `main`: the app
   deploys from `main`.
2. Be signed in, in the agent's browser, to DigitalOcean (the team account that will pay), GitHub
   (with access to `shourya0523/Team-Impact-Portal`), Resend and, if moderation is wanted, the
   OpenAI platform.
3. Agree the spend: roughly 30 USD a month at list price (smallest Managed Postgres, one 1 GB API
   instance, Spaces). Check the prices shown in the console; these are estimates.

## Brief for the browser agent

Copy everything in this section into the agent.

> You are setting up a staging environment in web consoles. Work only in the accounts already
> signed in. Rules:
>
> - Create only the resources named below. Never delete, resize or edit anything that already
>   exists. If a name is taken, stop and report.
> - Secrets (keys, passwords, connection strings) go straight from the page that shows them into
>   the DigitalOcean field that needs them. Never write a secret into chat, a document, a ticket or
>   a screenshot caption.
> - Stop and ask the person if: a page asks for payment details or a plan upgrade, a price is much
>   higher than about 30 USD a month in total, a step needs a login or 2FA code, or a deploy fails
>   twice with the same error.
> - Region is New York (NYC3) for everything.
>
> **Step 1. Database.** DigitalOcean → Databases → Create. PostgreSQL 17, NYC3, the smallest
> single-node plan. Name: `team-impact-staging-db`. Wait until it is online. Do not copy the
> connection string anywhere; the app attaches to the cluster by name.
>
> **Step 2. Uploads bucket.** DigitalOcean → Spaces Object Storage → Create bucket. NYC3, name
> `team-impact-staging-uploads` (if taken, add a short suffix and remember the final name). File
> listing: restricted (private). No CDN. Then Spaces → Access Keys → create a key named
> `team-impact-staging-api` with Limited Access: Read/Write/Delete on that one bucket only. Keep
> the page with the key id and secret open for step 5; the secret is shown once.
>
> **Step 3. Email.** Resend → API Keys → create `team-impact-staging`, permission "Sending access".
> Keep it for step 5. The SMTP URL is `smtps://resend:<API KEY>@smtp.resend.com:465`.
>
> **Step 4. Moderation key (only if the person said to).** OpenAI platform → API keys → create
> `team-impact-staging` in the project they named. Keep it for step 5. If skipped, delete the
> `OPENAI_API_KEY` line from the spec in step 5.
>
> **Step 5. The app.** DigitalOcean → App Platform → Create App. Choose GitHub, authorise the
> `shourya0523/Team-Impact-Portal` repository if asked, branch `main`. Then open the app spec
> editor (Edit app spec / "Edit your App Spec") and replace the whole spec with the contents of
> `.do/app.yaml` from the repository's `main` branch. Replace each `REPLACE_ME`:
>
> - `SESSION_SECRET`: 48 or more random characters. Generate them in the browser console with
>   `crypto.randomUUID() + crypto.randomUUID()` and paste the result; do not reuse it anywhere.
> - `SMTP_URL`: the SMTP URL from step 3.
> - `S3_BUCKET`: the bucket name from step 2.
> - `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`: from step 2.
> - `OPENAI_API_KEY`: from step 4, or the line removed.
>
> Check that the secret variables (five, or four if `OPENAI_API_KEY` was removed) show as
> encrypted. Create the app and wait for the first
> deploy. In the `api` component's build log the build command should be
> `pnpm --filter @team-impact/api build`; in its runtime log you should see
> `Migrations are up to date.` and then the server listening. If the build instead runs the whole
> monorepo (`turbo run build`) or fails, copy the last 30 lines of the log to the person and stop.
>
> **Step 6. Bucket CORS.** Copy the app's URL (`https://….ondigitalocean.app`). Spaces → the
> bucket → Settings → CORS Configurations → Add: Origin = that URL, Allowed Methods = GET and PUT,
> Allowed Headers = `*`, Max Age = 3600.
>
> **Step 7. Check.** Open `<app URL>/api/health`: it must show `{"status":"ok","version":"<a
commit hash>"}`. Open `<app URL>/api/config/flags`: it must show `identitySearch: true` and
> `devSignIn: false`. Open `<app
URL>/`: the portal's sign-in screen (email and password) must load.
>
> **Step 8. Report.** Reply with: the app URL, the database cluster name, the bucket name, the
> names (not values) of the keys you created in DigitalOcean, Resend and OpenAI, the monthly
> prices the console showed, and anything you skipped or that failed. No secret values.

## After it is up

- Create the first staff account, since staff can't sign up: `staff:create` from a machine you
  have added to the cluster's Trusted sources (docs/auth.md, "Staff accounts"). Recruiters sign up
  on the portal with an address on a company domain staff registered.
- Check sign-in end to end: sign up as a recruiter on a registered domain, open the emailed link
  (it lands on `/verified`), sign in, and the portal home loads; a wrong password shows one generic
  error; sign out returns to sign-in; `/api/auth/dev-sign-in` answers 404.
- Add each resource to the provisioning inventory (resource, provider, account, who pays, moved?)
  and tick the matching TI-5 criteria.
- The athlete app's `preview` EAS build profile (`apps/athlete/eas.json`) points at staging's
  `/api`; change it there if the staging URL changes.
- Migrations run on every deploy before the server starts (`node dist/migrate.js`). To roll one
  back, run `db:rollback` from a machine allowed to reach the cluster (Databases → Settings →
  Trusted sources).
- Rate limits are in memory per instance (docs/auth.md): keep the API at one instance until they
  move to Valkey.
- Before real users: a custom domain and the move to Team Impact's own account (Stack decisions §2).
  `MAIL_FROM` must stay on a domain Resend has verified (`updates.teamimpact.app` today), or Resend
  refuses the mail.

## CI/CD (TI-1)

How a change reaches staging:

1. **Pull request → CI** (`.github/workflows/ci.yml`): format check, then typecheck, lint and build,
   then tests against a throwaway Postgres. On PRs Turborepo runs only the packages the PR changed
   and their dependents.
2. **Merge to `main` → deploy.** App Platform builds and deploys `main` on every push
   (`deploy_on_push` in `.do/app.yaml`); nothing else has to run.
3. **Deploy → smoke test** (`.github/workflows/staging-smoke.yml`): waits until `/api/health`
   reports the merged commit (15-minute budget), then checks the flags, that a signed-out
   `get-session` is `null`, that `/api/auth/dev-sign-in` is 404 (so `MOCK_API` is off), and that the
   portal and its client-side routes load. A red run means the deploy failed, was slow, or went out
   broken: read the `api` component's logs in DigitalOcean. Run it by hand from the Actions tab
   ("Run workflow"). It reads public URLs only and needs no secrets; set the repository variable
   `STAGING_URL` if the URL changes.

4. **Smoke test passes → athlete app update** (`.github/workflows/athlete-update.yml`): when the
   merge touched `apps/athlete`, `packages/` or the lockfile, publishes the app's JavaScript to the
   EAS Update `preview` channel, which preview builds (`eas.json`) read. Idle until set up: run
   `npx eas-cli@latest update:configure` in `apps/athlete` while logged in to the Expo account that
   should own the app (it adds `updates.url` and the project ID to `app.json` and channels to
   `eas.json`; commit that), then add an `EXPO_TOKEN` repository secret (an Expo robot token).
   Until both exist, runs end early with a notice.

`main` is protected by the "Main" ruleset (PR with one approval, no force-push or deletion); CI's
`check` job should be a required status check there so a red PR cannot merge.

### Production (when it exists)

Production deploys from a `prod` branch; `main` stays staging. To release, open a PR from `main`
into `prod` once staging looks right, and merge it. `.github/workflows/release.yml` then tags the
commit (`v2026.12.05`, then `.2`, `.3` the same day) and publishes a GitHub release whose notes list
the PRs merged since the last one. For an urgent fix, branch from `prod`, merge into `prod`, then
merge `prod` back into `main`. Protect `prod` with its own ruleset (PR required, CI required, no
force-push or deletion). The production app itself (its own spec, database and app) is not set up
yet.

#### Decisions for production (December 2026)

- **Account:** for now production lives in the same DigitalOcean team as staging (ACM), with its
  own resources: bucket `team-impact-prod-uploads`, Spaces key `team-impact-prod-api`, and Resend
  and OpenAI keys named `team-impact-prod`. It moves to Team Impact's own account at handover.
- **Domain: `https://teamimpact.app`.** Its DNS is in Cloudflare (zone `teamimpact.app`). When the
  production app exists, add `teamimpact.app` as its primary domain in App Platform (and
  `www.teamimpact.app` redirecting to it), then add the records App Platform asks for in
  Cloudflare as **DNS only**, not proxied (a CNAME at the root works because Cloudflare flattens
  it). The spec's `${APP_URL}` then becomes `https://teamimpact.app`, so `API_URL` is
  `https://teamimpact.app/api`; point the production bucket's CORS origin there too. Leave the
  existing records alone: the root MX, SPF and `cf2024-1._domainkey` records are Cloudflare Email
  Routing (mail to @teamimpact.app), and `updates.` and `mail.` belong to Resend.
- **Email:** production sends as `Team Impact <no-reply@mail.teamimpact.app>` (verified in
  Resend); its Resend key can only send from `mail.teamimpact.app`. Staging keeps
  `updates.teamimpact.app`.
- **Google and Apple sign-in stay off in production until we decide otherwise.** Don't set
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` or any `APPLE_*` variable in production's
  environment; without them the API offers neither provider. Revisit once the client buttons
  exist (build task 4 in `docs/open-items.md`), the provider accounts are owned by Team Impact,
  and Apple's paid developer account is in place. Staging can try them first.
