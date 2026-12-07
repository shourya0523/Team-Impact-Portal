import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModerationTicket } from '@team-impact/contracts';
import { ModerationPage } from './Moderation';

const ticket = (n: number, over: Partial<ModerationTicket>): ModerationTicket => ({
  id: `00000000-0000-4000-8000-00000000500${n}`,
  target: { kind: 'post', id: `00000000-0000-4000-8000-00000000600${n}` },
  preview: `Post ${n}`,
  reasons: [],
  reportCount: 0,
  flags: [],
  status: 'open',
  resolution: null,
  createdAt: '2026-10-12T12:00:00.000Z',
  ...over,
});

const TICKETS = [
  ticket(1, { reasons: ['spam'], reportCount: 2 }),
  ticket(2, { flags: ['harassment', 'violence'] }),
  ticket(3, {}),
  ticket(4, {
    flags: ['harassment/threatening'],
    status: 'resolved',
    resolution: 'remove',
  }),
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Serves the queue and records every write, with its body. */
const fakeApi = () => {
  const writes: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace(/^\/api/, '');
      if (init?.method && init.method !== 'GET')
        writes.push({ path, body: JSON.parse(String(init.body)) });
      const body = path === '/staff/moderation/tickets' ? TICKETS : [];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  return writes;
};

const tab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }));
const queue = async () => within(await screen.findByRole('list', { name: 'Reports' }));
const pick = async (preview: string) =>
  fireEvent.click((await queue()).getByText(preview).closest('button')!);
const item = () => within(screen.getByLabelText('Selected report'));

describe('moderation page', () => {
  it('says why each ticket is here: reports, the screen’s flags, or new', async () => {
    fakeApi();
    render(<ModerationPage />);
    await pick('Post 1');
    item().getByText('Spam', { selector: 'dd' });
    await pick('Post 2');
    item().getByText('Held by the screen: Harassment, Violence');
    await pick('Post 3');
    item().getByText('New, waiting for review');
    tab(/Blocked/);
    await pick('Post 4');
    item().getByText('Blocked by the screen: Harassment: threatening');
  });

  it('keeps one primary: Keep on an open report, Save decision once deciding', async () => {
    fakeApi();
    render(<ModerationPage />);
    await pick('Post 1');
    const primaries = () =>
      [...document.querySelectorAll('.ti-button--primary')].map((b) => b.textContent);
    expect(primaries()).toEqual(['Keep']);
    fireEvent.click(item().getByRole('button', { name: 'Remove…' }));
    expect(primaries()).toEqual(['Save decision']);
    expect(screen.getByLabelText('The item')).toBeTruthy();
  });

  it('lets staff act on the author of what the screen blocked, without re-deciding the item', async () => {
    fakeApi();
    render(<ModerationPage />);
    await queue();
    tab(/Blocked/);
    await pick('Post 4');
    item().getByText('Stopped before anyone saw it. Already removed.');
    expect(item().queryByRole('button', { name: 'Keep' })).toBeNull();
    fireEvent.click(item().getByRole('button', { name: 'Warn or suspend…' }));
    expect(screen.getByLabelText('Its author')).toBeTruthy();
    expect(screen.queryByLabelText('The item')).toBeNull();
  });
  it('starts "Warn or suspend…" on keeping the item and warning its author', async () => {
    const writes = fakeApi();
    render(<ModerationPage />);
    await pick('Post 1');
    fireEvent.click(item().getByRole('button', { name: 'Warn or suspend…' }));
    expect((screen.getByLabelText('The item') as HTMLSelectElement).value).toBe('dismiss');
    expect((screen.getByLabelText('Its author') as HTMLSelectElement).value).toBe('warn');
    fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).toEqual({ resolution: 'dismiss', authorAction: 'warn' });
  });

  it('starts "Remove…" on removing the item, with no author action', async () => {
    const writes = fakeApi();
    render(<ModerationPage />);
    await pick('Post 1');
    fireEvent.click(item().getByRole('button', { name: 'Remove…' }));
    expect((screen.getByLabelText('The item') as HTMLSelectElement).value).toBe('remove');
    expect((screen.getByLabelText('Its author') as HTMLSelectElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).toEqual({ resolution: 'remove' });
  });

  it('keeps a blocked item removed when warning its author', async () => {
    const writes = fakeApi();
    render(<ModerationPage />);
    await queue();
    tab(/Blocked/);
    await pick('Post 4');
    fireEvent.click(item().getByRole('button', { name: 'Warn or suspend…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).toEqual({ resolution: 'remove', authorAction: 'warn' });
  });
});
