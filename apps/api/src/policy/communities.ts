import {
  can,
  type Actor,
  type CommunityKind,
  type CreatableCommunityKind,
  type FeedScope,
  type MembersDenial,
  type ModerationStatus,
  type NotificationKind,
  type NotificationPrefs,
  NOTIFICATION_PREF,
  type Role,
} from '@team-impact/contracts';
import { type AuthorFacts, type PlaceFacts, teenOutsideTeam } from './teen-visibility';

/**
 * Community, post, event and notification rules moved out of `MockWorld` (src/mock/world.ts,
 * activity.ts, community-members.ts) so the mock and the database routes decide them the same way
 * (CLAUDE.md hard rules: open communities, teen names, staff skip screening). Pure:
 * callers look the facts up and pass them in. Visibility of the community itself is `can()` in
 * contracts (`community.see`, `community.read`, `community.members`).
 */

/** User-made communities: the kinds people create, join and leave (interest, either category). */
export const isUserMade = (kind: CommunityKind): kind is CreatableCommunityKind =>
  kind === 'interest';

/** Everyone but recruiters belongs to Team Impact's community; recruiters only read it. */
export const inTeamImpact = (role: Role) => role !== 'recruiter';

/**
 * Whether the viewer sees one post, comment or event by its moderation alone: approved, or their
 * own while it waits for review ("Waiting for review"). Removed is gone for everyone.
 */
export const seesModerated = (
  item: { moderation: ModerationStatus; authorId: string | null },
  viewerId: string,
) =>
  item.moderation === 'approved' || (item.moderation === 'in_review' && item.authorId === viewerId);

/** Team Impact staff content skips pre-publication screening and publishes at once (PRD §5, v2.4). */
export const skipsScreening = (role: Role) => role === 'staff';

/** Why `actor` can't start a community of `kind`, as the routes answer it, or null. */
export const createRefusal = (
  actor: Actor,
  kind: CreatableCommunityKind,
): { status: 400 | 403; message: string } | null =>
  can(actor, 'community.create', { kind })
    ? null
    : { status: 403, message: 'You can’t create this kind of community' };

/** Names are unique per kind, ignoring case and surrounding space. */
export const sameCommunityName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

export type JoinOutcome =
  | { error: string }
  /** Already a member: nothing to do. */
  | { action: 'none' }
  | { action: 'join' };

/**
 * Joining an interest community: one tap, for every role (recruiters and teens included). Team
 * communities follow the team, everyone but recruiters is already in Team Impact's, and nobody
 * joins one held for review.
 */
export const joinOutcome = (
  c: { kind: CommunityKind; moderation: ModerationStatus },
  role: Role,
  isMember: boolean,
): JoinOutcome => {
  if (!isUserMade(c.kind)) return { error: 'This community can’t be joined directly' };
  if (!can({ id: '', role, teamIds: [] }, 'community.join', { kind: c.kind })) {
    return { error: 'You can’t join this community' };
  }
  if (c.moderation !== 'approved') return { error: 'You can’t join this community' };
  if (isMember) return { action: 'none' };
  return { action: 'join' };
};

/**
 * Why the viewer can't set "recruiters can find me through this community", or null: official
 * interest communities only, members only, and switching it on needs a published card.
 */
export const findableProblem = (
  c: { kind: CommunityKind; official: boolean },
  facts: { isMember: boolean; cardPublished: boolean },
  findable: boolean,
): string | null => {
  if (c.kind !== 'interest' || !c.official)
    return 'Only official communities can make you findable';
  if (!facts.isMember) return 'Join the community first';
  if (findable && !facts.cardPublished) return 'Publish your Impact Card first';
  return null;
};

/** Why the viewer can't leave, or null. PRD §11 leaves open who runs a community after its creator. */
export const leaveProblem = (
  c: { kind: CommunityKind; createdById: string | null },
  viewerId: string,
): string | null => {
  if (!isUserMade(c.kind)) return 'Team and Team Impact communities can’t be left';
  if (c.createdById === viewerId) return 'You created this community, so you stay in it';
  return null;
};

