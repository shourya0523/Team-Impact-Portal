import { and, asc, eq, inArray } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { CONSENT_FLAGS, CURRENT_TERMS_VERSION, mustAcceptTerms } from '@team-impact/contracts';
import { consentsOf } from '../mock/signup';
import { INVITE_TOKENS } from '../mock/team';
import { consentRecords } from '../db/schema';
import { anonymous, mockApp, signInAs } from './agents';
import { type BackendApp, describeBackends } from './backends';

// TI-107: sign-up accepts only the current terms, a teen also confirms a parent or guardian
// agreed, and the accepted version is stored with the account.

let close: (() => Promise<void>) | undefined;
afterEach(() => close?.());

const setup = async () => {
  const m = await mockApp();
  close = m.close;
  return m;
};

const bornYearsAgo = (years: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

const adult = {
  email: 'casey.terms@example.org',
  password: 'correct horse battery',
  firstName: 'Casey',
  lastName: 'Terms',
  birthDate: bornYearsAgo(20),
  role: 'athlete',
  acceptTerms: true,
  termsVersion: CURRENT_TERMS_VERSION,
};
const teen = {
  ...adult,
  email: 'tess.teen@example.org',
  birthDate: bornYearsAgo(15),
  role: 'teen',
  parentAgreed: true,
};
const recruiter = {
  email: 'robin.terms@northbeam.com',
  password: 'correct horse battery',
  firstName: 'Robin',
  lastName: 'Terms',
  acceptTerms: true,
  termsVersion: CURRENT_TERMS_VERSION,
};

/** `obj` without `key`, for requests that leave a field out. */
const without = <T extends object>(obj: T, key: keyof T) =>
  Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));

const issuePaths = (body: { error: { issues?: { path: string[] }[] } }) =>
  body.error.issues?.map((i) => i.path.join('.'));

describe('terms acceptance at sign-up (TI-107)', () => {
  it('refuses a missing or outdated terms version, and creates no account', async () => {
    const { app, world } = await setup();
    const users = world.users.length;
    for (const body of [without(adult, 'termsVersion'), { ...adult, termsVersion: 'v2.0' }]) {
      const res = await anonymous(app).post('/auth/sign-up', body);
      expect(res.status).toBe(400);
      expect(issuePaths(res.body)).toEqual(['body.termsVersion']);
    }
    expect(world.users).toHaveLength(users);
    expect(world.signup.consents).toEqual([]);
  });

  it('refuses a teen without a parent or guardian’s agreement', async () => {
    const { app, world } = await setup();
    for (const body of [without(teen, 'parentAgreed'), { ...teen, parentAgreed: false }]) {
      const res = await anonymous(app).post('/auth/sign-up', body);
      expect(res.status).toBe(400);
      expect(issuePaths(res.body)).toEqual(['body.parentAgreed']);
    }
    expect(world.users.some((u) => u.email === teen.email)).toBe(false);
  });

  it('records the accepted version for an adult', async () => {
    const { app, world } = await setup();
    const res = await anonymous(app).post('/auth/sign-up', adult);
    expect(res.status).toBe(201);
    expect(consentsOf(world.signup, res.body.id)).toEqual([
      expect.objectContaining({
        flag: CONSENT_FLAGS.terms,
        value: true,
        termsVersion: CURRENT_TERMS_VERSION,
      }),
    ]);
  });

  it('records a teen’s acceptance and their parent or guardian’s agreement, with the version', async () => {
    const { app, world } = await setup();
    const res = await anonymous(app).post('/auth/sign-up', teen);
    expect(res.status).toBe(201);
    const records = consentsOf(world.signup, res.body.id);
    expect(records.map((r) => [r.flag, r.value, r.termsVersion])).toEqual([
      [CONSENT_FLAGS.terms, true, CURRENT_TERMS_VERSION],
      [CONSENT_FLAGS.parentAgreed, true, CURRENT_TERMS_VERSION],
    ]);
  });

  it('keeps a recruiter’s accepted version while they wait, and records it on approval', async () => {
    const { app, world } = await setup();
    const noVersion = without(recruiter, 'termsVersion');
    expect((await anonymous(app).post('/auth/recruiter-sign-up', noVersion)).status).toBe(400);
    expect((await anonymous(app).post('/auth/recruiter-sign-up', recruiter)).status).toBe(202);

    const staff = await signInAs(app, 'staff');
    const queue = await staff.get('/staff/recruiter-sign-ups');
    // Staff's queue is the contract's shape: the version stays server-side.
    expect(queue.body[0]).not.toHaveProperty('termsVersion');
    const approved = await staff.post(`/staff/recruiter-sign-ups/${queue.body[0].id}/approve`);
    expect(approved.status).toBe(200);
    expect(consentsOf(world.signup, approved.body.user.id)).toEqual([
      expect.objectContaining({ flag: CONSENT_FLAGS.terms, termsVersion: CURRENT_TERMS_VERSION }),
    ]);
  });
});

