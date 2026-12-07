// A post's photo is only ever the author's own `post_image` upload, served by this API, on both
// backends. A link to another site could be swapped after moderation, and every reader's device
// (children included) would tell that site who is looking.
import { expect, it, vi } from 'vitest';
import { PHOTO_LINK_MESSAGE, POST_PHOTO_REFUSED, UploadResponse } from '@team-impact/contracts';
import { id } from '../mock/fixtures';
import type { Screen } from '../moderation';
import { type Agent, type BackendApp, describeBackends } from './backends';
import { sampleFile } from './files';

const TEAM = id(301); // the coach's team community; Jordan is on the team
const SOCCER = id(201); // the coach's team
const MATEO = id(150); // Lisa's child
const SIZE = 64;

const allow: Screen = async () => ({ outcome: 'allow', flags: [] });

/** Asks for an upload as `who` and, unless `complete` is false, sends the file and confirms it. */
const upload = async (
  app: BackendApp,
  who: Agent,
  body: object = { purpose: 'post_image', rightsAffirmed: true },
  { complete = true } = {},
) => {
  const res = await who.post('/uploads', { mimeType: 'image/jpeg', sizeBytes: SIZE, ...body });
  expect(res.status).toBe(201);
  const signed = UploadResponse.parse(res.body);
  if (!complete) return signed.mediaId;
  const file = sampleFile('image/jpeg', SIZE);
  if (app.bucket) {
    const purpose = (body as { purpose: string }).purpose;
    app.bucket.set(`${purpose}/${signed.mediaId}`, { contentType: 'image/jpeg', body: file });
  } else {
    const put = await app.app.inject({
      method: 'PUT',
      url: new URL(signed.url).pathname,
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
      imageMediaId: mediaId,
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
      const res = await coach.post(`/communities/${TEAM}/posts`, { text: 'Team', imageMediaId });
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
      imageMediaId: childPhoto,
    });
    expect(res.status).toBe(400);
    // Nothing was posted by any of these.
    const feed = await coach.get(`/communities/${TEAM}/posts`);
    if (feed.status === 200) {
      expect(JSON.stringify(feed.body)).not.toContain(attempts[0]);
    }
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
      imageMediaId: mediaId,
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
      imageMediaId: mediaId,
    });
    expect(res.status).toBe(201);
    expect(res.body.moderation).toBe('in_review');
    expect(await reads(coach, mediaId)).toBe(true);
    expect(await reads(jordan, mediaId)).toBe(false);
  });
});
