import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../../session';
import { SearchPage } from './Search';

/**
 * TI-121 (R2–R4): the official-community filter shows only while the identity-search flag is on,
 * offers official interest communities only, and every filter travels in the search request.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const OFFICIAL = '00000000-0000-4000-8000-000000000306';

const COMMUNITIES = [
  { id: OFFICIAL, name: 'First-Gen Athletes', kind: 'interest', official: true },
  {
    id: '00000000-0000-4000-8000-000000000307',
    name: 'Book Club',
    kind: 'interest',
    official: false,
  },
  {
    id: '00000000-0000-4000-8000-000000000301',
    name: 'Tufts Soccer',
    kind: 'team',
    official: false,
  },
  {
    id: '00000000-0000-4000-8000-000000000303',
    name: 'Heart Families',
    kind: 'interest',
    category: 'care_resources',
    official: true,
  },
];

const fakeApi = (identitySearch: boolean) => {
  const searches: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = url.replace(/^\/api/, '');
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
      if (path === '/me') return json({ user: { id: 'r', role: 'recruiter' } });
      if (path === '/config/flags') return json({ identitySearch });
      if (path === '/communities') return json(COMMUNITIES);
      if (path.startsWith('/search/athletes')) {
        searches.push(path);
        return json({ items: [], nextCursor: null });
      }
      return json([]);
    }),
  );
  return searches;
};

const renderAt = (url = '/recruiter/search') =>
  render(
    <SessionProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/recruiter/search" element={<SearchPage />} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );

describe('recruiter search', () => {
  it('offers official interest communities of either category, while the flag is on', async () => {
    fakeApi(true);
    renderAt();
    // useApi keeps the previous (empty) list until the flagged request lands.
    await waitFor(() => {
      const select = screen.getByLabelText('Official community');
      const options = [...select.querySelectorAll('option')].map((o) => o.textContent);
      expect(options).toEqual(['Any', 'First-Gen Athletes', 'Heart Families']);
    });
  });

  it('loads official communities once across filter changes', async () => {
    const searches = fakeApi(true);
    renderAt();
    await screen.findByRole('option', { name: 'First-Gen Athletes' });

    fireEvent.change(screen.getByLabelText('Region'), { target: { value: 'west' } });
    await waitFor(() => expect(searches.at(-1)).toContain('region=west'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(searches.at(-1)).not.toContain('region='));

    expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/communities')).toHaveLength(
      1,
    );
  });

  it('hides the official-community filter entirely when the flag is off', async () => {
    fakeApi(false);
    renderAt();
    await screen.findByLabelText('Region');
    // Let the flags request land, then make sure the filter never appeared.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByLabelText('Official community')).toBeNull();
  });

  it('sends the filters from the URL with the search, and clears them', async () => {
    const searches = fakeApi(true);
    renderAt(`/recruiter/search?region=northeast&major=Economics&communityId=${OFFICIAL}`);
    const last = () => searches.at(-1) ?? '';
    await waitFor(() => expect(last()).toContain('region=northeast'));
    expect(last()).toContain('major=Economics');
    expect(last()).toContain(`communityId=${OFFICIAL}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
    await waitFor(() => {
      expect(last()).not.toContain('region=');
      expect(last()).not.toContain('communityId=');
    });
  });
  it('drops filters in the URL that aren’t real choices, and still searches', async () => {
    const searches = fakeApi(true);
    renderAt('/recruiter/search?division=9&region=mars&communityId=nope&major=Economics');
    await screen.findByText('0 athletes');
    expect(searches).toHaveLength(1);
    expect(searches[0]).toContain('major=Economics');
    expect(searches[0]).not.toMatch(/division=|region=|communityId=/);
    expect((screen.getByLabelText('Region') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Division') as HTMLSelectElement).value).toBe('');
    expect(screen.queryByText(/Request validation failed/)).toBeNull();
  });

  it('shows a plain hint for a grad year in the URL that isn’t a year, instead of sending it', async () => {
    const searches = fakeApi(false);
    renderAt('/recruiter/search?classYear=abc');
    await screen.findByText('0 athletes');
    const year = screen.getByLabelText('Grad year') as HTMLInputElement;
    expect(year.value).toBe('abc');
    expect(year.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Grad year should be a year, e.g. 2027.')).toBeTruthy();
    expect(searches.every((s) => !s.includes('classYear'))).toBe(true);
    expect(screen.queryByText(/Request validation failed/)).toBeNull();
  });

  it('checks a typed grad year: numeric keypad, a hint for "abc", and a real year searches', async () => {
    const searches = fakeApi(false);
    renderAt();
    await screen.findByText('0 athletes');
    const year = () => screen.getByLabelText('Grad year') as HTMLInputElement;
    expect(year().getAttribute('inputmode')).toBe('numeric');

    fireEvent.change(year(), { target: { value: 'abc' } });
    fireEvent.blur(year());
    expect(await screen.findByText('Grad year should be a year, e.g. 2027.')).toBeTruthy();
    expect(searches.every((s) => !s.includes('classYear'))).toBe(true);

    fireEvent.change(year(), { target: { value: '2027' } });
    fireEvent.blur(year());
    await waitFor(() => expect(searches.at(-1)).toContain('classYear=2027'));
    expect(screen.queryByText('Grad year should be a year, e.g. 2027.')).toBeNull();
  });
});
