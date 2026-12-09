import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Community, Post, UserSummary } from '@team-impact/contracts';
import { PostsPage } from './Posts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const joined = { joinedAt: '2026-10-01T12:00:00.000Z' };
const base = {
  about: '',
  memberCount: 9,
  moderation: 'approved' as const,
  createdAt: joined.joinedAt,
};
const maya: UserSummary = {
  id: id(101),
  firstName: 'Maya',
  lastName: 'Chen',
  role: 'staff',
  avatarUrl: null,
};
const userMade = { createdBy: maya, category: 'general' } as const;

const finance = {
  ...base,
  ...userMade,
  id: id(305),
  name: 'Athletes in Finance',
  kind: 'interest',
  official: false,
  myMembership: { ...joined, recruiterSearchOptIn: false },
} as const;
const firstGen = { ...finance, id: id(304), name: 'First Gen', myMembership: null } as const;
const soccer = {
  ...base,
  id: id(301),
  name: "Tufts Women's Soccer",
  kind: 'team',
  teamId: id(201),
  myMembership: null,
} as const;
const teamImpact = {
  ...base,
  id: id(302),
  name: 'Team Impact',
  kind: 'team_impact',
  myMembership: joined,
} as const;
// Team Impact's is listed last on purpose: the page puts it first.
const COMMUNITIES: Community[] = [finance, firstGen, soccer, teamImpact];

type Write = { path: string; body: unknown };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const staffPost = (text: string, c: Community, n: number, images: Post['images'] = []): Post => ({
  id: id(9000 + n),
  kind: 'post',
  author: maya,
  community: { id: c.id, name: c.name, kind: c.kind },
  text,
  imageUrl: images[0]?.url ?? null,
  images,
  official: false,
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  moderation: 'approved',
  createdAt: new Date().toISOString(),
});

/** A fake API that records each post, and answers it with `reply` (default: made). */
const fakeApi = (reply?: () => Response, posted: Post[] = []) => {
  const writes: Write[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace(/^\/api/, '');
      if (path === '/communities') return json(COMMUNITIES);
      if (path === '/staff/posts') return json(posted);
      const made = /^\/communities\/([^/]+)\/posts$/.exec(path);
      if (made && init?.method === 'POST') {
        const body = JSON.parse(init.body as string) as { text: string };
        writes.push({ path, body });
        if (reply) return reply();
        const c = COMMUNITIES.find((x) => x.id === made[1])!;
        const post = staffPost(body.text, c, writes.length);
        posted.unshift(post);
        return json(post, 201);
      }
      return json({ error: { code: 'not_found', message: path } }, 404);
    }),
  );
  return writes;
};

const options = () =>
  Array.from(screen.getByLabelText<HTMLSelectElement>('Community').options).map((o) => o.text);

describe('Posts page', () => {
  it('offers only communities staff belong to, Team Impact’s first', async () => {
    fakeApi();
    render(<PostsPage />);
    await waitFor(() => expect(options()).toEqual(['Team Impact', 'Athletes in Finance']));
  });

  it('says the communities are loading, then offers them', async () => {
    fakeApi();
    render(<PostsPage />);
    expect(options()).toEqual(['Loading communities…']);
    expect(screen.getByLabelText<HTMLSelectElement>('Community').disabled).toBe(true);
    await waitFor(() => expect(options()).toEqual(['Team Impact', 'Athletes in Finance']));
    expect(screen.getByLabelText<HTMLSelectElement>('Community').disabled).toBe(false);
  });

  it('says when the communities can’t load, and tries again', async () => {
    fakeApi();
    const real = vi.mocked(fetch).getMockImplementation()!;
    let failures = 1;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url).endsWith('/communities') && failures-- > 0) {
        return new Response(
          JSON.stringify({ error: { code: 'unavailable', message: 'Server is down' } }),
          { status: 503, headers: { 'content-type': 'application/json' } },
        );
      }
      return real(url, init);
    });
    render(<PostsPage />);
    expect((await screen.findByRole('alert')).textContent).toContain('Server is down');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Post' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(options()).toEqual(['Team Impact', 'Athletes in Finance']));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('posts into the chosen community, lists it and says where it went', async () => {
    const writes = fakeApi();
    render(<PostsPage />);
    await waitFor(() => expect(options()).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('Community'), { target: { value: finance.id } });
    fireEvent.change(screen.getByLabelText('Post'), { target: { value: 'Resume clinic Friday' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));

    expect(await screen.findByRole('status')).toHaveProperty(
      'textContent',
      'Posted to Athletes in Finance.',
    );
    expect(writes).toEqual([
      { path: `/communities/${finance.id}/posts`, body: { text: 'Resume clinic Friday' } },
    ]);
    expect(screen.getByLabelText<HTMLTextAreaElement>('Post').value).toBe('');
    expect(await screen.findByRole('cell', { name: 'Resume clinic Friday' })).toBeTruthy();
  });

  it('shows every photo in the posted list in order', async () => {
    const images = ['a', 'b', 'c'].map((key) => ({ url: `https://storage.test/${key}.jpg` }));
    fakeApi(undefined, [staffPost('Clinic photos', teamImpact, 1, images)]);
    render(<PostsPage />);
    await screen.findByText('Clinic photos');
    expect(screen.queryAllByRole('img').map((image) => image.getAttribute('src'))).toEqual(
      images.map(({ url }) => url),
    );
  });

  it('replaces only the photo that fails to load with a status message', async () => {
    const images = ['a', 'b', 'c'].map((key) => ({ url: `https://storage.test/${key}.jpg` }));
    fakeApi(undefined, [staffPost('Clinic photos', teamImpact, 1, images)]);
    render(<PostsPage />);

    fireEvent.error(await screen.findByRole('img', { name: 'Photo 2 of 3' }));

    expect(screen.queryByRole('img', { name: 'Photo 2 of 3' })).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('The photo couldn’t be loaded.');
    expect(screen.getByRole('img', { name: 'Photo 1 of 3' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Photo 3 of 3' })).toBeTruthy();
  });

  it('shows the API’s error and keeps the text', async () => {
    fakeApi(
      () =>
        new Response(
          JSON.stringify({ error: { code: 'forbidden', message: 'You can’t post here' } }),
          { status: 403, headers: { 'content-type': 'application/json' } },
        ),
    );
    render(<PostsPage />);
    await waitFor(() => expect(options()).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('Post'), { target: { value: 'Hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect((await screen.findByRole('alert')).textContent).toBe('You can’t post here');
    expect(screen.getByLabelText<HTMLTextAreaElement>('Post').value).toBe('Hello');
    expect(screen.queryByRole('status')).toBeNull();
  });
});
