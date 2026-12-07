import { z } from 'zod';
import { CalendarDate, Id, PageQuery, Timestamp } from './common';
import { type Community, CommunitySummary, type CommunityKind } from './communities';
import { ModerationStatus } from './moderation';
import type { Role } from './roles';
import { UserSummary } from './users';

/**
 * Every post lives in one community (PRD v2.2 §5). Staff, coaches, athletes and members post in any
 * community they belong to; teens only in their team's. Parents and recruiters don't post
 * (recruiters only put opportunities into official communities). The API enforces this from the
 * author's role and the community's kind.
 */
const postBase = {
  id: Id,
  author: UserSummary,
  community: CommunitySummary,
  text: z.string(),
  /**
   * An optional photo: the author's own `post_image` upload, served by this API (`GET /media/:id`),
   * never a link to another site.
   */
  imageUrl: z.url().nullable(),
  /** A Team Impact announcement (from the portal). Official posts can’t be blocked. */
  official: z.boolean(),
  /** Rallies, the platform's reaction (the app labels it "Rally"). */
  likeCount: z.number().int().nonnegative(),
  /** Approved comments only. */
  commentCount: z.number().int().nonnegative(),
  /** Whether the viewer rallied this post. */
  likedByMe: z.boolean(),
  moderation: ModerationStatus,
  createdAt: Timestamp,
};

/** A sponsor's opening, posted into an official interest community. Members apply through the link. */
export const Opportunity = z.object({
  title: z.string(),
  link: z.url(),
  closesOn: CalendarDate.nullable(),
  company: z.object({ id: Id, name: z.string() }),
});
export type Opportunity = z.infer<typeof Opportunity>;

export const Post = z.discriminatedUnion('kind', [
  z.object({ ...postBase, kind: z.literal('post') }),
  z.object({ ...postBase, kind: z.literal('announcement') }),
  z.object({ ...postBase, kind: z.literal('opportunity'), opportunity: Opportunity }),
]);
export type Post = z.infer<typeof Post>;

/** Why a post can't carry a link to a photo. */
export const PHOTO_LINK_MESSAGE =
  'Add the photo from your device. Links to photos aren’t accepted.';

/** Why the API refuses `imageMediaId`: not the author's own finished post photo (400). */
export const POST_PHOTO_REFUSED =
  'This photo can’t be used. Add it from your device and try again.';

export const CreatePostRequest = z.object({
  communityId: Id,
  text: z.string().trim().min(1, 'Write something first.').max(2000),
  /**
   * An optional photo: the id of the author's own finished `post_image` upload (`POST /uploads`,
   * then complete). The API refuses anyone else's upload and every other kind of file.
   */
  imageMediaId: Id.optional(),
  /**
   * Refused. A photo on another site could be swapped after moderation, and every reader's device
   * would tell that site who is looking (children included).
   */
  imageUrl: z.never(PHOTO_LINK_MESSAGE).optional(),
});
export type CreatePostRequest = z.infer<typeof CreatePostRequest>;

/** Body of `POST /communities/:id/posts`: the community is in the path. */
export const NewPostRequest = CreatePostRequest.omit({ communityId: true });
export type NewPostRequest = z.infer<typeof NewPostRequest>;

/**
 * Which part of the home feed (the app's All, My team and Communities chips): `team` is your team
 * communities, `communities` everything else you read, Team Impact's included. Filtered before
 * paging, so every page is full; it only narrows what you already read.
 */
export const FeedScope = z.enum(['all', 'team', 'communities']);
export type FeedScope = z.infer<typeof FeedScope>;

/** Query of `GET /feed`. */
export const FeedQuery = PageQuery.extend({ scope: FeedScope.default('all') });
export type FeedQuery = z.input<typeof FeedQuery>;

/**
 * Whether `role` may post into a community it sees (PRD §5 "Who can do what"): staff, coaches,
 * athletes and members post in any community they belong to (staff get no bypass, so not in a team's
 * community); teens only in their team's; parents and recruiters never (parents comment only).
 * Posting here never makes an announcement: staff announce from the portal
 * (`CreateAnnouncementRequest`). Nobody posts in a community still waiting for review: only its
 * creator and staff can see it.
 */
export const canPostIn = (
  role: Role,
  community: Pick<Community, 'kind' | 'myMembership' | 'moderation'>,
) => {
  if (community.moderation !== 'approved') return false;
  if (role === 'parent' || role === 'recruiter') return false;
  if (role === 'teen' && community.kind !== 'team') return false;
  return community.myMembership !== null;
};

/**
 * Everyone but recruiters comments on posts they can read. Teens comment only inside their team
 * community: a comment shows their name, and a teen's profile never appears in a community
 * outside their team (CLAUDE.md hard rules).
 */
export const canCommentIn = (role: Role, kind: CommunityKind) =>
  role !== 'recruiter' && (role !== 'teen' || kind === 'team');

/**
 * Staff only. Always posted into Team Impact's community, which everyone belongs to (PRD §5), so
 * there is no community to pick. `sendPush: false` sends the in-app notification only.
 */
export const CreateAnnouncementRequest = z.object({
  text: z.string().trim().min(10).max(2000),
  sendPush: z.boolean(),
});
export type CreateAnnouncementRequest = z.infer<typeof CreateAnnouncementRequest>;

/**
 * Recruiters only. Posted into one official interest community, after moderation like everything
 * else. The API rejects any other kind.
 */
export const CreateOpportunityRequest = z.object({
  communityId: Id,
  title: z.string().trim().min(1).max(80),
  details: z.string().trim().min(10).max(2000),
  /** http(s) only, so a link can't run script when tapped. */
  link: z.httpUrl(),
  closesOn: CalendarDate.optional(),
});
export type CreateOpportunityRequest = z.infer<typeof CreateOpportunityRequest>;

export const Comment = z.object({
  id: Id,
  postId: Id,
  author: UserSummary,
  text: z.string(),
  moderation: ModerationStatus,
  createdAt: Timestamp,
});
export type Comment = z.infer<typeof Comment>;

/** Everyone but recruiters can comment, teens included, on any post they can read. */
export const CreateCommentRequest = z.object({
  text: z.string().trim().min(1, 'Write something first.').max(1000),
});
export type CreateCommentRequest = z.infer<typeof CreateCommentRequest>;
