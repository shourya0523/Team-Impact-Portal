// Roster and plain profiles (PRD §2): every non-athlete has a plain profile (name, photo, role, team
// or company) that its owner edits; a recruiter's profile sits under their company.
import { expect, it } from 'vitest';
import type { Role } from '@team-impact/contracts';
import { describeBackends, type Harness } from '../test/backends';
import { id, USERS } from './fixtures';

const TEAM = id(201);
const NORTHBEAM = id(801); // Elena's company

/** One app per test; `as(role)` signs a fixture user in, so several people act on the same world. */
const world = async (h: Harness) => {
  const app = await h.start();
  return { app, as: (role: Role) => app.signInAs(role) };
};

describeBackends(
  ['session', 'profiles', 'cards', 'team'],
  'plain profiles: the owner edits theirs',
  (h) => {
    it('changes the name everywhere others see it', async () => {
      const { as } = await world(h);
      const lisa = await as('parent');
      const res = await lisa.patch('/me', { firstName: 'Elisa', lastName: 'Moreno' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ firstName: 'Elisa', lastName: 'Moreno' });
      expect((await lisa.get('/me')).body.firstName).toBe('Elisa');

      const coach = await as('coach');
      expect((await coach.get(`/profiles/${USERS.lisa.id}`)).body.user.firstName).toBe('Elisa');
      const roster = (await coach.get(`/teams/${TEAM}/members`)).body;
      const onRoster = roster.parents.find(
        (p: { user: { id: string } }) => p.user.id === USERS.lisa.id,
      );
      expect(onRoster.user).toMatchObject({ firstName: 'Elisa', lastName: 'Moreno' });
    });

    it('renames the athlete’s Impact Card too, and a pending draft, but not past seasons', async () => {
      const { as } = await world(h);
      const jordan = await as('athlete');
      // An unpublished draft that still carries the old name must not bring it back on publish.
      await jordan.put('/cards/me', { firstName: USERS.jordan.firstName, major: 'Finance' });
      expect((await jordan.patch('/me', { firstName: 'Jordy' })).status).toBe(200);

      const mine = (await jordan.get('/cards/me')).body;
      expect(mine.card).toMatchObject({ firstName: 'Jordy', lastName: USERS.jordan.lastName });
      expect(mine.draft).toMatchObject({ firstName: 'Jordy', major: 'Finance' });
      // Others see the new name on the card face; the earlier published versions keep theirs.
      const staff = await as('staff');
      expect((await staff.get(`/cards/${USERS.jordan.id}`)).body.firstName).toBe('Jordy');
      expect((await staff.get(`/profiles/${USERS.jordan.id}`)).body.card.firstName).toBe('Jordy');
      expect((await jordan.post('/cards/me/publish')).status).toBe(200);
      const history = (await jordan.get('/cards/me/history')).body;
      // The live card heads the history (on the database each publish is a new row, with its own id).
      const live = (await jordan.get('/cards/me')).body.card.id;
      expect(history[0].face).toMatchObject({ id: live, firstName: 'Jordy', major: 'Finance' });
      expect(history.at(-1).face.firstName).toBe(USERS.jordan.firstName);
    });

    it('changes only what was sent', async () => {
      const { as } = await world(h);
      const coach = await as('coach');
      const before = (await coach.get('/me')).body;
      const res = await coach.patch('/me', { lastName: 'Rivers' });
      expect(res.body).toMatchObject({ firstName: before.firstName, lastName: 'Rivers' });
    });

    it('refuses an empty or overlong name', async () => {
      const { as } = await world(h);
      const lisa = await as('parent');
      for (const body of [{ firstName: '' }, { lastName: '   ' }, { firstName: 'x'.repeat(81) }]) {
        expect((await lisa.patch('/me', body)).status, JSON.stringify(body)).toBe(400);
      }
      expect((await lisa.get('/me')).body.firstName).toBe(USERS.lisa.firstName);
    });

    it('can’t change role, team or company', async () => {
      const { as } = await world(h);
      const lisa = await as('parent');
      await lisa.patch('/me', { role: 'staff', teamIds: [], companyId: NORTHBEAM });
      const me = (await lisa.get('/me')).body;
      expect(me.role).toBe('parent');
      expect(me.teamIds).toEqual([TEAM]);
    });

    it('needs a session', async () => {
      const { app } = await world(h);
      expect((await app.anonymous().patch('/me', { firstName: 'X' })).status).toBe(401);
    });
  },
);

describeBackends(['profiles'], 'plain profiles: recruiters sit under their company', (h) => {
  it('shows the company on a recruiter’s profile to those who may see it', async () => {
    const { as } = await world(h);
    for (const role of ['recruiter', 'staff'] as const) {
      const res = await (await as(role)).get(`/profiles/${USERS.elena.id}`);
      expect(res.status, role).toBe(200);
      expect(res.body.company, role).toEqual({ id: NORTHBEAM, name: expect.any(String) });
    }
    // Families, athletes and teens never see recruiters' profiles at all (PRD §2).
    for (const role of ['parent', 'athlete', 'teen'] as const) {
      expect((await (await as(role)).get(`/profiles/${USERS.elena.id}`)).status, role).toBe(404);
    }
  });

  it('shows no company on anyone else’s profile, and never the company’s domains', async () => {
    const { as } = await world(h);
    const staff = await as('staff');
    for (const person of [USERS.jordan, USERS.lisa, USERS.coach]) {
      expect((await staff.get(`/profiles/${person.id}`)).body.company, person.firstName).toBeNull();
    }
    const elena = (await staff.get(`/profiles/${USERS.elena.id}`)).body;
    expect(Object.keys(elena.company).sort()).toEqual(['id', 'name']);
  });
});

describeBackends(['profiles'], 'profiles: every account but staff can show an Impact Card', (h) => {
  it('shows each published card on its owner’s profile, with the owner’s badges', async () => {
    const { as } = await world(h);
    const staff = await as('staff');
    for (const [who, hasCard] of [
      [USERS.jordan, true], // athlete
      [USERS.priya, true], // athlete, alumni (class of 2022)
      [USERS.lisa, true], // parent with a published card
      [USERS.chris, true], // member with a published card
      [USERS.coach, false], // could have one, hasn't made it
      [USERS.elena, false], // recruiter, no card yet
      [USERS.staff, false], // staff never have one
    ] as const) {
      const res = await staff.get(`/profiles/${who.id}`);
      expect(res.status, who.firstName).toBe(200);
      expect(res.body.kind, who.firstName).toBe('person');
      expect(res.body.card != null, who.firstName).toBe(hasCard);
      if (hasCard) expect(res.body.card.ownerRole, who.firstName).toBe(who.role);
    }
    const priya = (await staff.get(`/profiles/${USERS.priya.id}`)).body;
    expect(priya).toMatchObject({ alumni: true, openToMentoring: true, openToHiring: true });
    expect(priya.card).toMatchObject({ alumni: true, ownerRole: 'athlete' });
    const chris = (await staff.get(`/profiles/${USERS.chris.id}`)).body;
    expect(chris).toMatchObject({ alumni: false, teamImpactAlum: true });
    expect(chris.card).toMatchObject({ teamImpactAlum: true, story: expect.any(String) });
    expect((await staff.get(`/profiles/${USERS.jordan.id}`)).body.alumni).toBe(false);
    // A teen's profile is plain by its very shape: it has no card at all. (Only the teen's team
    // opens it, so their coach looks.)
    const noah = await (await as('coach')).get(`/profiles/${USERS.noah.id}`);
    expect(noah.body.kind).toBe('teen');
    expect(noah.body).not.toHaveProperty('card');
  });
});
