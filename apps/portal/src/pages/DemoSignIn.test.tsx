import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoPersona, Me } from '@team-impact/contracts';

const elena: Me = {
  id: '00000000-0000-4000-8000-000000000110',
  firstName: 'Elena',
  lastName: 'Ward',
  role: 'recruiter',
  avatarUrl: null,
  email: 'elena.ward@demo.invalid',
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
  authenticatorEnabled: false,
};

const PERSONAS: DemoPersona[] = [
  {
    id: 'recruiter',
    role: 'recruiter',
    name: 'Elena Ward',
    who: 'Recruiter · Northbeam Capital',
    detail: 'Search athletes.',
    client: 'portal',
  },
  {
    id: 'athlete',
    role: 'athlete',
    name: 'Jordan Lee',
    who: 'Athlete',
    detail: 'Feed and communities.',
    client: 'app',
  },
];

/** A fake demo API: the demo login is `prospect@example.test` / `right`. */
const fakeDemoApi = () => {
  const state = { demoLogin: false, persona: null as string | null };
  const json = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const locked = () =>
    json(401, { error: { code: 'demo_login_required', message: 'Sign in first.' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith('/config/flags')) return json(200, { identitySearch: true, demo: true });
      if (url.endsWith('/demo/sign-in')) {
        const body = JSON.parse(String(init?.body)) as { password: string };
        if (body.password !== 'right') {
          return json(401, { error: { code: 'unauthenticated', message: 'Those don’t match.' } });
        }
        state.demoLogin = true;
        return json(204);
      }
      if (url.includes('/auth/sign-in/email')) {
        return json(401, {
          code: 'INVALID_EMAIL_OR_PASSWORD',
          message: 'Invalid email or password',
        });
      }
      if (!state.demoLogin) return locked();
      if (url.endsWith('/demo/personas')) {
        return json(200, { login: 'prospect@example.test', personas: PERSONAS });
      }
      const persona = /\/demo\/personas\/(\w+)$/.exec(url)?.[1];
      if (persona) {
        state.persona = persona;
        return json(200, { client: PERSONAS.find((p) => p.id === persona)!.client });
      }
      if (url.endsWith('/me')) {
        return state.persona === 'recruiter'
          ? json(200, elena)
          : json(401, { error: { code: 'unauthenticated', message: 'Sign in first.' } });
      }
      if (url.endsWith('/me/terms')) return json(200, { mustAccept: false });
      return json(404, { error: { code: 'not_found', message: url } });
    }),
  );
  return state;
};

const load = async (path = '/demo') => {
  vi.resetModules();
  const { App } = await import('../App');
  window.history.pushState({}, '', path);
  render(<App />);
};

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => window.history.pushState({}, '', '/'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.head.querySelector('meta[name="robots"]')?.remove();
});

describe('demo sign-in on staging (flags.demo)', () => {
  it('takes a demo login on the normal sign-in form and opens the picker', async () => {
    fakeDemoApi();
    await load('/sign-in');
    expect(await screen.findByText('Work email')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Have a demo login?' })).toBeNull();
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'noindex, nofollow',
    );

    // Not a demo login: it goes on to normal sign-in, which refuses it.
    type('Work email', 'prospect@example.test');
    type('Password', 'wrong');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Who do you want to be?')).toBeNull();

    type('Password', 'right');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Who do you want to be?')).toBeTruthy();
    expect(window.location.pathname).toBe('/demo');
    expect(screen.getByText('Elena Ward')).toBeTruthy();
    expect(screen.getByText('Jordan Lee')).toBeTruthy();
  });

  it('sends /demo without a demo login back to sign-in', async () => {
    fakeDemoApi();
    await load('/demo');
    expect(await screen.findByText('Work email')).toBeTruthy();
    expect(window.location.pathname).toBe('/sign-in');
  });

  it('opens the portal as a recruiter or staff persona, with the demo controls', async () => {
    const state = fakeDemoApi();
    state.demoLogin = true;
    await load();
    fireEvent.click(await screen.findByText('Elena Ward'));
    expect(await screen.findByText('Demo · sample data')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Switch persona/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reset demo' })).toBeNull();
    expect(state.persona).toBe('recruiter');
  });

  it('sends athlete-app personas to the app', async () => {
    const state = fakeDemoApi();
    state.demoLogin = true;
    await load();
    const { leaveFor } = await import('../session');
    const open = vi.spyOn(leaveFor, 'athleteApp').mockImplementation(() => {});
    fireEvent.click(await screen.findByText('Jordan Lee'));
    await vi.waitFor(() => expect(open).toHaveBeenCalled());
    expect(state.persona).toBe('athlete');
  });
});
