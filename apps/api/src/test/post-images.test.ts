// A post's photo is only ever the author's own `post_image` upload, served by this API, on both
// backends. A link to another site could be swapped after moderation, and every reader's device
// (children included) would tell that site who is looking.
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import {
  MediaLink,
  PHOTO_LINK_MESSAGE,
  POST_PHOTO_REFUSED,
  UploadResponse,
} from '@team-impact/contracts';
import { media } from '../db/schema';
import { id } from '../mock/fixtures';
import type { Screen } from '../moderation';
import { type Agent, type BackendApp, describeBackends } from './backends';
import { sampleFile } from './files';

const TEAM = id(301); // the coach's team community; Jordan is on the team
const SOCCER = id(201); // the coach's team
const MATEO = id(150); // Lisa's child
const CAPTAINS = id(307); // open interest community; the coach is in it
const SIZE = 64;

const allow: Screen = async () => ({ outcome: 'allow', flags: [] });

/** Asks for an upload as `who` and, unless `complete` is false, sends the file and confirms it. */
const upload = async (
  app: BackendApp,
  who: Agent,
  body: object = { purpose: 'post_image', rightsAffirmed: true },
  { complete = true, file = sampleFile('image/jpeg', SIZE) } = {},
) => {
  const res = await who.post('/uploads', { mimeType: 'image/jpeg', sizeBytes: SIZE, ...body });
  expect(res.status).toBe(201);
  const signed = UploadResponse.parse(res.body);
  if (!complete) return signed.mediaId;
  if (app.bucket) {
    const purpose = (body as { purpose: string }).purpose;
    app.bucket.set(`${purpose}/${signed.mediaId}`, { contentType: 'image/jpeg', body: file });
  } else {
    const put = await app.app.inject({
      method: 'PUT',
      url: (({ pathname, search }) => pathname + search)(new URL(signed.url)),
      headers: signed.headers,
      payload: Buffer.from(file),
    });
    expect(put.statusCode).toBe(200);
  }
  expect((await who.post(`/uploads/${signed.mediaId}/complete`)).status).toBe(204);
  return signed.mediaId;
};

/** Whether `who` may read the file: a redirect to the bucket (real) or the bytes (mock). */
const reads = async (who: Agent, mediaId: string) => {
  const res = await who.get(`/media/${mediaId}`);
  expect([200, 302, 404]).toContain(res.status);
  return res.status !== 404;
};

describeBackends('uploads', 'post photo fingerprints', (h) => {
  it('fingerprints identical and different post photos and leaves child photos unhashed', async () => {
    const app = await h.start();
    const coach = await app.signInAs('coach');
    const parent = await app.signInAs('parent');
    const photo = { purpose: 'post_image', rightsAffirmed: true };
    const child = { purpose: 'child_photo', childId: MATEO, rightsAffirmed: true };
    const file = sampleFile('image/jpeg', SIZE);
    const different = file.slice();
    different[SIZE - 1] = 42;

    const first = await upload(app, coach, photo, { file });
    const copy = await upload(app, coach, photo, { file });
    const other = await upload(app, coach, photo, { file: different });
    const childId = await upload(app, parent, child, { file });
    const hashOf = async (id: string) =>
      app.db
        ? (await app.db.db.select().from(media).where(eq(media.id, id)))[0]!.contentHash
        : app.world!.uploads.find((row) => row.id === id)!.contentHash;

    const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
    expect(await hashOf(first)).toBe(sha256(file));
    expect(await hashOf(copy)).toBe(sha256(file));
    expect(await hashOf(other)).toBe(sha256(different));
    expect(await hashOf(other)).not.toBe(await hashOf(first));
    expect(await hashOf(childId)).toBeNull();
  });
});

const distinctPhotos = async (app: BackendApp, who: Agent, count: number) => {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const file = sampleFile('image/jpeg', SIZE);
    file[SIZE - 1] = i + 1;
    ids.push(await upload(app, who, undefined, { file }));
  }
  return ids;
};

