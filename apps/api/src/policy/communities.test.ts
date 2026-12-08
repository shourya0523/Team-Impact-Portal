import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS } from '../mock/activity';
import {
  createRefusal,
  findableProblem,
  inFeedScope,
  joinOutcome,
  leaveProblem,
  listsAttendee,
  prefersNotification,
  notificationTextFor,
  pushTextFor,
  DISCREET_PUSH_TEXT,
  seesModerated,
  silencedByBlock,
  skipsScreening,
} from './communities';

const ME = 'me';
const actor = (role: 'athlete' | 'teen' | 'recruiter' | 'parent' | 'staff') => ({
  id: ME,
  role,
  teamIds: [],
});

describe('community rules', () => {
  it('shows held items only to their author, and removed ones to nobody', () => {
    expect(seesModerated({ moderation: 'approved', authorId: 'x' }, ME)).toBe(true);
    expect(seesModerated({ moderation: 'in_review', authorId: ME }, ME)).toBe(true);
    expect(seesModerated({ moderation: 'in_review', authorId: 'x' }, ME)).toBe(false);
    expect(seesModerated({ moderation: 'removed', authorId: ME }, ME)).toBe(false);
  });

  it('lets only staff skip screening', () => {
    expect(skipsScreening('staff')).toBe(true);
    expect(skipsScreening('coach')).toBe(false);
  });

  it('lets anyone but a teen start a community; teens get 403', () => {
    for (const role of ['athlete', 'parent', 'recruiter', 'staff'] as const) {
      expect(createRefusal(actor(role), 'interest'), role).toBeNull();
    }
    expect(createRefusal(actor('teen'), 'interest')?.status).toBe(403);
  });

  it('joins any approved interest community in one tap, teens and recruiters included', () => {
    const open = { kind: 'interest' as const, moderation: 'approved' as const };
    for (const role of ['athlete', 'teen', 'recruiter', 'parent'] as const) {
      expect(joinOutcome(open, role, false), role).toEqual({ action: 'join' });
    }
    expect(joinOutcome(open, 'athlete', true)).toEqual({ action: 'none' });
    expect(joinOutcome({ ...open, kind: 'team' }, 'athlete', false)).toHaveProperty('error');
    expect(joinOutcome({ ...open, kind: 'team_impact' }, 'athlete', false)).toHaveProperty('error');
    expect(joinOutcome({ ...open, moderation: 'in_review' }, 'athlete', false)).toHaveProperty(
      'error',
    );
  });

  it('keeps the creator in, and lets anyone else leave', () => {
    expect(leaveProblem({ kind: 'interest', createdById: ME }, ME)).not.toBeNull();
    expect(leaveProblem({ kind: 'team', createdById: null }, ME)).not.toBeNull();
    expect(leaveProblem({ kind: 'interest', createdById: 'x' }, ME)).toBeNull();
  });

  it('makes people findable only in official communities they belong to, with a published card', () => {
    const official = { kind: 'interest' as const, official: true };
    const ok = { isMember: true, cardPublished: true };
    expect(findableProblem(official, ok, true)).toBeNull();
    expect(findableProblem({ ...official, official: false }, ok, true)).not.toBeNull();
    expect(findableProblem(official, { ...ok, isMember: false }, true)).not.toBeNull();
    expect(findableProblem(official, { ...ok, cardPublished: false }, true)).not.toBeNull();
    expect(findableProblem(official, { ...ok, cardPublished: false }, false)).toBeNull();
  });

  it('names the community in a push, unless it is unknown', () => {
    expect(pushTextFor('New post in Law', { kind: 'interest' })).toBe('New post in Law');
    expect(pushTextFor('New post in Law', null)).toBe(DISCREET_PUSH_TEXT);
  });

  it('lists a teen’s RSVP by name only in the community of a team they’re on now', () => {
    const teen = { role: 'teen' as const, teamIds: ['t1'] };
    expect(listsAttendee(teen, { kind: 'team', teamId: 't1' })).toBe(true);
    expect(listsAttendee(teen, { kind: 'team', teamId: 't2' })).toBe(false);
    expect(listsAttendee({ ...teen, teamIds: [] }, { kind: 'team', teamId: 't1' })).toBe(false);
    expect(listsAttendee(teen, { kind: 'team_impact', teamId: null })).toBe(false);
    expect(
      listsAttendee({ role: 'athlete', teamIds: [] }, { kind: 'interest', teamId: null }),
    ).toBe(true);
  });

  it('splits the home feed into team and everything else', () => {
    expect(inFeedScope('all', 'interest')).toBe(true);
    expect(inFeedScope('team', 'team')).toBe(true);
    expect(inFeedScope('team', 'team_impact')).toBe(false);
    expect(inFeedScope('communities', 'team')).toBe(false);
  });

  it('follows the reader’s switches and blocks, except for warnings', () => {
    const off = { ...DEFAULT_PREFS, replies: false };
    expect(prefersNotification('reply', off)).toBe(false);
    expect(prefersNotification('warning', { ...off, approvals: false })).toBe(true);
    expect(silencedByBlock('reply', true)).toBe(true);
    expect(silencedByBlock('join_approved', true)).toBe(false);
  });
});

describe('notificationTextFor', () => {
  const gone = { firstName: 'Al', lastName: 'Gomez', deletedAt: new Date() };
  it('leaves out a deleted actor’s whole name, never part of a longer one', () => {
    expect(notificationTextFor('Al Gomez replied to your post', gone)).toBe(
      'Someone replied to your post',
    );
    expect(notificationTextFor('Al Gomezo replied to your post', gone)).toBe(
      'Al Gomezo replied to your post',
    );
  });

  it('handles names outside the basic plane', () => {
    const astral = { firstName: 'A𠮷', lastName: 'Lee', deletedAt: new Date() };
    expect(notificationTextFor('A𠮷 Lee replied to your post', astral)).toBe(
      'Someone replied to your post',
    );
  });
});
