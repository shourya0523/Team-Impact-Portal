import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  can,
  type FeatureFlags,
  IdParams,
  MediaLink,
  UploadRequest,
  UploadResponse,
} from '@team-impact/contracts';
import { ctxFor, readablePost } from '../community/rows';
import type { Db } from '../db/client';
import { children, communities, media, memberships, postImages, teams } from '../db/schema';
import { type Authenticate, type SessionUser, TWO_FACTOR_REQUIRED } from '../identity/session';
import type { Storage } from '../storage';
import { matchesSignature, SIGNATURE_BYTES } from '../storage/sniff';
import { httpError, type ZodTypeProvider } from '../zod';
import { realGuards, teamIdsOf } from './context';
import { blockedBetween, liveChild } from './profile-data';

const UPLOAD_URL_TTL_SECONDS = 5 * 60;
const READ_URL_TTL_SECONDS = 60;
/** A file read is per person and its signed link short-lived: no cache keeps either. */
const NO_STORE = 'private, no-store';

export interface MediaRoutesOptions {
  db: Db;
  storage: Storage;
  /** The real session check (identity/session.ts). */
  authenticate: Authenticate;
  /** The feature flags, for the read rules a post photo follows (its post's). */
  flags: FeatureFlags;
  /** The public API base (`deps.links.apiUrl`). */
  apiUrl: string;
}

type MediaRow = typeof media.$inferSelect;

/**
 * A guard's or `readablePost`'s refusal (`httpError` 401/403/404): the reader may not see it. A
 * database or other failure is not one and must not read as a missing file.
 */
const isRefusal = (error: unknown) => {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' && status >= 400 && status < 500;
};

/** `image/JPEG; charset=…` and `image/jpeg` are the same type. */
const baseType = (contentType: string | undefined) =>
  contentType?.split(';')[0]?.trim().toLowerCase();

/**
 * The one upload path (TI-111): ask for a signed URL, PUT the file to the private bucket, confirm.
 * Confirming copies the file to its final key and checks the copy; only that copy is ever served.
 * Reads go through GET /media/:id, the access layer, which hands out a short-lived signed URL.
 */
