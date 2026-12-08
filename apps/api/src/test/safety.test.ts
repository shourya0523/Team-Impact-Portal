import { expect, it } from 'vitest';
import { id, USERS } from '../mock/fixtures';
import { drainPushes } from '../push/outbox';
import type { PushMessage, PushSender } from '../push/sender';
import { notify as mockNotify } from '../mock/activity';
import { notify } from '../notify';
import { type Agent, type BackendApp, describeBackends } from './backends';

const COACH_POST = id(401);
const HELD = id(306); // in review: staff and its creator only
const FINANCE = id(305); // open interest
const MATEO = id(150); // Lisa's child
const NOAH_POST = id(406);
const CARE = id(303); // Heart warriors families: Lisa and Jordan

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
    // A teammate could already see Noah's profile, so the block names him.
    expect(block.body.user).toMatchObject({ firstName: 'Noah', role: 'teen' });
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

  /** Whom a block names: a neutral account unless the blocker could already see the profile. */
  const HIDDEN = { firstName: 'Hidden account', lastName: '', role: null, avatarUrl: null };

  it('blocks anyone, but names only people the blocker could already see', async () => {
    const recruiter = await h.signInAs('recruiter');
    // A teen, and an athlete who isn't open to recruiting, don't exist for a recruiter.
    for (const hidden of [USERS.noah, USERS.riley]) {
      const res = await recruiter.post(`/blocks/${hidden.id}`);
      expect(res.status, hidden.firstName).toBe(201);
      expect(res.body.user, hidden.firstName).toEqual({ id: hidden.id, ...HIDDEN });
    }
    // An athlete open to recruiting is on the portal already.
    const sam = await recruiter.post(`/blocks/${USERS.sam.id}`);
    expect(sam.status).toBe(201);
    expect(sam.body.user).toMatchObject({ id: USERS.sam.id, firstName: 'Sam', role: 'athlete' });

    const list = await recruiter.get('/blocks');
    expect(list.status).toBe(200);
    expect(list.body.map((b: { user: unknown }) => b.user)).toEqual([
      { id: USERS.noah.id, ...HIDDEN },
      { id: USERS.riley.id, ...HIDDEN },
      expect.objectContaining({ firstName: 'Sam' }),
    ]);
    for (const name of ['Noah', 'Kim', 'Riley', 'Park']) expect(list.text).not.toContain(name);
  });

  it('shows a hidden account when the person had already blocked the blocker', async () => {
    const sam = await h.signInAs(USERS.sam);
    expect((await sam.post(`/blocks/${USERS.jordan.id}`)).status).toBe(201);
    const jordan = await sam.app.signInAs('athlete');
    const res = await jordan.post(`/blocks/${USERS.sam.id}`);
    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({ id: USERS.sam.id, ...HIDDEN });
  });

  it('drops a blocked account from the list once it is deleted', async () => {
    const jordan = await h.signInAs('athlete');
    expect((await jordan.post(`/blocks/${USERS.sam.id}`)).status).toBe(201);
    const sam = await jordan.app.signInAs(USERS.sam);
    expect((await sam.delete('/me')).status).toBe(204);
    const list = await jordan.get('/blocks');
    expect(list.status).toBe(200);
    expect(list.body).toEqual([]);
  });

  it('never names a teen to someone off their team', async () => {
    const member = await h.signInAs('member');
    const res = await member.post(`/blocks/${USERS.noah.id}`);
    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({ id: USERS.noah.id, ...HIDDEN });
    const list = await member.get('/blocks');
    expect(list.status).toBe(200);
    expect(list.text).not.toContain('Noah');
  });
});

describeBackends(
  ['safety', 'community-create', 'community-members', 'communities'],
  'account deletion: who takes over a community',
  (h) => {
    const allow = async () => ({ outcome: 'allow' as const, flags: [] });
    /** Priya creates an open community; `joiners` join it in order. */
    const clubWith = async (...joiners: (typeof USERS)[keyof typeof USERS][]) => {
      const priya = await h.signInAs(USERS.priya, { screen: allow });
      const made = await priya.post('/communities', {
        kind: 'interest',
        name: 'Chess club',
        about: 'Weekly games.',
      });
      expect(made.status).toBe(201);
      for (const who of joiners) {
        const agent = await priya.app.signInAs(who);
        expect((await agent.post(`/communities/${made.body.id}/join`)).status).toBe(200);
      }
      return { priya, club: made.body.id as string };
    };

    it('never hands a community to a teen, even one who joined first', async () => {
      const { priya, club } = await clubWith(USERS.noah, USERS.leo);
      expect((await priya.delete('/me')).status).toBe(204);
      const chris = await priya.app.signInAs('member');
      const res = await chris.get(`/communities/${club}`);
      expect(res.status).toBe(200);
      expect(res.body.createdBy.id).toBe(USERS.leo.id);
      expect(res.text).not.toContain('Noah');
    });

    h.itNeeds(['staff-tools'])('never hands a community to a suspended member', async () => {
      const { priya, club } = await clubWith(USERS.elena, USERS.leo);
      const staff = await priya.app.signInAs('staff');
      expect((await staff.post(`/staff/recruiters/${USERS.elena.id}/suspend`)).status).toBe(200);
      expect((await priya.delete('/me')).status).toBe(204);
      const chris = await priya.app.signInAs('member');
      const res = await chris.get(`/communities/${club}`);
      expect(res.status).toBe(200);
      expect(res.body.createdBy.id).toBe(USERS.leo.id);
    });

    it('with only teens left, follows the no-heir path and never names the teen', async () => {
      const { priya, club } = await clubWith(USERS.noah);
      expect((await priya.delete('/me')).status).toBe(204);
      const chris = await priya.app.signInAs('member');
      const res = await chris.get(`/communities/${club}`);
      expect(res.status).toBe(404);
      expect(res.text).not.toContain('Noah');
    });
  },
);

