import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { status: number; body: unknown };

/**
 * Fake API for the real-auth calls: `signUp` decides what sign-up answers; no one is signed in.
 * `mode` is what `/config/flags` reports: `dev` is the mock API (`devSignIn`).
 */
const fakeApi = (signUp: Answer, mode: 'real' | 'dev' = 'real') => {
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : null;
      const url = request ? request.url : String(input);
      const json = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      if (url.includes('/sign-up/email')) {
        const text = request ? await request.clone().text() : String(init?.body);
        bodies.push(JSON.parse(text) as Record<string, unknown>);
        return json(signUp.status, signUp.body);
      }
      if (url.includes('/get-session')) return json(200, null);
      if (url.includes('/config/flags'))
        return json(200, {
          identitySearch: false,
          medicalCommunities: false,
          devSignIn: mode === 'dev',
        });
      return json(404, { error: { code: 'not_found', message: url } });
    }),
  );
  return bodies;
};

const load = async () => {
  vi.resetModules();
  const { App } = await import('../App');
  window.history.pushState({}, '', '/sign-up');
  render(<App />);
};

const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const fillForm = () => {
  type('First name', 'Elena');
  type('Last name', 'Ward');
  type('Work email', 'elena@northbeam.com');
  type(/^Password/, 'a long enough password');
  fireEvent.click(screen.getByRole('checkbox'));
};

beforeEach(() => window.history.pushState({}, '', '/'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('portal sign-up with real auth', () => {
  it('sends the recruiter sign-up and then asks them to check their email', async () => {
    const bodies = fakeApi({ status: 200, body: { user: { id: 'u1' } } });
    await load();
    await screen.findByLabelText('First name');
    fillForm();
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('heading', { name: 'Verify your work email' })).toBeTruthy();
    expect(bodies[0]).toMatchObject({
      accountType: 'recruiter',
      email: 'elena@northbeam.com',
      name: 'Elena',
      lastName: 'Ward',
      acceptTerms: true,
    });
    // Recruiters are adults by role: the form asks no birth date and sends none.
    expect(bodies[0]).not.toHaveProperty('birthDate');
    expect(screen.queryByLabelText(/^Birth date/)).toBeNull();
  });

  it('shows a refused email, with the server message, next to the email field', async () => {
    fakeApi({
      status: 400,
      body: {
        code: 'SIGNUP_REFUSED',
        field: 'email',
        message: 'Your company is not a Team Impact partner yet.',
      },
    });
    await load();
    await screen.findByLabelText('First name');
    fillForm();
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }));
    const message = await screen.findByText('Your company is not a Team Impact partner yet.');
    expect(message.closest('.ti-field')?.querySelector('input')?.getAttribute('type')).toBe(
      'email',
    );
  });
});

describe('portal sign-up in dev mode', () => {
  it('keeps the mock recruiter form, with no birth date', async () => {
    fakeApi({ status: 500, body: {} }, 'dev');
    await load();
    expect(await screen.findByRole('button', { name: 'Request access' })).toBeTruthy();
    expect(screen.queryByLabelText(/^Birth date/)).toBeNull();
  });
});
