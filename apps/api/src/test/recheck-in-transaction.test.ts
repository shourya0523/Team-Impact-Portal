// Joining a team checks its rules twice on the real API: once up front, to refuse without taking
// locks, and again inside the transaction, with the rows locked. PGlite runs one transaction at a
// time, so a change landing between the two (a code revoked, a team archived, a second request)
// can't be raced here. Instead the up-front check is made to pass once, as if the change landed
// right after it: only the check inside the transaction can then refuse. Database only: the mock
// checks and writes in one synchronous step, with nothing in between.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { id, USERS } from '../mock/fixtures';
import { QR_TOKENS } from '../mock/team';
import { joinRequestProblem, qrCodeProblem } from '../policy';
import { backendHarness } from './backends';
import { DB_TIMEOUT_MS } from './db';

vi.mock('../policy', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../policy')>();
  return {
    ...actual,
    joinRequestProblem: vi.fn(actual.joinRequestProblem),
    qrCodeProblem: vi.fn(actual.qrCodeProblem),
  };
});

const SOCCER = id(201);
const classYear = new Date().getUTCFullYear() + 2;

/** The up-front check passes once, whatever it finds: the change lands just after it. */
const missUpFront = (check: typeof joinRequestProblem | typeof qrCodeProblem) =>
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

  it('a second request for the same team answers 409, never 500', async () => {
    const app = await h.start();
    const kai = await app.signInAs(USERS.kai); // his request to soccer is waiting already
    const ask = () => kai.post('/join-requests', { role: 'athlete', teamId: SOCCER, classYear });
    missUpFront(joinRequestProblem);
    const res = await ask();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('You already asked to join this team');
    // Both checks missed it, as two requests at once would: the unique index still answers 409.
    missUpFront(joinRequestProblem);
    missUpFront(joinRequestProblem);
    const both = await ask();
    expect(both.status).toBe(409);
    expect(both.body.error.message).toBe('You already asked to join this team');
  });

  it('someone who joined the team after the up-front check is refused', async () => {
    const app = await h.start();
    const jordan = await app.signInAs('athlete'); // on soccer already
    missUpFront(joinRequestProblem);
    const res = await jordan.post('/join-requests', { role: 'athlete', teamId: SOCCER, classYear });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Already on this team');
  });

  it('a QR code revoked after the up-front check doesn’t join the team', async () => {
    const app = await h.start();
    const leo = await app.signInAs('athlete', { newcomer: true });
    missUpFront(qrCodeProblem);
    const res = await leo.post(`/qr/${QR_TOKENS.revoked}/join`);
    expect(res.status).toBe(410);
    expect(res.body.error.message).toBe('The coach turned this code off');
    expect((await leo.get('/me')).body.teamIds).toEqual([]);
  });

  it('a team archived after the up-front check takes no QR join', async () => {
    const app = await h.start();
    const staff = await app.signInAs('staff');
    const leo = await app.signInAs('athlete', { newcomer: true });
    // Archiving revokes the team's codes as well; either refusal keeps the scan out.
    expect((await staff.post(`/staff/teams/${SOCCER}/archive`)).status).toBe(200);
    missUpFront(qrCodeProblem);
    const res = await leo.post(`/qr/${QR_TOKENS.live}/join`);
    expect(res.status).toBe(410);
    expect((await leo.get('/me')).body.teamIds).toEqual([]);
  });
});
