import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { media } from './cards';
import { at, createdAt, id } from './columns';
import {
  moderationStatus,
  notificationKind,
  notificationTarget,
  postType,
  pushState,
  reactionKind,
  rsvpState,
} from './enums';
import { users } from './identity';
import { communities } from './teams';

export const posts = pgTable(
  'posts',
  {
    id: id(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    communityId: uuid('community_id')
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    type: postType('type').notNull().default('text'),
    payload: jsonb('payload').notNull(),
    status: moderationStatus('status').notNull().default('pending'),
    // Rallies (`reactions` of kind 'like'), kept in step with them in the same transaction, so the
    // feed can rank a window of posts without counting reactions per post.
    likeCount: integer('like_count').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index('posts_community_created_idx').on(t.communityId, t.createdAt),
    index('posts_author_id_idx').on(t.authorId),
    check('posts_like_count_check', sql`${t.likeCount} >= 0`),
  ],
);

/** A post owns each upload exclusively, so its audience is exactly that post’s readers. */
export const postImages = pgTable(
  'post_images',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    mediaId: uuid('media_id')
      .notNull()
      .references(() => media.id, { onDelete: 'cascade' }),
    position: smallint('position').notNull(),
    contentHash: text('content_hash'),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.position] }),
    uniqueIndex('post_images_media_id_key').on(t.mediaId),
    uniqueIndex('post_images_post_id_content_hash_key').on(t.postId, t.contentHash),
    check('post_images_position_check', sql`${t.position} between 0 and 5`),
  ],
);

export const comments = pgTable(
  'comments',
  {
    id: id(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    status: moderationStatus('status').notNull().default('pending'),
    createdAt: createdAt(),
  },
  (t) => [
    index('comments_post_created_idx').on(t.postId, t.createdAt),
    index('comments_author_id_idx').on(t.authorId),
  ],
);

export const reactions = pgTable(
  'reactions',
  {
    id: id(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: reactionKind('kind').notNull(),
  },
  (t) => [
    unique('reactions_post_user_kind_key').on(t.postId, t.userId, t.kind),
    index('reactions_user_id_idx').on(t.userId),
  ],
);

export const events = pgTable(
  'events',
  {
    id: id(),
    communityId: uuid('community_id')
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    hostId: uuid('host_id').references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    details: text('details'),
    startsAt: at('starts_at').notNull(),
    endsAt: at('ends_at'),
    location: text('location'),
    status: moderationStatus('status').notNull().default('pending'),
    // RSVPs that are `going`, kept in step with `rsvps` in the same transaction.
    goingCount: integer('going_count').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index('events_community_starts_idx').on(t.communityId, t.startsAt),
    index('events_host_id_idx').on(t.hostId),
    check('events_going_count_check', sql`${t.goingCount} >= 0`),
  ],
);

export const rsvps = pgTable(
  'rsvps',
  {
    id: id(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    state: rsvpState('state').notNull(),
    // Check-in is descoped for the pilot (PRD v2 §5); the column stays unused for now.
    checkedInAt: at('checked_in_at'),
    // When they last answered; the organizer's list is in this order.
    respondedAt: at('responded_at').notNull().defaultNow(),
  },
  (t) => [
    unique('rsvps_event_user_key').on(t.eventId, t.userId),
    index('rsvps_user_id_idx').on(t.userId),
  ],
);

/**
 * In-app notifications (PRD §5). Rows are only written for approved content and only while the
 * reader's switch for that kind is on; warnings always are. `community_id` lets the list drop rows
 * about a community the reader can no longer see.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: notificationKind('kind').notNull(),
    // Null for announcements, which show as from Team Impact.
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    text: text('text').notNull(),
    targetKind: notificationTarget('target_kind').notNull(),
    targetId: uuid('target_id').notNull(),
    communityId: uuid('community_id').references(() => communities.id, { onDelete: 'cascade' }),
    read: boolean('read').notNull().default(false),
    createdAt: createdAt(),
    // The push outbox (src/push/outbox.ts): every stored row is pushed after its transaction
    // commits, unless `notify` was told not to (`skipped`). `push_next_at` is when the worker may
    // next try it: it claims a row by pushing this into the future, so a crashed worker's rows come
    // back on their own and two instances never send the same row.
    pushState: pushState('push_state').notNull().default('pending'),
    pushAttempts: integer('push_attempts').notNull().default(0),
    pushNextAt: at('push_next_at').notNull().defaultNow(),
  },
  (t) => [
    index('notifications_user_created_idx').on(t.userId, t.createdAt),
    index('notifications_push_pending_idx')
      .on(t.pushNextAt)
      .where(sql`${t.pushState} = 'pending'`),
    index('notifications_unread_idx')
      .on(t.userId)
      .where(sql`not ${t.read}`),
    index('notifications_actor_id_idx').on(t.actorId),
    index('notifications_community_id_idx').on(t.communityId),
  ],
);
