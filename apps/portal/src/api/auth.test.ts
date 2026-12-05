import { describe, expect, it } from 'vitest';
import { authErrorMessage, meFromAuthUser } from './auth';

describe('real auth helpers', () => {
  it('words each documented error code', () => {
    for (const code of [
      'EMAIL_NOT_VERIFIED',
      'ACCOUNT_SUSPENDED',
      'INVALID_EMAIL_OR_PASSWORD',
      'INVALID_TOKEN',
    ]) {
      expect(authErrorMessage({ code, message: 'raw' })).not.toBe('raw');
    }
    expect(authErrorMessage({ status: 429 })).toMatch(/Too many/);
    expect(authErrorMessage({ code: 'OTHER', message: 'raw' })).toBe('raw');
  });

  it('maps a Better Auth user to Me', () => {
    const me = meFromAuthUser({
      id: 'u1',
      name: 'Elena',
      lastName: 'Ward',
      email: 'e@x.org',
      userType: 'recruiter',
      createdAt: '2026-10-01T12:00:00.000Z',
    });
    expect(me).toMatchObject({ firstName: 'Elena', lastName: 'Ward', role: 'recruiter' });
  });
});
