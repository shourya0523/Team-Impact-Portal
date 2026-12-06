import { describe, expect, it } from 'vitest';
import { authErrorMessage } from './auth';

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
});
