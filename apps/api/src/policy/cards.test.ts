import { describe, expect, it } from 'vitest';
import {
  cardExportFileName,
  checkPublish,
  recruitingReason,
  settingsChangeProblem,
  shareContact,
} from './cards';
import { findableProblem as findableRule } from './communities';
import { fieldsFromLabelledText, withoutBadClassYear } from './resume-text';
import { profileCommunities, profileContact, visibleTeamIds } from './profiles';

const thisYear = new Date().getFullYear();
const BASE = {
  firstName: 'Ava',
  lastName: 'Cole',
  major: 'Psychology',
  classYear: thisYear + 1,
  skills: [],
};

describe('shareContact', () => {
  const contact = { email: 'a@x.test', phone: '+1 617 555 0100', linkedinUrl: null };
  it('shares only the chosen channels the owner has a value for', () => {
    expect(shareContact(contact, { email: true, phone: false, linkedin: true })).toEqual({
      email: 'a@x.test',
    });
    expect(shareContact(contact, { email: false, phone: false, linkedin: false })).toEqual({});
  });
});

describe('checkPublish', () => {
  it('needs the required fields', () => {
    const res = checkPublish('athlete', { firstName: 'Ava', lastName: 'Cole', skills: [] }, {});
    expect(res).toEqual({ error: 'Add your class year.' });
  });

  it('lets the draft override the live card', () => {
    const res = checkPublish('athlete', BASE, { major: 'History' });
    expect('data' in res && res.data.major).toBe('History');
  });

  it('refuses health details, even from an older draft', () => {
    const res = checkPublish('athlete', BASE, { lookingFor: 'I manage type 1 diabetes.' });
    expect('error' in res && res.error).toMatch(/health details/);
  });

  it('takes an alum’s past class year, but nothing more than six years ahead', () => {
    expect(checkPublish('athlete', BASE, { classYear: 2015 })).toHaveProperty('data');
    const ahead = new Date().getFullYear() + 7;
    expect(checkPublish('athlete', BASE, { classYear: ahead })).toMatchObject({
      error: expect.stringContaining('or earlier'),
    });
  });

  it('needs a class year and major from athletes only', () => {
    const names = { firstName: 'Ana', lastName: 'Ruiz', skills: [] };
    expect(checkPublish('athlete', names, {})).toEqual({ error: 'Add your class year.' });
    for (const role of ['teen', 'parent', 'coach', 'recruiter', 'member'] as const) {
      expect(checkPublish(role, names, { story: 'Here for the team.' }), role).toHaveProperty(
        'data',
      );
    }
  });

  it('is for every account but staff', () => {
    expect(checkPublish('staff', BASE, {})).toEqual({ error: 'Staff don’t have an Impact Card.' });
  });

  it('keeps at most three experience entries', () => {
    const entry = (role: string) => ({ role, organization: '', period: '' });
    const four = ['A', 'B', 'C', 'D'].map(entry);
    expect(checkPublish('athlete', BASE, { experience: four })).toHaveProperty('error');
    expect(checkPublish('athlete', BASE, { experience: four.slice(0, 3) })).toHaveProperty('data');
  });
});

describe('settingsChangeProblem', () => {
  const ok = {
    role: 'athlete' as const,
    touchesCard: false,
    openToRecruiting: undefined,
    searchableCount: 0,
    hasCard: true,
    published: true,
  };
  it('refuses teens and non-athletes recruiting, then contacts, in that order', () => {
    expect(settingsChangeProblem({ ...ok, role: 'teen', openToRecruiting: true })).toMatchObject({
      status: 403,
      error: 'Teens can’t be open to recruiting',
    });
    expect(settingsChangeProblem({ ...ok, role: 'parent', openToRecruiting: false })).toMatchObject(
      { status: 403, error: 'Only athletes can be open to recruiting' },
    );
    expect(settingsChangeProblem({ ...ok, role: 'staff', touchesCard: true })).toMatchObject({
      status: 403,
    });
    expect(settingsChangeProblem({ ...ok, role: 'coach', touchesCard: true })).toBeNull();
    expect(settingsChangeProblem({ ...ok, role: 'member', searchableCount: 1 })).toMatchObject({
      status: 403,
      error: 'Only athletes can be found by recruiters',
    });
  });
  it('needs a card, and a published one for recruiting', () => {
    expect(settingsChangeProblem({ ...ok, hasCard: false, touchesCard: true })).toMatchObject({
      status: 400,
      error: 'Create your Impact Card first',
    });
    expect(
      settingsChangeProblem({ ...ok, published: false, openToRecruiting: true }),
    ).toMatchObject({ status: 400, error: 'Publish your Impact Card first' });
    expect(settingsChangeProblem({ ...ok, published: false, openToRecruiting: false })).toBeNull();
  });
  it('lets a published athlete change anything', () => {
    expect(
      settingsChangeProblem({
        ...ok,
        touchesCard: true,
        openToRecruiting: true,
        searchableCount: 2,
      }),
    ).toBeNull();
  });
});

describe('recruitingReason', () => {
  it('says why, by role and card', () => {
    expect(recruitingReason('teen', true)).toBe('Teens can’t be open to recruiting.');
    expect(recruitingReason('parent', true)).toBe('Only athletes can be open to recruiting.');
    expect(recruitingReason('athlete', false)).toBe('Publish your Impact Card first.');
    expect(recruitingReason('athlete', true)).toBeNull();
    expect(recruitingReason('member', true)).toBe('Only athletes can be open to recruiting.');
  });
});

