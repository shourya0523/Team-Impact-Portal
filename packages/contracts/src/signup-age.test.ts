import { afterEach, describe, expect, it, vi } from 'vitest';
import { ageBand, signupAgeOn } from './index';

describe('signupAgeOn', () => {
  afterEach(() => vi.useRealTimers());

  it('counts the 13th birthday only once it has begun in every time zone', () => {
    expect(signupAgeOn('2013-06-15', new Date('2026-06-15T11:59:59Z'))).toBe(12);
    expect(signupAgeOn('2013-06-15', new Date('2026-06-15T12:00:00Z'))).toBe(13);
    expect(ageBand(signupAgeOn('2013-06-15', new Date('2026-06-15T11:59:59Z')))).toBe('child');
    expect(ageBand(signupAgeOn('2013-06-15', new Date('2026-06-15T12:00:00Z')))).toBe('teen');
  });

  it('counts the 18th birthday only once it has begun in every time zone', () => {
    expect(ageBand(signupAgeOn('2008-06-15', new Date('2026-06-15T11:59:59Z')))).toBe('teen');
    expect(ageBand(signupAgeOn('2008-06-15', new Date('2026-06-15T12:00:00Z')))).toBe('adult');
  });

  it('is the rule the client SignupRequest checks', async () => {
    const { SignupRequest, CURRENT_TERMS_VERSION } = await import('./index');
    const body = {
      email: 'a@example.org',
      password: 'a-long-enough-password',
      firstName: 'A',
      lastName: 'B',
      birthDate: '2013-06-15',
      role: 'teen',
      acceptTerms: true,
      termsVersion: CURRENT_TERMS_VERSION,
      parentAgreed: true,
    };
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-15T11:59:59Z'));
    expect(SignupRequest.safeParse(body).success).toBe(false);
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    expect(SignupRequest.safeParse(body).success).toBe(true);
  });
});
