import { describe, expect, it } from 'vitest';
import {
  inviteResendRefusal,
  inviteSendRefusal,
  inviteUsableRefusal,
  isPendingInvite,
  resendCooldownRefusal,
} from './index';

const NOW = Date.parse('2026-06-01T12:00:00Z');
const day = (n: number) => new Date(NOW + n * 86_400_000).toISOString();
const live = { acceptedAt: null, revokedAt: null, expiresAt: day(3) };

describe('invite dates', () => {
  it('is pending until it is used, withdrawn or past its expiry', () => {
    expect(isPendingInvite(live, NOW)).toBe(true);
    expect(isPendingInvite({ ...live, acceptedAt: day(-1) }, NOW)).toBe(false);
    expect(isPendingInvite({ ...live, revokedAt: day(-1) }, NOW)).toBe(false);
    expect(isPendingInvite({ ...live, expiresAt: day(-1) }, NOW)).toBe(false);
    expect(isPendingInvite({ ...live, expiresAt: new Date(NOW).toISOString() }, NOW)).toBe(false);
  });

  it('explains why a link can’t be used, and lets a pending one through', () => {
    expect(inviteUsableRefusal(live, false, NOW)).toBeNull();
    expect(inviteUsableRefusal({ ...live, revokedAt: day(-1) }, false, NOW)?.status).toBe(410);
    expect(inviteUsableRefusal({ ...live, acceptedAt: day(-1) }, false, NOW)?.message).toMatch(
      /already been used/,
    );
    expect(inviteUsableRefusal({ ...live, expiresAt: day(-1) }, false, NOW)?.message).toMatch(
      /expired/,
    );
    expect(inviteUsableRefusal(live, true, NOW)?.message).toMatch(/archived/);
  });
});

describe('inviteSendRefusal', () => {
  const ok = { teamStatus: 'live', alreadyCoach: false, pendingToSameEmail: false } as const;
  it('refuses an archived team, a current coach and a repeat, in that order', () => {
    expect(inviteSendRefusal(ok)).toBeNull();
    expect(inviteSendRefusal({ ...ok, teamStatus: 'invited' })).toBeNull();
    expect(inviteSendRefusal({ ...ok, teamStatus: 'archived', alreadyCoach: true })).toEqual({
      status: 400,
      message: 'Restore the team first',
    });
    expect(
      inviteSendRefusal({ ...ok, alreadyCoach: true, pendingToSameEmail: true })?.message,
    ).toBe('Already a coach on this team');
    expect(inviteSendRefusal({ ...ok, pendingToSameEmail: true })?.status).toBe(409);
  });
});

describe('inviteResendRefusal', () => {
  const ok = { acceptedAt: null, revokedAt: null, newerToSameEmail: false };
  it('resends a pending or expired invite, but not a used, withdrawn or replaced one', () => {
    expect(inviteResendRefusal(ok)).toBeNull();
    expect(inviteResendRefusal({ ...ok, acceptedAt: day(-1) })?.status).toBe(400);
    expect(inviteResendRefusal({ ...ok, revokedAt: day(-1) })?.status).toBe(409);
    expect(inviteResendRefusal({ ...ok, newerToSameEmail: true })?.message).toBe(
      'A newer invite already went to this email',
    );
  });

  it('makes staff wait a minute between sends', () => {
    expect(resendCooldownRefusal(new Date(NOW - 10_000).toISOString(), NOW)?.status).toBe(429);
    expect(resendCooldownRefusal(new Date(NOW - 61_000).toISOString(), NOW)).toBeNull();
  });
});