/**
 * A teen's name never appears outside their team (CLAUDE.md): outside the community of a team
 * they're on now (another community, or their old team's after they leave it) their RSVP counts,
 * but the organizer doesn't see who it is.
 */
export const listsAttendee = (attendee: AuthorFacts, place: PlaceFacts) =>
  !teenOutsideTeam(attendee, place);

/** Which communities a Home feed chip covers. Each narrows what the reader already reads. */
export const inFeedScope = (scope: FeedScope, kind: CommunityKind) =>
  scope === 'all' || (kind === 'team') === (scope === 'team');

/** The feed name a cursor is bound to, so a cursor from one chip or community fails on another. */
export const homeFeedName = (scope: FeedScope) => (scope === 'all' ? 'home' : `home:${scope}`);

// Member lists -------------------------------------------------------------------------------------

export const MEMBERS_DENIALS: Record<MembersDenial, string> = {
  recruiter: 'Recruiters don’t see member lists',
  team_impact: 'Everyone is in the Team Impact community',
  not_member: 'Join to see who’s here',
};

const ROLE_ORDER: Partial<Record<Role, number>> = { coach: 0, athlete: 1 };

/** Member list order: coaches, then athletes, then everyone else, each by last then first name. */
export const compareMembers = (
  a: { role: Role; firstName: string; lastName: string },
  b: { role: Role; firstName: string; lastName: string },
) =>
  (ROLE_ORDER[a.role] ?? 2) - (ROLE_ORDER[b.role] ?? 2) ||
  a.lastName.localeCompare(b.lastName) ||
  a.firstName.localeCompare(b.firstName);

// Notifications ------------------------------------------------------------------------------------

/**
 * Whether the reader's switches let a notification of `kind` through. Staff warnings always arrive.
 */
export const prefersNotification = (kind: NotificationKind, prefs: NotificationPrefs) =>
  kind === 'warning' || prefs[NOTIFICATION_PREF[kind]];

/**
 * Kinds that are about another person's own activity, so a block between the reader and that
 * person silences them (PRD §9). Join approvals, warnings and announcements still arrive. The one
 * list: `notify`, the in-app list (routes/notifications.ts) and the push outbox all use it.
 */
export const SILENCED_BY_BLOCKS: ReadonlySet<NotificationKind> = new Set(['reply', 'event']);

export const silencedByBlock = (kind: NotificationKind, blocked: boolean) =>
  blocked && SILENCED_BY_BLOCKS.has(kind);

/**
 * What a push says instead of the in-app text when the community is unknown. Push text shows on
 * lock screens and passes through Expo, Apple and Google.
 */
export const DISCREET_PUSH_TEXT = 'You have a new notification in Team Impact';

/**
 * The text a notification's push carries: its in-app text, or `DISCREET_PUSH_TEXT` when the
 * community is unknown (`null`). Every community is open now (care & resources ones included,
 * PRD open community §5), so a known one is named like any other. Both backends push through this.
 */
export const pushTextFor = (text: string, community: { kind: CommunityKind } | null) =>
  community ? text : DISCREET_PUSH_TEXT;

/**
 * A notification's text as it may be shown now, in the list or on a lock screen: an actor whose
 * account has been deleted becomes "Someone" (their name starts every text that has one: "Lisa
 * Gomez replied to your post"). Shared by the in-app list and the push worker.
 */
export const notificationTextFor = (
  text: string,
  actor: { firstName: string; lastName: string; deletedAt: Date | null } | null,
) => {
  if (!actor?.deletedAt) return text;
  const name = `${actor.firstName} ${actor.lastName}`;
  // The whole name and the space after it, never the start of a longer one.
  return text.startsWith(`${name} `) ? `Someone${text.slice(name.length)}` : text;
};
