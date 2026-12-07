import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Company } from '@team-impact/contracts';
import { CompaniesPage } from './Companies';

const northbeam: Company = {
  id: '00000000-0000-4000-8000-000000000801',
  name: 'Northbeam Capital',
  domains: ['northbeam.com'],
  status: 'active',
  recruiterCount: 2,
  createdAt: '2026-10-01T12:00:00.000Z',
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A fake staff API that records writes and applies suspend and restore. */
const fakeApi = () => {
  let company = northbeam;
  const writes: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace(/^\/api/, '');
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      if (init?.method === 'POST') writes.push(path);
      if (path === '/staff/companies') return json([company]);
      if (path.endsWith('/suspend')) {
        company = { ...company, status: 'suspended' };
        return json(company);
      }
      if (path.endsWith('/restore')) {
        company = { ...company, status: 'active' };
        return json(company);
      }
      return json({ error: { code: 'not_found', message: path } }, 404);
    }),
  );
  return writes;
};

const row = async () => within((await screen.findByText('Northbeam Capital')).closest('tr')!);

describe('staff companies page', () => {
  it('asks before suspending a company, and does nothing on cancel', async () => {
    const writes = fakeApi();
    render(<CompaniesPage />);

    fireEvent.click((await row()).getByRole('button', { name: 'Suspend…' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Suspend Northbeam Capital?' }));
    expect(sheet.getByText(/recruiters are locked out/)).toBeTruthy();
    expect(sheet.getByText(/lists and notes are kept/)).toBeTruthy();
    expect(writes).toEqual([]);

    fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes).toEqual([]);
  });

  it('suspends once confirmed, and restores in one click', async () => {
    const writes = fakeApi();
    render(<CompaniesPage />);

    fireEvent.click((await row()).getByRole('button', { name: 'Suspend…' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Suspend Northbeam Capital?' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Suspend company' }));
    expect(await (await row()).findByRole('button', { name: 'Restore' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes).toEqual([`/staff/companies/${northbeam.id}/suspend`]);

    fireEvent.click((await row()).getByRole('button', { name: 'Restore' }));
    expect(await (await row()).findByRole('button', { name: 'Suspend…' })).toBeTruthy();
    expect(writes).toEqual([
      `/staff/companies/${northbeam.id}/suspend`,
      `/staff/companies/${northbeam.id}/restore`,
    ]);
  });
});
