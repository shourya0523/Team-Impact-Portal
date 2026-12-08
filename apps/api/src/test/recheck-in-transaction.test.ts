// Joining a team checks its rules twice on the real API: once up front, to refuse without taking
// locks, and again inside the transaction, with the rows locked. PGlite runs one transaction at a
// time, so a change landing between the two (a code revoked, a team archived, a second request)
// can't be raced here. Instead the up-front check is made to pass once, as if the change landed
// right after it: only the check inside the transaction can then refuse. Database only: the mock
// checks and writes in one synchronous step, with nothing in between.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { id } from '../mock/fixtures';
import { joinRequestProblem } from '../policy';
import { backendHarness } from './backends';
import { DB_TIMEOUT_MS } from './db';

vi.mock('../policy', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../policy')>();
  return {
    ...actual,
    joinRequestProblem: vi.fn(actual.joinRequestProblem),
  };
});

const SOCCER = id(201);
const classYear = new Date().getUTCFullYear() + 2;

/** The up-front check passes once, whatever it finds: the change lands just after it. */
const missUpFront = (check: typeof joinRequestProblem) =>
  vi.mocked(check).mockReturnValueOnce(null);

const h = backendHarness('real', ['join', 'signup', 'staff-admin']);
afterEach(h.closeAll);
afterAll(h.dispose, DB_TIMEOUT_MS);

describe('rules checked again inside the transaction [real]', { timeout: DB_TIMEOUT_MS }, () => {
  it('a team archived after the up-front check refuses the join request', async () => {
    const app = await h.start();
    const staff = await app.signInAs('staff');
    const leo = await app.signInAs('athlete', { newcomer: true });
    expect((await staff.post(`/staff/teams/${SOCCER}/archive`)).status).toBe(200);
    missUpFront(joinRequestProblem);
    const res = await leo.post('/join-requests', { role: 'athlete', teamId: SOCCER, classYear });
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('No such team');
  });
});
