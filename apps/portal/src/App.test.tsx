import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardWithContact, Me, Role } from '@team-impact/contracts';
import { App } from './App';

const ID = '00000000-0000-4000-8000-000000000103';

const meFor = (role: Role): Me => ({
  id: ID,
  firstName: role === 'staff' ? 'Maya' : 'Elena',
  lastName: role === 'staff' ? 'Chen' : 'Ward',
  role,
  avatarUrl: null,
  email: 'x@example.org',
  teamIds: [],
  notificationPrefs: {
    approvals: true,
    replies: true,
    events: true,
    announcements: true,
    emailDigest: false,
  },
  createdAt: '2026-10-01T12:00:00.000Z',
  twoFactorEnabled: role === 'recruiter',
  twoFactorRequired: role === 'recruiter',
  openToMentoring: false,
  openToHiring: false,
  teamImpactAlum: false,
  authenticatorEnabled: false,
});

const card: CardWithContact = {
  id: ID,
  athleteId: ID,
  ownerRole: 'athlete',
  alumni: false,
  teamImpactAlum: false,
  company: null,
  season: 2026,
  team: null,
  photoUrl: null,
  firstName: 'Jordan',
  lastName: 'Lee',
  jerseyNumber: '07',
  position: 'Midfielder',
  classYear: 2027,
  major: 'Economics',
  hometown: null,
  city: 'Medford',
  region: 'northeast',
  experience: [{ role: 'Treasurer', organization: 'Investment Club', period: '2025 – Now' }],
  skills: [],
  lookingFor: null,
  story: null,
  offers: null,
  hiringFor: null,
  contact: { email: 'jordan.lee@tufts.edu' },
};

/** Every call the fake API saw, as `METHOD path` with its JSON body. */
let calls: { call: string; body: unknown }[] = [];

/**
 * A fake API: `signedInAs` decides what /me says, `termsChanged` whether /me/terms asks them to
 * accept again, `mock` whether it is the mock API (dev sign-in) or the real one (Better Auth,
 * where `password` signs in as `recruiter@northbeam.com`); everything else returns the fixtures
 * above.
 */
const fakeApi = (
  signedInAs: Role | null,
  { termsChanged = false, mock = true, signInRole = 'recruiter' as Role } = {},
) => {
  let me = signedInAs && meFor(signedInAs);
  let mustAccept = termsChanged;
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      // The API client sends `/api/...`; Better Auth's client a full URL, sometimes a Request.
      const request = input instanceof Request ? input : null;
      const url = (request ? request.url : String(input)).replace(window.location.origin, '');
      const path = url.replace(/^\/api/, '').split('?')[0] ?? '';
      const text = request ? await request.clone().text() : init?.body ? String(init.body) : '';
      const body: unknown = text ? JSON.parse(text) : undefined;
      const method = request ? request.method : (init?.method ?? 'GET');
      calls.push({ call: `${method} ${path}`, body });
      const json = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      if (path === '/me') {
        return me
          ? json(200, me)
          : json(401, { error: { code: 'unauthenticated', message: 'Sign in first' } });
      }
      if (path === '/me/terms') {
        if (init?.method === 'POST') mustAccept = false;
        return json(200, { current: 'now', accepted: mustAccept ? 'before' : 'now', mustAccept });
      }
      if (path === '/config/flags') return json(200, { identitySearch: true, devSignIn: mock });
      // The real API: Better Auth under /api/auth, with its own error shape.
      if (path.startsWith('/api/auth/')) {
        if (mock) return json(404, { error: { code: 'not_found', message: path } });
        const { email, password } = (body ?? {}) as { email?: string; password?: string };
        if (path === '/api/auth/sign-in/email') {
          if (email === 'recruiter@northbeam.com' && password === 'correct horse battery') {
            me = meFor(signInRole);
            return json(200, { redirect: false, user: { id: ID } });
          }
          return json(401, {
            code: 'INVALID_EMAIL_OR_PASSWORD',
            message: 'Invalid email or password',
          });
        }
        if (path === '/api/auth/sign-out') {
          me = null;
          return json(200, { success: true });
        }
        if (path === '/api/auth/sign-up/email') {
          if (email?.endsWith('@gmail.example'))
            return json(400, {
              code: 'SIGNUP_REFUSED',
              field: 'email',
              message: 'Your company isn’t a registered Team Impact partner yet.',
            });
          return json(200, { token: null, user: { id: ID } });
        }
        if (path === '/api/auth/request-password-reset') return json(200, { status: true });
        if (path === '/api/auth/reset-password') return json(200, { status: true });
      }
      if (path === '/auth/dev-sign-in') {
        if (!mock) return json(404, { error: { code: 'not_found', message: path } });
        me = meFor((body as { role: Role }).role);
        return json(200, me);
      }
      if (path === '/search/athletes') return json(200, { items: [card], nextCursor: null });
      if (path === '/communities') return json(200, []);
      if (path.startsWith('/cards/')) return json(200, card);
      if (path === '/staff/teams') return json(200, []);
      return json(404, { error: { code: 'not_found', message: path } });
    }),
  );
};