describe('accepting the terms again after a recruiter waits (TI-107)', () => {
  it('asks a recruiter approved after the terms changed to accept the new text', async () => {
    const { app, world } = await setup();
    expect((await anonymous(app).post('/auth/recruiter-sign-up', recruiter)).status).toBe(202);
    // The text changed while they waited for staff.
    world.signup.pendingRecruiters[0]!.termsVersion = '2026-10-draft.1';
    const staff = await signInAs(app, 'staff');
    const queue = await staff.get('/staff/recruiter-sign-ups');
    const approved = await staff.post(`/staff/recruiter-sign-ups/${queue.body[0].id}/approve`);
    expect(consentsOf(world.signup, approved.body.user.id).map((c) => c.termsVersion)).toEqual([
      '2026-10-draft.1',
    ]);
    expect(
      mustAcceptTerms(consentsOf(world.signup, approved.body.user.id).at(-1)!.termsVersion),
    ).toBe(true);
  });
});

const EARLIER = '2026-10-draft.1';

/** Rewrites `userId`'s acceptances as if they were of an earlier text. */
const backdate = async (b: BackendApp, userId: string) => {
  if (b.world) {
    // Fixture users' acceptances live in the seed, so the mock gets an earlier one to read.
    const at = new Date(Date.now() - 60_000).toISOString();
    for (const flag of [CONSENT_FLAGS.terms, CONSENT_FLAGS.parentAgreed]) {
      b.world.signup.consents.push({
        userId,
        flag,
        value: true,
        termsVersion: EARLIER,
        createdAt: at,
      });
    }
    return;
  }
  await b
    .db!.db.update(consentRecords)
    .set({ termsVersion: EARLIER })
    .where(
      and(
        eq(consentRecords.userId, userId),
        inArray(consentRecords.flag, [CONSENT_FLAGS.terms, CONSENT_FLAGS.parentAgreed]),
      ),
    );
};

/** `userId`'s terms and parent-agreed records, oldest first, as `[flag, version]`. */
const records = async (b: BackendApp, userId: string) => {
  const flags: string[] = [CONSENT_FLAGS.terms, CONSENT_FLAGS.parentAgreed];
  if (b.world) {
    return consentsOf(b.world.signup, userId)
      .filter((c) => flags.includes(c.flag))
      .map((c) => [c.flag, c.termsVersion]);
  }
  const rows = await b
    .db!.db.select({ flag: consentRecords.flag, version: consentRecords.termsVersion })
    .from(consentRecords)
    .where(and(eq(consentRecords.userId, userId), inArray(consentRecords.flag, flags)))
    .orderBy(asc(consentRecords.createdAt), asc(consentRecords.id));
  return rows.map((r) => [r.flag, r.version]);
};

