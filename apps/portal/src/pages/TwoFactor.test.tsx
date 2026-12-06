import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '@team-impact/contracts';

const TOTP_URI =
  'otpauth://totp/Team%20Impact:elena%40northbeam.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Team%20Impact&digits=6&period=30';
const BACKUP = Array.from({ length: 10 }, (_, i) => `abcd${i}-efgh${i}`);
const GOOD_CODE = '123456';

const recruiter = (twoFactorEnabled: boolean): Me => ({
  id: '00000000-0000-4000-8000-000000000110',
  firstName: 'Elena',
  lastName: 'Ward',
  role: 'recruiter',
  avatarUrl: null,
  email: 'elena@northbeam.com',
  teamIds: [],
  notificationPrefs: {
    approvals: true,
    replies: true,
    events: true,
    announcements: true,
    emailDigest: false,
  },
  createdAt: '2026-10-01T12:00:00.000Z',
  twoFactorEnabled,
  twoFactorRequired: true,
  openToMentoring: false,
  openToHiring: false,
  teamImpactAlum: false,
});

/**
 * A fake API and Better Auth for the two-factor screens. `signedIn` is whether a session exists
 * at load; the recruiter starts with two-factor `enabled` or not. Records the auth calls made.
 */
const fakeApi = ({ signedIn, enabled }: { signedIn: boolean; enabled: boolean }) => {
  let session = signedIn;
  let me = recruiter(enabled);
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : null;
      const url = new URL(request ? request.url : String(input), window.location.origin);
      const path = url.pathname;
      const text = request ? await request.clone().text() : init?.body ? String(init.body) : '';
      const body = (text ? JSON.parse(text) : {}) as Record<string, unknown>;
      const json = (status: number, payload: unknown) =>
        new Response(JSON.stringify(payload), {
          status,
          headers: { 'content-type': 'application/json' },
        });

      if (path.startsWith('/api/api/auth/')) {
        const auth = path.replace('/api/api/auth', '');
        calls.push({ path: auth, body });
        if (auth === '/sign-in/email') {
          return me.twoFactorEnabled
            ? json(200, { twoFactorRedirect: true, twoFactorMethods: ['totp'] })
            : ((session = true), json(200, { user: me }));
        }
        if (auth === '/two-factor/enable') {
          return body.password === 'right password 1'
            ? json(200, { method: 'totp', totpURI: TOTP_URI, backupCodes: BACKUP })
            : json(400, { code: 'INVALID_PASSWORD', message: 'Invalid password' });
        }
        if (auth === '/two-factor/verify-totp') {
          if (body.code !== GOOD_CODE) return json(401, { code: 'INVALID_CODE', message: 'x' });
          me = recruiter(true);
          session = true;
          return json(200, { user: me });
        }
        if (auth === '/two-factor/verify-backup-code') {
          if (body.code !== BACKUP[0]) {
            return json(401, { code: 'INVALID_BACKUP_CODE', message: 'x' });
          }
          session = true;
          return json(200, { user: me });
        }
        if (auth === '/sign-out') return ((session = false), json(200, { success: true }));
        return json(404, { code: 'NOT_FOUND', message: auth });
      }

      const api = path.replace(/^\/api/, '');
      if (api === '/me') {
        return session
          ? json(200, me)
          : json(401, { error: { code: 'unauthenticated', message: 'Sign in first' } });
      }
      if (api === '/config/flags') {
        return json(200, { identitySearch: false });
      }
      // Like the API: nothing but /me until two-factor is on.
      if (!me.twoFactorEnabled) {
        return json(403, { error: { code: 'two_factor_required', message: 'Set it up' } });
      }
      if (api === '/me/terms') return json(200, { current: 'v', accepted: 'v', mustAccept: false });
      if (api === '/search/athletes') return json(200, { items: [], nextCursor: null });
      return json(404, { error: { code: 'not_found', message: api } });
    }),
  );
  return calls;
};

