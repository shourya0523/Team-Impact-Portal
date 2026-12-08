import { type Block, can, hiddenAccount } from '@team-impact/contracts';
import type {
  CreateReportRequest,
  ModerationTicket,
  Post,
  ReportReason,
} from '@team-impact/contracts';
import { commentsFor } from './activity';
import { type MockPost, summaryOf } from './fixtures';
import { actorOf, contentFacts } from './policy';
import { canSeeChild, canSeePerson } from './profiles';
import { isSuspended } from './staff-tools';
import { isLastCoach } from './team';
import type { MockUser, MockWorld } from './world';

/**
 * Trust and safety for the mock API (PRD §9): reports, blocks and account deletion. Pure helpers
 * over a `MockWorld`, so the routes stay thin and the feed only needs one hook (`hiddenFor`).
 */

export interface MockReport {
  id: string;
  reporterId: string;
  target: CreateReportRequest['target'];
  reason: ReportReason;
  note: string | null;
  ticketId: string;
  createdAt: string;
}

export interface MockBlock {
  blockerId: string;
  blockedId: string;
  createdAt: string;
}

/** Either one blocked the other. Blocking cuts both ways: neither sees the other's content. */
export const blockedBetween = (world: MockWorld, a: string, b: string) =>
  a !== b &&
  world.blocks.some(
    (x) => (x.blockerId === a && x.blockedId === b) || (x.blockerId === b && x.blockedId === a),
  );

/**
 * Whether `u` shouldn't see an item: they reported it (hidden for the reporter straight away), or
 * its author and `u` blocked each other. Official Team Impact posts, and staff content in Team
 * Impact's community, can't be blocked. A suspended author's content is hidden from everyone until
 * staff restore them (staff can't be suspended). `communityId` is where the item lives (a
 * comment's is its post's).
 */
export const hiddenFor = (
  world: MockWorld,
  u: MockUser,
  item: { id: string; authorId: string; communityId: string; official?: boolean },
) => !can(actorOf(world, u), 'content.read', contentFacts(world, u, item));

/**
 * What a report points at, as `u` can see it, with a one-line preview for the staff ticket.
 * Null when it doesn't exist or `u` can't see it (which reads as 404, never "it exists").
 */
export const reportTarget = (
  world: MockWorld,
  u: MockUser,
  target: CreateReportRequest['target'],
): { preview: string } | null => {
  switch (target.kind) {
    case 'post': {
      const p = world.feed(u).find((x) => x.id === target.id);
      if (!p) return null;
      return { preview: p.kind === 'opportunity' ? p.opportunity.title : p.text };
    }
    case 'event': {
      const e = world.eventsFor(u).find((x) => x.id === target.id);
      return e ? { preview: e.title } : null;
    }
    case 'community': {
      const c = world.communities.find((x) => x.id === target.id);
      return c && world.canSeeCommunity(c, u) ? { preview: c.name } : null;
    }
    case 'comment': {
      // Only a comment on a post the reporter can read, that they can see themselves.
      const k = world.comments.find((x) => x.id === target.id);
      if (!k || !world.feed(u).some((p) => p.id === k.postId)) return null;
      return commentsFor(world, k.postId, u).some((x) => x.id === k.id)
        ? { preview: k.text }
        : null;
    }
    case 'profile': {
      if (target.id === u.id) return null;
      const other = world.user(target.id);
      if (other) return { preview: `${other.firstName} ${other.lastName}` };
      // A child's profile is only visible to their team, so only the team can report it.
      const child = world.children.find((c) => c.id === target.id);
      return child && canSeeChild(world, child, u) ? { preview: child.firstName } : null;
    }
  }
};