export const mediaRoutes = async (
  instance: FastifyInstance,
  { db, storage, authenticate, flags, apiUrl }: MediaRoutesOptions,
) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const guards = realGuards({ db, authenticate });

  const currentUser = async (request: FastifyRequest) => {
    const user = await authenticate(request);
    if (!user) throw httpError(401, 'Sign in first');
    if (user.twoFactorPending) {
      const { status, message, code } = TWO_FACTOR_REQUIRED;
      throw httpError(status, message, code);
    }
    return user;
  };

  const findMedia = async (id: string) => {
    const [row] = await db.select().from(media).where(eq(media.id, id));
    return row;
  };

  // Child photos are visible only to the child's team and family (PRD §2, §6). Everything else is
  // owner-only until the feature that shows it adds its own rule.
  const canView = async (user: SessionUser, row: MediaRow, request: FastifyRequest) => {
    // Team logos are branding, not personal data: every signed-in user who can see the team.
    if (row.purpose === 'team_logo') return Boolean(row.teamId);
    if (row.purpose === 'post_image') return readsPostPhoto(request, user, row);
    if (row.purpose !== 'child_photo') return row.ownerUserId === user.id;
    if (!row.childId) return false;
    // Gone with a deleted parent, as the child's profile is.
    const child = await liveChild(db, row.childId);
    if (!child) return false;
    if (child.parentUserId === user.id) return true;
    if (!child.teamId) return false;
    // Not across a block with the parent, as for the child's profile (`child.read`).
    if (await blockedBetween(db, user.id, child.parentUserId)) return false;
    // On the team: a member of the child's team community, any season.
    const [member] = await db
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(communities, eq(communities.id, memberships.communityId))
      .where(
        and(
          eq(communities.kind, 'team'),
          eq(communities.teamId, child.teamId),
          eq(memberships.userId, user.id),
        ),
      )
      .limit(1);
    return Boolean(member);
  };

  /**
   * Who sees a post photo. Before it's on a post: its owner. Once it is: exactly the post's
   * readers (`readablePost`: approved, or the author's own while held; never across a block, never
   * a team's to outsiders), so its owner too loses it with the post. Staff see every post photo,
   * since they moderate every post. A photo is on one post at most (`post_images.media_id`). Any
   * refusal reads as missing; any other failure is an error. The mock's `readsPostPhoto`.
   */
  const readsPostPhoto = async (request: FastifyRequest, user: SessionUser, row: MediaRow) => {
    const [onPost] = await db
      .select({ postId: postImages.postId })
      .from(postImages)
      .where(eq(postImages.mediaId, row.id));
    if (!onPost) return row.ownerUserId === user.id;
    try {
      const viewer = await guards.viewer(request);
      if (viewer.role === 'staff') return true;
      await readablePost(await ctxFor(db, viewer, flags, apiUrl), onPost.postId);
      return true;
    } catch (error) {
      if (isRefusal(error)) return false;
      throw error;
    }
  };

  /** Staff, and the coaches of this team: the same people who may edit it (`team.manage`). */
  const requireTeamManager = async (user: SessionUser, teamId: string) => {
    const actor = {
      id: user.id,
      role: user.userType,
      teamIds: await teamIdsOf(db, user.id),
      companyId: null,
    };
    if (!can(actor, 'team.manage', { teamId })) {
      throw httpError(403, 'Only this team’s coaches can change its logo');
    }
  };

  /** Deletes a media row and its files (used for replaced and removed team logos). */
  const dropMedia = async (mediaId: string, request: FastifyRequest) => {
    const old = await findMedia(mediaId);
    if (!old) return;
    await db.delete(media).where(eq(media.id, mediaId));
    try {
      await Promise.all([
        storage.delete(old.storageKey),
        ...(old.finalKey ? [storage.delete(old.finalKey)] : []),
      ]);
    } catch (error) {
      request.log.warn({ err: error, mediaId }, 'Could not delete the old logo files');
    }
  };

  app.post(
    '/uploads',
    { schema: { body: UploadRequest, response: { 201: UploadResponse } } },
    async (request, reply) => {
      const user = await currentUser(request);
      const body = request.body;

      const childId = body.purpose === 'child_photo' ? body.childId : null;
      if (childId) {
        const [child] = await db
          .select({ id: children.id })
          .from(children)
          .where(and(eq(children.id, childId), eq(children.parentUserId, user.id)));
        if (!child) throw httpError(403, 'Only the child’s parent can upload their photo');
      }

      const teamId = body.purpose === 'team_logo' ? body.teamId : null;
      if (teamId) {
        const [team] = await db.select({ id: teams.id }).from(teams).where(eq(teams.id, teamId));
        if (!team) throw httpError(404, 'No such team');
        await requireTeamManager(user, teamId);
      }

      const id = randomUUID();
      const storageKey = `${body.purpose}/${id}`;
      await db.insert(media).values({
        id,
        ownerUserId: user.id,
        purpose: body.purpose,
        childId,
        teamId,
        storageKey,
        mimeType: body.mimeType,
        sizeBytes: body.sizeBytes,
        rightsAffirmedAt: 'rightsAffirmed' in body ? new Date() : null,
      });

      const { url, headers } = await storage.presignPut(
        storageKey,
        { contentType: body.mimeType, byteSize: body.sizeBytes },
        UPLOAD_URL_TTL_SECONDS,
      );
      return reply.code(201).send({
        mediaId: id,
        url,
        method: 'PUT',
        headers,
        expiresAt: new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString(),
      });
    },
  );

  app.post('/uploads/:id/complete', { schema: { params: IdParams } }, async (request, reply) => {
    const user = await currentUser(request);
    const row = await findMedia(request.params.id);
    if (!row || row.ownerUserId !== user.id || row.status === 'taken_down') {
      throw httpError(404, 'Upload not found');
    }
    // A photo of a child who is gone (a withdrawn or declined join request's waiting child) has
    // no child left: no copy is made that nobody could ever read.
    if (row.purpose === 'child_photo' && !row.childId) throw httpError(404, 'Upload not found');

    // A coach removed from the team since asking for the URL can no longer set its logo.
    if (row.teamId && row.status === 'pending') await requireTeamManager(user, row.teamId);

    // Already complete: nothing is copied again and the final key stays as it is.
    if (row.status === 'ready') return reply.code(204).send();

    // The signed PUT URL for storage_key stays valid for minutes after this, so the bytes there can
    // still change. Copy them to a fresh key no signed URL ever pointed at, check the copy, and
    // serve only the copy: what was checked is exactly what is served.
    const finalKey = `files/${row.purpose}/${row.id}/${randomUUID()}`;
    if (!(await storage.copy(row.storageKey, finalKey))) {
      throw httpError(409, 'The file has not been uploaded yet');
    }
    // The signed PUT pins type and size, but check what actually landed before trusting it, and
    // that its bytes really are the type it claims. Anything else is deleted (both copies); the
    // upload stays pending, so the client may PUT again while the signed URL lasts.
    const object = await storage.head(finalKey);
    const firstBytes =
      object && object.byteSize > 0 ? await storage.readStart(finalKey, SIGNATURE_BYTES) : null;
    if (
      !object ||
      baseType(object.contentType) !== row.mimeType ||
      object.byteSize !== row.sizeBytes ||
      !firstBytes ||
      !matchesSignature(row.mimeType, firstBytes)
    ) {
      await Promise.all([storage.delete(finalKey), storage.delete(row.storageKey)]);
      throw httpError(400, 'The uploaded file isn’t the file that was signed for');
    }

    let contentHash: string | null = null;
    if (row.purpose === 'post_image') {
      try {
        contentHash = createHash('sha256')
          .update(await storage.read(finalKey))
          .digest('hex');
      } catch (error) {
        await storage.delete(finalKey);
        throw error;
      }
    }

    // Only a still-pending upload takes the key, so a concurrent completion can't replace it.
    let replacedLogo: string | null = null;
    const completed = await db.transaction(async (tx) => {
      // The child first, then the photo: the same order as deleting waiting children
      // (waiting-children.ts), so the two can't deadlock. A child deleted since the read above
      // (its photo detached) leaves nothing to complete.
      if (row.childId) {
        const [child] = await tx
          .select({ id: children.id })
          .from(children)
          .where(eq(children.id, row.childId))
          .for('update');
        if (!child) return false;
      }
      const [updated] = await tx
        .update(media)
        .set({ status: 'ready', finalKey, contentHash })
        .where(
          and(
            eq(media.id, row.id),
            eq(media.status, 'pending'),
            ...(row.childId ? [eq(media.childId, row.childId)] : []),
          ),
        )
        .returning({ id: media.id });
      if (!updated) return false;
      if (row.childId) {
        await tx.update(children).set({ photoMediaId: row.id }).where(eq(children.id, row.childId));
      }
      if (row.teamId) {
        const [current] = await tx
          .select({ logoMediaId: teams.logoMediaId })
          .from(teams)
          .where(eq(teams.id, row.teamId));
        if (!current) return false;
        await tx.update(teams).set({ logoMediaId: row.id }).where(eq(teams.id, row.teamId));
        replacedLogo = current.logoMediaId;
      }
      return true;
    });
    if (!completed) {
      // Another request completed it (or staff took it down) first: drop this copy, keep theirs.
      await storage.delete(finalKey);
      const now = await findMedia(row.id);
      if (now?.status !== 'ready') throw httpError(404, 'Upload not found');
      return reply.code(204).send();
    }

    // The upload object is no longer needed. If deleting it fails the upload is still complete;
    // account erasure deletes storage_key too, so nothing is left behind for good.
    try {
      await storage.delete(row.storageKey);
    } catch (error) {
      request.log.warn({ err: error, mediaId: row.id }, 'Could not delete the upload object');
    }
    // The logo this one replaced is no longer served: delete its files and row.
    if (replacedLogo && replacedLogo !== row.id) await dropMedia(replacedLogo, request);
    return reply.code(204).send();
  });

  /** The checked copy's key of a file `request`'s user may see; anything else reads as missing. */
  const readableKey = async (request: FastifyRequest<{ Params: { id: string } }>) => {
    const user = await currentUser(request);
    const row = await findMedia(request.params.id);
    // Pending, taken-down and off-limits files all look the same as missing ones.
    if (!row || row.status !== 'ready' || !row.finalKey || !(await canView(user, row, request))) {
      throw httpError(404, 'File not found');
    }
    // Always the checked copy, never the upload key a signed PUT may still write to.
    return row.finalKey;
  };

  app.get('/media/:id', { schema: { params: IdParams } }, async (request, reply) => {
    reply.header('cache-control', NO_STORE);
    const url = await storage.presignGet(await readableKey(request), READ_URL_TTL_SECONDS);
    return reply.redirect(url, 302);
  });

  app.get(
    '/media/:id/link',
    { schema: { params: IdParams, response: { 200: MediaLink } } },
    async (request, reply) => {
      reply.header('cache-control', NO_STORE);
      const key = await readableKey(request);
      return {
        url: await storage.presignGet(key, READ_URL_TTL_SECONDS),
        expiresAt: new Date(Date.now() + READ_URL_TTL_SECONDS * 1000).toISOString(),
      };
    },
  );

  app.post(
    '/staff/media/:id/takedown',
    { schema: { params: IdParams } },
    async (request, reply) => {
      const user = await currentUser(request);
      if (user.userType !== 'staff') throw httpError(403, 'Not available for your role');
      const row = await findMedia(request.params.id);
      if (!row) throw httpError(404, 'File not found');

      // The final key as the update sees it, in case a completion landed since the read above.
      let finalKey = row.finalKey;
      if (row.status !== 'taken_down') {
        finalKey = await db.transaction(async (tx) => {
          // Children before media, the lock order everywhere (deleteWaitingChildren and completion
          // lock a child, then its photo): the other way round, they can deadlock on one photo.
          // Lock the upload's own child even before it links the photo: an update that matches no
          // row locks nothing, so a completion could link it after the clear below.
          if (row.childId) {
            await tx
              .select({ id: children.id })
              .from(children)
              .where(eq(children.id, row.childId))
              .for('update');
          }
          await tx
            .update(children)
            .set({ photoMediaId: null })
            .where(eq(children.photoMediaId, row.id));
          const [updated] = await tx
            .update(media)
            .set({ status: 'taken_down', takenDownAt: new Date() })
            .where(eq(media.id, row.id))
            .returning({ finalKey: media.finalKey });
          await tx.update(teams).set({ logoMediaId: null }).where(eq(teams.logoMediaId, row.id));
          await tx.delete(postImages).where(eq(postImages.mediaId, row.id));
          return updated?.finalKey ?? null;
        });
      }
      // Always delete, so retrying a takedown whose delete failed still removes the file. Both
      // keys: the served copy, and the upload object a signed PUT may have written again.
      await Promise.all([
        storage.delete(row.storageKey),
        ...(finalKey ? [storage.delete(finalKey)] : []),
      ]);
      return reply.code(204).send();
    },
  );
};