const imagesAt = (firstUrl: string, ids: readonly string[]) => {
  const base = firstUrl.slice(0, firstUrl.lastIndexOf('/') + 1);
  return ids.map((id) => ({ url: base + id }));
};

describeBackends(['posts', 'uploads'], 'post photos: own uploads only', (h) => {
  it('refuses a link to a photo on another site, in plain words', async () => {
    const coach = await h.signInAs('coach');
    for (const imageUrl of ['https://tracker.example.org/pixel.jpg', 'javascript:alert(1)']) {
      const res = await coach.post(`/communities/${TEAM}/posts`, { text: 'Team', imageUrl });
      expect(res.status).toBe(400);
      expect(res.body.error.issues[0].message).toBe(PHOTO_LINK_MESSAGE);
    }
  });

  it('takes the author’s own finished photo, serves it from this API and screens it', async () => {
    const screen = vi.fn(allow);
    const app = await h.start({ screen });
    const coach = await app.signInAs('coach');
    const mediaId = await upload(app, coach);
    const res = await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Team photo',
      imageMediaIds: [mediaId],
    });
    expect(res.status).toBe(201);
    expect(res.body.moderation).toBe('approved');
    expect(res.body.imageUrl).toMatch(new RegExp(`^https?://[^/]+(/api)?/media/${mediaId}$`));
    if (app.backend === 'real')
      expect(res.body.imageUrl).toBe(`http://api.test/api/media/${mediaId}`);
    // The screen saw the photo itself (a short-lived bucket link, or the bytes), not a link a
    // reader's session would be needed for.
    expect(screen).toHaveBeenCalledTimes(1);
    const seen = screen.mock.calls[0]![0].imageUrl;
    expect(seen).toMatch(
      /^(data:image\/jpeg;base64,|https:\/\/storage\.test\/files\/post_image\/)/,
    );
    // The post reads back with the same photo.
    expect((await coach.get(`/posts/${res.body.id}`)).body.imageUrl).toBe(res.body.imageUrl);
  });

  it('refuses someone else’s upload, other kinds of file, unfinished and unknown uploads', async () => {
    const app = await h.start({ screen: allow });
    const coach = await app.signInAs('coach');
    const jordan = await app.signInAs('athlete');
    const lisa = await app.signInAs('parent');
    const attempts = [
      await upload(app, jordan), // someone else's photo
      await upload(app, coach, { purpose: 'team_logo', teamId: SOCCER }), // their own, not a post photo
      await upload(
        app,
        coach,
        { purpose: 'post_image', rightsAffirmed: true },
        { complete: false },
      ),
      id(999), // nothing at all
    ];
    for (const imageMediaId of attempts) {
      const res = await coach.post(`/communities/${TEAM}/posts`, {
        text: 'Team',
        imageMediaIds: [imageMediaId],
      });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe(POST_PHOTO_REFUSED);
    }
    // A child's photo never goes into a post, not even the parent's own (and parents don't post).
    const childPhoto = await upload(app, lisa, {
      purpose: 'child_photo',
      childId: MATEO,
      rightsAffirmed: true,
    });
    const res = await jordan.post(`/communities/${TEAM}/posts`, {
      text: 'Team',
      imageMediaIds: [childPhoto],
    });
    expect(res.status).toBe(400);
    // Nothing was posted by any of these.
    const feed = await coach.get(`/communities/${TEAM}/posts`);
    expect(feed.status).toBe(200);
    expect(JSON.stringify(feed.body)).not.toContain(attempts[0]);
  });

  it('shows the photo to the post’s readers once published, and to nobody else', async () => {
    const app = await h.start({ screen: allow });
    const coach = await app.signInAs('coach');
    const jordan = await app.signInAs('athlete');
    const recruiter = await app.signInAs('recruiter');
    const mediaId = await upload(app, coach);
    // Before it's on a post, only its owner.
    expect(await reads(coach, mediaId)).toBe(true);
    expect(await reads(jordan, mediaId)).toBe(false);
    const res = await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Team photo',
      imageMediaIds: [mediaId],
    });
    expect(res.status).toBe(201);
    expect(await reads(jordan, mediaId)).toBe(true);
    // A recruiter never reads a team community, so never its photos either.
    expect(await reads(recruiter, mediaId)).toBe(false);
  });

  it('keeps a held post’s photo from everyone but its author', async () => {
    const app = await h.start(); // everything non-staff is held for review
    const coach = await app.signInAs('coach');
    const jordan = await app.signInAs('athlete');
    const mediaId = await upload(app, coach);
    const res = await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Team photo',
      imageMediaIds: [mediaId],
    });
    expect(res.status).toBe(201);
    expect(res.body.moderation).toBe('in_review');
    expect(await reads(coach, mediaId)).toBe(true);
    expect(await reads(jordan, mediaId)).toBe(false);
  });

  h.itNeeds(['staff'])('gives staff a held post’s photo on its ticket, to judge it', async () => {
    const app = await h.start(); // everything non-staff is held for review
    const coach = await app.signInAs('coach');
    const staff = await app.signInAs('staff');
    const imageMediaIds = (await distinctPhotos(app, coach, 3)).reverse();
    const withPhoto = await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Team photo',
      imageMediaIds,
    });
    const textOnly = await coach.post(`/communities/${TEAM}/posts`, { text: 'Just words' });
    expect([withPhoto.body.moderation, textOnly.body.moderation]).toEqual([
      'in_review',
      'in_review',
    ]);
    const res = await staff.get('/staff/moderation/tickets');
    expect(res.status).toBe(200);
    const onPost = (postId: string) =>
      (res.body as { target: { id: string }; imageMediaIds: string[] }[]).find(
        (t) => t.target.id === postId,
      );
    expect(onPost(withPhoto.body.id)?.imageMediaIds).toEqual(imageMediaIds);
    expect(onPost(textOnly.body.id)?.imageMediaIds).toEqual([]);
    // Staff read it the way the portal does: a short-lived link, fetched with their session.
    for (const mediaId of imageMediaIds) {
      expect((await staff.get(`/media/${mediaId}/link`)).status).toBe(200);
    }
  });

  h.itNeeds(['staff'])(
    'keeps the ticket queue, photo ids and all, from everyone but staff',
    async () => {
      const coach = await h.signInAs('coach');
      expect((await coach.get('/staff/moderation/tickets')).status).toBe(403);
    },
  );

  it('puts a photo on one post only, so reposting can’t widen who sees it', async () => {
    const app = await h.start({ screen: allow });
    const coach = await app.signInAs('coach');
    const mediaId = await upload(app, coach);
    const first = await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Team only',
      imageMediaIds: [mediaId],
    });
    expect(first.status).toBe(201);
    // The same photo into an interest community, which recruiters can read too: refused.
    const again = await coach.post(`/communities/${CAPTAINS}/posts`, {
      text: 'Everyone',
      imageMediaIds: [mediaId],
    });
    expect(again.status).toBe(400);
    expect(again.body.error.message).toBe(POST_PHOTO_REFUSED);
  });

  it('spends a photo the screen blocked: not even its author sees it again, nor reposts it', async () => {
    const block: Screen = async () => ({ outcome: 'block', flags: ['violence'] });
    const app = await h.start({ screen: block });
    const coach = await app.signInAs('coach');
    const mediaId = await upload(app, coach);
    const res = await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Team photo',
      imageMediaIds: [mediaId],
    });
    expect(res.status).toBe(422);
    // Its owner loses it with the post: access follows the post once it's on one.
    expect(await reads(coach, mediaId)).toBe(false);
    const retry = await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Different words',
      imageMediaIds: [mediaId],
    });
    expect(retry.status).toBe(400);
    expect(retry.body.error.message).toBe(POST_PHOTO_REFUSED);
  });

  it('lets only one of two overlapping claims take the shared upload', async () => {
    const entered = new Set<string>();
    let bothScreening!: () => void;
    const gate = new Promise<void>((resolve) => {
      bothScreening = resolve;
    });
    const screen: Screen = async ({ text }) => {
      entered.add(text);
      if (entered.size === 2) bothScreening();
      await gate;
      return { outcome: 'allow', flags: [] };
    };
    const app = await h.start({ screen });
    const coach = await app.signInAs('coach');
    const [a, b, c] = await distinctPhotos(app, coach, 3);
    const [first, second] = await Promise.all([
      coach.post(`/communities/${TEAM}/posts`, { text: 'First', imageMediaIds: [a, b] }),
      coach.post(`/communities/${CAPTAINS}/posts`, { text: 'Second', imageMediaIds: [b, c] }),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 400]);
    const winner = first.status === 201 ? first : second;
    const loser = first.status === 400 ? first : second;
    expect(loser.body.error.message).toBe(POST_PHOTO_REFUSED);
    expect(winner.body.images).toEqual(
      imagesAt(winner.body.imageUrl, first.status === 201 ? [a!, b!] : [b!, c!]),
    );
  });

  it('refuses a photo taken down while the post was being screened', async () => {
    const who: { staff?: Agent } = {};
    let mediaId = '';
    const screen: Screen = async () => {
      expect((await who.staff!.post(`/staff/media/${mediaId}/takedown`)).status).toBe(204);
      return { outcome: 'allow', flags: [] };
    };
    const app = await h.start({ screen });
    const coach = await app.signInAs('coach');
    who.staff = await app.signInAs('staff');
    mediaId = await upload(app, coach);
    const res = await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Team photo',
      imageMediaIds: [mediaId],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe(POST_PHOTO_REFUSED);
  });

  it('rejects seven or repeated ids during request validation before looking up the community', async () => {
    const screen = vi.fn(allow);
    const app = await h.start({ screen });
    const dbSelect = app.db && vi.spyOn(app.db.db, 'select');
    const coach = await app.signInAs('coach');
    dbSelect?.mockClear();
    try {
      for (const [imageMediaIds, message] of [
        [Array.from({ length: 7 }, (_, i) => id(900 + i)), 'Add up to 6 photos.'],
        [[id(999), id(999)], 'You added the same photo twice. Remove the copy and try again.'],
      ] as const) {
        const res = await coach.post(`/communities/${id(999)}/posts`, {
          text: 'Team',
          imageMediaIds,
        });
        expect(res.status).toBe(400);
        expect(res.body.error.message).toBe(message);
        expect(res.body.error.issues[0].message).toBe(message);
      }
      expect(screen).not.toHaveBeenCalled();
      if (dbSelect) expect(dbSelect).not.toHaveBeenCalled();
    } finally {
      dbSelect?.mockRestore();
    }
  });

  it('rejects identical bytes within one post, and accepts them in two different posts', async () => {
    const app = await h.start({ screen: allow });
    const coach = await app.signInAs('coach');
    const one = await upload(app, coach);
    const two = await upload(app, coach);
    const create = (imageMediaIds: string[]) =>
      coach.post(`/communities/${TEAM}/posts`, { text: 'Team photos', imageMediaIds });
    const rejected = await create([one, two]);
    expect(rejected.status).toBe(400);
    expect(rejected.body.error.message).toBe(
      'You added the same photo twice. Remove the copy and try again.',
    );
    expect((await create([one])).status).toBe(201);
    expect((await create([two])).status).toBe(201);
  });

  for (const outcome of ['hold', 'block'] as const) {
    it(`applies a single ${outcome} verdict to all photos and merges the flags`, async () => {
      let calls = 0;
      const screen = vi.fn<Screen>(async () => {
        calls++;
        return calls === 2
          ? { outcome, flags: ['violence'] }
          : {
              outcome: outcome === 'block' && calls === 3 ? 'hold' : 'allow',
              flags: ['harassment', 'harassment'],
            };
      });
      const app = await h.start({ screen });
      const coach = await app.signInAs('coach');
      const reader = await app.signInAs('athlete');
      const staff = await app.signInAs('staff');
      const imageMediaIds = await distinctPhotos(app, coach, 3);
      const res = await coach.post(`/communities/${TEAM}/posts`, {
        text: 'Mixed verdict',
        imageMediaIds,
      });
      expect(res.status).toBe(outcome === 'block' ? 422 : 201);
      if (outcome === 'hold') expect(res.body.moderation).toBe('in_review');
      expect(screen).toHaveBeenCalledTimes(3);
      expect(new Set(screen.mock.calls.map(([input]) => input.imageUrl)).size).toBe(3);
      for (const [input] of screen.mock.calls) {
        expect(input.text).toBe('Mixed verdict');
        expect(input.imageUrl).toMatch(
          /^(data:image\/jpeg;base64,|https:\/\/storage\.test\/files\/post_image\/)/,
        );
      }
      const tickets = await staff.get('/staff/moderation/tickets');
      expect(tickets.status).toBe(200);
      const ticket = tickets.body.find(
        (ticket: { preview: string }) => ticket.preview === 'Mixed verdict',
      );
      expect(ticket).toMatchObject({
        imageMediaIds,
        flags: ['harassment', 'violence'],
        status: outcome === 'block' ? 'resolved' : 'open',
      });
      for (const mediaId of imageMediaIds) {
        expect(await reads(coach, mediaId)).toBe(outcome === 'hold');
        expect(await reads(reader, mediaId)).toBe(false);
        expect((await reader.get(`/media/${mediaId}/link`)).status).toBe(404);
      }
      if (outcome === 'hold') {
        expect(
          (
            await staff.post(`/staff/moderation/tickets/${ticket.id}/resolve`, {
              resolution: 'dismiss',
            })
          ).status,
        ).toBe(200);
        for (const mediaId of imageMediaIds) expect(await reads(reader, mediaId)).toBe(true);
      } else {
        for (const mediaId of imageMediaIds) {
          expect((await coach.get(`/media/${mediaId}/link`)).status).toBe(404);
          expect(
            (
              await coach.post(`/communities/${TEAM}/posts`, {
                text: 'Try again',
                imageMediaIds: [mediaId],
              })
            ).body.error.message,
          ).toBe(POST_PHOTO_REFUSED);
        }
      }
    });
  }

  it('holds the whole post for staff when the link for one photo can’t be made', async (ctx) => {
    let calls = 0;
    const screen = vi.fn<Screen>(allow);
    const app = await h.start({
      screen,
      presignGet: async (key) => {
        if (++calls === 2) throw new Error('bucket down');
        return `https://storage.test/${key}?signature=get`;
      },
    });
    if (app.backend === 'mock') return ctx.skip();
    const coach = await app.signInAs('coach');
    const reader = await app.signInAs('athlete');
    const staff = await app.signInAs('staff');
    const imageMediaIds = await distinctPhotos(app, coach, 3);
    const res = await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Link failure',
      imageMediaIds,
    });
    expect(res.status).toBe(201);
    expect(res.body.moderation).toBe('in_review');
    expect(screen).not.toHaveBeenCalled();
    const tickets = await staff.get('/staff/moderation/tickets');
    expect(
      tickets.body.find((t: { preview: string }) => t.preview === 'Link failure'),
    ).toMatchObject({ imageMediaIds, status: 'open' });
    for (const mediaId of imageMediaIds) {
      expect(await reads(reader, mediaId)).toBe(false);
      expect(await reads(coach, mediaId)).toBe(true);
    }
  });

  it('holds the post when the screen fails on one of several photos', async () => {
    let calls = 0;
    const screen = vi.fn<Screen>(async () => {
      if (++calls === 2) throw new Error('screen down');
      return { outcome: 'allow', flags: [] };
    });
    const app = await h.start({ screen });
    const coach = await app.signInAs('coach');
    const reader = await app.signInAs('athlete');
    const imageMediaIds = await distinctPhotos(app, coach, 3);
    const res = await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Screen failure',
      imageMediaIds,
    });
    expect(res.status).toBe(201);
    expect(res.body.moderation).toBe('in_review');
    expect(screen).toHaveBeenCalledTimes(3);
    for (const mediaId of imageMediaIds) expect(await reads(reader, mediaId)).toBe(false);
  });

  it('shows the same ordered gallery in the feed, post detail and staff list', async () => {
    const app = await h.start({ screen: allow });
    const staff = await app.signInAs('staff');
    const coach = await app.signInAs('coach');
    const imageMediaIds = (await distinctPhotos(app, staff, 6)).reverse();
    const created = await staff.post(`/communities/${id(302)}/posts`, {
      text: 'Staff photos',
      imageMediaIds,
    });
    expect(created.status).toBe(201);
    expect(created.body.images).toEqual(imagesAt(created.body.imageUrl, imageMediaIds));
    expect(created.body.imageUrl).toBe(created.body.images[0].url);
    const detail = await coach.get(`/posts/${created.body.id}`);
    const feed = await coach.get('/feed?scope=communities');
    const staffList = await staff.get('/staff/posts');
    for (const res of [detail, feed, staffList]) expect(res.status).toBe(200);
    const post = (row: { id: string }) => row.id === created.body.id;
    for (const view of [detail.body, feed.body.items.find(post), staffList.body.find(post)]) {
      expect(view).toMatchObject({ images: created.body.images, imageUrl: created.body.imageUrl });
    }
  });

  it('takes down the first photo and leaves the other two in order', async () => {
    const app = await h.start({ screen: allow });
    const coach = await app.signInAs('coach');
    const reader = await app.signInAs('athlete');
    const staff = await app.signInAs('staff');
    const imageMediaIds = (await distinctPhotos(app, coach, 3)).reverse();
    const [first, ...remaining] = imageMediaIds;
    const created = await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Team photos',
      imageMediaIds,
    });
    expect(created.status).toBe(201);
    expect(created.body.images).toEqual(imagesAt(created.body.imageUrl, imageMediaIds));
    for (const mediaId of imageMediaIds) expect(await reads(reader, mediaId)).toBe(true);
    expect((await staff.post(`/staff/media/${first}/takedown`)).status).toBe(204);
    const detail = await reader.get(`/posts/${created.body.id}`);
    expect(detail.status).toBe(200);
    const images = imagesAt(created.body.imageUrl, remaining);
    expect(detail.body).toMatchObject({ images, imageUrl: images[0]!.url });
    for (const person of [coach, reader, staff]) {
      expect(await reads(person, first!)).toBe(false);
      expect((await person.get(`/media/${first}/link`)).status).toBe(404);
    }
    for (const mediaId of remaining) expect(await reads(reader, mediaId)).toBe(true);
  });

  it('hands a header-session client a bucket link for a photo it may see, and nothing else', async () => {
    const app = await h.start({ screen: allow });
    const coach = await app.signInAs('coach');
    const recruiter = await app.signInAs('recruiter');
    const mediaId = await upload(app, coach);
    await coach.post(`/communities/${TEAM}/posts`, {
      text: 'Team photo',
      imageMediaIds: [mediaId],
    });
    const link = await coach.get(`/media/${mediaId}/link`);
    expect(link.status).toBe(200);
    expect(MediaLink.parse(link.body).url).toMatch(
      app.backend === 'real' ? /^https:\/\/storage\.test\/files\/post_image\// : /\/media\//,
    );
    expect((await recruiter.get(`/media/${mediaId}/link`)).status).toBe(404);
  });

  it('tells every cache not to keep a file or its link', async () => {
    const app = await h.start({ screen: allow });
    const coach = await app.signInAs('coach');
    const mediaId = await upload(app, coach);
    // The redirect (real) or the bytes (mock), and the signed link: per person, short-lived.
    for (const path of [`/media/${mediaId}`, `/media/${mediaId}/link`]) {
      const res = await coach.get(path);
      expect([200, 302]).toContain(res.status);
      expect(res.headers['cache-control'], path).toBe('private, no-store');
    }
  });
});
