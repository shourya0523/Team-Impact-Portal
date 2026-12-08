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
import type { ZodApp } from '../../zod';
import {
  BLOCKED_MESSAGE,
  commentsFor,
  screenNew,
  settleScreen,
  statusOf,
  toComment,
} from '../activity';
import type { MockCommunity, MockUser } from '../fixtures';
import { ownPostPhoto } from '../uploads';
import type { MockWorld } from '../world';
import { httpError, type Guards } from './context';

/** A community the viewer may see, or 404 (removed ones, and other teams' communities). */
export const seenCommunity = (world: MockWorld, u: MockUser, id: string) => {
  const c = world.communities.find((x) => x.id === id);
  if (!c || !world.canSeeCommunity(c, u)) throw httpError(404, 'No such community');
  return c;
};

/** Posts, comments and rallies. Everything new is screened before it appears (P5), except staff's. */
export const registerPostRoutes = (app: ZodApp, world: MockWorld, { viewer }: Guards) => {
  const postView = (c: MockCommunity, u: MockUser, postId: string) => {
    const p = world.posts.find((x) => x.id === postId);
    return p && world.postView(p, c, u);
  };

  /** A post the viewer can read: approved in a community they read, or their own held one. */
  const readablePost = (request: FastifyRequest, postId: string) => {
    const u = viewer(request);
    const p = world.posts.find((x) => x.id === postId);
    const c = p && world.communities.find((x) => x.id === p.communityId);
    if (!p || !c || !world.readsCommunity(c, u)) throw httpError(404, 'No such post');
    const view = postView(c, u, p.id);
    if (!view) throw httpError(404, 'No such post');
    return { u, p, c, view };
  };

  /** Rallies and comments only go on approved posts. */
  const approvedPost = (request: FastifyRequest, postId: string) => {
    const found = readablePost(request, postId);
    if (found.p.moderation !== 'approved') {
      throw httpError(409, 'This post is waiting for review');
    }
    return found;
  };

  app.post(
    '/communities/:id/posts',
    { schema: { params: IdParams, body: NewPostRequest, response: { 201: Post } } },
    async (request, reply) => {
      const u = viewer(request);
      const c = seenCommunity(world, u, request.params.id);
      // Only its creator and staff see a held community, so saying so gives nothing away.
      if (c.moderation !== 'approved') throw httpError(409, 'This community is waiting for review');
      if (!canPostIn(u.role, world.community(c, u))) {
        throw httpError(403, 'You can’t post in this community');
      }
      // Always a plain post, staff's in Team Impact too: announcements come only from the portal
      // (`POST /staff/announcements`, TI-146). Not official either: staff posts skip review, so
      // they can still be reported, and blocked outside Team Impact (`content.read`).
      // A photo is only ever the author's own upload, served from here (`GET /media/:id`): a link
      // elsewhere could be swapped after moderation and would tell that site who reads the post.
      const { text, imageMediaId = null } = request.body;
      const photo = imageMediaId ? ownPostPhoto(world, u, imageMediaId) : null;
      if (imageMediaId && !photo) throw httpError(400, POST_PHOTO_REFUSED);
      // The screen sees the photo itself: this API's link needs a session, and the file never
      // changes once confirmed.
      const verdict = await screenNew(world, u, {
        text,
        imageUrl: photo ? `data:${photo.mimeType};base64,${photo.bytes.toString('base64')}` : null,
      });
      // Checked again: the photo may have gone onto another post while the screen ran.
      if (photo && ownPostPhoto(world, u, photo.id)?.bytes !== photo.bytes) {
        throw httpError(400, POST_PHOTO_REFUSED);
      }
      const created = {
        id: world.newId(),
        kind: 'post' as const,
        authorId: u.id,
        communityId: c.id,
        text,
        imageMediaId: photo?.id ?? null,
        official: false,
        likeCount: 0,
        commentCount: 0,
        moderation: statusOf(verdict),
        createdAt: new Date().toISOString(),
      };
      world.posts.push(created);
      settleScreen(world, { kind: 'post', id: created.id }, text, verdict);
      if (verdict.outcome === 'block') throw httpError(422, BLOCKED_MESSAGE);
      world.track(u.id, {
        name: 'post.created',
        properties: { postId: created.id, kind: created.kind },
      });
      return reply.status(201).send(postView(c, u, created.id)!);
    },
  );

  app.get(
    '/posts/:id',
    { schema: { params: IdParams, response: { 200: Post } } },
    async (request) => readablePost(request, request.params.id).view,
  );

  app.get(
    '/posts/:id/comments',
    { schema: { params: IdParams, response: { 200: z.array(Comment) } } },
    async (request) => {
      const { u, p } = readablePost(request, request.params.id);
      return commentsFor(world, p.id, u);
    },
  );

  app.post(
    '/posts/:id/comments',
    { schema: { params: IdParams, body: CreateCommentRequest, response: { 201: Comment } } },
    async (request, reply) => {
      const { u, p, c } = approvedPost(request, request.params.id);
      if (!canCommentIn(u.role, c.kind)) throw httpError(403, 'You can’t comment here');
      const { text } = request.body;
      const verdict = await screenNew(world, u, { text });
      const created = {
        id: world.newId(),
        postId: p.id,
        authorId: u.id,
        text,
        moderation: statusOf(verdict),
        createdAt: new Date().toISOString(),
      };
      world.comments.push(created);
      settleScreen(world, { kind: 'comment', id: created.id }, text, verdict);
      if (verdict.outcome === 'block') throw httpError(422, BLOCKED_MESSAGE);
      return reply.status(201).send(toComment(world, created));
    },
  );

  const rally = async (request: FastifyRequest<{ Params: { id: string } }>, on: boolean) => {
    const { u, p, c } = approvedPost(request, request.params.id);
    // Recruiters read Team Impact and official communities; they don't react in them.
    if (u.role === 'recruiter') throw httpError(403, 'Not available for your role');
    const mine = world.rallies.findIndex((r) => r.postId === p.id && r.userId === u.id);
    if (on && mine === -1) {
      world.rallies.push({ postId: p.id, userId: u.id });
      p.likeCount += 1;
    } else if (!on && mine !== -1) {
      world.rallies.splice(mine, 1);
      p.likeCount = Math.max(0, p.likeCount - 1);
    }
    return postView(c, u, p.id)!;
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
