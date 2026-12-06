import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS } from '../mock/activity';
import {
  createRefusal,
  decidesJoins,
  findableProblem,
  inFeedScope,
  joinApprovedNotice,
  joinOutcome,
  leaveProblem,
  listsAttendee,
  namesCreator,
  prefersNotification,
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

  it('hides the medical kind (400) when switched off, and refuses teens and recruiters (403)', () => {
    expect(createRefusal(actor('parent'), 'medical', false)?.status).toBe(400);
    expect(createRefusal(actor('parent'), 'medical', true)).toBeNull();
    expect(createRefusal(actor('teen'), 'medical', true)?.status).toBe(403);
    expect(createRefusal(actor('recruiter'), 'interest', true)?.status).toBe(403);
  });

  it('makes joining a private community a request, and refuses teens medical ones', () => {
    const open = { kind: 'interest' as const, moderation: 'approved' as const, private: false };
    expect(joinOutcome(open, 'athlete', false)).toEqual({ action: 'join' });
    expect(joinOutcome({ ...open, private: true }, 'athlete', false)).toEqual({
      action: 'request',
    });
    expect(joinOutcome(open, 'athlete', true)).toEqual({ action: 'none' });
    expect(joinOutcome({ ...open, kind: 'medical' }, 'teen', false)).toHaveProperty('error');
    expect(joinOutcome({ ...open, kind: 'team' }, 'athlete', false)).toHaveProperty('error');
    expect(joinOutcome({ ...open, moderation: 'in_review' }, 'athlete', false)).toHaveProperty(
      'error',
    );
    expect(joinOutcome(open, 'recruiter', false)).toHaveProperty('error');
  });

  it('lets only the creator decide joins, and keeps them in', () => {
    expect(decidesJoins({ kind: 'interest', createdById: ME }, ME)).toBe(true);
    expect(decidesJoins({ kind: 'interest', createdById: 'x' }, ME)).toBe(false);
    expect(leaveProblem({ kind: 'interest', createdById: ME }, ME)).not.toBeNull();
    expect(leaveProblem({ kind: 'team', createdById: null }, ME)).not.toBeNull();
    expect(leaveProblem({ kind: 'medical', createdById: 'x' }, ME)).toBeNull();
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

  it('never names a medical community’s creator to anyone but the creator', () => {
    expect(namesCreator({ kind: 'medical', createdById: 'x' }, ME)).toBe(false);
    expect(namesCreator({ kind: 'medical', createdById: ME }, ME)).toBe(true);
    expect(namesCreator({ kind: 'interest', createdById: 'x' }, ME)).toBe(true);
    const approver = { id: 'x', firstName: 'Lisa', lastName: 'Gomez' };
    expect(joinApprovedNotice({ kind: 'medical', name: 'Heart' }, approver)).toEqual({
      actorId: null,
      text: 'Your request to join Heart was approved',
    });
    expect(joinApprovedNotice({ kind: 'interest', name: 'Law' }, approver).actorId).toBe('x');
  });

  it('lists a teen’s RSVP by name only in a team community', () => {
    expect(listsAttendee('teen', 'team')).toBe(true);
    expect(listsAttendee('teen', 'team_impact')).toBe(false);
    expect(listsAttendee('athlete', 'interest')).toBe(true);
  });

  it('splits the home feed into team and everything else', () => {
    expect(inFeedScope('all', 'medical')).toBe(true);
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
