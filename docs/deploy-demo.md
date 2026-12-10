# Demo on staging: sample data behind demo logins

People we give a demo login to open staging's `/sign-in`, sign in with it, pick one of the sample people
(a persona) and use the product as them. It runs on staging itself (`.do/app.yaml`, runbook
`docs/deploy-staging.md`): the same API, database and portal the team tests on. Production never
has it.

## What it is

- `/sign-in` (portal) takes both: a demo login opens the persona picker (`/demo`); anything else
  is normal sign-in, so the team's accounts work as before. The form tries the demo logins first
  (they live in the `DEMO_ACCOUNTS` secret, not the database), then the database.
- `/app` is the athlete app's web build, for the coach, athlete, parent, teen and member personas.
  Recruiter Elena and staff Maya open in the portal.
- A persona's top bar shows "Demo · sample data" and **Switch persona**.

What's in it: the fixture world (`apps/api/src/db/seed/fixtures.ts`) plus `apps/api/src/demo/content.ts`:
19 athletes and alumni with published cards across Tufts soccer and basketball and Northeastern
hockey, photo posts, comments, upcoming events with RSVPs, likes, each persona's notifications and
Northbeam's saved searches and lists. Posts and events are dated around the time the data is
loaded. Card photos are CC0 illustrated portraits and post photos are CC0 or public domain, served
by the portal from `apps/portal/public/demo-media` (sources in its `CREDITS.md`).

How it stays safe (`apps/api/src/demo`):

- **Sample people can't receive mail.** When the sample data is loaded, every address in it moves
  to `@demo.invalid` (a domain that can never receive mail) and company domains to
  `<name>.demo.invalid`; LinkedIn links are left out. The mailer also drops anything sent to
  `@demo.invalid`. The only real addresses involved are the demo logins, and those live in the
  `DEMO_ACCOUNTS` secret, not the database.
- **Sample people have no password.** The seed's password is public (it's in the repo), so the
  loaded accounts get none: the persona picker is the only way in.
- **A persona can't break a sample person for everyone.** Deleting the account, changing its
  password or email, two-factor setup and every other auth route but "who am I" and sign-out
  answer 403 `demo_mode` for a persona's session.
- **The picker only signs into sample people.** It checks the account's address is
  `@demo.invalid`, so it can never sign into a real staging account.
- A demo login lasts 8 hours; tries are limited to 10 a minute per IP.

Everything is shared: prospects see what the team creates on staging, the team sees what personas
do, and new posts by personas wait in Maya's (staff) moderation queue when staging has no OpenAI
key.

## Set it up (once)

1. **Load the sample data into staging.** This **empties every table** first: every staging
   account, including staff made with `staff:create`, is gone afterwards. From the `api`
   component's Console in App Platform:

   ```bash
   cd apps/api && RESEED_CONFIRM=defaultdb node dist/reseed.js
   ```

   Or, from a machine in the cluster's Trusted sources with staging's `DATABASE_URL`:
   `RESEED_CONFIRM=defaultdb pnpm --filter @team-impact/api demo:seed`. It refuses to run unless
   `RESEED_CONFIRM` names the database. Then make the team's staff accounts again (`staff:create`,
   docs/auth.md).

2. **Demo logins.** On your machine, for everyone who should get one:

   ```bash
   pnpm --filter @team-impact/api demo:account first@company.com second@company.com
   ```

   It prints each password once, then the `DEMO_ACCOUNTS` value. To add people later, run it with
   the current value in `DEMO_ACCOUNTS` so theirs are kept:

   ```bash
   DEMO_ACCOUNTS='<current value>' pnpm --filter @team-impact/api demo:account new@company.com
   ```

3. **Staging settings.** App Platform → staging → Settings → App spec: apply the `/app` ingress
   rule, `DEMO_MODE`, `DEMO_ACCOUNTS` and the `athlete` static site from `.do/app.yaml`, and put
   the value from step 2 in `DEMO_ACCOUNTS` (encrypted).

4. **Check.**
   - `<URL>/api/config/flags` shows `demo: true`.
   - `<URL>/sign-in` still signs the team in, and a demo login there opens the picker. Elena opens recruiter search, Maya the staff
     pages, Jordan the athlete app at `/app`.
   - The athlete static site's build log shows `EXPO_PUBLIC_API_URL` set to the app's URL plus
     `/api`. If `${APP_URL}` wasn't filled in at build time, set the URL there by hand and redeploy.

## Run it

- **Send a login:** the email, its password (by a channel you'd trust with a password) and
  `<URL>/sign-in`. A demo login isn't a Team Impact account; it only opens the picker.
- **Revoke one:** remove its entry from `DEMO_ACCOUNTS` (keep the `;` between the rest) and
  redeploy. It stops working at once.
- **Fresh sample data:** step 1 again. It wipes staging too, so agree it with the team first.
- **Turn it off:** set `DEMO_MODE` to `false` and redeploy. The sample people stay in the database,
  but nobody can sign in as them.
