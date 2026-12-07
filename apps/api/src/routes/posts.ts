import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  canCommentIn,
  canPostIn,
  Comment,
  CreateCommentRequest,
  IdParams,
  NewPostRequest,
  Post,
  POST_PHOTO_REFUSED,
} from '@team-impact/contracts';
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
import { comments, media, posts, reactions } from '../db/schema';
import { track } from '../events-log';
import { holdEverything } from '../moderation';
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

  /**
   * The author's own finished `post_image` upload that no post carries yet, or null: never someone
   * else's, never another kind of file (a child's photo stays with the child), never one still
   * waiting for its file or taken down, and never a second post's (one photo, one audience). With
   * `lock`, inside the post's transaction, the row is locked until the post is stored, so a
   * takedown or a second post can't slip in between. Without a bucket there are no uploads.
   */
  const ownPostPhoto = async (
    exec: Pick<typeof db, 'select'>,
    authorId: string,
    mediaId: string,
    { lock = false } = {},
  ) => {
    if (!storage) return null;
    const query = exec
      .select({ id: media.id, finalKey: media.finalKey })
      .from(media)
      .where(
        and(
          eq(media.id, mediaId),
          eq(media.ownerUserId, authorId),
          eq(media.purpose, 'post_image'),
          eq(media.status, 'ready'),
          isNotNull(media.finalKey),
        ),
      );
    const [row] = lock ? await query.for('update') : await query;
    if (!row?.finalKey) return null;
    const [used] = await exec
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.imageMediaId, row.id))
      .limit(1);
    return used ? null : { id: row.id, finalKey: row.finalKey };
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
      const { text, imageMediaId = null } = request.body;
      const photo = imageMediaId ? await ownPostPhoto(db, ctx.viewer.id, imageMediaId) : null;
      if (imageMediaId && !photo) throw httpError(400, POST_PHOTO_REFUSED);
      // The screen sees the checked copy through a short-lived link (this API's needs a session);
      // that copy never changes. No link, no screen: the post is held rather than let through.
      const screenUrl = photo
        ? await storage!.presignGet(photo.finalKey, SCREEN_URL_TTL_SECONDS).catch(() => null)
        : null;
      const verdict = await screenNew(
        photo && !screenUrl ? holdEverything : screen,
        ctx.viewer.role,
        { text, imageUrl: screenUrl },
      );
      const id = await db.transaction(async (tx) => {
        // Checked again under a lock: the photo may have been taken down, or put on another post,
        // while the screen ran. The screened copy must still be the one served.
        if (photo) {
          const still = await ownPostPhoto(tx, ctx.viewer.id, photo.id, { lock: true });
          if (still?.finalKey !== photo.finalKey) throw httpError(400, POST_PHOTO_REFUSED);
        }
        const [created] = await tx
          .insert(posts)
          .values({
            authorId: ctx.viewer.id,
            communityId: s.row.id,
            type: photo ? 'photo' : 'text',
            payload: { kind: 'post', text, official: false },
            imageMediaId: photo?.id ?? null,
            status: statusOf(verdict),
          })
          .returning({ id: posts.id });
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