describeBackends(
  ['safety', 'posts', 'notifications', 'session'],
  'account deletion: a renamed account is still unnamed',
  (h) => {
    const LISA_POST = id(404); // in Heart warriors families, which Jordan is in
    const allow = async () => ({ outcome: 'allow' as const, flags: [] });

    /** Stores a reply notification for Lisa from Jordan with exactly `text`, on either backend. */
    const storeReply = async (app: BackendApp, text: string) => {
      const n = {
        userId: USERS.lisa.id,
        kind: 'reply' as const,
        actorId: USERS.jordan.id,
        text,
        target: { kind: 'post' as const, id: LISA_POST },
        communityId: CARE,
      };
      if (app.world) mockNotify(app.world, n, { push: false });
      else await notify(app.db!.db, n);
    };
    const textsFor = async (lisa: Agent) => {
      const list = await lisa.get('/notifications');
      expect(list.status).toBe(200);
      return (list.body.items as { text: string }[]).map((n) => n.text);
    };

    it('renames a name outside the basic plane without garbling the text', async () => {
      const lisa = await h.signInAs('parent');
      const jordan = await lisa.app.signInAs('athlete');
      expect((await jordan.patch('/me', { firstName: 'A𠮷', lastName: 'Lee' })).status).toBe(200);
      await storeReply(lisa.app, 'A𠮷 Lee replied to your post');
      expect((await jordan.patch('/me', { firstName: 'Jo', lastName: 'Lee' })).status).toBe(200);
      expect(await textsFor(lisa)).toContain('Jo Lee replied to your post');
    });

    it('renames only the whole old name, never the start of a longer one', async () => {
      const lisa = await h.signInAs('parent');
      const jordan = await lisa.app.signInAs('athlete');
      expect((await jordan.patch('/me', { firstName: 'Al', lastName: 'Gomez' })).status).toBe(200);
      // A stale text naming someone longer (a name stored before an earlier rename).
      await storeReply(lisa.app, 'Al Gomezo replied to your post');
      expect((await jordan.patch('/me', { firstName: 'Sam', lastName: 'Lee' })).status).toBe(200);
      const texts = await textsFor(lisa);
      expect(texts).toContain('Al Gomezo replied to your post');
      expect(texts.join('\n')).not.toContain('Sam Leeo');
    });

    it('shows "Someone" for an actor who renamed, then deleted their account', async () => {
      const sent: PushMessage[] = [];
      const sender: PushSender = {
        send: async (messages) => {
          sent.push(...messages);
          return messages.map(() => ({ status: 'ok' as const, id: 'ticket' }));
        },
      };
      const lisa = await h.signInAs('parent', { screen: allow, push: sender });
      const phone = 'ExponentPushToken[lisa-phone]';
      expect((await lisa.post('/me/devices', { token: phone, platform: 'ios' })).status).toBe(204);
      const jordan = await lisa.app.signInAs('athlete');
      const reply = await jordan.post(`/posts/${LISA_POST}/comments`, { text: 'Sending love' });
      expect(reply.status).toBe(201);
      expect((await jordan.patch('/me', { firstName: 'Jay', lastName: 'Park' })).status).toBe(200);
      expect((await jordan.delete('/me')).status).toBe(204);

      const list = await lisa.get('/notifications');
      expect(list.status).toBe(200);
      expect(list.text).not.toContain('Jordan');
      expect(list.text).not.toContain('Jay');
      if (lisa.app.db) {
        // The push worker, which runs off a timer in production, sends what is still queued.
        expect(list.text).toContain('Someone replied');
        await drainPushes(lisa.app.db.db, {
          sender,
          flags: { identitySearch: true },
          log: { warn: () => {}, error: () => {} },
        });
        const toLisa = sent.filter((m) => m.to === phone);
        expect(toLisa.length).toBeGreaterThan(0);
        for (const m of toLisa) {
          expect(m.body).not.toContain('Jordan');
          expect(m.body).not.toContain('Jay');
        }
      }
    });
  },
);
