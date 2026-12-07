import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { College } from '@team-impact/contracts';
import { CollegesPage } from './Colleges';

const tufts: College = { id: '00000000-0000-4000-8000-000000000701', name: 'Tufts University' };
const dupe: College = { id: '00000000-0000-4000-8000-000000000703', name: 'Tufts Univ.' };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A fake staff API that records writes and applies a merge. */
const fakeApi = ({ teamsFail = false }: { teamsFail?: boolean } = {}) => {
  let colleges = [tufts, dupe];
  const writes: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace(/^\/api/, '');
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      if (init?.method === 'POST') writes.push({ path, body: JSON.parse(String(init.body)) });
      if (path === '/staff/colleges') return json(colleges);
      if (path === '/staff/teams')
        return teamsFail
          ? json({ error: { code: 'internal', message: 'Something went wrong' } }, 500)
          : json([]);
      if (path.endsWith('/merge')) {
        colleges = [tufts];
        return json(tufts);
      }
      return json({});
    }),
  );
  return writes;
};

const pickTarget = async () => {
  render(<CollegesPage />);
  const row = within((await screen.findByText('Tufts Univ.')).closest('tr')!);
  fireEvent.click(row.getByRole('button', { name: 'Merge into…' }));
  const sheet = within(screen.getByRole('dialog', { name: 'Merge a duplicate' }));
  fireEvent.change(sheet.getByLabelText('Keep this college'), { target: { value: tufts.id } });
  fireEvent.click(sheet.getByRole('button', { name: 'Merge…' }));
};

describe('staff colleges page: merging', () => {
  it('asks before merging, and cancelling goes back with nothing sent', async () => {
    const writes = fakeApi();
    await pickTarget();
    const confirm = within(
      await screen.findByRole('dialog', { name: 'Merge Tufts Univ. into Tufts University?' }),
    );
    expect(confirm.getByText(/Tufts Univ\. leaves the list for good/)).toBeTruthy();
    expect(writes).toEqual([]);

    fireEvent.click(confirm.getByRole('button', { name: 'Cancel' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Merge a duplicate' }));
    expect((sheet.getByLabelText('Keep this college') as HTMLSelectElement).value).toBe(tufts.id);
    expect(writes).toEqual([]);
  });

  it('says how many teams move only once it knows', async () => {
    fakeApi();
    await pickTarget();
    const loaded = within(await screen.findByRole('dialog', { name: /^Merge Tufts Univ\./ }));
    expect(loaded.getByText('It has no teams to move.')).toBeTruthy();
    cleanup();

    fakeApi({ teamsFail: true });
    await pickTarget();
    const unknown = within(await screen.findByRole('dialog', { name: /^Merge Tufts Univ\./ }));
    expect(unknown.queryByText('It has no teams to move.')).toBeNull();
    expect(unknown.getByText('Its teams move to Tufts University.')).toBeTruthy();
  });

  it('merges once confirmed', async () => {
    const writes = fakeApi();
    await pickTarget();
    const confirm = within(await screen.findByRole('dialog', { name: /^Merge Tufts Univ\./ }));
    fireEvent.click(confirm.getByRole('button', { name: 'Merge colleges' }));
    await waitFor(() => expect(screen.queryByText('Tufts Univ.')).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes).toEqual([
      { path: `/staff/colleges/${dupe.id}/merge`, body: { intoCollegeId: tufts.id } },
    ]);
  });
});
