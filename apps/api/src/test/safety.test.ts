import { expect, it } from 'vitest';
import { id, USERS } from '../mock/fixtures';
import { describeBackends } from './backends';

const COACH_POST = id(401);
const HELD = id(306); // in review: staff and its creator only
const FINANCE = id(305); // open interest
const MATEO = id(150); // Lisa's child
const NOAH_POST = id(406);

const postIds = (body: { items: { id: string }[] }) => body.items.map((p) => p.id);

describeBackends('safety', 'reports', (h) => {
  const report = { target: { kind: 'community', id: FINANCE }, reason: 'spam' };

  h.itNeeds(['staff'])(
    'turns a report into a staff ticket, naming nobody to the reporter',
    async () => {
      const athlete = await h.signInAs('athlete');
      const res = await athlete.post('/reports', {
        target: { kind: 'post', id: COACH_POST },
        reason: 'bullying',
        note: 'Not OK',
      });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ reason: 'bullying', note: 'Not OK', status: 'open' });
      expect(res.text).not.toContain(USERS.coach.id);

      const staff = await athlete.app.signInAs('staff');
      const tickets = await staff.get('/staff/moderation/tickets');
      expect(tickets.status).toBe(200);
      const ticket = tickets.body.find(
        (t: { target: { id: string } }) => t.target.id === COACH_POST,
      );
      expect(ticket).toMatchObject({
        status: 'open',
        reportCount: 1,
        reasons: ['bullying'],
        target: { kind: 'post' },
      });
      expect(ticket.preview).toContain('Practice moves');

      const mine = await athlete.get('/me/reports');
      expect(mine.status).toBe(200);
      expect(mine.body).toHaveLength(1);
      expect(mine.body[0]).toMatchObject({ id: res.body.id, status: 'open' });
    },
  );

  h.itNeeds(['posts', 'communities'])(
    'hides the reported post from the reporter only',
    async () => {
      const athlete = await h.signInAs('athlete');
      expect(postIds((await athlete.get('/feed')).body)).toContain(COACH_POST);
      const sent = await athlete.post('/reports', {
        target: { kind: 'post', id: COACH_POST },
        reason: 'bullying',
      });
      expect(sent.status).toBe(201);
      expect(postIds((await athlete.get('/feed')).body)).not.toContain(COACH_POST);
      const parent = await athlete.app.signInAs('parent');
      expect(postIds((await parent.get('/feed')).body)).toContain(COACH_POST);
    },
  );

  it('refuses a duplicate with 409, but collects other people’s reports into one ticket', async () => {
    const athlete = await h.signInAs('athlete');
    expect((await athlete.post('/reports', report)).status).toBe(201);
    const again = await athlete.post('/reports', report);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('conflict');

    const coach = await athlete.app.signInAs('coach');
    expect((await coach.post('/reports', { ...report, reason: 'other' })).status).toBe(201);
    const staff = await athlete.app.signInAs('staff');
    const res = await staff.get('/staff/moderation/tickets');
    expect(res.status).toBe(200);
    const tickets = res.body.filter((t: { target: { id: string } }) => t.target.id === FINANCE);
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ reportCount: 2, reasons: ['spam', 'other'] });
  });

  it('only reports what the reporter can see', async () => {
    const teen = await h.signInAs('teen');
    // A held community shows only to staff and its creator, so a teen can't confirm it exists.
    const held = await teen.post('/reports', {
      target: { kind: 'community', id: HELD },
      reason: 'spam',
    });
    expect(held.status).toBe(404);
    const recruiter = await teen.app.signInAs('recruiter');
    const child = await recruiter.post('/reports', {
      target: { kind: 'profile', id: MATEO },
      reason: 'other',
    });
    expect(child.status).toBe(404);
    const parent = await teen.app.signInAs('parent');
    const person = await parent.post('/reports', {
      target: { kind: 'profile', id: USERS.jordan.id },
      reason: 'impersonation',
    });
    expect(person.status).toBe(201);
    // Nobody reports themselves.
    const self = await parent.post('/reports', {
      target: { kind: 'profile', id: USERS.lisa.id },
      reason: 'other',
    });
    expect(self.status).toBe(404);
  });

  it('refuses a report without a sign-in', async () => {
    const app = await h.start();
    expect((await app.anonymous().post('/reports', report)).status).toBe(401);
    expect((await app.anonymous().get('/me/reports')).status).toBe(401);
  });
});

describeBackends('safety', 'blocking', (h) => {
  it('blocks, lists and unblocks, and a second block changes nothing', async () => {
    const athlete = await h.signInAs('athlete');
    const block = await athlete.post(`/blocks/${USERS.noah.id}`);
    expect(block.status).toBe(201);
    expect(block.body.user.id).toBe(USERS.noah.id);
    const again = await athlete.post(`/blocks/${USERS.noah.id}`);
    expect(again.status).toBe(201);
    expect(again.body.blockedAt).toBe(block.body.blockedAt);
    const list = await athlete.get('/blocks');
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);

    expect((await athlete.delete(`/blocks/${USERS.noah.id}`)).status).toBe(204);
    expect((await athlete.get('/blocks')).body).toHaveLength(0);
    expect((await athlete.delete(`/blocks/${USERS.noah.id}`)).status).toBe(404);
  });

  it('won’t let you block yourself or someone who isn’t there', async () => {
    const athlete = await h.signInAs('athlete');
    expect((await athlete.post(`/blocks/${USERS.jordan.id}`)).status).toBe(400);
    expect((await athlete.post(`/blocks/${id(9999)}`)).status).toBe(404);
  });

  it('can block staff like anyone', async () => {
    const athlete = await h.signInAs('athlete');
    const res = await athlete.post(`/blocks/${USERS.staff.id}`);
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('staff');
  });

  it('keeps one person’s blocks to themselves', async () => {
    const athlete = await h.signInAs('athlete');
    await athlete.post(`/blocks/${USERS.noah.id}`);
    const coach = await athlete.app.signInAs('coach');
    expect((await coach.get('/blocks')).body).toHaveLength(0);
  });

  h.itNeeds(['posts', 'communities'])(
    'removes a blocked person’s posts from the feed, both ways, and undoes cleanly',
    async () => {
      const athlete = await h.signInAs('athlete');
      expect(postIds((await athlete.get('/feed')).body)).toContain(NOAH_POST);
      expect((await athlete.post(`/blocks/${USERS.noah.id}`)).status).toBe(201);
      expect(postIds((await athlete.get('/feed')).body)).not.toContain(NOAH_POST);
      expect((await athlete.delete(`/blocks/${USERS.noah.id}`)).status).toBe(204);
      expect(postIds((await athlete.get('/feed')).body)).toContain(NOAH_POST);
    },
  );
});