/** Files a report. Reports on one item collect into one open ticket. */
export const fileReport = (
  world: MockWorld,
  u: MockUser,
  body: CreateReportRequest,
  preview: string,
): MockReport => {
  const now = new Date().toISOString();
  let ticket = world.tickets.find(
    (t) =>
      t.status === 'open' && t.target.kind === body.target.kind && t.target.id === body.target.id,
  );
  if (ticket) {
    ticket.reportCount += 1;
    if (!ticket.reasons.includes(body.reason)) ticket.reasons.push(body.reason);
  } else {
    ticket = {
      id: world.newId(),
      target: body.target,
      preview,
      reasons: [body.reason],
      reportCount: 1,
      flags: [],
      status: 'open',
      resolution: null,
      createdAt: now,
    } satisfies ModerationTicket;
    world.tickets.push(ticket);
  }
  const report: MockReport = {
    id: world.newId(),
    reporterId: u.id,
    target: body.target,
    reason: body.reason,
    note: body.note ?? null,
    ticketId: ticket.id,
    createdAt: now,
  };
  world.reports.push(report);
  return report;
};

export const myReport = (world: MockWorld, r: MockReport) => ({
  id: r.id,
  target: r.target,
  reason: r.reason,
  note: r.note,
  status: world.tickets.find((t) => t.id === r.ticketId)?.status ?? 'open',
  createdAt: r.createdAt,
});

/** A stored post in the shape `u` reads it, through the feed's own mapping. */
export const toPost = (world: MockWorld, p: MockPost, u: MockUser): Post | undefined => {
  const c = world.communities.find((x) => x.id === p.communityId);
  return c ? world.postView(p, c, u) : undefined;
};

const removeWhere = <T>(items: T[], drop: (item: T) => boolean) => {
  for (let i = items.length - 1; i >= 0; i--) if (drop(items[i]!)) items.splice(i, 1);
};

/**
 * Deletes `u`'s account (P3): hidden everywhere at once. The real API keeps the rows for 30 days
 * before erasing them; the mock drops them now. A parent takes their children's profiles with
 * them. Returns an error as `[status, message]`, or null on success.
 */
