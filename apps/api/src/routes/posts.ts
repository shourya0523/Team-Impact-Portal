import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  canCommentIn,
  canPostIn,
  Comment,
  CreateCommentRequest,
  DUPLICATE_PHOTO_MESSAGE,
  IdParams,
  NewPostRequest,
  Post,
  POST_PHOTO_REFUSED,
} from '@team-impact/contracts';
import { hasDuplicatePhotoContent } from '../community/post-images';
import { BLOCKED_MESSAGE, screenNew, settleScreen, statusOf } from '../community/publish';
import {
  authorFactsOf,
  type Ctx,
  ctxFor,
  moderationOf,
  readablePost,
  readsItem,
  reportedBy,
  seenCommunity,
  shapeCommunity,
  viewOfPost,
} from '../community/rows';
import { comments, media, postImages, posts, reactions, users } from '../db/schema';
import { track } from '../events-log';
import { ALLOWED, holdEverything, worstVerdict } from '../moderation';
import { skipsScreening } from '../policy';
import type { ZodApp } from '../zod';
import { GUARD_MESSAGES, httpError } from './context';
import type { RealRouteDeps } from './deps';

/** How long the moderation screen's link to a new post's photo works. */
const SCREEN_URL_TTL_SECONDS = 5 * 60;

/**
 * Real routes for posts, comments and rallies (migration phase 5, docs/real-api-migration.md).
 * Everything new is screened before it appears, except staff's. Twin of
 * `src/mock/routes/posts.ts`: same paths, contracts, status codes and messages. Rallies are
 * `reactions` of kind `like`, counted in `posts.like_count` in the same transaction.
 */
