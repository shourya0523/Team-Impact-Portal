import type { Area } from '../routes';

/**
 * Which areas of the real API are ported (docs/real-api-migration.md). A test written with
 * `describeBackends` (./backends.ts) always runs on the mock, and on the database only once every
 * area it names is `true` here. Flip your area to `true` in the PR that ports it.
 *
 * To try an area's tests on the database before flipping it, list it in `TEST_PORTED`:
 *   TEST_PORTED=session,join pnpm --filter @team-impact/api exec vitest run src/test
 * (`TEST_PORTED=all` runs every area.)
 */
export const PORTED: Record<Area, boolean> = {
  session: false,
  signup: false,
  join: false,
  team: false,
  profiles: false,
  cards: false,
  uploads: false,
  communities: false,
  'community-create': false,
  'community-members': false,
  posts: false,
  events: false,
  notifications: false,
  recruiter: false,
  lists: false,
  staff: false,
  'staff-admin': false,
  'staff-tools': false,
  safety: false,
};

/** Whether every area in `areas` runs on the database: ported, or listed in `TEST_PORTED`. */
export const isPorted = (areas: readonly Area[], env: NodeJS.ProcessEnv = process.env) => {
  const forced = new Set((env.TEST_PORTED ?? '').split(',').map((a) => a.trim()));
  return areas.every((a) => PORTED[a] || forced.has(a) || forced.has('all'));
};