const load = async (path: string) => {
  vi.stubEnv('VITE_AUTH', 'real');
  vi.resetModules();
  const { App } = await import('../App');
  window.history.pushState({}, '', path);
  render(<App />);
};

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => window.history.pushState({}, '', '/'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('setting up two-factor sign-in', () => {
  it('holds a recruiter without it on the set-up, then QR, code and backup codes once', async () => {
    const calls = fakeApi({ signedIn: true, enabled: false });
    await load('/search');

    expect(await screen.findByRole('heading', { name: 'Set up two-factor sign-in' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Search athletes' })).toBeNull();

    type('Password', 'right password 1');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('heading', { name: 'Scan this code' })).toBeTruthy();
    expect(screen.getByRole('img', { name: /QR code for elena@northbeam.com/ })).toBeTruthy();
    // The key to type by hand, in groups of four.
    expect(screen.getByLabelText('Setup key').textContent).toBe(
      'GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ',
    );
    expect(calls.find((c) => c.path === '/two-factor/enable')?.body).toMatchObject({
      password: 'right password 1',
    });

    type('6-digit code', '000000');
    fireEvent.click(screen.getByRole('button', { name: 'Turn on two-factor sign-in' }));
    expect(await screen.findByText(/That code is not right/)).toBeTruthy();

    type('6-digit code', '123 456');
    fireEvent.click(screen.getByRole('button', { name: 'Turn on two-factor sign-in' }));
    expect(await screen.findByRole('heading', { name: 'Save your backup codes' })).toBeTruthy();
    const codes = within(screen.getByRole('list', { name: 'Backup codes' })).getAllByRole(
      'listitem',
    );
    expect(codes.map((c) => c.textContent)).toEqual(BACKUP);

    // The portal opens only once they say they saved them.
    const go = screen.getByRole('button', { name: 'Continue to the portal' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(go);
    expect(await screen.findByRole('heading', { name: 'Search athletes' })).toBeTruthy();
  });

  it('shows a wrong password and stays on the first step', async () => {
    fakeApi({ signedIn: true, enabled: false });
    await load('/search');
    await screen.findByLabelText('Password');
    type('Password', 'wrong password 1');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('That password is not right.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Scan this code' })).toBeNull();
  });
});

describe('signing in with two-factor on', () => {
  const signIn = async () => {
    await load('/sign-in');
    await screen.findByLabelText('Email');
    type('Email', 'elena@northbeam.com');
    type('Password', 'right password 1');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeTruthy();
  };

  it('asks for the authenticator code after the password, then opens the portal', async () => {
    const calls = fakeApi({ signedIn: false, enabled: true });
    await signIn();

    type('6-digit code', '999999');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/That code is not right/)).toBeTruthy();

    type('6-digit code', GOOD_CODE);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Search athletes' })).toBeTruthy();
    expect(calls.filter((c) => c.path === '/two-factor/verify-totp').map((c) => c.body)).toEqual([
      { code: '999999' },
      { code: GOOD_CODE },
    ]);
  });

  it('takes a backup code instead', async () => {
    const calls = fakeApi({ signedIn: false, enabled: true });
    await signIn();

    fireEvent.click(screen.getByRole('button', { name: 'Use a backup code instead' }));
    expect(screen.getByRole('heading', { name: 'Use a backup code' })).toBeTruthy();
    type('Backup code', 'nope-nope');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      await screen.findByText('That backup code is not right, or it was already used.'),
    ).toBeTruthy();

    type('Backup code', ` ${BACKUP[0]} `);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Search athletes' })).toBeTruthy();
    // Trimmed before it is sent.
    expect(
      calls.filter((c) => c.path === '/two-factor/verify-backup-code').map((c) => c.body),
    ).toEqual([{ code: 'nope-nope' }, { code: BACKUP[0] }]);
  });

  it('goes back to the password step on start over', async () => {
    fakeApi({ signedIn: false, enabled: true });
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
  });
});
