import { describe, expect, it } from 'vitest';
import {
  type Actor,
  can,
  type CardFacts,
  type CommunityFacts,
  contactAudience,
  type ContentFacts,
  membersDenial,
} from './policy';
import type { Role } from './roles';

const actor = (role: Role, teamIds: string[] = [], id: string = role): Actor => ({
  id,
  role,
  teamIds,
  companyId: role === 'recruiter' ? 'acme' : null,
});

const card = (over: Partial<CardFacts> = {}): CardFacts => ({
  athleteId: 'jordan',
  ownerRole: 'athlete',
  teamId: 't1',
  ownerTeamIds: ['t1'],
  published: true,
  openToRecruiting: true,
  ownerSuspended: false,
  blocked: false,
  ...over,
});

const community = (over: Partial<CommunityFacts>): CommunityFacts => ({
  kind: 'interest',
  official: false,
  moderation: 'approved',
  createdById: 'someone',
  isMember: false,
  ...over,
});

const content = (over: Partial<ContentFacts> = {}): ContentFacts => ({
  authorId: 'jordan',
  blocked: false,
  reportedByActor: false,
  authorSuspended: false,
  ...over,
});

describe('child profiles', () => {
  const child = { parentId: 'parent', teamId: 't1', parentBlocked: false };

  it('are readable by the parent and the team', () => {
    expect(can(actor('parent'), 'child.read', child)).toBe(true);
    expect(can(actor('coach', ['t1']), 'child.read', child)).toBe(true);
    expect(can(actor('athlete', ['t1']), 'child.read', child)).toBe(true);
  });

  it('are hidden from everyone else, recruiters always', () => {
    expect(can(actor('athlete', ['t2']), 'child.read', child)).toBe(false);
    expect(can(actor('staff'), 'child.read', child)).toBe(false);
    expect(can(actor('recruiter', ['t1']), 'child.read', child)).toBe(false);
  });

  it('stay with the family once off a team', () => {
    const solo = { parentId: 'parent', teamId: null, parentBlocked: false };
    expect(can(actor('parent'), 'child.read', solo)).toBe(true);
    expect(can(actor('coach', ['t1']), 'child.read', solo)).toBe(false);
  });
});

describe('teen profiles', () => {
  const teen = { id: 'teen', teamIds: ['t1'], blocked: false };
  const asPerson = { ...teen, role: 'teen' as const, card: null };

  it('are readable by the teen and their team only', () => {
    expect(can(actor('teen'), 'teen.read', teen)).toBe(true);
    expect(can(actor('athlete', ['t1']), 'teen.read', teen)).toBe(true);
    expect(can(actor('athlete', ['t2']), 'teen.read', teen)).toBe(false);
    expect(can(actor('recruiter', ['t1']), 'teen.read', teen)).toBe(false);
  });

  it('are not opened up by open communities: only their own team', () => {
    expect(can(actor('athlete', ['t2']), 'person.read', asPerson)).toBe(false);
    expect(can(actor('member'), 'person.read', asPerson)).toBe(false);
    expect(can(actor('athlete', ['t1']), 'person.read', asPerson)).toBe(true);
  });

  it('have cards only their own team (and staff, and themselves) can read', () => {
    const teenCard = card({ athleteId: 'teen', ownerRole: 'teen', openToRecruiting: false });
    expect(can(actor('athlete', ['t1']), 'card.read', teenCard)).toBe(true);
    expect(can(actor('teen', [], 'teen'), 'card.read', { ...teenCard, published: false })).toBe(
      true,
    );
    expect(can(actor('staff'), 'card.read', teenCard)).toBe(true);
    for (const a of [actor('athlete', ['t2']), actor('member'), actor('parent'), actor('coach')]) {
      expect(can(a, 'card.read', teenCard), a.role).toBe(false);
    }
    expect(can(actor('recruiter'), 'card.read', { ...teenCard, openToRecruiting: true })).toBe(
      false,
    );
    expect(can(actor('athlete', ['t1']), 'card.read', { ...teenCard, blocked: true })).toBe(false);
  });
});

describe('adult profiles and cards', () => {
  const adult = (role: Role) => ({ id: 'x', role, teamIds: ['t9'], card: null, blocked: false });

  it('any signed-in non-recruiter reads any adult, whatever team they are on', () => {
    for (const role of ['athlete', 'coach', 'parent', 'member'] as const) {
      for (const viewer of ['athlete', 'parent', 'member', 'coach', 'teen'] as const) {
        expect(can(actor(viewer), 'person.read', adult(role)), `${viewer}->${role}`).toBe(true);
      }
      expect(can(actor('member'), 'person.read', { ...adult(role), blocked: true })).toBe(false);
    }
  });

  it('recruiters stay closed to non-recruiters', () => {
    expect(can(actor('member'), 'person.read', adult('recruiter'))).toBe(false);
  });

  it('a published card is read by anyone who may read its owner', () => {
    const memberCard = card({
      athleteId: 'm',
      ownerRole: 'member',
      teamId: null,
      ownerTeamIds: [],
    });
    expect(can(actor('athlete'), 'card.read', memberCard)).toBe(true);
    expect(can(actor('teen'), 'card.read', memberCard)).toBe(true);
    expect(can(actor('athlete'), 'card.read', { ...memberCard, published: false })).toBe(false);
    expect(can(actor('athlete'), 'card.read', { ...memberCard, blocked: true })).toBe(false);
    expect(can(actor('athlete', ['t2']), 'card.read', card())).toBe(true);
  });

  it('recruiters only ever get cards of athletes on the employer portal', () => {
    for (const ownerRole of ['member', 'parent', 'coach', 'recruiter', 'teen'] as const) {
      expect(can(actor('recruiter'), 'card.read', card({ ownerRole })), ownerRole).toBe(false);
    }
  });
});

