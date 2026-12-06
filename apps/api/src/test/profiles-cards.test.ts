// Profiles, Impact Cards and privacy settings over HTTP, on both backends, using only what these
// areas serve themselves (a teammate's `/profiles/:id` stands in for the recruiter's `/cards/:id`).
import { expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { children, media } from '../db/schema';
import { id, USERS } from '../mock/fixtures';
import { type Agent, describeBackends } from './backends';

const CARE = id(303); // care & resources, not official; Jordan and Lisa are members
const FIRST_GEN = id(304); // official interest community; Jordan opted in
const FINANCE = id(305); // interest, not official

const LOOKING = 'Analyst role, 2027';

describeBackends(['profiles', 'cards'], 'cards: draft, publish, unpublish, history', (h) => {
  it('keeps edits private until published, then shows them to the team', async () => {
    const jordan = await h.signInAs('athlete');
    const sam = await jordan.app.signInAs(USERS.sam);
    const saved = await jordan.put('/cards/me', { lookingFor: LOOKING });
    expect(saved.status).toBe(200);
    expect(saved.body.draft).toEqual({ lookingFor: LOOKING });
    // A second save merges into the draft.
    const more = await jordan.put('/cards/me', { skills: ['Excel'] });
    expect(more.body.draft).toEqual({ lookingFor: LOOKING, skills: ['Excel'] });

    const before = await sam.get(`/profiles/${USERS.jordan.id}`);
    expect(before.status).toBe(200);
    expect(before.text).not.toContain('Analyst role');

    const published = await jordan.post('/cards/me/publish');
    expect(published.status).toBe(200);
    expect(published.body.draft).toBeNull();
    expect(published.body.card.lookingFor).toBe(LOOKING);
    expect((await sam.get(`/profiles/${USERS.jordan.id}`)).body.card.lookingFor).toBe(LOOKING);
  });

  it('lists every published version, newest first, as it was published', async () => {
    const jordan = await h.signInAs('athlete');
    await jordan.put('/cards/me', { lookingFor: LOOKING });
    expect((await jordan.post('/cards/me/publish')).status).toBe(200);
    expect((await jordan.post('/cards/me/unpublish')).status).toBe(200);
    expect((await jordan.post('/cards/me/publish')).status).toBe(200);
    const history = await jordan.get('/cards/me/history');
    expect(history.status).toBe(200);
    expect(
      history.body.map((v: { season: number; version: number }) => [v.season, v.version]),
    ).toEqual([
      [2026, 3],
      [2026, 2],
      [2026, 1],
      [2025, 1],
    ]);
    expect(history.body.at(-1).face.experience).toEqual([
      { role: 'Member', organization: 'Tufts Investment Club', period: '2024 – 2025' },
    ]);
    expect(history.body[0].face.athleteId).toBe(USERS.jordan.id);
  });

  it('unpublishing hides the card from the team and recruiting at once, and keeps it', async () => {
    const jordan = await h.signInAs('athlete');
    const lisa = await jordan.app.signInAs('parent'); // on Jordan's team
    const recruiter = await jordan.app.signInAs('recruiter');
    expect((await lisa.get(`/profiles/${USERS.jordan.id}`)).body.card).not.toBeNull();
    expect((await recruiter.get(`/profiles/${USERS.jordan.id}`)).status).toBe(200);

    const res = await jordan.post('/cards/me/unpublish');
    expect(res.status).toBe(200);
    expect(res.body.card.visibility).toMatchObject({ published: false, openToRecruiting: false });
    expect((await lisa.get(`/profiles/${USERS.jordan.id}`)).body.card).toBeNull();
    expect((await recruiter.get(`/profiles/${USERS.jordan.id}`)).status).toBe(404);
    expect((await jordan.post('/cards/me/export')).status).toBe(400);
    expect((await jordan.get('/cards/me')).body.card.major).toBe('Economics');

    // Republishing doesn't put them back in front of recruiters until they turn recruiting on.
    expect((await jordan.post('/cards/me/publish')).status).toBe(200);
    expect((await recruiter.get(`/profiles/${USERS.jordan.id}`)).status).toBe(404);
    expect((await jordan.put('/me/settings', { openToRecruiting: true })).status).toBe(200);
    expect((await recruiter.get(`/profiles/${USERS.jordan.id}`)).status).toBe(200);
  });

  it('refuses text that names a condition, and never stores or publishes it', async () => {
    const jordan = await h.signInAs('athlete');
    const lookingFor = 'Finance internship. I manage type 1 diabetes.';
    const res = await jordan.put('/cards/me', { lookingFor });
    expect(res.status).toBe(400);
    expect(res.text).toContain('Please leave out health details');
    expect((await jordan.put('/cards/me', { skills: ['Excel', 'Asthma'] })).status).toBe(400);
    expect((await jordan.get('/cards/me')).text).not.toContain('diabetes');
  });

  it('takes up to 3 experience entries', async () => {
    const jordan = await h.signInAs('athlete');
    const entry = (role: string) => ({ role, organization: 'Lowell', period: '2025' });
    const three = [entry('A'), entry('B'), entry('C')];
    expect((await jordan.put('/cards/me', { experience: three })).status).toBe(200);
    expect((await jordan.put('/cards/me', { experience: [...three, entry('D')] })).status).toBe(
      400,
    );
    expect((await jordan.get('/cards/me')).body.draft.experience).toEqual(three);
    const published = await jordan.post('/cards/me/publish');
    expect(published.body.card.experience).toEqual(three);
  });

  it('keeps the account’s current name on the live card', async () => {
    const jordan = await h.signInAs('athlete');
    const card = await jordan.get('/cards/me');
    expect(card.body.card).toMatchObject({ firstName: 'Jordan', lastName: 'Lee' });
  });

  it('gives every account but staff a card of their own', async () => {
    for (const role of ['teen', 'parent', 'coach', 'recruiter', 'member'] as const) {
      const u = await h.signInAs(role);
      const mine = await u.get('/cards/me');
      expect(mine.status, role).toBe(200);
      expect((await u.put('/cards/me', { lookingFor: 'Friends' })).status, role).toBe(200);
    }
    for (const role of ['staff'] as const) {
      const u = await h.signInAs(role);
      expect((await u.get('/cards/me')).status, role).toBe(403);
      expect((await u.put('/cards/me', { major: 'x' })).status, role).toBe(403);
      expect((await u.post('/cards/me/publish')).status, role).toBe(403);
      expect((await u.post('/cards/me/unpublish')).status, role).toBe(403);
      expect((await u.post('/cards/me/export')).status, role).toBe(403);
      expect((await u.post('/cards/me/resume/discard')).status, role).toBe(403);
    }
    expect(
      (
        await h
          .start()
          .then((a) => a.anonymous())
          .then((a) => a.get('/cards/me'))
      ).status,
    ).toBe(401);
  });
});

describeBackends(['profiles', 'cards'], 'cards: resume reading waits for the athlete', (h) => {
  const RESUME = ['Major: Underwater Basketry', 'Skills: Weaving'].join('\n');
  const upload = (agent: Agent, text = RESUME) =>
    agent.post('/cards/me/resume', {
      fileName: 'resume.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 20_000,
      text,
    });

  it('shows nothing extracted to anyone, the athlete included, until confirmed', async () => {
    const jordan = await h.signInAs('athlete');
    const sam = await jordan.app.signInAs(USERS.sam);
    const read = await upload(jordan);
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ status: 'unconfirmed', failed: false });

    const mine = await jordan.get('/cards/me');
    expect(mine.body.pendingResume.id).toBe(read.body.id);
    expect(mine.body.draft).toBeNull();
    expect(mine.body.card.major).toBe('Economics');
    expect((await sam.get(`/profiles/${USERS.jordan.id}`)).text).not.toContain('Basketry');
    // Not even the athlete can read it back as a file.
    expect((await jordan.get(`/media/${read.body.id}`)).status).not.toBe(200);

    const confirmed = await jordan.post('/cards/me/resume/confirm', {
      draftId: read.body.id,
      fields: { major: 'Underwater Basketry' },
    });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.pendingResume).toBeNull();
    expect(confirmed.body.draft).toEqual({ major: 'Underwater Basketry' });
    expect((await sam.get(`/profiles/${USERS.jordan.id}`)).text).not.toContain('Basketry');
    await jordan.post('/cards/me/publish');
    const profile = await sam.get(`/profiles/${USERS.jordan.id}`);
    expect(profile.body.card.major).toBe('Underwater Basketry');
    expect(profile.text).not.toContain('Weaving');
  });

  it('keeps one reading at a time, and the old one can’t be confirmed', async () => {
    const jordan = await h.signInAs('athlete');
    const first = await upload(jordan);
    const second = await upload(jordan, 'Major: History');
    expect((await jordan.get('/cards/me')).body.pendingResume.id).toBe(second.body.id);
    const stale = await jordan.post('/cards/me/resume/confirm', {
      draftId: first.body.id,
      fields: {},
    });
    expect(stale.status).toBe(404);
    expect(stale.body.error.message).toBe('No resume waiting for review');
  });

  it('only reads what is labelled, and drops markup, addresses and health details', async () => {
    const jordan = await h.signInAs('athlete');
    const read = await upload(
      jordan,
      [
        'Major: Economics',
        'Skills: <script>alert(1)</script>, Weaving',
        'Address: 12 Elm Street, Medford',
        'Date of birth: 2004-01-01',
        'Looking for: Finance internship. I manage type 1 diabetes.',
      ].join('\n'),
    );
    expect(read.status).toBe(200);
    for (const leak of ['<', 'Elm Street', '2004-01-01', 'diabetes']) {
      expect(read.text, leak).not.toContain(leak);
    }
    expect(read.body.needsReview).toEqual(['major', 'skills']);
  });

  it('can be discarded, and a reading with nothing in it fails', async () => {
    const jordan = await h.signInAs('athlete');
    const nothing = await upload(jordan, 'Nothing recognisable here');
    expect(nothing.body).toMatchObject({ failed: true, failReason: 'nothing_found', fields: {} });
    const discarded = await jordan.post('/cards/me/resume/discard');
    expect(discarded.status).toBe(200);
    expect(discarded.body.pendingResume).toBeNull();
    const gone = await jordan.post('/cards/me/resume/confirm', {
      draftId: nothing.body.id,
      fields: {},
    });
    expect(gone.status).toBe(404);
  });

  it('is for card holders, and one person can’t confirm another’s reading', async () => {
    const jordan = await h.signInAs('athlete');
    const sam = await jordan.app.signInAs(USERS.sam);
    const read = await upload(jordan);
    const theirs = await sam.post('/cards/me/resume/confirm', {
      draftId: read.body.id,
      fields: { major: 'Stolen' },
    });
    expect(theirs.status).toBe(404);
    expect((await jordan.get('/cards/me')).body.pendingResume.id).toBe(read.body.id);
    expect(
      (
        await (
          await jordan.app.signInAs('staff')
        ).post('/cards/me/resume', {
          fileName: 'r.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 100,
          text: RESUME,
        })
      ).status,
    ).toBe(403);
  });
});

