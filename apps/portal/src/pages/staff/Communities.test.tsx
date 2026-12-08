import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Community, StaffCommunity, UserSummary } from '@team-impact/contracts';
import { SessionProvider } from '../../session';
import { CommunitiesPage } from './Communities';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const jordan: UserSummary = {
  id: id(103),
  firstName: 'Jordan',
  lastName: 'Lee',
  role: 'athlete',
  avatarUrl: null,
};

const base = (n: number, name: string) => ({
  id: id(n),
  name,
  about: 'About it.',
  memberCount: 3,
  moderation: 'approved' as const,
  createdAt: '2026-10-01T12:00:00.000Z',
  myMembership: null,
});
const team: Community = { ...base(301, 'Tufts Women’s Soccer'), kind: 'team', teamId: id(201) };
const network: Community = { ...base(302, 'Team IMPACT'), kind: 'team_impact' };
const open: Community = {
  ...base(305, 'Athletes in Finance'),
  createdBy: jordan,
  kind: 'interest',
  category: 'general',
  official: false,
};
const care: Community = { ...open, ...base(303, 'Heart families'), category: 'care_resources' };
const held: Community = { ...open, ...base(308, 'Pre-med athletes'), moderation: 'in_review' };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/**
 * A fake staff API that records writes and applies the official and category switches. The
 * official switch waits for `hold` if given, and answers `refuse` as a 409 if given.
 */
const fakeApi = ({
  hold,
  refuse,
  holdReload,
}: {
  hold?: Promise<void>;
  refuse?: string;
  /** Holds the list's reload after a write, until it resolves. */
  holdReload?: Promise<void>;
} = {}) => {
  const all = [team, network, care, open, held];
  let rows: StaffCommunity[] = all.map((community) => ({
    community,
    recruiterSearchOptInCount: community.kind === 'interest' ? 0 : null,
  }));
  const writes: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace(/^\/api/, '');
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      if (path === '/config/flags') return json({ identitySearch: false });
      if (path === '/staff/communities') {
        if (writes.length) await holdReload;
        return json(rows);
      }
      const official = path.match(/^\/staff\/communities\/(.+)\/official$/);
      if (official && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { official: boolean };
        writes.push({ method: 'PUT', path, body });
        await hold;
        if (refuse) return json({ error: { code: 'conflict', message: refuse } }, 409);
        rows = rows.map((r) =>
          r.community.id === official[1] && r.community.kind === 'interest'
            ? { ...r, community: { ...r.community, official: body.official } }
            : r,
        );
        return json(rows.find((r) => r.community.id === official[1]));
      }
      const category = path.match(/^\/staff\/communities\/(.+)\/category$/);
      if (category && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { category: 'general' | 'care_resources' };
        writes.push({ method: 'PUT', path, body });
        rows = rows.map((r) =>
          r.community.id === category[1] && r.community.kind === 'interest'
            ? { ...r, community: { ...r.community, category: body.category } }
            : r,
        );
        return json(rows.find((r) => r.community.id === category[1]));
      }
      return json({ error: { code: 'not_found', message: path } }, 404);
    }),
  );
  return writes;
};

const row = async (name: string) => within((await screen.findByText(name)).closest('tr')!);