describe('contacts', () => {
  it('teens never see an athlete’s contacts, even on the same team', () => {
    expect(contactAudience(actor('teen', ['t1']), card())).toBe('none');
    expect(can(actor('teen', ['t1']), 'card.contacts', card())).toBe(false);
  });

  it('approved parents on the team get the family set; other parents only the face', () => {
    expect(contactAudience(actor('parent', ['t1']), card())).toBe('families');
    expect(can(actor('parent', ['t2']), 'card.read', card())).toBe(true);
    expect(contactAudience(actor('parent', ['t2']), card())).toBe('none');
  });

  it('teammates and staff see the card but no contacts', () => {
    expect(can(actor('athlete', ['t1'], 'sam'), 'card.read', card())).toBe(true);
    expect(contactAudience(actor('athlete', ['t1'], 'sam'), card())).toBe('none');
    expect(contactAudience(actor('staff'), card())).toBe('none');
  });

  it('the owner sees everything', () => {
    expect(contactAudience(actor('athlete', [], 'jordan'), card({ published: false }))).toBe(
      'owner',
    );
  });

  it('athletes’ family contacts go to approved parents on the team, never across a block', () => {
    const parent = actor('parent', ['t1']);
    expect(can(parent, 'team.athleteContacts', { teamId: 't1', blocked: false })).toBe(true);
    expect(can(parent, 'team.athleteContacts', { teamId: 't1', blocked: true })).toBe(false);
    expect(
      can(actor('parent', ['t2']), 'team.athleteContacts', { teamId: 't1', blocked: false }),
    ).toBe(false);
    expect(can(actor('parent'), 'team.athleteContacts', { teamId: 't1', blocked: false })).toBe(
      false,
    );
    for (const role of ['teen', 'athlete', 'coach', 'staff', 'recruiter'] as const) {
      expect(
        can(actor(role, ['t1']), 'team.athleteContacts', { teamId: 't1', blocked: false }),
        role,
      ).toBe(false);
    }
  });

  it('family contacts on a roster go to the team’s coaches only', () => {
    expect(can(actor('coach', ['t1']), 'team.familyContacts', { teamId: 't1' })).toBe(true);
    expect(can(actor('coach', ['t2']), 'team.familyContacts', { teamId: 't1' })).toBe(false);
    expect(can(actor('staff'), 'team.familyContacts', { teamId: 't1' })).toBe(false);
    expect(can(actor('parent', ['t1']), 'team.familyContacts', { teamId: 't1' })).toBe(false);
  });
});

describe('recruiters', () => {
  const r = actor('recruiter');

  it('see a card only when published and open to recruiting', () => {
    expect(can(r, 'card.read', card())).toBe(true);
    expect(contactAudience(r, card())).toBe('recruiters');
    expect(can(r, 'card.read', card({ published: false }))).toBe(false);
    expect(can(r, 'card.read', card({ openToRecruiting: false }))).toBe(false);
    expect(can(r, 'card.read', card({ ownerSuspended: true }))).toBe(false);
    expect(can(r, 'card.read', card({ ownerRole: 'teen' }))).toBe(false);
  });

  it('can’t open an athlete’s profile without a visible card', () => {
    const person = {
      id: 'jordan',
      role: 'athlete' as const,
      teamIds: [],
      blocked: false,
    };
    expect(can(r, 'person.read', { ...person, card: card() })).toBe(true);
    expect(can(r, 'person.read', { ...person, card: card({ openToRecruiting: false }) })).toBe(
      false,
    );
    expect(can(r, 'person.read', { ...person, card: null })).toBe(false);
  });

  it('see colleagues but not other companies’ recruiters', () => {
    const other = {
      id: 'x',
      role: 'recruiter' as const,
      teamIds: [],
      card: null,
      blocked: false,
    };
    expect(can(r, 'person.read', { ...other, companyId: 'acme' })).toBe(true);
    expect(can(r, 'person.read', { ...other, companyId: 'globex' })).toBe(false);
  });

  it('read official communities and Team Impact, join interest ones, list no members', () => {
    expect(can(r, 'community.read', community({ official: true }))).toBe(true);
    expect(can(r, 'community.read', community({ kind: 'team_impact' }))).toBe(true);
    expect(can(r, 'community.see', community({ official: false }))).toBe(true);
    expect(can(r, 'community.read', community({ official: false }))).toBe(false);
    expect(can(r, 'community.read', community({ official: false, isMember: true }))).toBe(true);
    expect(can(r, 'community.join', { kind: 'interest' })).toBe(true);
    expect(can(r, 'community.join', { kind: 'team_impact' })).toBe(false);
    expect(can(r, 'community.join', { kind: 'team' })).toBe(false);
    expect(can(r, 'community.create', { kind: 'interest' })).toBe(false);
    expect(membersDenial(r, community({ official: true, isMember: true }))).toBe('recruiter');
  });
});

