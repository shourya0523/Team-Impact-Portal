import { describe, expect, it } from 'vitest';
import {
  authorActionToTake,
  isLastActiveCoach,
  mergeRefusal,
  officialRefusal,
  removalRefusal,
  suspensionRefusal,
  ticketDecision,
} from './index';

describe('suspensionRefusal', () => {
  it('never suspends staff', () => {
    expect(suspensionRefusal({ role: 'staff', name: 'S', soleCoachOf: [] })?.status).toBe(400);
  });
  it('never suspends a team’s last coach, and names the team', () => {
    const r = suspensionRefusal({ role: 'coach', name: 'Dana Fox', soleCoachOf: ['Jumbos'] });
    expect(r).toEqual({
      status: 409,
      message: 'Dana Fox is the last coach of Jumbos. Add another coach before suspending them.',
    });
    expect(suspensionRefusal({ role: 'coach', name: 'D', soleCoachOf: [] })).toBeNull();
    expect(suspensionRefusal({ role: 'athlete', name: 'A', soleCoachOf: [] })).toBeNull();
  });
});

describe('isLastActiveCoach', () => {
  const base = { teamLive: true, activeCoachIds: ['a'], userId: 'a', isCoachHere: true };
  it('is true for the only active coach of a live team', () => {
    expect(isLastActiveCoach(base)).toBe(true);
    expect(isLastActiveCoach({ ...base, activeCoachIds: ['a', 'b'] })).toBe(false);
    expect(isLastActiveCoach({ ...base, teamLive: false })).toBe(false);
    expect(isLastActiveCoach({ ...base, isCoachHere: false })).toBe(false);
  });
});

describe('ticket decisions', () => {
  it('keeps a decided ticket decided', () => {
    expect(ticketDecision({ status: 'open', resolution: null }, 'remove')).toBe('decide');
    expect(ticketDecision({ status: 'resolved', resolution: 'remove' }, 'remove')).toBe(
      'already-decided',
    );
    expect(ticketDecision({ status: 'resolved', resolution: 'remove' }, 'dismiss')).toBe(
      'conflict',
    );
  });
  it('acts on the author once per ticket', () => {
    expect(authorActionToTake('warn', [])).toBe('warn');
    expect(authorActionToTake('warn', ['warn'])).toBeUndefined();
    expect(authorActionToTake(undefined, [])).toBeUndefined();
  });
});

describe('communities', () => {
  const open = { kind: 'interest', private: false, moderation: 'approved' } as const;
  it('never makes a private, unapproved or non-interest community official', () => {
    expect(officialRefusal(open, true)).toBeNull();
    expect(officialRefusal({ ...open, private: true }, true)).toMatch(/Private/);
    expect(officialRefusal({ ...open, private: true }, false)).toBeNull();
    expect(officialRefusal({ ...open, moderation: 'in_review' }, true)).toMatch(/Approve/);
    expect(officialRefusal({ ...open, kind: 'medical' }, true)).toMatch(/Only interest/);
  });
  it('merges only like with like, and never team communities', () => {
    expect(mergeRefusal(open, open, true)).toMatch(/different/);
    expect(mergeRefusal(open, { ...open, kind: 'medical' }, false)).toMatch(/same kind/);
    expect(
      mergeRefusal({ kind: 'team', private: false }, { kind: 'team', private: false }, false),
    ).toMatch(/can’t be merged/);
    expect(mergeRefusal({ ...open, private: true }, open, false)).toMatch(/private/);
    expect(mergeRefusal(open, open, false)).toBeNull();
  });
  it('never removes team or Team Impact communities', () => {
    expect(removalRefusal('team')).not.toBeNull();
    expect(removalRefusal('team_impact')).not.toBeNull();
    expect(removalRefusal('interest')).toBeNull();
  });
});
