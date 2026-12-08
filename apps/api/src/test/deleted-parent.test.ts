// A deleted parent's children disappear at once (docs/account-deletion.md): the database keeps
// the rows for 30 days before erasing them, but nothing of the child may reach anyone in that time,
// not their profile, not their photo, not a report preview. The same on both backends.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import * as schema from '../db/schema';
import { CHILDREN, id, USERS } from '../mock/fixtures';
import { type BackendApp, describeBackends } from './backends';

const MATEO = CHILDREN[0]!.id; // Lisa's son, on the soccer team
const SOCCER = id(201); // the coach's team

/** A finished photo of Mateo, uploaded by Lisa, as if she had gone through the upload flow. */
const seedMateoPhoto = async (app: BackendApp): Promise<string> => {
  const mediaId = randomUUID();
  if (app.world) {
    app.world.uploads.push({
      id: mediaId,
      token: randomUUID(),
      ownerId: USERS.lisa.id,
      purpose: 'child_photo',
      childId: MATEO,
      teamId: null,
      mimeType: 'image/jpeg',
      sizeBytes: 4,
      rightsAffirmedAt: new Date().toISOString(),
      status: 'ready',
      contentHash: null,
      expiresAt: 0,
      bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    });
    app.world.children.find((c) => c.id === MATEO)!.photoUrl = `http://localhost/media/${mediaId}`;
    return mediaId;
  }
  const db = app.db!.db;
  await db.insert(schema.media).values({
    id: mediaId,
    ownerUserId: USERS.lisa.id,
    purpose: 'child_photo',
    status: 'ready',
    childId: MATEO,
    storageKey: `child_photo/${mediaId}`,
    finalKey: `files/child_photo/${mediaId}/final`,
    mimeType: 'image/jpeg',
    sizeBytes: 4,
    rightsAffirmedAt: new Date(),
  });
  await db
    .update(schema.children)
    .set({ photoMediaId: mediaId })
    .where(eq(schema.children.id, MATEO));
  return mediaId;
};

describeBackends(
  ['uploads', 'profiles', 'safety', 'join', 'team'],
  'a deleted parent’s child disappears at once',
  (h) => {
    it('hides the child’s photo, profile and report target from teammates', async () => {
      const app = await h.start();
      const photo = await seedMateoPhoto(app);
      const lisa = await app.signInAs('parent');
      const coach = await app.signInAs('coach');
      const mark = await app.signInAs(USERS.mark); // another parent on the team

      // Before: the team sees Mateo and his photo.
      for (const teammate of [coach, mark]) {
        // The mock serves the file itself; the real API redirects to a signed bucket URL.
        expect((await teammate.get(`/media/${photo}`)).status).toBe(app.world ? 200 : 302);
        expect((await teammate.get(`/profiles/${MATEO}`)).status).toBe(200);
      }

      expect((await lisa.delete('/me')).status).toBe(204);

      // After: gone for everyone, the same answer as a child who never existed.
      for (const teammate of [coach, mark]) {
        const file = await teammate.get(`/media/${photo}`);
        expect(file.status).toBe(404);
        expect(file.body.error.message).toBe('File not found');
        expect((await teammate.get(`/profiles/${MATEO}`)).status).toBe(404);
        const report = await teammate.post('/reports', {
          target: { kind: 'profile', id: MATEO },
          reason: 'other',
        });
        expect(report.status).toBe(404);
      }
    });

    /** Rosa, a new parent, asks to join the coach's team with her daughter; the coach sees it. */
    const waitingRequest = async () => {
      const app = await h.start();
      const rosa = await app.signInAs('parent', { newcomer: true });
      const coach = await app.signInAs('coach');
      const birth = new Date();
      birth.setUTCFullYear(birth.getUTCFullYear() - 8);
      const asked = await rosa.post('/join-requests', {
        role: 'parent',
        teamId: SOCCER,
        relationship: 'parent',
        children: [
          { firstName: 'Lucia', lastInitial: 'D', birthDate: birth.toISOString().slice(0, 10) },
        ],
      });
      expect(asked.status).toBe(201);
      const requestId = asked.body.id as string;
      const waiting = async () =>
        ((await coach.get(`/teams/${SOCCER}/join-requests`)).body as { id: string }[]).map(
          (r) => r.id,
        );
      const pendingCount = async () =>
        (await coach.get(`/teams/${SOCCER}/members`)).body.pendingRequestCount as number;
      expect(await waiting()).toContain(requestId);
      return { app, rosa, coach, requestId, waiting, pendingCount };
    };

    /** What the coach sees once Rosa is gone: no request, one fewer to decide, nothing to approve. */
    const expectGone = async ({
      coach,
      requestId,
      waiting,
      pendingCount,
      before,
    }: Awaited<ReturnType<typeof waitingRequest>> & { before: number }) => {
      expect(await waiting()).not.toContain(requestId);
      expect(await pendingCount()).toBe(before - 1);
      const approve = await coach.post(`/join-requests/${requestId}/decision`, {
        decision: 'approve',
      });
      expect(approve.status).toBe(404);
      expect(approve.body.error.message).toBe('No such request');
    };

    it('withdraws their waiting join request, children and all, when they delete their account', async () => {
      const r = await waitingRequest();
      const before = await r.pendingCount();
      expect((await r.rosa.delete('/me')).status).toBe(204);
      await expectGone({ ...r, before });
      // Really gone, not just hidden: the request and the waiting child are deleted.
      if (r.app.world) {
        expect(r.app.world.joinRequests.some((x) => x.id === r.requestId)).toBe(false);
        expect(r.app.world.children.some((c) => c.firstName === 'Lucia')).toBe(false);
      } else {
        const db = r.app.db!.db;
        const requests = await db
          .select()
          .from(schema.joinRequests)
          .where(eq(schema.joinRequests.id, r.requestId));
        expect(requests).toEqual([]);
        const kids = await db
          .select()
          .from(schema.children)
          .where(eq(schema.children.parentUserId, USERS.rosa.id));
        expect(kids).toEqual([]);
      }
    });

    // An account deleted with its request still in the table (before withdrawing on delete
    // existed, or a request that slipped in): the reads must hide it too. Only the database keeps
    // a deleted account's rows; the mock drops everything at once.
    (h.backend === 'real' ? it : it.skip)(
      'hides a deleted parent’s request that was never withdrawn, and it can’t be approved',
      async () => {
        const r = await waitingRequest();
        const before = await r.pendingCount();
        await r.app
          .db!.db.update(schema.users)
          .set({ deletedAt: new Date() })
          .where(eq(schema.users.id, USERS.rosa.id));
        await expectGone({ ...r, before });
      },
    );

    it('won’t take a deleted parent off the team, nor hand back their children', async () => {
      const app = await h.start();
      const lisa = await app.signInAs('parent');
      const coach = await app.signInAs('coach');
      expect((await lisa.delete('/me')).status).toBe(204);
      const res = await coach.delete(`/teams/${SOCCER}/members/${USERS.lisa.id}`);
      expect(res.status).toBe(404);
      expect(res.text).not.toContain(MATEO);
      expect(res.text).not.toContain('Mateo');
    });
  },
);