describeBackends(['profiles', 'cards'], 'settings: recruiting, sharing and consent', (h) => {
  it('takes an athlete off the employer side when open to recruiting is off', async () => {
    const jordan = await h.signInAs('athlete');
    const recruiter = await jordan.app.signInAs('recruiter');
    expect((await recruiter.get(`/profiles/${USERS.jordan.id}`)).status).toBe(200);
    const off = await jordan.put('/me/settings', { openToRecruiting: false });
    expect(off.status).toBe(200);
    expect(off.body.openToRecruiting.on).toBe(false);
    expect((await recruiter.get(`/profiles/${USERS.jordan.id}`)).status).toBe(404);
    await jordan.put('/me/settings', { openToRecruiting: true });
    expect((await recruiter.get(`/profiles/${USERS.jordan.id}`)).status).toBe(200);
  });

  it('shows recruiters, parents and teens only the contacts each is allowed', async () => {
    const jordan = await h.signInAs('athlete');
    const recruiter = await jordan.app.signInAs('recruiter');
    const lisa = await jordan.app.signInAs('parent');
    const noah = await jordan.app.signInAs('teen');
    const contact = async (a: typeof recruiter) =>
      (await a.get(`/profiles/${USERS.jordan.id}`)).body.contact;
    expect(await contact(recruiter)).toEqual({
      email: USERS.jordan.email,
      linkedinUrl: 'https://www.linkedin.com/in/jordan-lee',
    });
    expect(await contact(lisa)).toEqual({ email: USERS.jordan.email });
    expect(await contact(noah)).toEqual({});

    await jordan.put('/me/settings', { recruitersSee: { email: false, linkedin: false } });
    expect(await contact(recruiter)).toEqual({});
    await jordan.put('/me/settings', {
      familiesSee: { phone: true },
      contact: { phone: '+1 617 555 0199' },
    });
    expect(await contact(lisa)).toEqual({ email: USERS.jordan.email, phone: '+1 617 555 0199' });
    // Never to the teen, however it is set.
    expect(await contact(noah)).toEqual({});
    // Nor on the athlete's own page.
    expect(await contact(jordan)).toEqual({});
  });

  it('records each changed choice once, newest first, and nothing for a refused one', async () => {
    const jordan = await h.signInAs('athlete');
    const before = (await jordan.get('/me/consent-history')).body.length;
    const res = await jordan.put('/me/settings', {
      familiesSee: { phone: true, email: true },
      recruitersSee: { linkedin: false },
      openToRecruiting: false,
    });
    expect(res.status).toBe(200);
    const history = (await jordan.get('/me/consent-history')).body as {
      flag: string;
      value: boolean;
      recordedAt: string;
    }[];
    expect(history.length - before).toBe(3);
    expect(
      history
        .slice(0, 3)
        .map((r) => [r.flag, r.value])
        .sort(),
    ).toEqual(
      [
        ['family_sees:phone', true],
        ['recruiter_sees:linkedin', false],
        ['recruiter_visible', false],
      ].sort(),
    );

    // The same values again, and a refused request, add nothing.
    await jordan.put('/me/settings', { familiesSee: { phone: true }, openToRecruiting: false });
    const refused = await jordan.put('/me/settings', {
      familiesSee: { email: false },
      searchable: [{ communityId: CARE, on: true }],
    });
    expect(refused.status).toBe(400);
    expect((await jordan.get('/me/consent-history')).body.length).toBe(history.length);
    expect((await jordan.get('/me/settings')).body.familiesSee.email).toBe(true);
  });

  it('shows each person only their own consent history', async () => {
    const jordan = await h.signInAs('athlete');
    const lisa = await jordan.app.signInAs('parent');
    const history = (await lisa.get('/me/consent-history')).body as { flag: string }[];
    expect(history.every((r) => !r.flag.startsWith('recruiter_sees'))).toBe(true);
    expect((await jordan.get('/me/consent-history')).body.length).toBeGreaterThan(0);
  });

  it('turns being findable through an official community on and off, never an unofficial one', async () => {
    const jordan = await h.signInAs('athlete');
    const settings = await jordan.get('/me/settings');
    expect(settings.body.searchable).toEqual([
      { community: { id: FIRST_GEN, name: 'First-gen athletes' }, on: true },
    ]);
    const off = await jordan.put('/me/settings', {
      searchable: [{ communityId: FIRST_GEN, on: false }],
    });
    expect(off.status).toBe(200);
    expect(off.body.searchable[0].on).toBe(false);

    for (const communityId of [CARE, FINANCE]) {
      const res = await jordan.put('/me/settings', { searchable: [{ communityId, on: true }] });
      expect(res.status, communityId).toBe(400);
    }
    const missing = await jordan.put('/me/settings', {
      searchable: [{ communityId: id(999), on: true }],
    });
    expect(missing.status).toBe(404);
    expect((await jordan.get('/me/settings')).body.searchable[0].on).toBe(false);
  });

  it('needs a published card to be open to recruiting, and a card to share contacts', async () => {
    const leo = await h.signInAs('athlete', { newcomer: true });
    const open = await leo.put('/me/settings', { openToRecruiting: true });
    expect(open.status).toBe(400);
    expect(open.body.error.message).toBe('Create your Impact Card first');
    expect((await leo.put('/me/settings', { familiesSee: { phone: true } })).status).toBe(400);
    const settings = await leo.get('/me/settings');
    expect(settings.body).toMatchObject({
      contact: null,
      cardPublished: false,
      openToRecruiting: { on: false, allowed: false, reason: 'Publish your Impact Card first.' },
    });
    await leo.put('/cards/me', { major: 'History', classYear: new Date().getFullYear() + 2 });
    expect((await leo.post('/cards/me/publish')).status).toBe(200);
    // A new card shares email by default, and says so in the history.
    const after = await leo.get('/me/settings');
    expect(after.body.familiesSee).toEqual({ email: true, phone: false, linkedin: false });
    expect(after.body.recruitersSee).toEqual({ email: true, phone: false, linkedin: false });
    expect(after.body.contact.email).toBeTruthy();
    const flags = ((await leo.get('/me/consent-history')).body as { flag: string }[]).map(
      (r) => r.flag,
    );
    expect(flags).toEqual(expect.arrayContaining(['family_sees:email', 'recruiter_sees:email']));
    expect((await leo.put('/me/settings', { openToRecruiting: true })).status).toBe(200);
  });

  it('refuses teens, parents and others what only athletes have', async () => {
    const noah = await h.signInAs('teen');
    expect((await noah.put('/me/settings', { openToRecruiting: true })).status).toBe(403);
    expect((await noah.put('/me/settings', { familiesSee: { phone: true } })).status).not.toBe(200);
    // A parent has a card of their own now (open community §3), so their contacts are theirs to
    // set; being findable through a community is still for athletes.
    const lisa = await noah.app.signInAs('parent');
    expect((await lisa.put('/me/settings', { contact: { phone: '+1 617 555 0100' } })).status).toBe(
      200,
    );
    expect((await lisa.put('/me/settings', { openToRecruiting: true })).status).toBe(403);
    expect((await lisa.get('/me/settings')).body.searchable).toEqual([]);
  });
});

