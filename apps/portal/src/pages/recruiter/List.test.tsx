import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  CardWithContact,
  Community,
  RecruiterListDetail,
  UserSummary,
} from '@team-impact/contracts';
import { colors } from '@team-impact/ui-tokens';
import { SessionProvider } from '../../session';
import { ListPage } from './List';

const LIST = '00000000-0000-4000-8000-000000000901';
const JORDAN_ENTRY = '00000000-0000-4000-8000-000000000951';
const GONE_ENTRY = '00000000-0000-4000-8000-000000000952';

const person = (n: number, firstName: string): UserSummary => ({
  id: `00000000-0000-4000-8000-00000000011${n}`,
  firstName,
  lastName: 'Ward',
  role: 'recruiter',
  avatarUrl: null,
});
const ELENA = person(0, 'Elena');
const TOM = person(1, 'Tom');

const card: CardWithContact = {
  id: '00000000-0000-4000-8000-000000000601',
  athleteId: '00000000-0000-4000-8000-000000000103',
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
  position: null,
  classYear: 2027,
  major: 'Economics',
  hometown: null,
  city: null,
  region: null,
  experience: [],
  skills: [],
  lookingFor: null,
  story: null,
  offers: null,
  hiringFor: null,
  contact: {},
};

const list: RecruiterListDetail = {
  id: LIST,
  companyId: '00000000-0000-4000-8000-000000000801',
  name: 'Fall interns',
  color: colors.brand,
  note: null,
  filters: { sport: 'Soccer', classYear: 2027 },
  owner: ELENA,
  athleteCount: 1,
  createdAt: '2026-10-01T12:00:00.000Z',
  updatedAt: '2026-10-01T12:00:00.000Z',
  entries: [
    {
      id: JORDAN_ENTRY,
      available: true,
      card,
      addedBy: ELENA,
      addedAt: '2026-10-02T12:00:00.000Z',
      latestNote: null,
    },
    {
      id: '00000000-0000-4000-8000-000000000953',
      available: true,
      card: {
        ...card,
        id: '00000000-0000-4000-8000-000000000602',
        athleteId: '00000000-0000-4000-8000-000000000104',
        firstName: 'Sam',
        classYear: 2025,
        alumni: true,
      },
      addedBy: ELENA,
      addedAt: '2026-10-02T12:00:00.000Z',
      latestNote: null,
    },
    { id: GONE_ENTRY, available: false, addedBy: TOM, addedAt: '2026-10-03T12:00:00.000Z' },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FINANCE: Community = {
  id: '00000000-0000-4000-8000-000000000305',
  name: 'Athletes in Finance',
  about: 'About it.',
  memberCount: 3,
  moderation: 'approved',
  createdAt: '2026-10-01T12:00:00.000Z',
  kind: 'interest',
  category: 'general',
  createdBy: TOM,
  official: true,
  myMembership: null,
};

/** Signs in as `me`, serves the list, records every DELETE and PATCH, and applies the PATCH. */
const fakeApi = (me: UserSummary) => {
  const deleted: string[] = [];
  const patched: unknown[] = [];
  let current = list;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace(/^\/api/, '');
      if (init?.method === 'DELETE') deleted.push(path);
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as Partial<RecruiterListDetail>;
        patched.push(body);
        current = { ...current, ...body };
      }
      const body =
        path === '/me'
          ? me
          : path === '/config/flags'
            ? { identitySearch: true }
            : path === '/communities'
              ? [FINANCE]
              : current;
      return new Response(JSON.stringify(body), {
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  return { deleted, patched };
};

const renderPage = () =>
  render(
    <SessionProvider>
      <MemoryRouter initialEntries={[`/recruiter/lists/${LIST}`]}>
        <Routes>
          <Route path="/recruiter/lists/:id" element={<ListPage />} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );

const rowOf = async (text: string) => (await screen.findByText(text)).closest('tr')!;

describe('list page', () => {
  it('shows an athlete who left the portal as no longer available, and lets it be cleared', async () => {
    const { deleted } = fakeApi(ELENA);
    renderPage();
    const gone = within(await rowOf('No longer available'));
    expect(gone.queryByRole('button', { name: 'Note' })).toBeNull();
    gone.getByText(/Tom Ward/);
    fireEvent.click(gone.getByRole('button', { name: 'Remove…' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Remove from Fall interns?' }));
    expect(deleted).toEqual([]);
    fireEvent.click(sheet.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(deleted).toEqual([`/lists/${LIST}/entries/${GONE_ENTRY}`]));
    within(await rowOf('Jordan Lee')).getByRole('button', { name: 'Note' });
  });

  it('asks before removing an athlete from the shared list, and sends nothing on cancel', async () => {
    const { deleted } = fakeApi(TOM);
    renderPage();
    fireEvent.click(within(await rowOf('Jordan Lee')).getByRole('button', { name: 'Remove…' }));
    const sheet = within(
      await screen.findByRole('dialog', { name: 'Remove Jordan Lee from Fall interns?' }),
    );
    sheet.getByText(/everyone at your company/);
    fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(deleted).toEqual([]);

    fireEvent.click(within(await rowOf('Jordan Lee')).getByRole('button', { name: 'Remove…' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }),
    );
    await waitFor(() => expect(deleted).toEqual([`/lists/${LIST}/entries/${JORDAN_ENTRY}`]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('is shared with the company: no share button, and only the owner renames or deletes', async () => {
    fakeApi(TOM);
    renderPage();
    await screen.findByText(/Everyone at your company sees this list/);
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rename' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete list' })).toBeNull();
    // Colleagues still work on its athletes.
    within(await rowOf('Jordan Lee')).getByRole('button', { name: 'Remove…' });
  });

  it('marks alumni athletes with an Alum pill', async () => {
    fakeApi(ELENA);
    renderPage();
    within(await rowOf('Sam Lee')).getByText('Alum');
    expect(within(await rowOf('Jordan Lee')).queryByText('Alum')).toBeNull();
  });

  it('shows the list’s filters', async () => {
    fakeApi(TOM);
    renderPage();
    const filters = within(await screen.findByRole('region', { name: 'List filters' }));
    filters.getByText('Sport: Soccer');
    filters.getByText('Grad year: 2027');
    // Only the owner refilters.
    expect(screen.queryByRole('button', { name: 'Edit filters' })).toBeNull();
  });

  it('lets the owner edit the filters, replacing them whole', async () => {
    const { patched } = fakeApi(ELENA);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit filters' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Edit filters' }));
    expect((drawer.getByLabelText('Sport') as HTMLInputElement).value).toBe('Soccer');

    fireEvent.change(drawer.getByLabelText('Sport'), { target: { value: '' } });
    fireEvent.change(drawer.getByLabelText('Major'), { target: { value: 'Finance' } });
    fireEvent.change(drawer.getByLabelText('Region'), { target: { value: 'west' } });
    fireEvent.change(await drawer.findByLabelText('Official community'), {
      target: { value: FINANCE.id },
    });
    fireEvent.click(drawer.getByRole('button', { name: 'Save filters' }));

    await waitFor(() =>
      expect(patched).toEqual([
        {
          filters: { region: 'west', major: 'Finance', classYear: 2027, communityId: FINANCE.id },
        },
      ]),
    );
    const filters = within(await screen.findByRole('region', { name: 'List filters' }));
    await filters.findByText('Major: Finance');
    filters.getByText('Region: West');
    filters.getByText('Official community: Athletes in Finance');
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/communities')).toHaveLength(
      1,
    );
    expect(filters.queryByText('Sport: Soccer')).toBeNull();
  });

  it('refuses a grad year that isn’t a year', async () => {
    const { patched } = fakeApi(ELENA);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit filters' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Edit filters' }));
    fireEvent.change(drawer.getByLabelText('Grad year'), { target: { value: 'soon' } });
    fireEvent.click(drawer.getByRole('button', { name: 'Save filters' }));
    await drawer.findByText('Grad year should be a year, e.g. 2027.');
    expect(patched).toEqual([]);
  });
});
