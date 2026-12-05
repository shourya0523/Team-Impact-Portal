# Plan: moving the clients from the mock API to the real API

Written 5 Dec 2026, on `main` at `74e3bf7`. Read with `docs/handoff-shell-mocked-endpoints.md`, `docs/data-model.md`, `docs/auth.md` and `docs/deploy-staging.md`.

## Where we are

|             | Mock API (`MOCK_API=1`)                                                         | Real API (database)                                                                                    |
| ----------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Routes      | ~140 across 21 files in `apps/api/src/mock/routes`, ~13.6k lines with the world | `/health`, `/config/flags`, Better Auth under `/api/auth`, `DELETE /me`, uploads/media, `POST /events` |
| State       | `MockWorld` (`mock/world.ts`): in-memory arrays, read and written synchronously | Postgres via Drizzle; schema covers nearly every area already (migrations 0000–0005)                   |
| Sign-in     | `POST /auth/dev-sign-in { role }`, `ti_session` signed cookie                   | Better Auth email + password, HttpOnly session cookie                                                  |
| Who uses it | Both clients, all screen work, smoke tests                                      | Staging deploy; the portal loads there but can't sign in                                               |

The contracts in `packages/contracts` already define every request and response, and the mock parses every response through them. **The paths and shapes don't change. Only what's behind them does.** Done well, the migration needs no client changes except sign-in.

## Approach: port one area at a time, mock stays as it is

1. **Real routes live in `apps/api/src/routes/<area>.ts`**, registered when `!mock`, next to `media.ts`. Each one has the same path, contract and status codes as its mock twin. The mock routes stay untouched, so `pnpm dev:mock` keeps working for screen work throughout.
2. **Share the rules, not the storage.** The hard product rules (child/teen visibility, medical membership, recruiter opt-in, private communities, contact details) live in `mock/world.ts` and `mock/policy.ts`, mixed in with array lookups. Before porting an area, move its rules into pure functions under `apps/api/src/policy/` that take plain rows and return decisions. The mock and the real routes then call the same code, so the two backends can't drift apart on a hard rule. Don't try to put `MockWorld` behind an async repository interface: it's synchronous and spread through every handler, so that rewrite costs more than porting does.
3. **One test suite, two backends.** The mock tests (`mock/*.test.ts`, including one per hard rule in `mock.test.ts`) call HTTP routes. Factor the hard-rule and per-area route tests into a harness that builds the app either on `MockWorld` or on a seeded test Postgres (`docker-compose.yml`), and run both in CI. An area is done when its tests pass on the real backend.
4. **One PR per area**, in dependency order. On the real backend, areas not yet ported answer 404, as they do today.

## Phase 0: groundwork (before any area)

