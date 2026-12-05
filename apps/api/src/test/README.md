# API tests on two backends

Route tests run against the **mock** (`MOCK_API`, `MockWorld`) and the **real** API (PGlite with
every migration, real Better Auth sessions) from one file. Both start from the same world: the
database is seeded from the mock's fixtures (`src/db/seed/fixtures.ts`), with the same ids, so
`USERS.jordan.id` or `id(303)` mean the same thing on both. No Docker needed.

| File                 | What it is                                                                       |
| -------------------- | -------------------------------------------------------------------------------- |
| `backends.ts`        | `describeBackends`, `backendHarness`, `signInAs`                                 |
| `ported.ts`          | `PORTED`: which areas of the real API are done                                   |
| `hard-rules.test.ts` | The CLAUDE.md hard rules over HTTP, on both backends                             |
| `agents.ts`          | `Agent` (`get` / `post` / `put` / `patch` / `delete` → `{ status, body, text }`) |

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
  with the seed password, so the agent holds a real `ti.session_token` cookie. Recruiters need
  two-factor sign-in there: `signInAs` sets it up on their first sign-in in that app and answers
  the code after (`twoFactor: false` leaves them without it, held at 403 `two_factor_required`).
- Two people in the same world: `const a = await h.signInAs('recruiter'); const b = await
a.app.signInAs('staff')`. `h.start({ flags })` gives the app without signing in (`.anonymous()`,
  `.world` on the mock, `.db` on the real side).
- Apps close after each test; the block's database is dropped after the block.

**Assert the status before negative checks.** On an unported area every path answers 404, and
`expect(res.text).not.toContain(MEDICAL)` passes vacuously on a 404 body.

## Porting an area: enabling its tests

1. Fill in `src/routes/<area>.ts` (registered already; don't touch `routes/index.ts` or `app.ts`).
   Use `deps.guards.viewer` / `requireRole` and `paginate` from `routes/context.ts`, and the shared
   rules (`src/policy`, `can()` in contracts).
2. Move the area's mock tests (`src/mock/<area>.test.ts`, which build `mockApp()` directly) onto
   `describeBackends([<area>], …)` where they test routes. Tests that read or poke `MockWorld`
   internals stay mock-only (`h.itMockOnly`, or leave them as they are).
3. Run them on the database before flipping the switch:
   `TEST_PORTED=<area> pnpm --filter @team-impact/api exec vitest run src/test src/mock`
   (`TEST_PORTED=all` for everything; `pnpm test` goes through turbo, which drops this variable).
4. When they pass, set your area to `true` in `ported.ts` in the same PR. From then on CI runs them
   on both backends, including the blocks in `hard-rules.test.ts` that name your area.

A test that needs routes from several areas lists them all (`describeBackends(['communities',
'posts'], …)` or `h.itNeeds([...])`); it turns on when the last of them is ported.
