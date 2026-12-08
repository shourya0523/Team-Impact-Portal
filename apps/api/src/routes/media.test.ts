// TI-111 on the real API: Better Auth sessions, an in-process Postgres (PGlite) with every
// migration applied, and an in-memory bucket standing in for Spaces.
import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UploadResponse } from '@team-impact/contracts';
import { buildApp } from '../app';
import {
  authAccounts,
  children,
  colleges,
  communities,
  media,
  memberships,
  postImages,
  posts,
  teams,
  users,
} from '../db/schema';
import { createMemoryMailer } from '../identity/mailer';
import { createMemoryStorage } from '../storage/memory';
import { createTestDb } from '../test/db';
import { bytes, sampleFile } from '../test/files';

const PORTAL = 'http://localhost:5173';
// argon2id hash of "team-impact-dev", the seed data's shared password.
const SEED_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$kwOXDCSVp3jrLCRhtryvcw$3F8TXsfX3cZ6DhEoMEoYr1C1B20F0TTfGItSyp1tal4';

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let app: Awaited<ReturnType<typeof buildApp>>;
const { storage, objects } = createMemoryStorage();
/** Session cookies by person. */
const cookies = { parent: '', teammate: '', outsider: '', staff: '', coach: '', rival: '' };
let childId: string;
let teamId: string;
let rivalTeamId: string;

type Person = keyof typeof cookies;

const addUser = async (name: Person, userType: 'parent' | 'athlete' | 'staff' | 'coach') => {
  const [user] = await testDb.db
    .insert(users)
    .values({
      userType,
      email: `${name}@example.test`,
      firstName: name,
      lastName: 'Test',
      dob: '1990-01-01',
      emailVerified: true,
    })
    .returning();
  await testDb.db.insert(authAccounts).values({
    userId: user!.id,
    accountId: user!.id,
    providerId: 'credential',
    password: SEED_HASH,
  });
  return user!;
};

const cookieOf = (res: LightMyRequestResponse) =>
  res.cookies.map((c) => `${c.name}=${c.value}`).join('; ');

const signIn = async (name: Person) => {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    payload: { email: `${name}@example.test`, password: 'team-impact-dev' },
    headers: { origin: PORTAL },
  });
  expect(res.statusCode).toBe(200);
  cookies[name] = cookieOf(res);
};

// Booting PGlite and running the migrations can take a while on a busy CI runner.
beforeAll(async () => {
  testDb = await createTestDb();
  app = await buildApp({
    sessionSecret: 's'.repeat(32),
    corsOrigins: [PORTAL],
    db: testDb.db,
    identity: {
      db: testDb.db,
      secret: 's'.repeat(32),
      baseURL: 'http://localhost:3000',
      links: { portalUrl: 'http://portal.test', athleteAppUrl: 'http://app.test' },
      mailer: createMemoryMailer(),
      production: false,
    },
    storage,
  });

  const parent = await addUser('parent', 'parent');
  const teammate = await addUser('teammate', 'athlete');
  await addUser('outsider', 'athlete');
  await addUser('staff', 'staff');
  const coach = await addUser('coach', 'coach');
  const rival = await addUser('rival', 'coach');
  const [college] = await testDb.db.insert(colleges).values({ name: 'Tufts' }).returning();
  const [team] = await testDb.db
    .insert(teams)
    .values({ collegeId: college!.id, sport: 'Soccer', gender: 'women', displayName: 'Jumbos' })
    .returning();
  const [community] = await testDb.db
    .insert(communities)
    .values({ kind: 'team', name: 'Jumbos', teamId: team!.id, status: 'approved' })
    .returning();
  teamId = team!.id;
  const [rivalTeam] = await testDb.db
    .insert(teams)
    .values({ collegeId: college!.id, sport: 'Lacrosse', gender: 'men', displayName: 'Rivals' })
    .returning();
  rivalTeamId = rivalTeam!.id;
  const [rivalCommunity] = await testDb.db
    .insert(communities)
    .values({ kind: 'team', name: 'Rivals', teamId: rivalTeamId, status: 'approved' })
    .returning();
  await testDb.db.insert(memberships).values([
    { userId: coach.id, communityId: community!.id, source: 'coach_invite' },
    { userId: rival.id, communityId: rivalCommunity!.id, source: 'coach_invite' },
    { userId: parent.id, communityId: community!.id, source: 'join_code' },
    { userId: teammate.id, communityId: community!.id, source: 'join_code' },
  ]);
  const [child] = await testDb.db
    .insert(children)
    .values({ parentUserId: parent.id, teamId: team!.id, firstName: 'Sam', age: 8 })
    .returning();
  childId = child!.id;
  for (const name of Object.keys(cookies) as Person[]) await signIn(name);
}, 30_000);

