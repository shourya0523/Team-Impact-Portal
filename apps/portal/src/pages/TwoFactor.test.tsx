import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '@team-impact/contracts';

const fetchStub = vi.fn<typeof fetch>();
let App: typeof import('../App').App;

const TOTP_URI =
  'otpauth://totp/Team%20Impact:elena%40northbeam.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Team%20Impact&digits=6&period=30';
const BACKUP = Array.from({ length: 10 }, (_, i) => `abcd${i}-efgh${i}`);
const EMAIL_CODE = '482913';
const APP_CODE = '123456';
const PASSWORD = 'right password 1';

const recruiter = (authenticatorEnabled: boolean): Me => ({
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
  twoFactorEnabled: true,
  twoFactorRequired: true,
  openToMentoring: false,
  openToHiring: false,
  teamImpactAlum: false,
  authenticatorEnabled,
});

/**
 * A fake API and Better Auth for the two-factor screens. `signedIn` is whether a session exists at
 * load; `app` whether the recruiter has an authenticator app. `resendWait` is what the API answers
 * to a send-otp after the first (429 with that many seconds), or 0 to send again. Records the auth
 * calls made.
 */
const fakeApi = ({
  signedIn,
  app,
  resendWait = 0,
}: {
  signedIn: boolean;
  app: boolean;
  resendWait?: number;
}) => {
  let session = signedIn;
  let me = recruiter(app);
  let sends = 0;
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  fetchStub.mockImplementation(async (input, init) => {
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
      switch (auth) {
        case '/sign-in/email':
          return json(200, {
            twoFactorRedirect: true,
            twoFactorMethods: me.authenticatorEnabled ? ['totp', 'otp'] : ['otp'],
          });
        case '/two-factor/send-otp':
          sends += 1;
          return sends > 1 && resendWait
            ? json(429, {
                code: 'CODE_RESEND_TOO_SOON',
                message: 'Wait',
                retryAfterSeconds: resendWait,
              })
            : json(200, { status: true });
        case '/two-factor/verify-otp':
          if (body.code !== EMAIL_CODE) return json(401, { code: 'INVALID_CODE', message: 'x' });
          return ((session = true), json(200, { user: me }));
        case '/two-factor/verify-totp':
          if (body.code !== APP_CODE) return json(401, { code: 'INVALID_CODE', message: 'x' });
          // Signed in: confirms a set-up. Otherwise: finishes a sign-in.
          if (session) me = recruiter(true);
          return ((session = true), json(200, { user: me }));
        case '/two-factor/verify-backup-code':
          if (body.code !== BACKUP[0]) {
            return json(401, { code: 'INVALID_BACKUP_CODE', message: 'x' });
          }
          return ((session = true), json(200, { user: me }));
        case '/two-factor/enable':
          return body.password === PASSWORD
            ? json(200, { totpURI: TOTP_URI, backupCodes: BACKUP })
            : json(400, { code: 'INVALID_PASSWORD', message: 'Invalid password' });
        case '/two-factor/disable':
          if (body.password !== PASSWORD) {
            return json(400, { code: 'INVALID_PASSWORD', message: 'Invalid password' });
          }
          return ((me = recruiter(false)), json(200, { status: true }));
        case '/sign-out':
          return ((session = false), json(200, { success: true }));
        default:
          return json(404, { code: 'NOT_FOUND', message: auth });
      }
    }

    const api = path.replace(/^\/api/, '');
    if (api === '/me') {
      return session
        ? json(200, me)
        : json(401, { error: { code: 'unauthenticated', message: 'Sign in first' } });
    }
    if (api === '/config/flags') {
      return json(200, { identitySearch: false, devSignIn: false });
    }
    if (api === '/me/terms') return json(200, { current: 'v', accepted: 'v', mustAccept: false });
    if (api === '/search/athletes') return json(200, { items: [], nextCursor: null });
    if (api === '/lists') return json(200, []);
    return json(404, { error: { code: 'not_found', message: api } });
  });
  return { calls: (p: string) => calls.filter((c) => c.path === p).map((c) => c.body) };
};

const load = (path: string) => {
  window.history.pushState({}, '', path);
  render(<App />);
};

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const fillSignIn = async () => {
  load('/sign-in');
  await screen.findByLabelText('Work email');
  type('Work email', 'elena@northbeam.com');
  type('Password', PASSWORD);
};

const signIn = async () => {
  await fillSignIn();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
};