const at = (path: string) => window.history.pushState({}, '', path);

beforeEach(() => at('/'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('portal shell', () => {
  it('sends signed-out visitors to sign-in', async () => {
    fakeApi(null);
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Sign in as' })).toBeTruthy();
    expect(window.location.pathname).toBe('/sign-in');
  });

  it('signs a recruiter in to search, with recruiter navigation only', async () => {
    fakeApi(null);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Recruiter/ }));
    expect(await screen.findByRole('heading', { name: 'Search athletes' })).toBeTruthy();
    const nav = within(screen.getByRole('navigation', { name: 'Main' }));
    expect(nav.getByRole('link', { name: 'Lists' })).toBeTruthy();
    expect(nav.queryByRole('link', { name: 'Teams' })).toBeNull();
    expect(await screen.findByText('Jordan Lee')).toBeTruthy();
  });

  it('keeps staff out of recruiter pages', async () => {
    fakeApi('staff');
    at('/recruiter/search');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Teams' })).toBeTruthy();
    expect(window.location.pathname).toBe('/staff/teams');
    const nav = within(screen.getByRole('navigation', { name: 'Main' }));
    expect(nav.getByRole('link', { name: 'Moderation' })).toBeTruthy();
    expect(nav.queryByRole('link', { name: 'Search' })).toBeNull();
  });
});

describe('role sections (/recruiter, /staff)', () => {
  it('opens a recruiter on /recruiter/search from bare /recruiter', async () => {
    fakeApi('recruiter');
    at('/recruiter');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Search athletes' })).toBeTruthy();
    expect(window.location.pathname).toBe('/recruiter/search');
  });

  it('opens staff on /staff/teams from bare /staff', async () => {
    fakeApi('staff');
    at('/staff');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Teams' })).toBeTruthy();
    expect(window.location.pathname).toBe('/staff/teams');
  });

  it('sends a recruiter home from /staff', async () => {
    fakeApi('recruiter');
    at('/staff/moderation');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Search athletes' })).toBeTruthy();
    expect(window.location.pathname).toBe('/recruiter/search');
  });

  it('moves old recruiter links under /recruiter, filters included', async () => {
    fakeApi('recruiter');
    at('/search?major=Economics');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Search athletes' })).toBeTruthy();
    expect(window.location.pathname).toBe('/recruiter/search');
    expect(window.location.search).toBe('?major=Economics');
  });

  it('moves an old athlete link to /recruiter/athletes/:id', async () => {
    fakeApi('recruiter');
    at(`/athletes/${ID}`);
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Contact' })).toBeTruthy();
    expect(window.location.pathname).toBe(`/recruiter/athletes/${ID}`);
  });
});