afterAll(async () => {
  await app.close();
  await testDb.close();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const as = (name: Person) => ({ cookie: cookies[name] });

const requestUpload = (name: Person, payload: object) =>
  app.inject({ method: 'POST', url: '/uploads', headers: as(name), payload });

const complete = (name: Person, mediaId: string) =>
  app.inject({ method: 'POST', url: `/uploads/${mediaId}/complete`, headers: as(name) });

const photo = { mimeType: 'image/jpeg', sizeBytes: 2000, rightsAffirmed: true } as const;

const rowOf = async (mediaId: string) =>
  (await testDb.db.select().from(media).where(eq(media.id, mediaId)))[0]!;

/** Requests an upload and returns its row, as the client would before PUTting the file. */
const startUpload = async (name: Person, payload: object) => {
  const res = await requestUpload(name, payload);
  expect(res.statusCode).toBe(201);
  return rowOf(UploadResponse.parse(res.json()).mediaId);
};

/** Requests an upload, "PUTs" a real file of the signed type and size, and completes it. */
const upload = async (name: Person, payload: object) => {
  const row = await startUpload(name, payload);
  objects.set(row.storageKey, {
    contentType: row.mimeType,
    body: sampleFile(row.mimeType as 'image/jpeg', row.sizeBytes),
  });
  expect((await complete(name, row.id)).statusCode).toBe(204);
  return row.id;
};

const view = (name: Person, mediaId: string) =>
  app.inject({ method: 'GET', url: `/media/${mediaId}`, headers: as(name) });

/** Every object in the bucket for this upload, at either key. */
const objectsOf = (mediaId: string) => [...objects.keys()].filter((key) => key.includes(mediaId));

describe('upload', () => {
  it('needs a signed-in user', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/uploads',
      payload: { purpose: 'card_photo', ...photo },
    });
    expect(res.statusCode).toBe(401);
    // The old development stand-in is gone: a header naming a user signs no one in.
    const forged = await app.inject({
      method: 'POST',
      url: '/uploads',
      headers: { 'x-dev-user-id': '00000000-0000-4000-8000-000000000000' },
      payload: { purpose: 'card_photo', ...photo },
    });
    expect(forged.statusCode).toBe(401);
  });

  it('returns a signed PUT with type and size pinned, and stores the rights affirmation', async () => {
    const res = await requestUpload('teammate', { purpose: 'card_photo', ...photo });
    expect(res.statusCode).toBe(201);
    const body = UploadResponse.parse(res.json());
    expect(body.headers).toEqual({ 'content-type': 'image/jpeg', 'content-length': '2000' });
    const [row] = await testDb.db.select().from(media).where(eq(media.id, body.mediaId));
    expect(row).toMatchObject({ status: 'pending', purpose: 'card_photo', sizeBytes: 2000 });
    expect(row!.rightsAffirmedAt).toBeInstanceOf(Date);
  });

  it('rejects files over the cap, the wrong type, or photos without a rights affirmation', async () => {
    const tooBig = await requestUpload('teammate', {
      purpose: 'post_image',
      ...photo,
      sizeBytes: 50 * 1024 * 1024,
    });
    const wrongType = await requestUpload('teammate', {
      purpose: 'resume',
      mimeType: 'text/html',
      sizeBytes: 2000,
    });
    const noRights = await requestUpload('teammate', {
      purpose: 'post_image',
      mimeType: 'image/png',
      sizeBytes: 2000,
    });
    expect([tooBig.statusCode, wrongType.statusCode, noRights.statusCode]).toEqual([400, 400, 400]);
  });

  it("only lets a child's parent upload their photo", async () => {
    const res = await requestUpload('teammate', {
      purpose: 'child_photo',
      childId,
      ...photo,
    });
    expect(res.statusCode).toBe(403);
  });

  it('fingerprints only the checked final copy when a PUT changes the upload key', async () => {
    const row = await startUpload('teammate', { purpose: 'post_image', ...photo });
    const finalBytes = sampleFile('image/jpeg', row.sizeBytes);
    const uploadBytes = finalBytes.slice();
    uploadBytes[uploadBytes.length - 1] = 42;
    const put = (body: Uint8Array) =>
      objects.set(row.storageKey, { contentType: row.mimeType, body });
    put(uploadBytes);
    const copy = storage.copy;
    vi.spyOn(storage, 'copy').mockImplementation(async (from, to) => {
      // The signed upload can be overwritten both before the copy and after it.
      put(finalBytes);
      const copied = await copy(from, to);
      put(uploadBytes);
      return copied;
    });

    expect((await complete('teammate', row.id)).statusCode).toBe(204);
    const ready = await rowOf(row.id);
    expect(ready.status).toBe('ready');
    const finalCopy = objects.get(ready.finalKey!);
    expect(finalCopy?.body).toEqual(finalBytes);
    const finalHash = createHash('sha256').update(finalCopy!.body).digest('hex');
    expect(ready.contentHash === finalHash).toBe(true);
  });

  it('will not complete until the file is in the bucket', async () => {
    const res = await requestUpload('teammate', {
      purpose: 'resume',
      mimeType: 'application/pdf',
      sizeBytes: 3000,
    });
    const { mediaId } = UploadResponse.parse(res.json());
    expect((await complete('teammate', mediaId)).statusCode).toBe(409);
  });
});