describe('staff communities page', () => {
  it('offers the official switch on approved interest communities of either category', async () => {
    fakeApi();
    render(
      <SessionProvider>
        <CommunitiesPage />
      </SessionProvider>,
    );

    expect((await row(open.name)).getByRole('button', { name: 'Mark official' })).toBeTruthy();
    expect((await row(care.name)).getByRole('button', { name: 'Mark official' })).toBeTruthy();
    expect((await row(held.name)).getByText('Approve it first')).toBeTruthy();
    for (const never of [team, network]) {
      expect((await row(never.name)).getByText('Can’t be official'), never.name).toBeTruthy();
    }
    expect(screen.getAllByRole('button', { name: 'Mark official' })).toHaveLength(2);
    expect(screen.queryByText(/private/i)).toBeNull();
    expect(screen.queryByText(/medical/i)).toBeNull();
  });

  it('shows each interest community’s category', async () => {
    fakeApi();
    render(
      <SessionProvider>
        <CommunitiesPage />
      </SessionProvider>,
    );

    expect((await row(care.name)).getByText('Care & resources')).toBeTruthy();
    expect((await row(open.name)).getByText('Interest')).toBeTruthy();
    expect((await row(team.name)).getByText('Team')).toBeTruthy();
  });

  it('moves a community to Care & resources and back from its row menu', async () => {
    const writes = fakeApi();
    render(
      <SessionProvider>
        <CommunitiesPage />
      </SessionProvider>,
    );
    const finance = await row(open.name);

    fireEvent.click(finance.getByRole('button', { name: `More actions for ${open.name}` }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to Care & resources' }));
    expect(await finance.findByText('Care & resources')).toBeTruthy();

    fireEvent.click(finance.getByRole('button', { name: `More actions for ${open.name}` }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to General' }));
    expect(await finance.findByText('Interest')).toBeTruthy();

    const path = `/staff/communities/${open.id}/category`;
    expect(writes).toEqual([
      { method: 'PUT', path, body: { category: 'care_resources' } },
      { method: 'PUT', path, body: { category: 'general' } },
    ]);
  });

  it('lets a Care & resources community be made official', async () => {
    const writes = fakeApi();
    render(
      <SessionProvider>
        <CommunitiesPage />
      </SessionProvider>,
    );
    const heart = await row(care.name);
    fireEvent.click(heart.getByRole('button', { name: 'Mark official' }));
    expect(await heart.findByRole('button', { name: 'Official' })).toBeTruthy();
    expect(writes).toEqual([
      { method: 'PUT', path: `/staff/communities/${care.id}/official`, body: { official: true } },
    ]);
  });

  it('turns the official switch off while it saves, so it can’t be sent twice', async () => {
    let release = () => {};
    const writes = fakeApi({ hold: new Promise<void>((r) => (release = r)) });
    render(
      <SessionProvider>
        <CommunitiesPage />
      </SessionProvider>,
    );
    const finance = await row(open.name);
    const mark = finance.getByRole('button', { name: 'Mark official' }) as HTMLButtonElement;
    fireEvent.click(mark);
    await waitFor(() => expect(mark.disabled).toBe(true));
    fireEvent.click(mark);
    release();
    expect(await finance.findByRole('button', { name: 'Official' })).toBeTruthy();
    expect(writes).toHaveLength(1);
  });

  it('keeps the official switch off until the list has reloaded', async () => {
    let release = () => {};
    const writes = fakeApi({ holdReload: new Promise<void>((r) => (release = r)) });
    render(
      <SessionProvider>
        <CommunitiesPage />
      </SessionProvider>,
    );
    const finance = await row(open.name);
    const mark = finance.getByRole('button', { name: 'Mark official' }) as HTMLButtonElement;
    fireEvent.click(mark);
    await waitFor(() => expect(writes).toHaveLength(1));
    // The write is saved, but the list still shows the old state: no second click gets through.
    await new Promise((r) => setTimeout(r, 0));
    expect(mark.disabled).toBe(true);
    fireEvent.click(mark);
    release();
    expect(await finance.findByRole('button', { name: 'Official' })).toBeTruthy();
    expect(writes).toHaveLength(1);
  });

  it('shows why the official switch was refused', async () => {
    fakeApi({ refuse: 'Only approved interest communities can be official.' });
    render(
      <SessionProvider>
        <CommunitiesPage />
      </SessionProvider>,
    );
    const finance = await row(open.name);
    fireEvent.click(finance.getByRole('button', { name: 'Mark official' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Only approved interest communities can be official.',
    );
    const again = finance.getByRole('button', { name: 'Mark official' }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
  });

  it('marks a community official, then takes it back', async () => {
    const writes = fakeApi();
    render(
      <SessionProvider>
        <CommunitiesPage />
      </SessionProvider>,
    );
    const finance = await row(open.name);

    fireEvent.click(finance.getByRole('button', { name: 'Mark official' }));
    const on = await finance.findByRole('button', { name: 'Official' });
    expect(on.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(on);
    const off = await finance.findByRole('button', { name: 'Mark official' });
    expect(off.getAttribute('aria-pressed')).toBe('false');

    const path = `/staff/communities/${open.id}/official`;
    expect(writes).toEqual([
      { method: 'PUT', path, body: { official: true } },
      { method: 'PUT', path, body: { official: false } },
    ]);
  });
});
