# API tests on two backends

Route tests run against the **mock** (`MOCK_API`, `MockWorld`) and the **real** API (PGlite with
every migration, real Better Auth sessions) from one file. Both start from the same world: the
database is seeded from the mock's fixtures (`src/db/seed/fixtures.ts`), with the same ids, so
`USERS.jordan.id` or `id(303)` mean the same thing on both. No Docker needed: unset, the real
backend runs on PGlite; set `TEST_DATABASE_URL` to a local throwaway Postgres to run on a real
server (CI does).

| File                   | What it is                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| `backends.ts`          | `describeBackends`, `backendHarness`, `signInAs`, `setUpTwoFactor`, `sentMail`, `tokenOf` |
| `ported.ts`            | `PORTED`: which areas of the real API are done                                            |
| `hard-rules.test.ts`   | The CLAUDE.md hard rules over HTTP, on both backends                                      |
| `agents.ts`            | `Agent` (`get` / `post` / `put` / `patch` / `delete` → `{ status, body, text }`)          |
| `db.ts`, `database.ts` | Test databases (PGlite or `TEST_DATABASE_URL`), migrated and seeded                       |
| `totp.ts`              | Authenticator codes for two-factor tests                                                  |
| `files.ts`             | Sample upload bytes                                                                       |
| `events.ts`            | Sample tracked events                                                                     |

## Writing a test

```ts
import { describeBackends } from '../test/backends';

describeBackends(['join'], 'join flow', (h) => {
  it('lists live teams only', async () => {
    const teen = await h.signInAs('teen'); // fresh fixture world, signed in
    expect((await teen.get('/colleges')).status).toBe(200);
  });

  h.itNeeds(['session'])('needs GET /me too', async () => {
    /* skipped on the database until `session` is ported as well */
  });

  h.itMockOnly('mock-only behaviour', async () => {
    /* never runs on the database */
  });
});
```

- The block runs as `join flow [mock]` always, and as `join flow [real]` once every area it names
  is `true` in `ported.ts`.
- `h.signInAs(who, { flags?, newcomer? })` starts a **fresh app on a fresh world** and signs in.
  `who` is a role (its `SIGN_IN_AS` fixture user, or `NEWCOMERS` with `newcomer: true`) or any
  fixture user (`USERS.sam`). Mock: the dev sign-in cookie. Real: `POST /api/auth/sign-in/email`
  with the seed password, so the agent holds a real `ti.session_token` cookie. Recruiters always
  have two-factor sign-in there: `signInAs` asks for the emailed code and types it in, as the
  portal does (or gives their authenticator app's code once its key is in `app.totpKeys`).
- Two people in the same world: `const a = await h.signInAs('recruiter'); const b = await
a.app.signInAs('staff')`. `h.start({ flags })` gives the app without signing in (`.anonymous()`,
  `.world` on the mock, `.db` on the real side).
- Apps close after each test; the block's database is dropped after the block.

**Assert the status before negative checks.** On an unported area every path answers 404, and
`expect(res.text).not.toContain(MEDICAL)` passes vacuously on a 404 body.

## Area switches

Every area is ported: `ported.ts` sets all of them to `true`, so CI runs every `describeBackends`
test on both backends, including the blocks in `hard-rules.test.ts`. Tests that read or poke
`MockWorld` internals stay mock-only (`h.itMockOnly`). If an area is ever set back to `false`,
`TEST_PORTED=<area> pnpm --filter @team-impact/api exec vitest run src/test src/mock` (or
`TEST_PORTED=all`) still runs it on the database; `pnpm test` goes through turbo, which drops that
variable.

A test that needs routes from several areas lists them all (`describeBackends(['communities',
'posts'], …)` or `h.itNeeds([...])`); it turns on when the last of them is ported.
