import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, prefsFrom } from './notification-prefs';
import {
  changedTeamFields,
  coachInviteProblem,
  decisionProblem,
  inviteAcceptance,
  inviteProblem,
  isLastCoach,
  joinRequestProblem,
  pendingChildren,
  qrCodeProblem,
  scanAnswersRequest,
  scanRoleProblem,
  termsAcceptProblem,
  termsFlags,
  withdrawProblem,
} from './team-join';

const NOW = new Date('2026-12-05T12:00:00.000Z');
const T = NOW.getTime();
const HOUR = 3_600_000;

describe('joinRequestProblem', () => {
  const ok = {
    accountRole: 'athlete' as const,
    requestRole: 'athlete' as const,
    teamLive: true,
    onTeam: false,
    addingChildren: false,
    pendingForTeam: false,
    classYear: 2029,
  };

  it('takes a request for a live team, as the account’s own role', () => {
    expect(joinRequestProblem(ok, NOW)).toBeNull();
    expect(joinRequestProblem({ ...ok, requestRole: 'teen' }, NOW)?.status).toBe(400);
    expect(joinRequestProblem({ ...ok, teamLive: false }, NOW)?.status).toBe(404);
    expect(joinRequestProblem({ ...ok, pendingForTeam: true }, NOW)?.status).toBe(409);
  });

  it('holds a current athlete’s class year to this year through this year + 6 (B7)', () => {
    expect(joinRequestProblem({ ...ok, classYear: 2026 }, NOW)).toBeNull();
    expect(joinRequestProblem({ ...ok, classYear: 2032 }, NOW)).toBeNull();
    expect(joinRequestProblem({ ...ok, classYear: 2033 }, NOW)).toMatchObject({ status: 400 });
    expect(joinRequestProblem({ ...ok, classYear: 2015 }, NOW)?.message).toMatch(/Class year/);
  });

  it('lets a parent already on the team add children, and nobody else ask twice', () => {
    const parent = { ...ok, accountRole: 'parent' as const, requestRole: 'parent' as const };
    const onTeam = { ...parent, classYear: undefined, onTeam: true };
    expect(joinRequestProblem(onTeam, NOW)?.status).toBe(409);
    expect(joinRequestProblem({ ...onTeam, addingChildren: true }, NOW)).toBeNull();
  });
});

describe('withdrawing and deciding', () => {
  it('withdraws only a waiting request (B5)', () => {
    expect(withdrawProblem({ hasPending: true, approvedAndOnTeam: false })).toBeNull();
    expect(withdrawProblem({ hasPending: false, approvedAndOnTeam: true })?.status).toBe(409);
    expect(withdrawProblem({ hasPending: false, approvedAndOnTeam: false })?.status).toBe(404);
  });

  it('decides once, by the team’s coaches', () => {
    expect(decisionProblem({ canManage: true, pending: true })).toBeNull();
    expect(decisionProblem({ canManage: false, pending: true })?.status).toBe(403);
    expect(decisionProblem({ canManage: true, pending: false })?.status).toBe(409);
  });

  it('a scan never lets a parent’s children in without the coach', () => {
    expect(scanAnswersRequest({ role: 'athlete', childCount: 0 })).toBe(true);
    expect(scanAnswersRequest({ role: 'parent', childCount: 0 })).toBe(true);
    expect(scanAnswersRequest({ role: 'parent', childCount: 1 })).toBe(false);
  });

  it('keeps first name, last initial and age of a child, never the birth date', () => {
    const kept = pendingChildren(
      [{ firstName: ' Lucia ', lastInitial: 'd', birthDate: '2018-01-01' }],
      NOW,
    );
    expect(kept).toEqual([{ firstName: 'Lucia', lastInitial: 'D', age: 8 }]);
  });
});

