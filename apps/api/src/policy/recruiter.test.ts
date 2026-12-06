import { describe, expect, it } from 'vitest';
import type { Actor, CardFacts } from '@team-impact/contracts';
import {
  IDENTITY_FILTER_NOT_OFFICIAL,
  IDENTITY_FILTER_OFF,
  identityFilterRefusal,
  listAccess,
  listNameKey,
  visibleContact,
} from './recruiter';

const card: CardFacts = {
  athleteId: 'athlete',
  ownerRole: 'athlete',
  teamId: 'team',
  published: true,
  openToRecruiting: true,
  ownerSuspended: false,
  blocked: false,
};
const contact = { email: 'a@b.edu', phone: '+1 617 555 0100', linkedinUrl: 'https://x.test/a' };
const choices = {
  recruiters: { email: true, phone: false, linkedin: true },
  families: { email: true, phone: false, linkedin: false },
};
const actor = (role: Actor['role'], extra: Partial<Actor> = {}): Actor => ({
  id: `${role}-1`,
  role,
  teamIds: [],
  companyId: null,
  ...extra,
});

describe('visibleContact', () => {
  it('gives each audience its own set, and teens nothing', () => {
    expect(visibleContact(actor('recruiter', { companyId: 'c' }), card, contact, choices)).toEqual({
      email: contact.email,
      linkedinUrl: contact.linkedinUrl,
    });
    expect(visibleContact(actor('parent', { teamIds: ['team'] }), card, contact, choices)).toEqual({
      email: contact.email,
    });
    expect(visibleContact(actor('teen', { teamIds: ['team'] }), card, contact, choices)).toEqual(
      {},
    );
    expect(visibleContact(actor('athlete', { id: 'athlete' }), card, contact, choices)).toEqual(
      contact,
    );
  });

  it('gives recruiters nothing for a card off the employer portal', () => {
    for (const facts of [
      { ...card, openToRecruiting: false },
      { ...card, ownerRole: 'teen' as const },
      { ...card, ownerSuspended: true },
      { ...card, blocked: true },
    ]) {
      expect(visibleContact(actor('recruiter'), facts, contact, choices)).toEqual({});
    }
  });
});

describe('identityFilterRefusal', () => {
  const official = { kind: 'interest', official: true, private: false, moderation: 'approved' };

  it('takes only official, approved, open interest communities, with the flag on', () => {
    expect(identityFilterRefusal(true, official)).toBeNull();
    expect(identityFilterRefusal(false, official)).toBe(IDENTITY_FILTER_OFF);
    for (const c of [
      null,
      { ...official, kind: 'medical' },
      { ...official, kind: 'team' },
      { ...official, kind: 'team_impact' },
      { ...official, official: false },
      { ...official, private: true },
      { ...official, moderation: 'pending' },
      { ...official, moderation: 'removed' },
    ]) {
      expect(identityFilterRefusal(true, c)).toBe(IDENTITY_FILTER_NOT_OFFICIAL);
    }
  });
});

describe('listAccess', () => {
  const elena = { id: 'elena', role: 'recruiter' as const, companyId: 'northbeam' };

  it('lets the company use a list and only its owner manage it', () => {
    expect(listAccess(elena, { companyId: 'northbeam', ownerId: 'elena' })).toBe('manage');
    expect(listAccess(elena, { companyId: 'northbeam', ownerId: 'tom' })).toBe('use');
    expect(listAccess(elena, { companyId: 'northbeam', ownerId: null })).toBe('manage');
  });

  it('never opens another company’s list, or a list to anyone but a recruiter', () => {
    expect(listAccess(elena, { companyId: 'other', ownerId: 'elena' })).toBe('none');
    expect(listAccess({ ...elena, companyId: null }, { companyId: 'x', ownerId: null })).toBe(
      'none',
    );
    expect(
      listAccess({ ...elena, role: 'staff' }, { companyId: 'northbeam', ownerId: 'elena' }),
    ).toBe('none');
  });

  it('compares names without case or outer spaces', () => {
    expect(listNameKey('  Spring ')).toBe(listNameKey('spring'));
  });
});