describe('completing an upload checks what landed in the bucket', () => {
  const resume = { purpose: 'resume', mimeType: 'application/pdf', sizeBytes: 3000 } as const;
  type Row = typeof media.$inferSelect;

  /** Puts `body` in the bucket for `row` as `contentType`, then tries to complete it. */
  const land = async (row: Row, body: Uint8Array, contentType: string = row.mimeType) => {
    objects.set(row.storageKey, { contentType, body });
    return complete('teammate', row.id);
  };

  /**
   * The upload was refused: the file is gone from the bucket (upload object and copy alike) and the
   * upload is still pending, with no final key.
   */
  const expectRefused = async (res: LightMyRequestResponse, row: Row) => {
    expect(res.statusCode).toBe(400);
    expect(objectsOf(row.id)).toEqual([]);
    expect(await rowOf(row.id)).toMatchObject({ status: 'pending', finalKey: null });
    expect((await view('teammate', row.id)).statusCode).toBe(404);
  };

  it('accepts a file of the signed type and size whose bytes are that type', async () => {
    const row = await startUpload('teammate', resume);
    const res = await land(row, sampleFile('application/pdf', 3000), 'application/PDF');
    expect(res.statusCode).toBe(204);
    expect((await rowOf(row.id)).status).toBe('ready');
    expect((await view('teammate', row.id)).statusCode).toBe(302);
  });

  it('refuses a file stored with a different content type, and deletes it', async () => {
    const row = await startUpload('teammate', resume);
    await expectRefused(await land(row, sampleFile('application/pdf', 3000), 'text/html'), row);
  });

  it('refuses a file of a different size, and deletes it', async () => {
    const row = await startUpload('teammate', resume);
    await expectRefused(await land(row, sampleFile('application/pdf', 2999)), row);
  });

  it('refuses a file whose bytes are not the claimed type, and deletes it', async () => {
    const row = await startUpload('teammate', { purpose: 'post_image', ...photo });
    const html = new Uint8Array(2000);
    html.set(bytes('<!doctype html><script>alert(1)</script>'));
    await expectRefused(await land(row, html), row);

    const pngAsJpeg = await startUpload('teammate', { purpose: 'post_image', ...photo });
    await expectRefused(await land(pngAsJpeg, sampleFile('image/png', 2000)), pngAsJpeg);
  });

  it('lets the client upload again after a refused file', async () => {
    const row = await startUpload('teammate', resume);
    await expectRefused(await land(row, new Uint8Array(3000)), row);
    expect((await land(row, sampleFile('application/pdf', 3000))).statusCode).toBe(204);
  });

  it('only lets the uploader complete it', async () => {
    const row = await startUpload('teammate', resume);
    objects.set(row.storageKey, {
      contentType: row.mimeType,
      body: sampleFile('application/pdf', 3000),
    });
    expect((await complete('outsider', row.id)).statusCode).toBe(404);
    expect((await rowOf(row.id)).status).toBe('pending');
  });
});