- **Real guards.** Port `viewer` / `requireRole` from `mock/routes/context.ts` onto `authenticate` (Better Auth). Keep the suspended-company and suspended-account refusals, and the exact messages.
- **Test harness** from step 3 above, with a seed that mirrors `mock/fixtures.ts` (`db/seed/fixtures.ts` already exists, so check it matches).
- **Schema gap audit.** The tables exist for nearly everything. Check these `MockWorld` collections, which have no obvious table yet: staff suspensions (`staffTools.suspensions`, maybe `moderation_actions`?), feed ranking/tuning params (`ranking`), identity-search log (maybe `events_log`?), QR codes (`join_codes`?), and push outbox (probably not needed: it's a real push provider). Gaps become migration `0006+`, reviewed with `backend-design:review-migration`.
- **Pagination.** The mock cursor is an array offset (`paginate`). Use a keyset cursor (created_at, id) on the real side, opaque to clients. The contract is already `{ items, nextCursor }`.

## Phases by area

| #   | Area                      | Mock files                                                      | Routes | Notes                                                                                                                                                       |
| --- | ------------------------- | --------------------------------------------------------------- | -----: | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Session and sign-up       | `session.ts`, `signup.ts`                                       |     14 | `GET /me`, sign-out, consent records, children, coach invites. **Both clients switch to real sign-in here** (see Risks). `dev-sign-in` stays mock-only      |
| 2   | Teams and join flow       | `join.ts`, `team.ts`                                            |     18 | Colleges, teams, join requests, join codes / QR, roster. Needs B5 / B7 behaviour from the last smoke test (withdraw on team change, class year cap)         |
| 3   | Profiles and Impact Cards | `profiles.ts`, `cards.ts`, `uploads.ts`                         |     19 | Resume reading (`src/resume`) moves over unchanged. Reconcile mock `uploads.ts` with the real `routes/media.ts`, which already exists                       |
| 4   | Communities               | `communities.ts`, `community-create.ts`, `community-members.ts` |     13 | Moderation screening on create (`moderation.ts` is already real code). Medical-community flag, private-community approval                                   |
| 5   | Feed, posts, events       | `posts.ts`, `events.ts`, `feed.ts`, `activity.ts`               |     10 | Rallies → `reactions`, RSVPs, comments. Feed ranking is the largest piece of logic: port `feed.ts` / `tuning.ts` as pure functions first                    |
| 6   | Notifications and devices | `notifications.ts`                                              |      5 | `notifications`, `device_tokens`. Real push sending can follow later                                                                                        |
| 7   | Recruiter                 | `recruiter.ts`, `lists.ts`                                      |     10 | Search, cards, lists → `shortlists*`, `saved_searches`. Identity search behind its flag, every search logged. No child or teen rows can reach these queries |
| 8   | Staff and safety          | `staff.ts`, `staff-admin.ts`, `staff-tools.ts`, `safety.ts`     |     39 | Largest area. Companies, teams, moderation tickets, suspensions, reports, blocks. Can be split into two PRs                                                 |
| 9   | Tracking and cut-over     | `tracking.ts`                                                   |      1 | `POST /events` is already real. Point staging clients at the real API, run the athlete and parent smoke tests (`docs/testing`) against staging              |

Route counts are from a grep of `app.get/post/put/patch/delete` and are approximate.

## Auth and Google sign-in

### Where auth stands

- **Server: done for email and password** (TI-101, `docs/auth.md`, `apps/api/src/identity/`). Sign-up with the age gate, teen parent agreement, recruiter work-domain check and consent records, all in Better Auth's before-create hook. Also email verification, sign-in, reset, change password, revoke sessions, suspension checks, rate limits and log redaction. `@better-auth/expo` is installed on the API, and the `teamimpact://` scheme is a trusted origin.
- **Clients: not started.** Neither `apps/athlete` nor `apps/portal` depends on `better-auth` or `@better-auth/expo`. Both still call `POST /auth/dev-sign-in` (portal: `src/api/session.ts`). The athlete app has no `expo-secure-store`. `docs/auth.md` "Not done yet" lists the sign-in, verify and reset screens.
- **Our routes vs Better Auth's session.** The mock reads its own `ti_session` cookie. Real routes must use `app.authenticate` (Better Auth's `ti.session_token`). `GET /me` has to be rebuilt on that (phase 1).

### Google sign-in: not built, and switched off on purpose

`apps/api/src/identity/auth.ts` lists `/sign-in/social` and `/callback/:id` in `disabledPaths`, and there's no Google provider, client ID or env setting anywhere. Nothing in the clients mentions it (the only "Google" in the app is Google Fonts). Before building it, settle these with the PRD and the lead:

1. **Is it in scope for the pilot?** `docs/auth.md` only lists phone sign-in and school-plus-personal email as open ideas. Check the Notion PRD and Stack decisions.
2. **Sign-up through Google goes through the same onboarding (decided 5 Dec).** `apps/athlete/src/app/sign-up.tsx` already asks for the birth date first, sends under-13s to `/onboarding/under-13` before anything is stored, then asks for the role (or the teen parent agreement), then the account. "Continue with Google" is an alternative on that last **account** step, next to email and password. By then the app holds `birthDate`, `accountType`, `parentAgreed` and terms acceptance.
   - **The answers have to reach the before-create hook through the OAuth round trip.** It's the only place the rules run. **Checked 5 Dec against the installed `better-auth@1.7.12`: supported, no custom intent cookie needed.**
     - _Today it fails closed._ `identity/auth.ts` `user.create.before` reads the answers from `ctx.body`. On Google's callback that body holds no answers, so `checkSelfSignup` refuses and nothing is stored. Turning on Google without the change below gives "sign-in only", never a rule bypass.
     - _Don't use `additionalData`._ `signIn.social` accepts `additionalData` and stores it in the state, but Better Auth's own docs on `getOAuthState` call those keys client-supplied and untrusted.
     - _Use server context._ Add a `hooks.before` on `/sign-in/social` that runs `checkSelfSignup` on the answers in the request body and returns field errors at once, before anyone leaves for Google. If the answers pass, it calls `addOAuthServerContext({ signup: { accountType, birthDate, acceptTerms, parentAgreed } })`. Better Auth encrypts that into the state (`dist/api/state/oauth.mjs`, `dist/oauth2/state.mjs`), and the client can't change it.
     - _On the callback,_ `parseState` restores the state, and `user.create.before` reads `(await getOAuthState())?.serverContext?.signup` when `ctx.body` has no answers. It then runs the full `checkSelfSignup` again with Google's real email (the recruiter company-domain check needs it, and the email isn't known until the callback). No `signup` in server context means refused, nothing stored. The `after` hook writes consent records on this path too.
     - _Config:_ remove `/sign-in/social` and `/callback/:id` from `disabledPaths`, add `socialProviders.google` with `disableImplicitSignUp: true`, and have the sign-up screen send `requestSignUp: true` with the answers. The state lives 10 minutes, so someone who takes longer at Google starts again.
     - **No answers means no account.** Tests: Google callback with no server context, and with an under-13, a teen without `parentAgreed`, or a recruiter on a non-partner domain → refused, no `users` row.
   - **"Continue with Google" on the sign-in screen** (no onboarding answers) only signs in existing accounts (`requestSignUp` / `disableImplicitSignUp` on the provider). An unknown Google account goes to `/sign-up` and starts at the birth date, so nobody skips the age gate.
   - **Never create the row first and fill the age in later.** An under-13 would exist, however briefly, which breaks "refused, nothing stored".
   - **Email verification.** Google's `email_verified` stands in for our link. Trust it only when it's true.
3. **Account linking.** Link Google to an existing account only on a verified email match (`account.accountLinking`, `trustedProviders: ['google']`). Suspension and deletion checks must run on the Google path too (add a test).
4. **Recruiters.** A Google Workspace work email still has to pass the company-domain check. Personal Gmail never makes a recruiter.
5. **Teens and children.** The age comes from the birth date in onboarding, never from Google. Family Link accounts for under-13s can't get through, because the under-13 refusal comes first. Teens still need `parentAgreed`. Add tests: Google sign-up with no intent → refused, nothing stored. Under-13 intent → refused. Teen intent without `parentAgreed` → refused.
6. **iOS App Store.** Offering Google login in the iOS app means App Review guideline 4.8 also requires an equivalent privacy-focused login, which in practice means Sign in with Apple. Budget for both on iOS, or keep Google to the portal and web.
7. **Native flow.** Either `@better-auth/expo`'s `signIn.social` (opens a browser, returns through `teamimpact://`), or a native Google SDK that posts an `idToken` to `/sign-in/social`. Both need Google OAuth client IDs per platform (web, iOS, Android), redirect URIs on the API, and `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in the platform secret store, never in `.env` in git.

Sequencing: client email sign-in comes first (phase 1). Google is a separate phase **1b**, after point 1 (pilot scope) is confirmed. The Better Auth question in point 2 is settled: carry the answers in server context. It touches only `identity/` and the sign-in screens, so it can run in parallel with phases 2 onward.

## Risks to settle early

- **Native sign-in.** The athlete app relies on `fetch(..., { credentials: 'include' })` cookies. That works against the mock on web and the simulator, but Better Auth's HttpOnly cookie on a real iOS device across origins is unreliable. The design in `docs/auth.md` is `@better-auth/expo` with the session in `expo-secure-store`. Neither is installed in the app yet (`npx expo install`). Prove it on a physical iPhone in phase 1 before going further (build outside iCloud Desktop).
- **Hard rules on SQL.** In-memory filters become queries. A missing `WHERE` leaks a child profile to a recruiter. The shared policy functions plus the two-backend hard-rule tests are the main safeguard. Also run `backend-design:security-reviewer` on each phase's PR.
- **N+1 queries.** Mock handlers loop over arrays freely (feed, roster, search). Watch for this in phases 5 and 7 (`backend-design:hunt-n-plus-one`).
- **Mock drift during the migration.** Bug fixes land in the mock every week (see the smoke-test fixes). Once an area is ported, every fix to it must land in both. The shared policy functions make most fixes land once.

## Done when

- Every route the clients call is served by the database API, with the same contracts.
- The hard-rule tests pass on both backends in CI.
- Both clients sign in with real accounts on staging, and the athlete and parent smoke tests pass there.
- `MOCK_API` stays for screen work and tests. Retiring it is a separate decision.