export const deleteAccount = (world: MockWorld, u: MockUser): [number, string] | null => {
  if (u.role === 'staff') return [403, 'Staff accounts are closed by Team Impact, not in the app'];
  // A live team always keeps at least one coach (PRD §3).
  if (world.teamIdsOf(u.id).some((teamId) => isLastCoach(world, teamId, u.id))) {
    return [409, 'You’re this team’s only coach. Ask Team Impact to add another coach first.'];
  }

  const gone = (id: string) => id === u.id;
  // A parent's children have no account of their own; their profiles go with the parent.
  removeWhere(world.children, (c) => gone(c.parentId));
  removeWhere(world.teamMembers, (m) => gone(m.userId));
  removeWhere(world.joinRequests, (r) => gone(r.requester.id));
  removeWhere(world.cards, (c) => gone(c.face.athleteId));
  removeWhere(world.posts, (p) => gone(p.authorId));
  removeWhere(world.events, (e) => gone(e.hostId));
  // Their rallies and RSVPs come off others' posts and events, with the counts.
  for (const r of world.rallies.filter((x) => gone(x.userId))) {
    const p = world.posts.find((x) => x.id === r.postId);
    if (p) p.likeCount = Math.max(0, p.likeCount - 1);
  }
  removeWhere(world.rallies, (r) => gone(r.userId));
  for (const r of world.rsvps.filter((x) => gone(x.userId) && x.status === 'going')) {
    const e = world.events.find((x) => x.id === r.eventId);
    if (e) e.goingCount = Math.max(0, e.goingCount - 1);
  }
  removeWhere(world.rsvps, (r) => gone(r.userId));
  // Comments they wrote, and every comment, rally and RSVP on what they posted.
  const postIds = new Set(world.posts.map((p) => p.id));
  const eventIds = new Set(world.events.map((e) => e.id));
  removeWhere(world.comments, (k) => gone(k.authorId) || !postIds.has(k.postId));
  removeWhere(world.rallies, (r) => !postIds.has(r.postId));
  removeWhere(world.rsvps, (r) => !eventIds.has(r.eventId));
  removeWhere(world.notifications, (n) => gone(n.userId) || n.actorId === u.id);
  world.notificationPrefs.delete(u.id);
  // What they did and what was shown about them, as the events_log foreign keys cascade.
  removeWhere(world.eventsLog, (e) => gone(e.userId ?? '') || gone(e.subjectId ?? ''));
  // Their phones stop getting pushes now. The real API must do this when `deleted_at` is set: the
  // `device_tokens` cascade only runs at the hard delete, up to 30 days later (TI-79).
  removeWhere(world.devices, (d) => gone(d.userId));
  removeWhere(world.pushOutbox, (p) => gone(p.userId));
  // Card drafts, pending resumes and card history.
  world.profiles.drafts.delete(u.id);
  world.profiles.resumes.delete(u.id);
  world.profiles.history.delete(u.id);
  world.profiles.updatedAt.delete(u.id);
  // Codes and invites they made stop working and leave the logs; their QR joins drop off too.
  removeWhere(world.qrCodes, (q) => gone(q.createdById));
  for (const q of world.qrCodes) q.joins = q.joins.filter((j) => !gone(j.userId));
  removeWhere(world.coachInvites, (i) => gone(i.invitedById));
  // Coaches they added stay on the team; who added them is no longer recorded (data model: set null).
  for (const m of world.teamMembers) if (m.addedById && gone(m.addedById)) m.addedById = null;
  removeWhere(world.blocks, (b) => gone(b.blockerId) || gone(b.blockedId));
  // Their files go too, children's photos included (a parent owns their child's photo).
  removeWhere(world.uploads, (x) => gone(x.ownerId));
  removeWhere(world.consentRecords, (r) => gone(r.userId));
  removeWhere(world.reports, (r) => gone(r.reporterId));
  for (const l of world.lists) {
    // Lists are the company's: a departed owner's stay, for anyone there to manage.
    if (l.ownerId !== null && gone(l.ownerId)) l.ownerId = null;
    l.entries = l.entries.filter((e) => !gone(e.athleteId));
    // Passes go with the athlete; a departed recruiter's passes stay, unattributed.
    l.passes = l.passes.filter((p) => !gone(p.athleteId));
    for (const p of l.passes)
      if (p.recruiterId !== null && gone(p.recruiterId)) p.recruiterId = null;
    // A departed colleague's saves stay on the list, credited to its owner.
    for (const e of l.entries)
      if (e.addedById !== null && gone(e.addedById)) e.addedById = l.ownerId;
  }

  for (const c of [...world.communities]) {
    c.members = c.members.filter((m) => !gone(m.userId));
    if (c.kind !== 'interest') continue;
    if (!gone(c.createdById)) continue;
    // The longest-standing member takes over: never a teen (the creator is shown to everyone,
    // and a teen's name never shows outside their team), nor a suspended account (it can't act
    // for the community). With nobody else, it goes with its creator.
    const heir = [...c.members]
      .filter(
        (m) =>
          world.users.find((x) => x.id === m.userId)?.role !== 'teen' &&
          !isSuspended(world, m.userId),
      )
      .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt))[0];
    if (heir) {
      c.createdById = heir.userId;
    } else {
      removeWhere(world.posts, (p) => p.communityId === c.id);
      removeWhere(world.events, (e) => e.communityId === c.id);
      removeWhere(world.communities, (x) => x.id === c.id);
    }
  }

  removeWhere(world.users, (x) => gone(x.id));
  return null;
};

/**
 * Whom a block names: `other` as the blocker sees them only if the blocker could already open
 * their profile (`person.read`, setting aside the blocker's own block), else a neutral hidden
 * account. Anyone can be blocked, so a block mustn't reveal a teen or a hidden athlete.
 */
export const blockedUser = (
  world: MockWorld,
  blocker: MockUser,
  other: MockUser,
): Block['user'] => {
  const theyBlocked = world.blocks.some(
    (b) => b.blockerId === other.id && b.blockedId === blocker.id,
  );
  return canSeePerson(world, other, blocker, theyBlocked)
    ? summaryOf(other)
    : hiddenAccount(other.id);
};