describeBackends('profiles', 'profiles: what each viewer sees', (h) => {
  it('lists interest communities on a profile like any other, care & resources included', async () => {
    const lisa = await h.signInAs('parent');
    const jordan = await lisa.get(`/profiles/${USERS.jordan.id}`);
    const kinds = jordan.body.communities.map((c: { kind: string }) => c.kind);
    expect(kinds).toContain('team');
    expect(jordan.text).toContain(CARE);
    const recruiter = await lisa.app.signInAs('recruiter');
    expect((await recruiter.get(`/profiles/${USERS.jordan.id}`)).body.communities).toEqual([]);
  });

  it('lists a parent’s teams only to people on them', async () => {
    const jordan = await h.signInAs('athlete'); // on the team
    expect((await jordan.get(`/profiles/${USERS.lisa.id}`)).body.teams).toHaveLength(1);
    const member = await jordan.app.signInAs('member'); // on no team
    const seen = await member.get(`/profiles/${USERS.lisa.id}`);
    expect(seen.status).toBe(200);
    expect(seen.body.teams).toEqual([]);
    const staff = await jordan.app.signInAs('staff');
    expect((await staff.get(`/profiles/${USERS.lisa.id}`)).body.teams).toHaveLength(1);
  });

  it('shows a recruiter their company, and nobody else', async () => {
    const recruiter = await h.signInAs('recruiter');
    const staff = await recruiter.app.signInAs('staff');
    const res = await staff.get(`/profiles/${USERS.elena.id}`);
    expect(res.status).toBe(200);
    expect(res.body.company).toMatchObject({ name: 'Northbeam Capital' });
    expect(JSON.stringify(res.body.company)).not.toContain('northbeam.com');
    expect((await staff.get(`/profiles/${USERS.jordan.id}`)).body.company).toBeNull();
  });

  it('answers 404 for a missing profile like one the viewer may not see', async () => {
    const recruiter = await h.signInAs('recruiter');
    const missing = await recruiter.get(`/profiles/${id(998)}`);
    expect(missing.status).toBe(404);
    expect(missing.body.error.message).toBe('No such profile');
    expect((await recruiter.get(`/profiles/${id(150)}`)).body).toEqual(missing.body);
    expect((await recruiter.get('/profiles/not-an-id')).status).toBe(400);
  });

  it('needs a session', async () => {
    const app = await h.start();
    expect((await app.anonymous().get(`/profiles/${USERS.jordan.id}`)).status).toBe(401);
    expect((await app.anonymous().get('/me/settings')).status).toBe(401);
    expect((await app.anonymous().get('/children')).status).toBe(401);
  });

  it('lets a parent read and edit only their own children', async () => {
    const lisa = await h.signInAs('parent');
    const mark = await lisa.app.signInAs('parent', { newcomer: true });
    expect((await mark.get('/children')).body).toEqual([]);
    const mine = await lisa.get('/children');
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0]).toMatchObject({ kind: 'child', firstName: 'Mateo', photoUrl: null });
    expect(mine.body[0].parent.id).toBe(USERS.lisa.id);
    expect(mine.body[0].team.sport).toBe('Soccer');
    expect((await mark.patch(`/children/${id(150)}`, { bio: 'x' })).status).toBe(404);
    const blank = await lisa.patch(`/children/${id(150)}`, { bio: '' });
    expect(blank.status).toBe(200);
    expect(blank.body.bio).toBeNull();
    expect((await lisa.patch(`/children/${id(150)}`, { firstName: 'Matteo' })).body.firstName).toBe(
      'Matteo',
    );
  });
});

