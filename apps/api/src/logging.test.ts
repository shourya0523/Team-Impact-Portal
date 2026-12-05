import { describe, expect, it } from 'vitest';
import { redactUrl } from './logging';

describe('redactUrl', () => {
  it('hides the token in a reset link’s path, keeping the rest', () => {
    expect(redactUrl('/api/auth/reset-password/abc123XYZ?callbackURL=http://app.test/r')).toBe(
      '/api/auth/reset-password/[redacted]?callbackURL=[redacted]',
    );
  });

  it('hides a coach invite’s token, wherever the link is opened', () => {
    expect(redactUrl('/invites/Zk3x9Qm1TnV2bP7sLw8aYc4d')).toBe('/invites/[redacted]');
    expect(redactUrl('/invites/Zk3x9Qm1TnV2bP7sLw8aYc4d/accept')).toBe(
      '/invites/[redacted]/accept',
    );
    expect(redactUrl('/invite/Zk3x9Qm1TnV2bP7sLw8aYc4d?ref=email')).toBe(
      '/invite/[redacted]?ref=email',
    );
    // Invite ids are not secrets.
    expect(redactUrl('/staff/coach-invites/0b1c/resend')).toBe('/staff/coach-invites/0b1c/resend');
    expect(redactUrl('/coach-invites/0b1c/revoke')).toBe('/coach-invites/0b1c/revoke');
  });

  it('hides every query value under /api/auth', () => {
    expect(redactUrl('/api/auth/verify-email?token=eyJhbGci.x.y&callbackURL=%2Fok')).toBe(
      '/api/auth/verify-email?token=[redacted]&callbackURL=[redacted]',
    );
  });

  it('hides secret-looking parameters on other routes, and keeps the rest readable', () => {
    expect(redactUrl('/teams/join?code=TIGERS-42&ref=qr&Token=t1&token=t2')).toBe(
      '/teams/join?code=[redacted]&ref=qr&Token=[redacted]&token=[redacted]',
    );
  });

  it('leaves URLs without secrets alone', () => {
    expect(redactUrl('/health')).toBe('/health');
    expect(redactUrl('/feed?cursor=abc&limit=20')).toBe('/feed?cursor=abc&limit=20');
    expect(redactUrl('/api/auth/get-session')).toBe('/api/auth/get-session');
  });
});