export const registerPostRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, flags, guards, screen, storage } = deps;
  const ctxOf = async (request: FastifyRequest) =>
    ctxFor(db, await guards.viewer(request), flags, deps.links.apiUrl);

  /** Look up the author’s unclaimed, finished uploads and return them in request order. */
  const ownPostPhotos = async (
    exec: Pick<typeof db, 'select'>,
    authorId: string,
    ids: string[],
    { lock = false } = {},
  ) => {
    if (!ids.length) return [];
    if (!storage) return null;
    const query = exec
      .select({ id: media.id, finalKey: media.finalKey, contentHash: media.contentHash })
      .from(media)
      .where(
        and(
          inArray(media.id, ids),
          eq(media.ownerUserId, authorId),
          eq(media.purpose, 'post_image'),
          eq(media.status, 'ready'),
          isNotNull(media.finalKey),
        ),
      )
      .orderBy(asc(media.id));
    const rows = lock ? await query.for('update') : await query;
    if (rows.length !== ids.length) return null;

    // Read claims in a separate statement after taking the locks, so this sees posts that
    // committed while the lock query was waiting.
    const [used] = await exec
      .select({ id: postImages.mediaId })
      .from(postImages)
      .where(inArray(postImages.mediaId, ids))
      .limit(1);
    if (used) return null;
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.map((id) => {
      const row = byId.get(id)!;
      return { id, finalKey: row.finalKey!, contentHash: row.contentHash };
    });
  };

  /** Rallies and comments only go on approved posts. */
  const approvedPost = async (ctx: Ctx, postId: string) => {
    const found = await readablePost(ctx, postId);
    if (found.p.status !== 'approved') throw httpError(409, 'This post is waiting for review');
    return found;
  };

  app.post(
    '/communities/:id/posts',
    { schema: { params: IdParams, body: NewPostRequest, response: { 201: Post } } },
    async (request, reply) => {
      const ctx = await ctxOf(request);
      const s = await seenCommunity(ctx, request.params.id);
      // Only its creator and staff see a held community, so saying so gives nothing away.
      if (s.row.status !== 'approved') {
        throw httpError(409, 'This community is waiting for review');
      }
      if (!canPostIn(ctx.viewer.role, await shapeCommunity(ctx, s))) {
        throw httpError(403, 'You can’t post in this community');
      }
      // Always a plain post, staff's in Team Impact too: announcements come only from the portal
      // (`POST /staff/announcements`, TI-146). Not official either.
      // A photo is only ever the author's own upload, served by this API (`GET /media/:id`): a link
      // elsewhere could be swapped after moderation and would tell that site who reads the post.
      const { text, imageMediaIds = [] } = request.body;
      const ids = imageMediaIds.map((id) => id.toLowerCase());
      const photos = await ownPostPhotos(db, ctx.viewer.id, ids);
      if (!photos) throw httpError(400, POST_PHOTO_REFUSED);
      if (hasDuplicatePhotoContent(photos)) throw httpError(400, DUPLICATE_PHOTO_MESSAGE);

      // The screen sees each checked copy through a short-lived link. If any link fails, hold
      // the post without sending a partial gallery.
      let verdict = ALLOWED;
      if (!skipsScreening(ctx.viewer.role)) {
        const screenUrls = await Promise.all(
          photos.map(async ({ finalKey }) => storage!.presignGet(finalKey, SCREEN_URL_TTL_SECONDS)),
        ).catch(() => null);
        verdict = screenUrls
          ? worstVerdict(
              await Promise.all(
                (screenUrls.length ? screenUrls : [null]).map((imageUrl) =>
                  screenNew(screen, ctx.viewer.role, { text, imageUrl }),
                ),
              ),
            )
          : await holdEverything({ text });
      }

      const id = await db.transaction(async (tx) => {
        let claims = photos;
        if (photos.length) {
          // The post's author FK needs a user lock. Take it before the media locks, like erasure.
          const [author] = await tx
            .select({ id: users.id })
            .from(users)
            .where(and(eq(users.id, ctx.viewer.id), isNull(users.deletedAt)))
            .for('share');
          if (!author) throw httpError(400, POST_PHOTO_REFUSED);

          const still = await ownPostPhotos(tx, ctx.viewer.id, ids, { lock: true });
          if (!still || still.some((photo, i) => photo.finalKey !== photos[i]!.finalKey)) {
            throw httpError(400, POST_PHOTO_REFUSED);
          }
          if (hasDuplicatePhotoContent(still)) throw httpError(400, DUPLICATE_PHOTO_MESSAGE);
          claims = still;
        }
        const [created] = await tx
          .insert(posts)
          .values({
            authorId: ctx.viewer.id,
            communityId: s.row.id,
            type: claims.length ? 'photo' : 'text',
            payload: { kind: 'post', text, official: false },
            status: statusOf(verdict),
          })
          .returning({ id: posts.id });
        if (claims.length) {
          await tx.insert(postImages).values(
            claims.map(({ id, contentHash }, position) => ({
              postId: created!.id,
              mediaId: id,
              position,
              contentHash,
            })),
          );
        }
        await settleScreen(tx, flags, { kind: 'post', id: created!.id }, text, verdict);
        return created!.id;
      });
      if (verdict.outcome === 'block') throw httpError(422, BLOCKED_MESSAGE);
      await track(db, ctx.viewer.id, {
        name: 'post.created',
        properties: { postId: id, kind: 'post' },
      });
      return reply.status(201).send(await viewOfPost(ctx, await readablePost(ctx, id)));
    },
  );

  app.get(
    '/posts/:id',
    { schema: { params: IdParams, response: { 200: Post } } },
    async (request) => {
      const ctx = await ctxOf(request);
      return viewOfPost(ctx, await readablePost(ctx, request.params.id));
    },
  );

  app.get(
    '/posts/:id/comments',
    { schema: { params: IdParams, response: { 200: z.array(Comment) } } },
    async (request) => {
      const ctx = await ctxOf(request);
      const { p, s } = await readablePost(ctx, request.params.id);
      const rows = await db
        .select()
        .from(comments)
        .where(eq(comments.postId, p.id))
        .orderBy(asc(comments.createdAt), asc(comments.id));
      const [authors, reported] = await Promise.all([
        authorFactsOf(
          ctx,
          rows.map((k) => k.authorId),
        ),
        reportedBy(
          db,
          ctx.viewer.id,
          rows.map((k) => k.id),
        ),
      ]);
      // Approved, plus the viewer's own while held; a teen's only in their team; blocks and the
      // viewer's own reports hide comments too.
      return rows
        .map((k) => ({ ...k, moderation: moderationOf(k.status) }))
        .filter((k) => readsItem(ctx, k, s.row, authors, reported))
        .map((k) => ({
          id: k.id,
          postId: k.postId,
          author: authors.get(k.authorId)!.summary,
          text: k.body,
          moderation: k.moderation,
          createdAt: k.createdAt.toISOString(),
        }));
    },
  );

  app.post(
    '/posts/:id/comments',
    { schema: { params: IdParams, body: CreateCommentRequest, response: { 201: Comment } } },
    async (request, reply) => {
      const ctx = await ctxOf(request);
      const { p, s } = await approvedPost(ctx, request.params.id);
      if (!canCommentIn(ctx.viewer.role, s.row.kind))
        throw httpError(403, 'You can’t comment here');
      const { text } = request.body;
      const verdict = await screenNew(screen, ctx.viewer.role, { text });
      const created = await db.transaction(async (tx) => {
        const [k] = await tx
          .insert(comments)
          .values({ postId: p.id, authorId: ctx.viewer.id, body: text, status: statusOf(verdict) })
          .returning();
        await settleScreen(tx, flags, { kind: 'comment', id: k!.id }, text, verdict);
        return k!;
      });
      if (verdict.outcome === 'block') throw httpError(422, BLOCKED_MESSAGE);
      const [me] = (await authorFactsOf(ctx, [ctx.viewer.id])).values();
      return reply.status(201).send({
        id: created.id,
        postId: p.id,
        author: me!.summary,
        text: created.body,
        moderation: moderationOf(created.status),
        createdAt: created.createdAt.toISOString(),
      });
    },
  );

  const rally = async (request: FastifyRequest<{ Params: { id: string } }>, on: boolean) => {
    const ctx = await ctxOf(request);
    const found = await approvedPost(ctx, request.params.id);
    // Recruiters read Team Impact and official communities; they don't react in them.
    if (ctx.viewer.role === 'recruiter') throw httpError(403, GUARD_MESSAGES.role);
    const mine = and(
      eq(reactions.postId, found.p.id),
      eq(reactions.userId, ctx.viewer.id),
      eq(reactions.kind, 'like'),
    );
    await db.transaction(async (tx) => {
      // Counts once per person: the counter moves only when a reaction row really comes or goes.
      const changed = on
        ? await tx
            .insert(reactions)
            .values({ postId: found.p.id, userId: ctx.viewer.id, kind: 'like' })
            .onConflictDoNothing()
            .returning({ id: reactions.id })
        : await tx.delete(reactions).where(mine).returning({ id: reactions.id });
      if (!changed.length) return;
      await tx
        .update(posts)
        .set({ likeCount: sql`greatest(0, ${posts.likeCount} + ${on ? 1 : -1})` })
        .where(eq(posts.id, found.p.id));
    });
    return viewOfPost(ctx, await readablePost(ctx, found.p.id));
  };

  app.post(
    '/posts/:id/rally',
    { schema: { params: IdParams, response: { 200: Post } } },
    async (request) => rally(request, true),
  );

  app.delete(
    '/posts/:id/rally',
    { schema: { params: IdParams, response: { 200: Post } } },
    async (request) => rally(request, false),
  );
};