/** A photo of Rosa's waiting daughter, as if uploaded while the request waited. */
const seedWaitingPhoto = async (app: BackendApp, status: 'ready' | 'pending' = 'ready') => {
  const db = app.db!.db;
  const [child] = await db
    .select({ id: schema.children.id })
    .from(schema.children)
    .where(eq(schema.children.parentUserId, USERS.rosa.id));
  const mediaId = randomUUID();
  await db.insert(schema.media).values({
    id: mediaId,
    ownerUserId: USERS.rosa.id,
    purpose: 'child_photo',
    status,
    childId: child!.id,
    storageKey: `child_photo/${mediaId}`,
    finalKey: status === 'ready' ? `files/child_photo/${mediaId}/final` : null,
    mimeType: 'image/jpeg',
    sizeBytes: 4,
    rightsAffirmedAt: new Date(),
  });
  return mediaId;
};

// Withdrawn and declined requests delete their waiting children. A photo uploaded for one must
// stay a row the parent owns: the media.child_id cascade would drop the row and leave the file in
// the bucket for good, since the account erase finds files through their rows. Database only.
describeBackends(['join', 'team', 'uploads'], 'a waiting child’s photo outlives the child', (h) => {
  const ask = async (status: 'ready' | 'pending' = 'ready') => {
    const app = await h.start();
    const rosa = await app.signInAs('parent', { newcomer: true });
    const birth = new Date();
    birth.setUTCFullYear(birth.getUTCFullYear() - 8);
    const asked = await rosa.post('/join-requests', {
      role: 'parent',
      teamId: SOCCER,
      relationship: 'parent',
      children: [
        { firstName: 'Lucia', lastInitial: 'D', birthDate: birth.toISOString().slice(0, 10) },
      ],
    });
    expect(asked.status).toBe(201);
    return {
      app,
      rosa,
      requestId: asked.body.id as string,
      photo: await seedWaitingPhoto(app, status),
    };
  };

  const expectKept = async (app: BackendApp, photo: string) => {
    const [row] = await app.db!.db.select().from(schema.media).where(eq(schema.media.id, photo));
    expect(row).toMatchObject({ ownerUserId: USERS.rosa.id, childId: null });
  };

  (h.backend === 'real' ? it : it.skip)('when the parent withdraws the request', async () => {
    const { app, rosa, photo } = await ask();
    expect((await rosa.delete(`/teams/${SOCCER}/join-request`)).status).toBe(204);
    await expectKept(app, photo);
  });

  (h.backend === 'real' ? it : it.skip)('when the coach declines it', async () => {
    const { app, requestId, photo } = await ask();
    const coach = await app.signInAs('coach');
    const res = await coach.post(`/join-requests/${requestId}/decision`, { decision: 'decline' });
    expect(res.status).toBe(200);
    await expectKept(app, photo);
  });

  (h.backend === 'real' ? it : it.skip)(
    'won’t complete an upload for a waiting child who is gone',
    async () => {
      const { app, rosa, requestId, photo } = await ask('pending');
      // The file is in the bucket, as the parent's PUT left it: only the gone child stops it.
      app.bucket!.set(`child_photo/${photo}`, {
        contentType: 'image/jpeg',
        body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
      });
      const coach = await app.signInAs('coach');
      const res = await coach.post(`/join-requests/${requestId}/decision`, {
        decision: 'decline',
      });
      expect(res.status).toBe(200);
      const complete = await rosa.post(`/uploads/${photo}/complete`);
      expect(complete.status).toBe(404);
      expect(complete.body.error.message).toBe('Upload not found');
      expect([...app.bucket!.keys()].filter((k) => k.startsWith('files/'))).toEqual([]);
    },
  );
});