describe('only the checked copy is ever served', () => {
  const resume = { purpose: 'resume', mimeType: 'application/pdf', sizeBytes: 3000 } as const;
  type Row = typeof media.$inferSelect;
  const original = sampleFile('application/pdf', 3000);
  // Another file of the same type and size, which passes every check the original passed.
  const swapped = sampleFile('application/pdf', 3000);
  swapped.set(bytes('a different file'), 100);
  const html = new Uint8Array(3000);
  html.set(bytes('<!doctype html><script>alert(1)</script>'));

  /** A PUT to the upload's signed URL, which stays valid for minutes after completing. */
  const put = (row: Row, body: Uint8Array) =>
    objects.set(row.storageKey, { contentType: row.mimeType, body });

  /** The key GET /media/:id hands out a signed URL for. */
  const servedKey = async (mediaId: string) => {
    const res = await view('teammate', mediaId);
    expect(res.statusCode).toBe(302);
    return new URL(res.headers.location as string).pathname.slice(1);
  };

  it('copies the file to a final key no signed URL points at, and drops the upload object', async () => {
    const row = await startUpload('teammate', resume);
    put(row, original);
    expect((await complete('teammate', row.id)).statusCode).toBe(204);

    const { finalKey } = await rowOf(row.id);
    expect(finalKey).toMatch(new RegExp(`^files/resume/${row.id}/`));
    expect(finalKey).not.toBe(row.storageKey);
    expect(objectsOf(row.id)).toEqual([finalKey]);
    expect(await servedKey(row.id)).toBe(finalKey);
  });

  it('serves the same bytes after a PUT to the upload key once complete', async () => {
    const row = await startUpload('teammate', resume);
    put(row, original);
    expect((await complete('teammate', row.id)).statusCode).toBe(204);
    const { finalKey } = await rowOf(row.id);

    put(row, swapped);
    const served = await servedKey(row.id);
    expect(served).toBe(finalKey);
    expect(objects.get(served)!.body).toEqual(original);
  });

  it('runs every check on the copy, not on the upload object', async () => {
    const head = vi.spyOn(storage, 'head');
    const readStart = vi.spyOn(storage, 'readStart');
    const row = await startUpload('teammate', resume);
    put(row, original);
    expect((await complete('teammate', row.id)).statusCode).toBe(204);
    const { finalKey } = await rowOf(row.id);
    expect(head.mock.calls.map(([key]) => key)).toEqual([finalKey]);
    expect(readStart.mock.calls.map(([key]) => key)).toEqual([finalKey]);
  });

  it('serves the checked bytes even if the upload object changes right after the copy', async () => {
    const copy = storage.copy;
    vi.spyOn(storage, 'copy').mockImplementationOnce(async (from, to) => {
      const copied = await copy(from, to);
      objects.set(from, { contentType: 'application/pdf', body: html });
      return copied;
    });
    const row = await startUpload('teammate', resume);
    put(row, original);
    expect((await complete('teammate', row.id)).statusCode).toBe(204);
    expect(objects.get(await servedKey(row.id))!.body).toEqual(original);
  });

  it('refuses a copy that fails the checks, even if the upload object would pass', async () => {
    vi.spyOn(storage, 'copy').mockImplementationOnce(async (_from, to) => {
      objects.set(to, { contentType: 'application/pdf', body: html });
      return true;
    });
    const row = await startUpload('teammate', resume);
    put(row, original);
    expect((await complete('teammate', row.id)).statusCode).toBe(400);
    expect(objectsOf(row.id)).toEqual([]);
    expect(await rowOf(row.id)).toMatchObject({ status: 'pending', finalKey: null });
  });

  it('completing again neither copies again nor changes the final key', async () => {
    const copy = vi.spyOn(storage, 'copy');
    const row = await startUpload('teammate', resume);
    put(row, original);
    expect((await complete('teammate', row.id)).statusCode).toBe(204);
    const { finalKey } = await rowOf(row.id);

    put(row, swapped);
    expect((await complete('teammate', row.id)).statusCode).toBe(204);
    expect(copy).toHaveBeenCalledTimes(1);
    expect((await rowOf(row.id)).finalKey).toBe(finalKey);
    expect(objects.get(finalKey!)!.body).toEqual(original);
  });

  it('keeps one final copy when two completions race', async () => {
    const row = await startUpload('teammate', resume);
    put(row, original);
    const results = await Promise.all([complete('teammate', row.id), complete('teammate', row.id)]);
    expect(results.map((res) => res.statusCode)).toEqual([204, 204]);
    const { finalKey } = await rowOf(row.id);
    expect(objectsOf(row.id)).toEqual([finalKey]);
  });

  it('deletes both the upload object and the copy when the checks fail, and allows a retry', async () => {
    const copy = vi.spyOn(storage, 'copy');
    const row = await startUpload('teammate', resume);
    put(row, html);
    expect((await complete('teammate', row.id)).statusCode).toBe(400);
    const [[, attempted]] = copy.mock.calls as [[string, string]];
    expect(attempted).toMatch(new RegExp(`^files/resume/${row.id}/`));
    expect(objects.has(attempted)).toBe(false);
    expect(objects.has(row.storageKey)).toBe(false);
    expect(await rowOf(row.id)).toMatchObject({ status: 'pending', finalKey: null });

    put(row, original);
    expect((await complete('teammate', row.id)).statusCode).toBe(204);
    const { finalKey } = await rowOf(row.id);
    expect(finalKey).not.toBe(attempted);
    expect(objects.get(await servedKey(row.id))!.body).toEqual(original);
  });
});

