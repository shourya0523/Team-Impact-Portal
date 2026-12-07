// A deleted parent's children disappear at once (docs/account-deletion.md): the database keeps
// the rows for 30 days before erasing them, but nothing of the child may reach anyone in that time,
// not their profile, not their photo, not a report preview. The same on both backends.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import * as schema from '../db/schema';
import { CHILDREN, id, USERS } from '../mock/fixtures';
import { deleteAccount } from '../mock/safety';
import type { Agent } from './agents';
import { type BackendApp, describeBackends } from './backends';

const MATEO = CHILDREN[0]!.id; // Lisa's son, on the soccer team
const SOCCER = id(201); // the coach's team

/** A finished photo of Mateo, uploaded by Lisa, as if she had gone through the upload flow. */
const seedMateoPhoto = async (app: BackendApp): Promise<string> => {
  const mediaId = randomUUID();
  if (app.world) {
    app.world.uploads.push({
      id: mediaId,
      ownerId: USERS.lisa.id,
      purpose: 'child_photo',
      childId: MATEO,
      teamId: null,
      mimeType: 'image/jpeg',
      sizeBytes: 4,
      rightsAffirmedAt: new Date().toISOString(),
      status: 'ready',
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

    // Through DELETE /me, which withdraws the request; and an account marked deleted with its
    // request still in the table (deleted before withdrawing existed), which the reads must hide.
    for (const [how, remove] of [
      [
        'when they delete their account',
        async (_app: BackendApp, rosa: Agent) => {
          expect((await rosa.delete('/me')).status).toBe(204);
        },
      ],
      [
        'even if the request was never withdrawn',
        async (app: BackendApp) => {
          if (app.world)
            expect(deleteAccount(app.world, app.world.user(USERS.rosa.id)!)).toBeNull();
          else
            await app
              .db!.db.update(schema.users)
              .set({ deletedAt: new Date() })
              .where(eq(schema.users.id, USERS.rosa.id));
        },
      ],
    ] as const) {
      it(`hides their waiting join request from the coach ${how}, and it can’t be approved`, async () => {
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
        expect(await waiting()).toContain(requestId);
        const before = (await coach.get(`/teams/${SOCCER}/members`)).body.pendingRequestCount;

        await remove(app, rosa);

        expect(await waiting()).not.toContain(requestId);
        expect((await coach.get(`/teams/${SOCCER}/members`)).body.pendingRequestCount).toBe(
          before - 1,
        );
        const approve = await coach.post(`/join-requests/${requestId}/decision`, {
          decision: 'approve',
        });
        expect(approve.status).toBe(404);
        expect(approve.body.error.message).toBe('No such request');
      });
    }
  },
);