beforeEach(async () => {
  window.history.pushState({}, '', '/');
  // Better Auth captures fetch on import. Give each test a fresh client and keep the cold
  // module load in setup so it doesn't use the sign-in test's interaction time budget.
  vi.stubGlobal('fetch', fetchStub);
  vi.resetModules();
  ({ App } = await import('../App'));
}, 30_000); // a cold import of the whole app; slow CI runners need the headroom
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  fetchStub.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the sign-in code step', () => {
  it('emails a code at once, says where to, and signs in with it', async () => {
    const api = fakeApi({ signedIn: false, app: false });
    await signIn();

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeTruthy();
    expect(await screen.findByText(/We emailed a code to e•••@northbeam\.com/)).toBeTruthy();
    expect(api.calls('/two-factor/send-otp')).toHaveLength(1);
    // No authenticator app set up: nothing offers one.
    expect(screen.queryByRole('button', { name: 'Use your authenticator app instead' })).toBeNull();

    type('6-digit code', '000000');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('That code is not right. Check it and try again.')).toBeTruthy();

    type('6-digit code', '482 913');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Search athletes' })).toBeTruthy();
    expect(api.calls('/two-factor/verify-otp')).toEqual([{ code: '000000' }, { code: EMAIL_CODE }]);
  });

  it('waits before Resend, and keeps to the wait the API asks for', async () => {
    const api = fakeApi({ signedIn: false, app: false, resendWait: 12 });
    await fillSignIn();
    // Freeze time before submitting, so the countdown's first timeout is fake too.
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText(/We emailed a code/)).toBeTruthy();

    const resend = () => screen.getByRole('button', { name: /^Resend code/ }) as HTMLButtonElement;
    expect(resend().textContent).toBe('Resend code in 30s');
    expect(resend().disabled).toBe(true);

    // Each render schedules the next second, so flush React after every tick.
    const tick = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    for (let i = 0; i < 29; i++) await tick();
    expect(resend().textContent).toBe('Resend code in 1s');
    expect(resend().disabled).toBe(true);
    await tick();
    expect(resend().textContent).toBe('Resend code');
    expect(resend().disabled).toBe(false);
    await act(async () => {
      fireEvent.click(resend());
      await vi.advanceTimersByTimeAsync(0);
    });
    // The API says not yet: the button counts down from its answer.
    expect(screen.getByRole('button', { name: 'Resend code in 12s' })).toBeTruthy();
    expect(api.calls('/two-factor/send-otp')).toHaveLength(2);
  });

  it('offers the authenticator app, and its backup codes, only to those who set one up', async () => {
    const api = fakeApi({ signedIn: false, app: true });
    await signIn();
    await screen.findByText(/We emailed a code/);

    fireEvent.click(screen.getByRole('button', { name: 'Use your authenticator app instead' }));
    expect(screen.getByRole('heading', { name: 'Enter your app’s code' })).toBeTruthy();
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
    expect(api.calls('/two-factor/verify-backup-code')).toEqual([
      { code: 'nope-nope' },
      { code: BACKUP[0] },
    ]);
  });

  it('takes the app’s code, and can go back to email or start over', async () => {
    const api = fakeApi({ signedIn: false, app: true });
    await signIn();
    await screen.findByText(/We emailed a code/);
    fireEvent.click(screen.getByRole('button', { name: 'Use your authenticator app instead' }));
    fireEvent.click(screen.getByRole('button', { name: 'Email me a code instead' }));
    expect(screen.getByRole('heading', { name: 'Check your email' })).toBeTruthy();
    // Back on email: the code already sent still stands; no second email.
    expect(api.calls('/two-factor/send-otp')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Use your authenticator app instead' }));
    type('6-digit code', APP_CODE);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Search athletes' })).toBeTruthy();
    expect(api.calls('/two-factor/verify-totp')).toEqual([{ code: APP_CODE }]);
  });

  it('goes back to the password step on start over', async () => {
    fakeApi({ signedIn: false, app: false });
    await signIn();
    await screen.findByText(/We emailed a code/);
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
  });
});

describe('the authenticator app in account settings', () => {
  it('shows the emailed code as always on, and sets up an app: QR, code, backup codes once', async () => {
    const api = fakeApi({ signedIn: true, app: false });
    load('/account');

    const emailed = await screen.findByRole('region', { name: 'Emailed code' });
    expect(within(emailed).getByText('Always on')).toBeTruthy();
    expect(within(emailed).getByText(/elena@northbeam\.com/)).toBeTruthy();
    const section = screen.getByRole('region', { name: 'Authenticator app' });
    expect(within(section).getByText('Optional')).toBeTruthy();

    fireEvent.click(within(section).getByRole('button', { name: 'Set up authenticator app' }));
    type('Password', 'wrong password 1');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('That password is not right.')).toBeTruthy();
    type('Password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('heading', { name: 'Scan this code' })).toBeTruthy();
    expect(screen.getByRole('img', { name: /QR code for elena@northbeam.com/ })).toBeTruthy();
    // The key to type by hand, in groups of four.
    expect(screen.getByLabelText('Setup key').textContent).toBe(
      'GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ',
    );
    expect(api.calls('/two-factor/enable')).toEqual([
      { password: 'wrong password 1' },
      { password: PASSWORD },
    ]);

    type('6-digit code', '000000');
    fireEvent.click(screen.getByRole('button', { name: 'Turn on authenticator app' }));
    expect(await screen.findByText(/That code is not right/)).toBeTruthy();
    type('6-digit code', '123 456');
    fireEvent.click(screen.getByRole('button', { name: 'Turn on authenticator app' }));

    expect(await screen.findByRole('heading', { name: 'Save your backup codes' })).toBeTruthy();
    const codes = within(screen.getByRole('list', { name: 'Backup codes' })).getAllByRole(
      'listitem',
    );
    expect(codes.map((c) => c.textContent)).toEqual(BACKUP);
    const done = screen.getByRole('button', { name: 'Done' }) as HTMLButtonElement;
    expect(done.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(done);

    // Gone for good, and the app shows as on.
    expect(await screen.findByRole('button', { name: 'Remove authenticator app' })).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Backup codes' })).toBeNull();
    expect(
      within(screen.getByRole('region', { name: 'Authenticator app' })).getByText('On'),
    ).toBeTruthy();
  });

  it('removes the app in the Confirm panel with the password, falling back to email', async () => {
    const api = fakeApi({ signedIn: true, app: true });
    load('/account');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove authenticator app' }));

    const panel = screen.getByRole('dialog', { name: 'Remove your authenticator app?' });
    expect(
      within(panel).getByText(/still asks for a code, emailed to e•••@northbeam\.com/),
    ).toBeTruthy();
    const confirm = within(panel).getByRole('button', { name: 'Remove app' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(panel).getByLabelText('Password'), { target: { value: PASSWORD } });
    fireEvent.click(confirm);

    expect(await screen.findByRole('button', { name: 'Set up authenticator app' })).toBeTruthy();
    expect(api.calls('/two-factor/disable')).toEqual([{ password: PASSWORD }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
