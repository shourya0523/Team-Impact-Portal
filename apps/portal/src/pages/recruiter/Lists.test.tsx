import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecruiterList, UserSummary } from '@team-impact/contracts';
import { SessionProvider } from '../../session';
import { ListsPage } from './Lists';
import { LIST_COLORS } from './listColors';

const ELENA: UserSummary = {
  id: '00000000-0000-4000-8000-000000000110',
  firstName: 'Elena',
  lastName: 'Ward',
  role: 'recruiter',
  avatarUrl: null,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Signs in as Elena with no lists yet, and records each list created. */
const fakeApi = (identitySearch = false) => {
  const created: unknown[] = [];
  const lists: RecruiterList[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace(/^\/api/, '');
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
      if (path === '/me') return json(ELENA);
      if (path === '/config/flags') return json({ identitySearch });
      if (path === '/communities') return json([]);
      if (path === '/lists' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Pick<
          RecruiterList,
          'name' | 'color' | 'filters'
        >;
        created.push(body);
        const list: RecruiterList = {
          id: '00000000-0000-4000-8000-000000000901',
          companyId: '00000000-0000-4000-8000-000000000801',
          note: null,
          owner: ELENA,
          athleteCount: 0,
          createdAt: '2026-12-05T12:00:00.000Z',
          updatedAt: '2026-12-05T12:00:00.000Z',
          ...body,
        };
        lists.push(list);
        return json(list);
      }
      if (path === '/lists') return json(lists);
      return new Response('{}', { status: 404 });
    }),
  );
  return created;
};

const renderPage = () =>
  render(
    <SessionProvider>
      <MemoryRouter>
        <ListsPage />
      </MemoryRouter>
    </SessionProvider>,
  );

describe('lists page', () => {
  it('creates a list with a name, colour, note and the filters it screens for', async () => {
    const created = fakeApi();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'New list' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'New list' }));

    fireEvent.change(drawer.getByLabelText(/^Name/), { target: { value: 'Fall interns' } });
    fireEvent.change(drawer.getByLabelText('What it’s for (optional)'), {
      target: { value: 'Finance internships' },
    });
    fireEvent.change(drawer.getByLabelText('Colour'), {
      target: { value: LIST_COLORS[1]!.value },
    });
    fireEvent.change(drawer.getByLabelText('Sport'), { target: { value: 'Soccer' } });
    fireEvent.change(drawer.getByLabelText('Grad year'), { target: { value: '2027' } });
    fireEvent.change(drawer.getByLabelText('Division'), { target: { value: 'III' } });
    // Identity search is off, so there's no community filter to set.
    expect(drawer.queryByLabelText('Official community')).toBeNull();
    fireEvent.click(drawer.getByRole('button', { name: 'Create list' }));

    await waitFor(() =>
      expect(created).toEqual([
        {
          name: 'Fall interns',
          color: LIST_COLORS[1]!.value,
          note: 'Finance internships',
          filters: { sport: 'Soccer', classYear: 2027, division: 'III' },
        },
      ]),
    );
    await screen.findByRole('link', { name: 'Fall interns' });
  });

  it('creates a list with no filters as an empty set', async () => {
    const created = fakeApi();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'New list' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'New list' }));
    fireEvent.change(drawer.getByLabelText(/^Name/), { target: { value: 'Anyone' } });
    fireEvent.click(drawer.getByRole('button', { name: 'Create list' }));
    await waitFor(() =>
      expect(created).toEqual([{ name: 'Anyone', color: LIST_COLORS[0]!.value, filters: {} }]),
    );
  });

  it('offers the official-community filter only while identity search is on', async () => {
    fakeApi(true);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'New list' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'New list' }));
    await drawer.findByLabelText('Official community');
  });

  it('fetches the communities once, however often the create drawer opens', async () => {
    fakeApi(true);
    renderPage();
    for (let i = 0; i < 3; i++) {
      fireEvent.click(await screen.findByRole('button', { name: 'New list' }));
      const drawer = within(await screen.findByRole('dialog', { name: 'New list' }));
      await drawer.findByLabelText('Official community');
      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/communities')).toHaveLength(
      1,
    );
  });
});
