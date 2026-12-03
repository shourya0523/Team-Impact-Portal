import type {
  Comment,
  CreateReportRequest,
  ModerationStatus,
  NotificationKind,
  NotificationPrefs,
  RegisterDeviceRequest,
  RsvpStatus,
} from '@team-impact/contracts';
import { NOTIFICATION_PREF } from '@team-impact/contracts';
import { ALLOWED, type ScreenInput, type Verdict } from '../moderation';
import { id, summaryOf, USERS } from './fixtures';
import type { MockCommunity, MockPost, MockUser } from './fixtures';
import { blockedBetween, hiddenFor } from './safety';
import { isSuspended } from './staff-tools';
import type { MockWorld } from './world';

/**
 * Posting, comments, rallies, RSVPs and notifications for the mock API (PRD §5, P1, P5).
 *
 * Every new post, comment, event and community is screened before it's stored (`screenNew`).
 * Allowed items publish at once; held ones start `in_review`, queued for staff as a moderation
 * ticket with no reports, and reach nobody but their author until staff keep it (`dismiss`);
 * blocked ones are `removed` at once. Notifications fire only on publishing, so held content
 * never leaks through them. Team Impact staff's own posts, comments, events and communities are
 * exempt: never screened, they always publish at once.
 */

export interface MockComment {
  id: string;
  postId: string;
  authorId: string;
  text: string;
  moderation: ModerationStatus;
  createdAt: string;
}

export interface MockRsvp {
  eventId: string;
  userId: string;
  status: RsvpStatus;
  respondedAt: string;
}

export interface MockNotification {
  id: string;
  userId: string;
  kind: NotificationKind;
  actorId: string | null;
  text: string;
  target: { kind: 'post' | 'event' | 'community'; id: string };
  /** Hidden from the list once the reader can no longer see this community. */
  communityId: string;
  read: boolean;
  createdAt: string;
}

/** A phone registered for push. Signing out on that phone removes it. */
export interface MockDevice {
  userId: string;
  token: string;
  platform: RegisterDeviceRequest['platform'];
  createdAt: string;
}

/** A push the mock would have sent through Expo, one per device. Tests read these. */
export interface MockPush {
  notificationId: string;
  userId: string;
  token: string;
  /** The notification's text, or `DISCREET_PUSH_TEXT` for medical and private communities. */
  text: string;
  target: MockNotification['target'];
}