describe('coaches', () => {
  const facts = { teamLive: true, role: 'coach' as const, onTeam: true, activeCoachIds: ['a'] };
  it('a live team always keeps one coach who can act', () => {
    expect(isLastCoach('a', facts)).toBe(true);
    expect(isLastCoach('a', { ...facts, activeCoachIds: ['a', 'b'] })).toBe(false);
    // A suspended co-coach doesn't count, so isn't in `activeCoachIds`.
    expect(isLastCoach('a', { ...facts, activeCoachIds: [] })).toBe(true);
    expect(isLastCoach('a', { ...facts, teamLive: false })).toBe(false);
    expect(isLastCoach('a', { ...facts, role: 'athlete' })).toBe(false);
  });

  it('sends one invite per email to a team that isn’t archived', () => {
    const ok = { teamStatus: 'live' as const, alreadyCoach: false, pendingForEmail: false };
    expect(coachInviteProblem(ok)).toBeNull();
    expect(coachInviteProblem({ ...ok, teamStatus: undefined })?.status).toBe(404);
    expect(coachInviteProblem({ ...ok, teamStatus: 'archived' })?.status).toBe(400);
    expect(coachInviteProblem({ ...ok, alreadyCoach: true })?.status).toBe(409);
    expect(coachInviteProblem({ ...ok, pendingForEmail: true })?.status).toBe(409);
  });

  it('names only the fields an edit changes', () => {
    const t = {
      name: 'Soccer',
      color: '#1E3F7B',
      about: null,
      collegeId: 'c',
      sport: 'Soccer',
      gender: 'women',
      division: 'III',
    };
    expect(changedTeamFields(t, { name: 'Soccer', color: '#1e3f7b', about: 'x' })).toEqual([
      'about',
    ]);
  });
});

describe('codes and invites', () => {
  const code = { revokedAt: null, expiresAt: new Date(T + HOUR), teamStatus: 'live' as const };
  it('a code works until revoked, expired, or its team stops taking members', () => {
    expect(qrCodeProblem(code, T)).toBeNull();
    expect(qrCodeProblem(undefined, T)?.status).toBe(404);
    expect(qrCodeProblem({ ...code, revokedAt: NOW }, T)?.message).toMatch(/turned this code off/);
    expect(qrCodeProblem(code, T + 2 * HOUR)?.message).toMatch(/expired/);
    expect(qrCodeProblem({ ...code, teamStatus: 'archived' }, T)?.status).toBe(410);
    expect(scanRoleProblem('teen')).toBeNull();
    expect(scanRoleProblem('recruiter')?.status).toBe(403);
  });

  it('an invite opens once, before it expires', () => {
    const invite = { ...code, acceptedAt: null };
    expect(inviteProblem(invite, T)).toBeNull();
    expect(inviteProblem({ ...invite, acceptedAt: NOW }, T)?.status).toBe(410);
    expect(inviteProblem({ ...invite, teamStatus: 'archived' }, T)?.message).toMatch(/archived/);
  });

  it('is accepted by the coach it names, or with a new account for its email', () => {
    const base = {
      inviteEmail: 'pat@tufts.edu',
      signedIn: null,
      emailHasAccount: false,
      newAccount: true,
    };
    expect(inviteAcceptance(base)).toBe('new_account');
    expect(inviteAcceptance({ ...base, newAccount: false })).toMatchObject({ status: 400 });
    expect(inviteAcceptance({ ...base, emailHasAccount: true })).toMatchObject({ status: 409 });
    const coach = { email: 'pat@tufts.edu', role: 'coach' as const };
    expect(inviteAcceptance({ ...base, signedIn: coach })).toBe('signed_in');
    expect(
      inviteAcceptance({ ...base, signedIn: { ...coach, email: 'dana@tufts.edu' } }),
    ).toMatchObject({ status: 403 });
    expect(inviteAcceptance({ ...base, signedIn: { ...coach, role: 'parent' } })).toMatchObject({
      status: 409,
    });
  });
});

describe('terms and prefs', () => {
  it('a teen confirms a parent or guardian agreed, every time', () => {
    expect(termsAcceptProblem('teen', undefined)?.status).toBe(400);
    expect(termsAcceptProblem('teen', true)).toBeNull();
    expect(termsAcceptProblem('athlete', undefined)).toBeNull();
    expect(termsFlags('teen')).toEqual(['terms', 'parent_agreed']);
  });

  it('reads stored prefs over the defaults, ignoring anything else', () => {
    expect(prefsFrom({})).toEqual(DEFAULT_PREFS);
    expect(prefsFrom({ approvals: false, bogus: true, replies: 'no' })).toEqual({
      ...DEFAULT_PREFS,
      approvals: false,
    });
  });
});
