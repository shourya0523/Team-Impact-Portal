import {
  can,
  type Actor,
  type CommunityKind,
  type CreatableCommunityKind,
  type FeedScope,
  MEMBERS_PRIVATE_MEDICAL,
  type MembersDenial,
  type ModerationStatus,
  type NotificationKind,
  type NotificationPrefs,
  NOTIFICATION_PREF,
  type Role,
} from '@team-impact/contracts';

/**
 * Community, post, event and notification rules moved out of `MockWorld` (src/mock/world.ts,
 * activity.ts, community-members.ts) so the mock and the database routes decide them the same way
 * (CLAUDE.md hard rules: medical and private communities, teen names, staff skip screening). Pure:
 * callers look the facts up and pass them in. Visibility of the community itself is `can()` in
 * contracts (`community.see`, `community.read`, `community.members`).
 */

/** User-made communities: the kinds people create, join, request and leave. */
export const isUserMade = (kind: CommunityKind): kind is CreatableCommunityKind =>
  kind === 'interest' || kind === 'medical';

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

/**
 * Why `role` can't start a community of `kind`, as the mock answers it, or null. With the medical
 * switch off the kind doesn't exist anywhere (PRD §11), so it reads as a bad choice (400), not a
 * refusal (403).
 */
export const createRefusal = (
  actor: Actor,
  kind: CreatableCommunityKind,
  medicalEnabled: boolean,
): { status: 400 | 403; message: string } | null => {
  if (can(actor, 'community.create', { kind, medicalEnabled })) return null;
  if (kind === 'medical' && !medicalEnabled) {
    return { status: 400, message: 'Choose a kind of community' };
  }
  return { status: 403, message: 'You can’t create this kind of community' };
};

/** Names are unique per kind, ignoring case and surrounding space. */
export const sameCommunityName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

export type JoinOutcome =
  | { error: string }
  /** Already a member: nothing to do. */
  | { action: 'none' }
  /** Private: a request the creator approves, like a team's join request. */
  | { action: 'request' }
  | { action: 'join' };

/**
 * Joining an interest or medical community. Team communities follow the team and everyone is
 * already in Team Impact's; teens and recruiters never join medical ones; nobody joins one held
 * for review. A private community takes a request instead (CLAUDE.md).
 */
export const joinOutcome = (
  c: { kind: CommunityKind; moderation: ModerationStatus; private: boolean },
  role: Role,
  isMember: boolean,
): JoinOutcome => {
  if (!isUserMade(c.kind)) return { error: 'This community can’t be joined directly' };
  if (!can({ id: '', role, teamIds: [] }, 'community.join', { kind: c.kind })) {
    return { error: 'You can’t join this community' };
  }
  if (c.moderation !== 'approved') return { error: 'You can’t join this community' };
  if (isMember) return { action: 'none' };
  return { action: c.private ? 'request' : 'join' };
};

/** Only a user-made community's creator sees and decides its join requests. */
export const decidesJoins = (
  c: { kind: CommunityKind; createdById: string | null },
  viewerId: string,
) => isUserMade(c.kind) && c.createdById === viewerId;

export const DECIDE_REFUSED = 'Only the creator decides who joins';
export const NO_SUCH_REQUEST = 'No such request';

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
 * Whether the viewer is told who created a user-made community. A medical community's creator is
 * always a member, so naming them to anyone else would show medical membership (PRD §5): only the
 * creator is told it's theirs.
 */
export const namesCreator = (
  c: { kind: CommunityKind; createdById: string | null },
  viewerId: string,
) => c.kind !== 'medical' || c.createdById === viewerId;

/**
 * A teen's name never appears outside their team (CLAUDE.md): outside a team community their RSVP
 * counts, but the organizer doesn't see who it is.
 */
export const listsAttendee = (attendeeRole: Role, communityKind: CommunityKind) =>
  attendeeRole !== 'teen' || communityKind === 'team';

/** Which communities a Home feed chip covers. Each narrows what the reader already reads. */
export const inFeedScope = (scope: FeedScope, kind: CommunityKind) =>
  scope === 'all' || (kind === 'team') === (scope === 'team');

/** The feed name a cursor is bound to, so a cursor from one chip or community fails on another. */
export const homeFeedName = (scope: FeedScope) => (scope === 'all' ? 'home' : `home:${scope}`);

// Member lists -------------------------------------------------------------------------------------

export const MEMBERS_DENIALS: Record<MembersDenial, string> = {
  recruiter: 'Recruiters don’t see member lists',
  medical: MEMBERS_PRIVATE_MEDICAL,
  team_impact: 'Everyone is in the Team Impact community',
  private: 'A private community’s members are for members only',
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
 * person silences them (PRD §9). Join approvals, warnings and announcements still arrive.
 */
const SILENCED_BY_BLOCKS: ReadonlySet<NotificationKind> = new Set(['reply', 'event']);

export const silencedByBlock = (kind: NotificationKind, blocked: boolean) =>
  blocked && SILENCED_BY_BLOCKS.has(kind);

/**
 * The join-approved notice. A medical community's creator stays unnamed, even to the member they
 * let in (PRD §5).
 */
export const joinApprovedNotice = (
  c: { kind: CommunityKind; name: string },
  approver: { id: string; firstName: string; lastName: string },
): { actorId: string | null; text: string } =>
  c.kind === 'medical'
    ? { actorId: null, text: `Your request to join ${c.name} was approved` }
    : {
        actorId: approver.id,
        text: `${approver.firstName} ${approver.lastName} let you into ${c.name}`,
      };

/**
 * What a push says instead of the in-app text when the community is medical or private. Push text
 * shows on lock screens and passes through Expo, Apple and Google, so it never names the community,
 * an event or a person in one (CLAUDE.md: medical membership is never shown; private communities
 * show nothing to non-members).
 */
export const DISCREET_PUSH_TEXT = 'You have a new notification in Team Impact';

/**
 * The text a notification's push carries: its in-app text, or `DISCREET_PUSH_TEXT` when the
 * community is medical, private, or unknown (`null`). Both backends push through this.
 */
export const pushTextFor = (
  text: string,
  community: { kind: CommunityKind; private?: boolean } | null,
) => (!community || community.kind === 'medical' || community.private ? DISCREET_PUSH_TEXT : text);