const at = (day: number, hour = 12) =>
  `2026-10-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;

const comment = (n: number, postN: number, author: MockUser, text: string): MockComment => ({
  id: id(n),
  postId: id(postN),
  authorId: author.id,
  text,
  moderation: 'approved',
  createdAt: at(12, 18),
});

/** One approved comment on each fixture post that says it has one (`commentCount: 1`). */
export const COMMENTS: MockComment[] = [
  comment(1301, 401, USERS.lisa, 'Mateo will be there with his foam finger!'),
  comment(1302, 402, USERS.jordan, 'See everyone there.'),
  comment(1303, 403, USERS.priya, 'Happy to review cards too.'),
  comment(1304, 404, USERS.jordan, 'Sending love to your family.'),
  comment(1305, 405, USERS.sam, 'Applied, thanks for posting.'),
  comment(1306, 406, USERS.coach, 'Go Jumbos!'),
  comment(1307, 408, USERS.jordan, 'I’ll bring the lineup ideas.'),
];

export const DEFAULT_PREFS: NotificationPrefs = {
  approvals: true,
  replies: true,
  events: true,
  announcements: true,
  emailDigest: false,
};

export const prefsOf = (world: MockWorld, userId: string): NotificationPrefs =>
  world.notificationPrefs.get(userId) ?? DEFAULT_PREFS;

type Target = CreateReportRequest['target'];

/**
 * The screen's verdict on a new item, before it's stored. Team Impact staff content is exempt: it
 * is never sent out and always publishes at once.
 */
export const screenNew = (world: MockWorld, author: MockUser, input: ScreenInput) =>
  author.role === 'staff' ? Promise.resolve(ALLOWED) : world.screen(input);

const STATUS_OF = { allow: 'approved', hold: 'in_review', block: 'removed' } as const;

/** The moderation status a new item is stored with. */
export const statusOf = (verdict: Verdict) => STATUS_OF[verdict.outcome];

/** What the author is told when the screen blocks what they wrote (422). */
export const BLOCKED_MESSAGE =
  'This goes against the community guidelines, so it wasn’t posted. Team Impact has been told.';

/**
 * Act on a verdict once the item is stored with `statusOf(verdict)`. Allowed items publish (and
 * notify); held ones queue an open ticket for staff; blocked ones leave a ticket already resolved
 * as removed, so staff see what was stopped and can still warn or suspend its author.
 */
export const settleScreen = (
  world: MockWorld,
  target: Target,
  preview: string,
  verdict: Verdict,
) => {
  if (verdict.outcome === 'allow') return publish(world, target);
  const blocked = verdict.outcome === 'block';
  world.tickets.push({
    id: world.newId(),
    target,
    preview: preview.slice(0, 280),
    reasons: [],
    reportCount: 0,
    flags: verdict.flags,
    status: blocked ? 'resolved' : 'open',
    resolution: blocked ? 'remove' : null,
    createdAt: new Date().toISOString(),
  });
};

const name = (u: MockUser) => `${u.firstName} ${u.lastName}`;

/**
 * What a push says instead of the in-app text when the community is medical or private. Push text
 * shows on lock screens and passes through Expo, Apple and Google, so it never names the community,
 * an event or a person in one (CLAUDE.md: medical membership is never shown; private communities
 * show nothing to non-members).
 */
export const DISCREET_PUSH_TEXT = 'You have a new notification in Team Impact';

/**
 * Whether `userId` may be told about something in `communityId`, by any channel. The in-app list
 * and push both ask this, so they can't drift apart: a suspended account, or a community the
 * reader can no longer see (removed, left, or medical with the switch off), gets nothing.
 */
export const canReceive = (world: MockWorld, userId: string, communityId: string) => {
  const u = world.user(userId);
  const c = world.communities.find((x) => x.id === communityId);
  return !!u && !!c && !isSuspended(world, userId) && world.canSeeCommunity(c, u);
};

/**
 * Kinds that are about another person's own activity, so a block between the reader and that
 * person silences them (PRD §9). Join approvals, warnings and announcements still arrive: those
 * are about the reader's account, not the other person's content (and staff can't be blocked).
 */
const SILENCED_BY_BLOCKS: ReadonlySet<NotificationKind> = new Set(['reply', 'event']);

/** Whether a block between the reader and the actor silences this notification. */
export const silencedByBlock = (
  world: MockWorld,
  n: Pick<MockNotification, 'userId' | 'kind' | 'actorId'>,
) => SILENCED_BY_BLOCKS.has(n.kind) && !!n.actorId && blockedBetween(world, n.userId, n.actorId);

/** True when push text must not say anything about the community. Unknown counts as discreet. */
const isDiscreet = (world: MockWorld, communityId: string) => {
  const c = world.communities.find((x) => x.id === communityId);
  return !c || c.kind === 'medical' || ('private' in c && c.private);
};

/** `push: false` stores the in-app notification only, as when staff untick push on an announcement. */
export interface NotifyOptions {
  push?: boolean;
}

/**
 * Store one notification and push it to each of the reader's phones, unless the reader turned that
 * kind off (warnings can't be). The in-app text is kept whole; the push may be generic.
 */
export const notify = (
  world: MockWorld,
  n: Omit<MockNotification, 'id' | 'read' | 'createdAt'>,
  { push = true }: NotifyOptions = {},
) => {
  // Staff warnings always arrive; every other kind follows the reader's switch.
  if (n.kind !== 'warning' && !prefsOf(world, n.userId)[NOTIFICATION_PREF[n.kind]]) return;
  // Nothing about someone the reader blocked (or who blocked them).
  if (silencedByBlock(world, n)) return;
  const stored: MockNotification = {
    ...n,
    id: world.newId(),
    read: false,
    createdAt: new Date().toISOString(),
  };
  world.notifications.push(stored);
  // The in-app list re-checks `canReceive` each time it's read; a push can't be taken back, so
  // it's checked once, now.
  if (!push || !canReceive(world, n.userId, n.communityId)) return;
  const pushText = isDiscreet(world, n.communityId) ? DISCREET_PUSH_TEXT : n.text;
  for (const d of world.devices.filter((x) => x.userId === n.userId)) {
    world.pushOutbox.push({
      notificationId: stored.id,
      userId: n.userId,
      token: d.token,
      text: pushText,
      target: n.target,
    });
  }
};

/** The creator of a private community let `userId` in. */
export const notifyJoinApproved = (
  world: MockWorld,
  c: MockCommunity,
  userId: string,
  approver: MockUser,
) =>
  notify(world, {
    userId,
    kind: 'join_approved',
    // A medical community's creator stays unnamed, even to the member they let in (PRD §5).
    ...(c.kind === 'medical'
      ? { actorId: null, text: `Your request to join ${c.name} was approved` }
      : { actorId: approver.id, text: `${name(approver)} let you into ${c.name}` }),
    target: { kind: 'community', id: c.id },
    communityId: c.id,
  });

/** Everyone who belongs to `c` (not recruiters reading it), except `exceptId`. */
const membersOf = (world: MockWorld, c: MockCommunity, exceptId: string) =>
  world.users.filter(
    (u) => u.id !== exceptId && world.canSeeCommunity(c, u) && world.community(c, u).myMembership,
  );

/** Notifications that follow from an item passing review, or from staff publishing it. */
const onApproved = (world: MockWorld, target: Target, options: NotifyOptions) => {
  if (target.kind === 'post') {
    const p = world.posts.find((x) => x.id === target.id)!;
    const c = world.communities.find((x) => x.id === p.communityId);
    if (p.kind !== 'announcement' || !c) return;
    // Announcements reach every role, recruiters included (TI-146).
    for (const u of world.users.filter((x) => x.id !== p.authorId && world.readsCommunity(c, x))) {
      notify(
        world,
        {
          userId: u.id,
          kind: 'announcement',
          actorId: null,
          text: `Team Impact: ${p.text.slice(0, 120)}`,
          target: { kind: 'post', id: p.id },
          communityId: c.id,
        },
        options,
      );
    }
  } else if (target.kind === 'comment') {
    const k = world.comments.find((x) => x.id === target.id)!;
    const p = world.posts.find((x) => x.id === k.postId);
    const author = world.user(k.authorId)!;
    if (!p || p.authorId === k.authorId) return;
    notify(world, {
      userId: p.authorId,
      kind: 'reply',
      actorId: author.id,
      text: `${name(author)} replied to your post`,
      target: { kind: 'post', id: p.id },
      communityId: p.communityId,
    });
  } else if (target.kind === 'event') {
    const e = world.events.find((x) => x.id === target.id)!;
    const c = world.communities.find((x) => x.id === e.communityId);
    const host = world.user(e.hostId)!;
    if (!c) return;
    for (const u of membersOf(world, c, host.id)) {
      notify(
        world,
        {
          userId: u.id,
          kind: 'event',
          actorId: host.id,
          text: `${name(host)} added ${e.title} in ${c.name}`,
          target: { kind: 'event', id: e.id },
          communityId: c.id,
        },
        options,
      );
    }
  }
};

const itemOf = (world: MockWorld, target: Target) =>
  target.kind === 'post'
    ? world.posts.find((p) => p.id === target.id)
    : target.kind === 'comment'
      ? world.comments.find((k) => k.id === target.id)
      : target.kind === 'event'
        ? world.events.find((e) => e.id === target.id)
        : target.kind === 'community'
          ? world.communities.find((c) => c.id === target.id)
          : undefined;

/**
 * Approve an item and send what follows from that. Staff keeping a held item and staff publishing
 * their own both come through here, so the two can't notify differently.
 */
export const publish = (world: MockWorld, target: Target, options: NotifyOptions = {}) => {
  const item = itemOf(world, target);
  if (!item) return;
  item.moderation = 'approved';
  onApproved(world, target, options);
};

/**
 * Post a Team Impact announcement and publish it: official, past review, and notifying every reader
 * of the community. Only `POST /staff/announcements` (the portal) makes one; a staff post through
 * `POST /communities/:id/posts` is a plain post, even in Team Impact's community (TI-146).
 */
export const announce = (
  world: MockWorld,
  author: MockUser,
  c: MockCommunity,
  body: { text: string },
  options: NotifyOptions = {},
): MockPost => {
  const post: MockPost = {
    id: world.newId(),
    kind: 'announcement',
    authorId: author.id,
    communityId: c.id,
    text: body.text,
    imageUrl: null,
    official: true,
    likeCount: 0,
    commentCount: 0,
    moderation: 'in_review',
    createdAt: new Date().toISOString(),
  };
  world.posts.push(post);
  world.track(author.id, {
    name: 'post.created',
    properties: { postId: post.id, kind: 'announcement' },
  });
  publish(world, { kind: 'post', id: post.id }, options);
  return post;
};

/**
 * Apply a staff decision on a ticket. `remove` takes the item down; `dismiss` keeps it, which
 * approves an item still held for its first review.
 */
export const applyResolution = (
  world: MockWorld,
  target: Target,
  resolution: 'remove' | 'dismiss',
) => {
  const item = itemOf(world, target);
  if (!item) return;
  if (resolution === 'remove') {
    item.moderation = 'removed';
  } else if (item.moderation === 'in_review') {
    publish(world, target);
  }
};

export const toComment = (world: MockWorld, k: MockComment): Comment => ({
  id: k.id,
  postId: k.postId,
  author: summaryOf(world.user(k.authorId)!),
  text: k.text,
  moderation: k.moderation,
  createdAt: k.createdAt,
});

/** Approved comments, plus the viewer's own while they wait for review. Oldest first. */
export const commentsFor = (world: MockWorld, postId: string, u: MockUser): Comment[] => {
  const p = world.posts.find((x) => x.id === postId);
  const c = p && world.communities.find((x) => x.id === p.communityId);
  if (!c) return [];
  return (
    world.comments
      .filter(
        (k) =>
          k.postId === postId &&
          (k.moderation === 'approved' || (k.moderation === 'in_review' && k.authorId === u.id)),
      )
      .filter((k) => !world.teenOutsideTeam(k.authorId, c))
      // Blocks and the viewer's own reports hide comments too (./safety.ts).
      .filter((k) => !hiddenFor(world, u, { ...k, communityId: c.id }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((k) => toComment(world, k))
  );
};