describe('real sign-in (Better Auth)', () => {
  /**
   * Better Auth's client keeps the `fetch` it found when its module loaded, so each test loads the
   * app again after `fakeApi` has replaced `fetch`.
   */
  const freshApp = async () => {
    vi.resetModules();
    return (await import('./App')).App;
  };

  const fill = (label: RegExp | string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('shows email and password, never the dev role picker', async () => {
    fakeApi(null, { mock: false });
    render(createElement(await freshApp()));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Sign in as' })).toBeNull();
    expect(screen.queryByText(/Mock data/)).toBeNull();
  });

  it('signs in with email and password, loads /me, and signs out through Better Auth', async () => {
    fakeApi(null, { mock: false });
    render(createElement(await freshApp()));
    await screen.findByRole('heading', { name: 'Sign in' });
    fill('Work email', 'recruiter@northbeam.com');
    fill('Password', 'correct horse battery');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Search athletes' })).toBeTruthy();
    expect(calls.map((c) => c.call)).toContain('POST /api/auth/sign-in/email');

    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(calls.map((c) => c.call)).toContain('POST /api/auth/sign-out');
    expect(calls.map((c) => c.call)).not.toContain('POST /auth/sign-out');
  });

  it('shows one generic error for a wrong password', async () => {
    fakeApi(null, { mock: false });
    render(createElement(await freshApp()));
    await screen.findByRole('heading', { name: 'Sign in' });
    fill('Work email', 'recruiter@northbeam.com');
    fill('Password', 'not the password');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'That email and password don’t match an account.',
    );
  });

  it('signs out an account that is not for the portal', async () => {
    fakeApi(null, { mock: false, signInRole: 'athlete' });
    render(createElement(await freshApp()));
    await screen.findByRole('heading', { name: 'Sign in' });
    fill('Work email', 'recruiter@northbeam.com');
    fill('Password', 'correct horse battery');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Use the Team Impact app/);
    expect(calls.map((c) => c.call)).toContain('POST /api/auth/sign-out');
  });

  it('signs a recruiter up, with refusals next to the field, then asks them to verify', async () => {
    fakeApi(null, { mock: false });
    at('/sign-up');
    render(createElement(await freshApp()));
    await screen.findByRole('heading', { name: 'Create your account' });
    fill('First name', 'Elena');
    fill('Last name', 'Ward');
    fill('Work email', 'elena@gmail.example');
    fill(/^Password/, 'correct horse battery');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    const email = screen.getByLabelText('Work email');
    await waitFor(() => expect(email.getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByText(/registered Team Impact partner/)).toBeTruthy();

    fill('Work email', 'elena@northbeam.com');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('heading', { name: 'Verify your work email' })).toBeTruthy();
    expect(calls.at(-1)?.call).toBe('POST /api/auth/sign-up/email');
    expect(calls.at(-1)?.body).toMatchObject({
      email: 'elena@northbeam.com',
      name: 'Elena',
      lastName: 'Ward',
      accountType: 'recruiter',
      acceptTerms: true,
    });
    // Recruiters are adults by role: no birth date is asked or sent.
    expect(calls.at(-1)?.body).not.toHaveProperty('birthDate');
  });

  it('lands verified links and failed ones on /verified', async () => {
    fakeApi(null, { mock: false });
    at('/verified');
    render(createElement(await freshApp()));
    expect(await screen.findByRole('heading', { name: 'You can sign in now' })).toBeTruthy();
    cleanup();
    at('/verified?error=invalid_token');
    render(createElement(await freshApp()));
    expect(await screen.findByRole('heading', { name: 'Ask for a new link' })).toBeTruthy();
  });

  it('asks for a reset link without saying whether the address has an account', async () => {
    fakeApi(null, { mock: false });
    at('/forgot-password');
    render(createElement(await freshApp()));
    fill('Email', 'someone@northbeam.com');
    fireEvent.click(await screen.findByRole('button', { name: 'Email me a link' }));
    expect(
      await screen.findByText(/If someone@northbeam.com has a Team Impact account/),
    ).toBeTruthy();
    expect(calls.at(-1)?.body).toMatchObject({
      email: 'someone@northbeam.com',
      redirectTo: `${window.location.origin}/reset-password`,
    });
  });

  it('sets a new password from the emailed link', async () => {
    fakeApi(null, { mock: false });
    at('/reset-password?token=abc123');
    render(createElement(await freshApp()));
    fill(/^New password/, 'a brand new password');
    fill('Same password again', 'a brand new password');
    fireEvent.click(await screen.findByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('heading', { name: 'Password changed' })).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({ token: 'abc123', newPassword: 'a brand new password' });
  });
});

describe('terms changed since the account agreed (TI-107)', () => {
  it('shows only the new terms until they are accepted, then the page', async () => {
    fakeApi('recruiter', { termsChanged: true });
    at('/recruiter/search');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Our terms have changed' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Search athletes' })).toBeNull();
    const agree = screen.getByRole('button', { name: 'Agree and continue' }) as HTMLButtonElement;
    expect(agree.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(agree);
    expect(await screen.findByRole('heading', { name: 'Search athletes' })).toBeTruthy();
  });

  it('goes straight to the page when nothing changed', async () => {
    fakeApi('staff');
    at('/staff/teams');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Teams' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Our terms have changed' })).toBeNull();
  });
});

describe('athlete card view', () => {
  it('shows the recruiter contacts and flips between resume and personal info', async () => {
    fakeApi('recruiter');
    at(`/recruiter/athletes/${ID}`);
    render(<App />);
    const contact = (await screen.findByRole('heading', { name: 'Contact' })).parentElement!;
    expect(within(contact).getByText('jordan.lee@tufts.edu')).toBeTruthy();

    // Experience entries fill the card's rows; there's no full-text panel beside it.
    expect(screen.getByText('Treasurer')).toBeTruthy();
    expect(screen.getByText(/Investment Club/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Card' })).toBeNull();

    const athleteCard = screen.getByRole('button', { name: /athlete resume/ });
    expect(athleteCard.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(athleteCard);
    expect(athleteCard.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Show resume' }));
    expect(athleteCard.getAttribute('aria-pressed')).toBe('false');
  });
});