describe('child photos through the access layer', () => {
  let photoId: string;
  beforeAll(async () => {
    photoId = await upload('parent', { purpose: 'child_photo', childId, ...photo });
  });

  it('becomes the child profile photo once complete', async () => {
    const [child] = await testDb.db.select().from(children).where(eq(children.id, childId));
    expect(child!.photoMediaId).toBe(photoId);
  });

  it('shows the photo to the parent and the team via a short-lived signed URL', async () => {
    for (const viewer of ['parent', 'teammate'] as const) {
      const res = await view(viewer, photoId);
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toContain('signature=get');
    }
  });

  it('hides the photo from anyone outside the team and family, staff included', async () => {
    expect((await view('outsider', photoId)).statusCode).toBe(404);
    expect((await view('staff', photoId)).statusCode).toBe(404);
  });

  it('does not serve an upload that was never completed', async () => {
    const res = await requestUpload('parent', {
      purpose: 'child_photo',
      childId,
      ...photo,
    });
    const { mediaId } = UploadResponse.parse(res.json());
    expect((await view('parent', mediaId)).statusCode).toBe(404);
  });
});

describe('staff takedown', () => {
  it('is staff only', async () => {
    const mediaId = await upload('teammate', { purpose: 'post_image', ...photo });
    const res = await app.inject({
      method: 'POST',
      url: `/staff/media/${mediaId}/takedown`,
      headers: as('teammate'),
    });
    expect(res.statusCode).toBe(403);
  });

  it('deletes the file, unlinks it from the child, and stops serving it', async () => {
    const mediaId = await upload('parent', {
      purpose: 'child_photo',
      childId,
      ...photo,
    });
    const { finalKey } = await rowOf(mediaId);
    expect(objects.has(finalKey!)).toBe(true);
    const res = await app.inject({
      method: 'POST',
      url: `/staff/media/${mediaId}/takedown`,
      headers: as('staff'),
    });
    expect(res.statusCode).toBe(204);

    const [after] = await testDb.db.select().from(media).where(eq(media.id, mediaId));
    expect(after!.status).toBe('taken_down');
    expect(objects.has(finalKey!)).toBe(false);
    expect(objectsOf(mediaId)).toEqual([]);
    const [child] = await testDb.db.select().from(children).where(eq(children.id, childId));
    expect(child!.photoMediaId).toBeNull();
    expect((await view('parent', mediaId)).statusCode).toBe(404);
  });
});

