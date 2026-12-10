# Open items after the real-API migration

What is still open now that the clients run on the real database API (`docs/real-api-migration.md`
has how it was built). Each item says who has to act: a product decision, a build task, a
platform/credentials step, or a check nobody has run yet.

## Decided (for the record)

- **Recruiter admission.** Recruiters at a registered partner domain are admitted once their email
  is verified, with no staff approval. Acceptable only because every recruiter has two-factor
  sign-in (`docs/auth.md`).
- **Recruiter two-factor.** An emailed 6-digit code at every sign-in (10 minutes, 5 tries, one
  resend per 30 s and 10 codes an hour per account), on from account creation and impossible to
  turn off (migration 0015 and a database check). An authenticator app is an optional extra on
  the portal's Account page, with backup codes only for those who set it up. Trade-off accepted:
  someone with access to a recruiter's inbox can reset the password and read the code; recruiters
  use work inboxes that usually have their company's own security.
- **Recruiters sign in with email and password only.** Better Auth's two-factor challenge only
  follows password sign-in, so Google and Apple sign-up and sign-in are refused for recruiters
  (`PASSWORD_SIGN_IN_REQUIRED`). Making them work would mean copying the plugin's private
  challenge format into our own hook.
- **No birth date for recruiters or staff.** They are adults by role, like coaches. The 18+ rule
  that matters stays: recruiters never see anyone under 18 (`onEmployerPortal`).
- **Consent history** lists every consent record, including the terms and parent-agreement rows
  sign-up writes. Kept as built.
- **Team logos** go through `/media` like every upload; staff and the team's coaches may set them.
- **Push** goes through Expo's push service, with the `notifications` row as the outbox.
- **Which sign-in the clients show** is decided at runtime by the API (`/config/flags`
  `devSignIn`, true only on the mock API), not by a build variable, so the CD builds need no
  extra settings.
- **Promoting a recruiter to staff** (staff script) clears their two-factor, since staff use the
  athlete app, which has no code step.

## Product decisions still open

1. **Feed ranking past 500 posts.** Feeds rank the newest 500 posts (`RANK_WINDOW`); older ones
   follow newest first. Revisit before communities get that busy. (Deferred, 5 Dec.)
2. **Staff two-factor.** Not required yet, because staff also use the athlete app, which has no
   two-factor screens. Adding `'staff'` to `TWO_FACTOR_ROLES` turns it on once it does.

## Build tasks

1. **Athlete web build hosting and app links** (why invite links on staging open the portal):
   - host `expo export --platform web` as its own DigitalOcean static site (e.g. `app.<domain>`)
     with `catchall_document: index.html`;
   - set `ATHLETE_APP_URL` to it and add it to `CORS_ORIGINS` in `.do/app.yaml`;
   - serve `/.well-known/apple-app-site-association` (Team ID + bundle ID, `/invite/*`) and
     `/.well-known/assetlinks.json` (package + Play signing SHA-256) from it, no redirects;
   - build the apps with `ATHLETE_APP_LINK_HOST=app.<domain>` (a new build, not an OTA update).
     Until then, athletes' verify/reset emails also end on the portal's pages.
2. **Coach logo UI.** Coaches may set a team logo through the API, but the portal has no coach
   team-settings page and the athlete app's coach team edit has no logo picker.
3. **Staff "remove authenticator" action.** A recruiter who loses their optional authenticator
   and backup codes can't remove it themselves (removal needs a code). Email codes keep working,
   but staff can only clear the authenticator in the database. Add a button on the staff
   Recruiters page.
4. **Google and Apple buttons in the clients.** The API supports both (sign-up carries the
   onboarding answers through OAuth server context); no button is wired yet (`TODO(google)` in
   `apps/athlete/src/app/sign-up.tsx`). Shipping Google in the iOS app also requires Sign in with
   Apple (App Review 4.8).
5. **Expo push receipts.** Tickets are read; receipts (a second `DeviceNotRegistered` source) are
   not yet.
6. **Mock parity.** The mock ignores `channel_preference` for push, and has no two-factor step:
   the code screen and the authenticator settings only run against the real API (`devSignIn`
   false in `/config/flags`).
7. **Analytics.** Team logo changes are not tracked as `team.updated`.
8. **Shared rate limits.** Better Auth's rate limits are kept in memory per instance; move them to
   Valkey before the API runs on more than one instance (`docs/auth.md`).
9. **Resume reader merges jobs on a common layout** (TI-175 athlete smoke test B3, still
   reproducible with the layout reader on 9 Dec). Experience written one job per line as
   `Role, Organisation   Mon YYYY - Mon YYYY` (a Data Analyst Intern line dated Jun 2026 – Aug
   2026 followed by a Treasurer, Tufts Investment Club line dated Sep 2025 – Present, and two
   more) comes back as a single entry, organisation "Tufts Investment Club Sep 2025", with `checkEntries`
   empty, so nothing warns the athlete. Add the layout to `apps/api/src/resume/test/corpus.ts` and
   flag any entry whose organisation contains a date as **Check**.
10. **Child age never moves** (TI-175 parent smoke test B3). Joining keeps only the age the birth
    date gave that day (`children.age` is a `smallint`; the birth date is dropped, `NewChild` in
    `packages/contracts/src/signup.ts`, `policy/team-join.ts`), and the Child tab edits it as a
    plain Age box. Nothing updates it on a birthday, and nothing happens when a child turns 13 (PRD
    §2: they move to a teen account). Suggested fix: store birth month and year, derive the age,
    and prompt the parent before 13.
11. **"Add a child" for parents already on a team** (TI-175 parent smoke test, pitch 1). The API
    accepts a join request from a parent on the team when it adds children (`addingChildren` in
    `apps/api/src/policy/team-join.ts`), but the only screen that adds children is the onboarding
    request (`ChildRows` in `apps/athlete/src/app/onboarding/request.tsx`); the Child tab has no
    way in. The same pitch asked for inviting a co-parent to the family, also not built.

## Platform and credentials (Shourya)

1. **Push:** run `eas init` (or set `EAS_PROJECT_ID`), add the APNs key and FCM credentials in EAS,
   and make a development build (Expo Go on Android has no push). Set `EXPO_ACCESS_TOKEN` in the
   platform store only if the Expo project turns on enhanced push security.
2. **Google / Apple OAuth:** client IDs per platform, redirect URIs on the API, secrets
   (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, Apple key) in the platform store.
   Production keeps both **off** for now (no `GOOGLE_*` or `APPLE_*` there); see "Decisions for
   production" in `docs/deploy-staging.md`.
3. **`SESSION_SECRET` is now permanent.** It also encrypts two-factor secrets and backup codes:
   rotating it breaks every optional authenticator (email codes keep working).
4. **Email sender.** Two-factor codes make email part of signing in; keep the verified sending
   domain (`MAIL_FROM`) and SMTP credentials healthy on staging and production.
5. **Local cleanup** (optional): `dropdb team_impact_auth_test; dropdb team_impact_deletion_test`.

## Not verified yet

- The whole real API against the live staging database (migrations through
  `0016_open_community`; check the deploy logs and the CD smoke test).
- Any flow on a physical iPhone or Android phone, including push delivery, the permission prompt
  and tapping a notification.
- Real Google and Apple sign-in with real provider credentials.
- The portal's sign-in code screen and Account page in a real browser (jsdom tests only).
- Sign-in code emails through real SMTP on staging.