describeBackends('profiles', 'profiles: a child’s photo', (h) => {
  it('is the confirmed upload, served from /media, and shown to the team only', async () => {
    const app = await h.start();
    const MATEO = id(150);
    if (app.world) {
      app.world.children.find((c) => c.id === MATEO)!.photoUrl = 'http://localhost/media/photo-1';
    } else {
      const db = app.db!.db;
      const [file] = await db
        .insert(media)
        .values({
          ownerUserId: USERS.lisa.id,
          purpose: 'child_photo',
          status: 'ready',
          childId: MATEO,
          storageKey: 'child_photo/test',
          finalKey: 'files/child_photo/test',
          mimeType: 'image/jpeg',
          sizeBytes: 64,
        })
        .returning();
      await db.update(children).set({ photoMediaId: file!.id }).where(eq(children.id, MATEO));
    }
    const lisa = await app.signInAs('parent');
    const mine = await lisa.get('/children');
    expect(mine.body[0].photoUrl).toMatch(/\/media\/[\w-]+$/);
    // On the database it is built from API_URL, so it keeps the /api prefix the proxy strips.
    if (!app.world) expect(mine.body[0].photoUrl).toMatch(/^http:\/\/api\.test\/api\/media\//);
    const coach = await app.signInAs('coach');
    expect((await coach.get(`/profiles/${MATEO}`)).body.photoUrl).toBe(mine.body[0].photoUrl);
    const recruiter = await app.signInAs('recruiter');
    expect((await recruiter.get(`/profiles/${MATEO}`)).status).toBe(404);
  });
});
