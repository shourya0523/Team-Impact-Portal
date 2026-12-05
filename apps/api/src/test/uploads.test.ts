// What a client sees of the upload flow, the same on both backends. The mock keeps files in memory
// behind its own `PUT /mock-storage/:id`, and the real API (routes/media.ts) hands out a bucket URL,
// so the file transfer itself is tested where each lives (mock/uploads.test.ts, routes/media.test.ts).
import { expect, it } from 'vitest';
import { UploadResponse } from '@team-impact/contracts';
import { id } from '../mock/fixtures';
import { describeBackends } from './backends';

const MATEO = id(150); // Lisa's child, on the team
const ELLA = id(151); // Mark's child

const childPhoto = (overrides: object = {}) => ({
  purpose: 'child_photo',
  childId: MATEO,
  mimeType: 'image/jpeg',
  sizeBytes: 64,
  rightsAffirmed: true,
  ...overrides,
});

describeBackends('uploads', 'uploads: asking, confirming and reading', (h) => {
  it('hands the parent a signed URL for their own child’s photo', async () => {
    const lisa = await h.signInAs('parent');
    const res = await lisa.post('/uploads', childPhoto());
    expect(res.status).toBe(201);
    const upload = UploadResponse.parse(res.body);
    expect(upload.method).toBe('PUT');
    expect(upload.headers['content-type']).toBe('image/jpeg');
    expect(Date.parse(upload.expiresAt)).toBeGreaterThan(Date.now());
    expect(Date.parse(upload.expiresAt)).toBeLessThanOrEqual(Date.now() + 5 * 60 * 1000 + 1000);
  });

  it('refuses anyone but the child’s parent, with the same message', async () => {
    const lisa = await h.signInAs('parent');
    const other = await lisa.post('/uploads', childPhoto({ childId: ELLA }));
    expect(other.status).toBe(403);
    expect(other.body.error.message).toBe('Only the child’s parent can upload their photo');
    const coach = await lisa.app.signInAs('coach');
    expect((await coach.post('/uploads', childPhoto())).status).toBe(403);
  });

  it('refuses a photo without the rights affirmed, a wrong type and a missing session', async () => {
    const lisa = await h.signInAs('parent');
    expect((await lisa.post('/uploads', childPhoto({ rightsAffirmed: false }))).status).toBe(400);
    expect((await lisa.post('/uploads', childPhoto({ mimeType: 'image/gif' }))).status).toBe(400);
    expect((await lisa.post('/uploads', childPhoto({ sizeBytes: 11 * 1024 * 1024 }))).status).toBe(
      400,
    );
    const anonymous = lisa.app.anonymous();
    const res = await anonymous.post('/uploads', childPhoto());
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Sign in first');
  });

  it('won’t complete until the file is there, nor for someone else’s upload', async () => {
    const lisa = await h.signInAs('parent');
    const { mediaId } = UploadResponse.parse((await lisa.post('/uploads', childPhoto())).body);
    const early = await lisa.post(`/uploads/${mediaId}/complete`);
    expect(early.status).toBe(409);
    expect(early.body.error.message).toBe('The file has not been uploaded yet');
    const mark = await lisa.app.signInAs('parent', { newcomer: true });
    const theirs = await mark.post(`/uploads/${mediaId}/complete`);
    expect(theirs.status).toBe(404);
    expect(theirs.body.error.message).toBe('Upload not found');
  });

  it('serves nothing that is still pending, to the owner or anyone else', async () => {
    const lisa = await h.signInAs('parent');
    const { mediaId } = UploadResponse.parse((await lisa.post('/uploads', childPhoto())).body);
    for (const who of [lisa, await lisa.app.signInAs('coach')]) {
      const res = await who.get(`/media/${mediaId}`);
      expect(res.status).toBe(404);
      expect(res.body.error.message).toBe('File not found');
    }
    expect((await lisa.app.anonymous().get(`/media/${mediaId}`)).status).toBe(401);
  });
});