describe('team logos', () => {
  const logo = { mimeType: 'image/png', sizeBytes: 2000 } as const;
  const logoUpload = (name: Person, id = teamId) =>
    upload(name, { purpose: 'team_logo', teamId: id, ...logo });
  const teamLogoUrl = async (id = teamId) => {
    const res = await app.inject({
      method: 'GET',
      url: `/teams/${id}/members`,
      headers: as('staff'),
    });
    return res.statusCode === 200 ? (res.json().team.logoUrl as string | null) : undefined;
  };
  const removeLogo = (name: Person, id = teamId) =>
    app.inject({ method: 'DELETE', url: `/teams/${id}/logo`, headers: as(name) });

  it('is refused for anyone but staff and the team’s own coaches', async () => {
    for (const name of ['parent', 'teammate', 'outsider', 'rival'] as const) {
      const res = await requestUpload(name, { purpose: 'team_logo', teamId, ...logo });
      expect(res.statusCode).toBe(403);
    }
    // Outsiders learn nothing of the team (as for every team write); teammates are told no.
    expect((await removeLogo('rival')).statusCode).toBe(404);
    expect((await removeLogo('teammate')).statusCode).toBe(403);
    const unknown = await requestUpload('staff', {
      purpose: 'team_logo',
      teamId: '00000000-0000-4000-8000-000000000000',
      ...logo,
    });
    expect(unknown.statusCode).toBe(404);
    const anonymous = await app.inject({
      method: 'POST',
      url: '/uploads',
      payload: { purpose: 'team_logo', teamId, ...logo },
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it('takes images only, up to 2 MB: no SVG, no PDF, nothing bigger', async () => {
    for (const bad of [
      { mimeType: 'image/svg+xml', sizeBytes: 500 },
      { mimeType: 'application/pdf', sizeBytes: 500 },
      { mimeType: 'image/png', sizeBytes: 3 * 1024 * 1024 },
    ]) {
      const res = await requestUpload('staff', { purpose: 'team_logo', teamId, ...bad });
      expect(res.statusCode).toBe(400);
    }
    for (const mimeType of ['image/png', 'image/jpeg', 'image/webp']) {
      const res = await requestUpload('coach', {
        purpose: 'team_logo',
        teamId,
        mimeType,
        sizeBytes: 500,
      });
      expect(res.statusCode).toBe(201);
    }
  });

  it('is set by staff, served to any signed-in user, and replaced by a coach', async () => {
    expect(await teamLogoUrl()).toBeNull();
    const first = await logoUpload('staff');
    expect(await teamLogoUrl()).toBe(`http://localhost:3000/media/${first}`);
    const [team] = await testDb.db.select().from(teams).where(eq(teams.id, teamId));
    expect(team!.logoMediaId).toBe(first);

    // Branding, not personal data: a stranger and a rival coach both read it, through the media route.
    for (const name of ['outsider', 'rival', 'parent'] as const) {
      const res = await view(name, first);
      expect(res.statusCode).toBe(302);
    }
    expect((await app.inject({ method: 'GET', url: `/media/${first}` })).statusCode).toBe(401);

    // A coach replaces it: the new file is served, the old row and files are gone.
    const second = await logoUpload('coach');
    expect(await teamLogoUrl()).toBe(`http://localhost:3000/media/${second}`);
    expect(await testDb.db.select().from(media).where(eq(media.id, first))).toEqual([]);
    expect(objectsOf(first)).toEqual([]);
    expect(objectsOf(second)).toHaveLength(1);
    expect((await view('outsider', first)).statusCode).toBe(404);
  });

  it('shows up in team summaries everywhere they are built', async () => {
    const id = await logoUpload('coach');
    const expected = `http://localhost:3000/media/${id}`;
    const join = await app.inject({
      method: 'GET',
      url: `/teams?collegeId=${(await testDb.db.select().from(teams).where(eq(teams.id, teamId)))[0]!.collegeId}`,
      headers: as('outsider'),
    });
    expect(join.statusCode).toBe(200);
    const found = (join.json() as { id: string; logoUrl: string | null }[]).find(
      (t) => t.id === teamId,
    );
    expect(found?.logoUrl).toBe(expected);
    const staffList = await app.inject({
      method: 'GET',
      url: '/staff/teams',
      headers: as('staff'),
    });
    const listed = (staffList.json() as { id: string; logoUrl: string | null }[]).find(
      (t) => t.id === teamId,
    );
    expect(listed?.logoUrl).toBe(expected);
    const roster = await app.inject({
      method: 'GET',
      url: `/teams/${teamId}/members`,
      headers: as('coach'),
    });
    expect(roster.json().team.logoUrl).toBe(expected);
  });

  it('is removed by a coach or staff, and the avatar falls back', async () => {
    const id = await logoUpload('staff');
    const { finalKey } = await rowOf(id);
    expect((await removeLogo('coach')).statusCode).toBe(204);
    expect(await teamLogoUrl()).toBeNull();
    expect(await testDb.db.select().from(media).where(eq(media.id, id))).toEqual([]);
    expect(objects.has(finalKey!)).toBe(false);
    expect((await view('staff', id)).statusCode).toBe(404);
    // Removing when there is none is harmless.
    expect((await removeLogo('staff')).statusCode).toBe(204);
  });

  it('stops serving a logo staff take down', async () => {
    const id = await logoUpload('coach');
    const res = await app.inject({
      method: 'POST',
      url: `/staff/media/${id}/takedown`,
      headers: as('staff'),
    });
    expect(res.statusCode).toBe(204);
    expect(await teamLogoUrl()).toBeNull();
    expect((await view('parent', id)).statusCode).toBe(404);
  });

  it('refuses to complete for a coach removed from the team meanwhile', async () => {
    const row = await startUpload('coach', { purpose: 'team_logo', teamId, ...logo });
    objects.set(row.storageKey, {
      contentType: row.mimeType,
      body: sampleFile('image/png', row.sizeBytes),
    });
    const [coachRow] = await testDb.db
      .select()
      .from(users)
      .where(eq(users.email, 'coach@example.test'));
    await testDb.db.delete(memberships).where(eq(memberships.userId, coachRow!.id));
    expect((await complete('coach', row.id)).statusCode).toBe(403);
    expect(await teamLogoUrl()).toBeNull();
  });
});

describe('post photos through the access layer', () => {
  it('reads a refusal as missing, but lets a database failure surface', async () => {
    const photoId = await upload('teammate', { purpose: 'post_image', ...photo });
    const idOf = async (name: Person) =>
      (
        await testDb.db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, `${name}@example.test`))
      )[0]!.id;
    // An interest community the author and the outsider are in: members read its approved posts.
    const [open] = await testDb.db
      .insert(communities)
      .values({ kind: 'interest', name: 'Photo club', status: 'approved' })
      .returning();
    await testDb.db.insert(memberships).values([
      { userId: await idOf('teammate'), communityId: open!.id, source: 'signup' },
      { userId: await idOf('outsider'), communityId: open!.id, source: 'signup' },
    ]);
    const [post] = await testDb.db
      .insert(posts)
      .values({
        authorId: await idOf('teammate'),
        communityId: open!.id,
        type: 'photo',
        payload: { kind: 'post', text: 'Team photo', official: false },
        status: 'approved',
      })
      .returning();
    await testDb.db.insert(postImages).values({ postId: post!.id, mediaId: photoId, position: 0 });
    expect((await view('outsider', photoId)).statusCode).toBe(302);

    // Reading the post fails part-way (its reports can't be read): an error, not a quiet 404.
    await testDb.db.execute(sql.raw('alter table reports rename to reports_away'));
    try {
      expect((await view('outsider', photoId)).statusCode).toBe(500);
    } finally {
      await testDb.db.execute(sql.raw('alter table reports_away rename to reports'));
    }

    // A refusal (the post was removed) still looks like a missing file.
    await testDb.db.update(posts).set({ status: 'removed' }).where(eq(posts.id, post!.id));
    expect((await view('outsider', photoId)).statusCode).toBe(404);
  });
});