describe('communities', () => {
  it('are all open: anyone sees and joins an interest community, teens included', () => {
    const open = community({});
    for (const role of ['athlete', 'parent', 'teen', 'member', 'coach', 'recruiter'] as const) {
      expect(can(actor(role), 'community.see', open), role).toBe(true);
      expect(can(actor(role), 'community.join', { kind: 'interest' }), role).toBe(true);
    }
    expect(can(actor('athlete'), 'community.read', open)).toBe(false);
    expect(membersDenial(actor('athlete'), open)).toBe('not_member');
    expect(can(actor('athlete'), 'community.members', { ...open, isMember: true })).toBe(true);
  });

  it('team communities stay for the team', () => {
    const team = community({ kind: 'team' });
    expect(can(actor('athlete'), 'community.see', team)).toBe(false);
    expect(can(actor('athlete'), 'community.see', { ...team, isMember: true })).toBe(true);
    expect(can(actor('athlete'), 'community.join', { kind: 'team' })).toBe(false);
  });

  it('pending ones are seen only by their creator and staff', () => {
    const pending = community({ moderation: 'in_review', createdById: 'athlete' });
    expect(can(actor('athlete'), 'community.see', pending)).toBe(true);
    expect(can(actor('parent'), 'community.see', pending)).toBe(false);
    expect(can(actor('staff'), 'community.see', pending)).toBe(true);
  });

  it('creating follows the role', () => {
    const create = (role: Role) => can(actor(role), 'community.create', { kind: 'interest' });
    for (const role of ['athlete', 'coach', 'member', 'staff'] as const) {
      expect(create(role), role).toBe(true);
    }
    for (const role of ['parent', 'teen', 'recruiter'] as const) {
      expect(create(role), role).toBe(false);
    }
  });

  it('teens are listed only in their team community', () => {
    const teen = { memberId: 'teen', memberRole: 'teen' as const, blocked: false };
    expect(can(actor('athlete'), 'community.listMember', { ...teen, kind: 'team' })).toBe(true);
    expect(can(actor('athlete'), 'community.listMember', { ...teen, kind: 'interest' })).toBe(
      false,
    );
  });
});

describe('teams', () => {
  it('only the team and staff see the roster; coaches and staff manage it', () => {
    expect(can(actor('athlete', ['t1']), 'team.roster', { teamId: 't1' })).toBe(true);
    expect(can(actor('athlete', ['t2']), 'team.roster', { teamId: 't1' })).toBe(false);
    expect(can(actor('staff'), 'team.roster', { teamId: 't1' })).toBe(true);
    expect(can(actor('coach', ['t1']), 'team.manage', { teamId: 't1' })).toBe(true);
    expect(can(actor('athlete', ['t1']), 'team.manage', { teamId: 't1' })).toBe(false);
  });

  it('a parent can leave their own team; nobody else leaves on their own', () => {
    expect(can(actor('parent', ['t1']), 'team.leave', { teamId: 't1' })).toBe(true);
    expect(can(actor('parent', ['t2']), 'team.leave', { teamId: 't1' })).toBe(false);
    for (const role of ['athlete', 'teen', 'coach', 'staff', 'recruiter'] as const) {
      expect(can(actor(role, ['t1']), 'team.leave', { teamId: 't1' })).toBe(false);
    }
  });
});

describe('blocks', () => {
  const me = actor('athlete', [], 'me');

  it('blocked users can’t read or reply to each other’s content', () => {
    expect(can(me, 'content.read', content({ blocked: true }))).toBe(false);
    expect(can(me, 'content.reply', content({ blocked: true }))).toBe(false);
    expect(can(me, 'content.read', content())).toBe(true);
  });

  it('official Team Impact content can’t be blocked', () => {
    expect(can(me, 'content.read', content({ blocked: true, official: true }))).toBe(true);
  });

  it('a blocked staff member’s content stays visible in Team Impact only', () => {
    expect(can(me, 'content.read', content({ blocked: true, staffInTeamImpact: true }))).toBe(true);
    expect(can(me, 'content.read', content({ blocked: true, staffInTeamImpact: false }))).toBe(
      false,
    );
  });

  it('reported or suspended content is hidden', () => {
    expect(can(me, 'content.read', content({ reportedByActor: true }))).toBe(false);
    expect(can(me, 'content.read', content({ authorSuspended: true }))).toBe(false);
  });

  it('blocked members drop out of member lists, but you always see yourself', () => {
    const row = { kind: 'interest' as const, memberRole: 'athlete' as const, blocked: true };
    expect(can(me, 'community.listMember', { ...row, memberId: 'them' })).toBe(false);
    expect(can(me, 'community.listMember', { ...row, memberId: 'me' })).toBe(true);
  });
});