describeBackends('session', 'accepting the terms again after they change (TI-107)', (h) => {
  /** Signs in as `role`'s fixture user, with their acceptance moved to an earlier text. */
  const onOldTerms = async (role: 'athlete' | 'teen') => {
    const b = await h.start();
    const agent = await b.signInAs(role);
    const id = (await agent.get('/me')).body.id as string;
    await backdate(b, id);
    return { b, agent, id };
  };

  it('tells an account on the current text that nothing is needed', async () => {
    const b = await h.start();
    for (const role of ['athlete', 'parent', 'recruiter', 'staff'] as const) {
      const res = await (await b.signInAs(role)).get('/me/terms');
      expect(res.status, role).toBe(200);
      expect(res.body).toEqual({
        current: CURRENT_TERMS_VERSION,
        accepted: CURRENT_TERMS_VERSION,
        mustAccept: false,
      });
    }
  });

  it('asks an account on an earlier text to accept the current one, and records it', async () => {
    const { b, agent, id } = await onOldTerms('athlete');
    expect((await agent.get('/me/terms')).body).toMatchObject({
      accepted: EARLIER,
      mustAccept: true,
    });

    const stale = await agent.post('/me/terms', { acceptTerms: true, termsVersion: EARLIER });
    expect(stale.status).toBe(400);
    expect(issuePaths(stale.body)).toEqual(['body.termsVersion']);
    const unticked = await agent.post('/me/terms', { termsVersion: CURRENT_TERMS_VERSION });
    expect(unticked.status).toBe(400);

    const res = await agent.post('/me/terms', {
      acceptTerms: true,
      termsVersion: CURRENT_TERMS_VERSION,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ accepted: CURRENT_TERMS_VERSION, mustAccept: false });
    // Append-only: the earlier acceptance stays on record, with the text it was of.
    expect((await records(b, id)).filter(([flag]) => flag === CONSENT_FLAGS.terms)).toEqual([
      [CONSENT_FLAGS.terms, EARLIER],
      [CONSENT_FLAGS.terms, CURRENT_TERMS_VERSION],
    ]);
  });

  it('has a teen confirm again that a parent or guardian agreed', async () => {
    const { b, agent, id } = await onOldTerms('teen');
    const accept = { acceptTerms: true, termsVersion: CURRENT_TERMS_VERSION };
    expect((await agent.post('/me/terms', accept)).status).toBe(400);
    const res = await agent.post('/me/terms', { ...accept, parentAgreed: true });
    expect(res.status).toBe(200);
    // Both are written at once, so on the database they share a timestamp: either order.
    expect((await records(b, id)).slice(-2)).toEqual(
      expect.arrayContaining([
        [CONSENT_FLAGS.terms, CURRENT_TERMS_VERSION],
        [CONSENT_FLAGS.parentAgreed, CURRENT_TERMS_VERSION],
      ]),
    );
  });

  it('needs a session', async () => {
    const b = await h.start();
    expect((await b.anonymous().get('/me/terms')).status).toBe(401);
  });
});

describeBackends('signup', 'terms acceptance through a coach invite (TI-107)', (h) => {
  it('records the version a new coach accepts from their invite', async () => {
    const b = await h.start();
    const coach = b.anonymous();
    const newAccount = {
      firstName: 'Pat',
      lastName: 'Nguyen',
      password: 'correct horse battery',
      acceptTerms: true,
    };
    const old = await coach.post(`/invites/${INVITE_TOKENS.lacrosse}/accept`, {
      newAccount: { ...newAccount, termsVersion: '2026-10-draft.1' },
    });
    expect(old.status).toBe(400);
    const res = await coach.post(`/invites/${INVITE_TOKENS.lacrosse}/accept`, {
      newAccount: { ...newAccount, termsVersion: CURRENT_TERMS_VERSION },
    });
    expect(res.status).toBe(200);
    expect(await records(b, res.body.id)).toEqual([[CONSENT_FLAGS.terms, CURRENT_TERMS_VERSION]]);
  });
});