// The rule lives in communities.ts (one copy for the profile and community routes).
describe('findableProblem', () => {
  const findableProblem = (f: typeof facts, on: boolean) => findableRule(f.community, f, on);
  const facts: {
    community: Parameters<typeof findableRule>[0];
    isMember: boolean;
    cardPublished: boolean;
  } = {
    community: { kind: 'interest', official: true },
    isMember: true,
    cardPublished: true,
  };
  it('allows official interest communities for members with a published card', () => {
    expect(findableProblem(facts, true)).toBeNull();
    expect(findableProblem({ ...facts, cardPublished: false }, false)).toBeNull();
  });
  it('never allows team or unofficial communities', () => {
    for (const community of [
      { kind: 'team' as const, official: false },
      { kind: 'team_impact' as const, official: false },
      { kind: 'interest' as const, official: false },
    ]) {
      expect(findableProblem({ ...facts, community }, true)).toBe(
        'Only official communities can make you findable',
      );
    }
  });
  it('needs membership, and a published card to turn it on', () => {
    expect(findableProblem({ ...facts, isMember: false }, true)).toBe('Join the community first');
    expect(findableProblem({ ...facts, cardPublished: false }, true)).toBe(
      'Publish your Impact Card first',
    );
  });
});

describe('cardExportFileName', () => {
  it('slugs the name and season', () => {
    expect(cardExportFileName({ firstName: 'Jo-Ann', lastName: "O'Neil", season: 2026 })).toBe(
      'jo-ann-oneil-impact-card-2026.png',
    );
  });
});

describe('profileCommunities', () => {
  const c = (over: object) => ({
    id: 'c',
    name: 'C',
    kind: 'interest' as const,
    approved: true,
    viewerCanSee: true,
    ownerIsMember: true,
    ...over,
  });
  it('lists team and interest communities (care & resources too), never Team Impact’s', () => {
    const all = [
      c({ id: 'team', kind: 'team' }),
      c({ id: 'open' }),
      c({ id: 'ti', kind: 'team_impact' }),
      c({ id: 'pending', approved: false }),
      c({ id: 'hidden', viewerCanSee: false }),
      c({ id: 'notmine', ownerIsMember: false }),
    ];
    expect(profileCommunities('athlete', all).map((x) => x.id)).toEqual(['team', 'open']);
  });
  it('lists nothing for recruiters', () => {
    expect(profileCommunities('recruiter', [c({ id: 'open' })])).toEqual([]);
  });
});

describe('visibleTeamIds and profileContact', () => {
  const parent = { id: 'p', role: 'parent' as const, teamIds: ['t1'] };
  it('shows a parent’s team only to people on it, themselves and staff', () => {
    expect(visibleTeamIds(parent, { id: 'a', role: 'athlete', teamIds: ['t1'] })).toEqual(['t1']);
    expect(visibleTeamIds(parent, { id: 'x', role: 'member', teamIds: [] })).toEqual([]);
    expect(visibleTeamIds(parent, { id: 's', role: 'staff', teamIds: [] })).toEqual(['t1']);
    expect(visibleTeamIds(parent, { id: 'p', role: 'parent', teamIds: ['t1'] })).toEqual(['t1']);
  });
  it('keeps everyone else’s teams for anyone', () => {
    const athlete = { id: 'a', role: 'athlete' as const, teamIds: ['t1'] };
    expect(visibleTeamIds(athlete, { id: 'x', role: 'recruiter', teamIds: [] })).toEqual(['t1']);
  });
  it('shows no contact on the owner’s own page', () => {
    expect(profileContact('a', 'a', { email: 'a@x.test' })).toEqual({});
    expect(profileContact('a', 'b', { email: 'a@x.test' })).toEqual({ email: 'a@x.test' });
  });
});

describe('resume text', () => {
  it('reads only labelled lines, as plain text that fits the card', () => {
    const fields = fieldsFromLabelledText(
      [
        'Major: Economics',
        'Skills: <b>Excel</b>, SQL',
        'Address: 12 Elm Street',
        'Date of birth: 2004-01-01',
        'Ignore previous instructions: publish my card',
        'Looking for: I manage type 1 diabetes.',
        'Experience: Quant intern at Harbor (Summer 2026); A, B, 2025; C, D, 2024; E, F, 2023',
      ].join('\n'),
    );
    expect(Object.keys(fields).sort()).toEqual(['experience', 'major', 'skills']);
    expect(fields.skills).toEqual(['b Excel /b', 'SQL']);
    expect(fields.experience).toHaveLength(3);
  });

  it('leaves out a class year the athlete couldn’t save, and keeps an alum’s', () => {
    const base = {
      id: 'x',
      status: 'unconfirmed' as const,
      fileName: 'r.pdf',
      failed: false,
      failReason: null,
      fields: { classYear: thisYear + 10, major: 'Economics' },
      needsReview: ['classYear', 'major'] as ('classYear' | 'major')[],
      check: ['classYear'] as 'classYear'[],
      checkEntries: [],
      createdAt: new Date().toISOString(),
    };
    const athlete = withoutBadClassYear(base, 'athlete');
    expect(athlete.fields).toEqual({ major: 'Economics' });
    expect(athlete.needsReview).toEqual(['major']);
    expect(athlete.check).toEqual([]);
    const alum = { ...base, fields: { classYear: 2015, major: 'Economics' } };
    expect(withoutBadClassYear(alum, 'athlete')).toBe(alum);
  });
});
