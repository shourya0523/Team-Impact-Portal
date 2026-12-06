import {
  canCreateCommunity,
  canJoinCommunity,
  type CommunityKind,
  type CreatableCommunityKind,
} from './communities';
import type { ModerationStatus } from './moderation';
import type { Role } from './roles';

/**
 * Who can see and do what (PRD v2 §2, §5, §6), in one place. `can(actor, action, target)` is a
 * pure function of plain facts: callers (the mock world today, the database routes later) look up
 * roles, team links, blocks and card settings and pass them in, so the rules never depend on where
 * the data lives. Clients may call it to hide what they can't do; the API still enforces it.
 */

/** The signed-in account asking. Children under 13 never log in, so are never an actor. */
export interface Actor {
  id: string;
  role: Role;
  teamIds: readonly string[];
  /** Recruiters only. */
  companyId?: string | null;
}

/**
 * What decides who reads a card, and whether it reaches the employer portal at all. Every
 * non-staff account has a card; `athleteId` is its owner whatever their role.
 */
export interface CardFacts {
  athleteId: string;
  ownerRole: Role;
  /** The card's team (shown on the face); approved parents on it get the family contact set. */
  teamId: string | null;
  /** Every team the owner is on now: a teen's card reaches only these teams. */
  ownerTeamIds: readonly string[];
  published: boolean;
  openToRecruiting: boolean;
  ownerSuspended: boolean;
  /**
   * The actor and the card's owner blocked each other (PRD §9). Blocks cut both ways: neither
   * sees the other's card. False when there's no particular actor (e.g. `recruiterVisible`).
   */
  blocked: boolean;
}

/**
 * A community, as the rules need it. An interest community's category (general or care &
 * resources) changes none of them, so it isn't a fact here.
 */
export interface CommunityFacts {
  kind: CommunityKind;
  /** Interest communities only. */
  official?: boolean;
  moderation: ModerationStatus;
  createdById?: string;
  /** The actor belongs to it (for a team community: is on the team). */
  isMember: boolean;
}

/** A post, comment or event, as seen by the actor. */
export interface ContentFacts {
  authorId: string;
  /** Official Team Impact content can't be blocked. */
  official?: boolean;
  /**
   * Staff content in Team Impact's own community, which a block doesn't hide either. Staff content
   * anywhere else stays blockable (PRD §5, v2.4).
   */
  staffInTeamImpact?: boolean;
  /** Either the actor or the author blocked the other. */
  blocked: boolean;
  reportedByActor: boolean;
  authorSuspended: boolean;
}

interface Targets {
  /**
   * An under-13 profile, run by `parentId`. `parentBlocked`: the actor and the parent blocked
   * each other, which hides the family's child too.
   */
  'child.read': { parentId: string; teamId: string | null; parentBlocked: boolean };
  'teen.read': { id: string; teamIds: readonly string[]; blocked: boolean };
  /** Any other account's plain profile. */
  'person.read': {
    id: string;
    role: Role;
    teamIds: readonly string[];
    companyId?: string | null;
    card: CardFacts | null;
    /** The actor and this person blocked each other. */
    blocked: boolean;
  };
  'card.read': CardFacts;
  /** Any of the card's contact details. */
  'card.contacts': CardFacts;
  'community.see': CommunityFacts;
  'community.read': CommunityFacts;
  'community.join': { kind: CommunityKind };
  /** Starting a community of a kind. */
  'community.create': { kind: CreatableCommunityKind };
  'community.members': CommunityFacts;
  /** One person appearing in a community's member list. */
  'community.listMember': {
    kind: CommunityKind;
    memberId: string;
    memberRole: Role;
    blocked: boolean;
  };
  'team.roster': { teamId: string };
  /**
   * One member (with their children, for a parent) appearing on the team's roster. `blocked`:
   * the actor and the member blocked each other.
   */
  'team.listMember': { teamId: string; memberId: string; blocked: boolean };
  'team.manage': { teamId: string };
  'team.leave': { teamId: string };
  'team.familyContacts': { teamId: string };
  /**
   * One athlete's family-shared contacts on the team's Athletes list (PRD §6, F4). `blocked`: the
   * actor and that athlete blocked each other. Pass false to ask about the list as a whole.
   */
  'team.athleteContacts': { teamId: string; blocked: boolean };
  'content.read': ContentFacts;
  'content.reply': ContentFacts;
}

export type Action = keyof Targets;
export type Target<A extends Action> = Targets[A];

const onTeam = (a: Actor, teamId: string | null) => teamId !== null && a.teamIds.includes(teamId);
const sharesTeam = (a: Actor, teamIds: readonly string[]) => teamIds.some((t) => onTeam(a, t));

/**
 * On the employer portal at all: a published card, open to recruiting, of an athlete (current or
 * alumni) who isn't suspended. Never a teen's card, never another role's.
 */
export const recruiterVisible = (card: CardFacts) =>
  card.published && card.openToRecruiting && !card.ownerSuspended && card.ownerRole === 'athlete';

/** Whose contact choices apply to the actor: all of them, a chosen set, or none. */
export type ContactAudience = 'owner' | 'recruiters' | 'families' | 'none';

/**
 * Teens never see contacts; approved parents on the card's team see the family set, recruiters
 * their own set (only for cards on the employer portal). Everyone else who may read a card sees
 * its face only.
 */
export const contactAudience = (a: Actor, card: CardFacts): ContactAudience => {
  if (a.id === card.athleteId) return 'owner';
  if (!can(a, 'card.read', card)) return 'none';
  if (a.role === 'recruiter') return 'recruiters';
  if (a.role === 'parent' && onTeam(a, card.teamId)) return 'families';
  return 'none';
};

/** Why a member list is closed to the actor, or null when it's open. */
export type MembersDenial = 'recruiter' | 'team_impact' | 'not_member';

export const membersDenial = (a: Actor, c: CommunityFacts): MembersDenial | null => {
  if (a.role === 'recruiter') return 'recruiter';
  if (c.kind === 'team_impact') return 'team_impact';
  if (!can(a, 'community.read', c)) return 'not_member';
  return null;
};

const canSeeCommunity = (a: Actor, c: CommunityFacts) => {
  if (c.moderation === 'removed') return false;
  const creator = c.createdById === a.id;
  if (c.moderation !== 'approved' && a.role !== 'staff' && !creator) return false;
  if (a.role === 'staff') return true;
  switch (c.kind) {
    case 'team':
      return c.isMember;
    case 'team_impact':
    case 'interest':
      // Every interest community is open: anyone finds and joins it, recruiters included.
      return true;
  }
};

const canReadContent = (a: Actor, x: ContentFacts) =>
  !x.reportedByActor && !(x.blocked && !x.official && !x.staffInTeamImpact) && !x.authorSuspended;

const RULES: { [A in Action]: (a: Actor, t: Targets[A]) => boolean } = {
  // Team and family only: the parent, and accounts on the child's team. Recruiters never, and
  // not someone who blocked the parent (or was blocked by them).
  'child.read': (a, t) =>
    a.role !== 'recruiter' && (a.id === t.parentId || (onTeam(a, t.teamId) && !t.parentBlocked)),

  // Their own team (and themselves); recruiters never; not across a block.
  'teen.read': (a, t) =>
    a.id === t.id || (a.role !== 'recruiter' && !t.blocked && sharesTeam(a, t.teamIds)),

  'person.read': (a, t) => {
    if (t.role === 'teen') return RULES['teen.read'](a, t);
    if (t.id === a.id || a.role === 'staff' || t.role === 'staff') return true;
    // Blocks cut both ways (PRD §9). Staff are never blocked, so they're unaffected above.
    if (t.blocked) return false;
    if (a.role === 'recruiter') {
      // Athletes without open-to-recruiting don't exist on the employer side; colleagues do.
      if (t.role === 'recruiter') return !!a.companyId && t.companyId === a.companyId;
      return !!t.card && recruiterVisible(t.card);
    }
    if (t.role === 'recruiter') return false;
    // Every community is open now, so any signed-in member reads any adult (athletes, coaches,
    // parents, members). Teens are covered above: only their own team.
    return true;
  },

  // The owner; staff; once published, anyone who may read the owner as a person. A teen's card
  // stays with their own team; recruiters only ever get cards on the employer portal. Blocks cut
  // both ways.
  'card.read': (a, card) => {
    if (a.id === card.athleteId) return true;
    if (card.blocked && a.role !== 'staff') return false;
    if (!card.published) return false;
    if (a.role === 'staff') return true;
    if (a.role === 'recruiter') return recruiterVisible(card);
    return RULES['person.read'](a, {
      id: card.athleteId,
      role: card.ownerRole,
      teamIds: card.ownerTeamIds,
      card,
      blocked: card.blocked,
    });
  },

  'card.contacts': (a, card) => contactAudience(a, card) !== 'none',

  'community.see': canSeeCommunity,

  // Whose posts and events reach the feed: members, plus what recruiters may read.
  // Recruiters also read Team Impact's and official communities without joining.
  'community.read': (a, c) =>
    canSeeCommunity(a, c) &&
    (c.isMember ||
      (a.role === 'recruiter' &&
        (c.kind === 'team_impact' || (c.kind === 'interest' && !!c.official)))),

  'community.join': (a, t) => canJoinCommunity(a.role, t.kind),

  // What the role may make (PRD §5).
  'community.create': (a, t) => canCreateCommunity(a.role, t.kind),

  'community.members': (a, c) => membersDenial(a, c) === null,

  // A teen's name only appears in their own team's community; blocks cut both ways.
  'community.listMember': (a, t) =>
    (t.memberRole !== 'teen' || t.kind === 'team') && (t.memberId === a.id || !t.blocked),

  'team.roster': (a, t) => a.role === 'staff' || onTeam(a, t.teamId),

  // A block hides the member from the actor's roster, except from the people who run the team:
  // its coaches and staff still see everyone, so a block can't hide anyone from being managed.
  'team.listMember': (a, t) =>
    a.id === t.memberId || !t.blocked || RULES['team.manage'](a, { teamId: t.teamId }),

  // Approve, remove, edit, make codes and invite coaches.
  'team.manage': (a, t) => a.role === 'staff' || (a.role === 'coach' && onTeam(a, t.teamId)),

  // A parent can take their family off the team (their children go with them). Athletes and
  // teens are on a team because they play for it, so the coach takes them off; a coach leaves
  // through staff, since a team always keeps a coach.
  'team.leave': (a, t) => a.role === 'parent' && onTeam(a, t.teamId),

  // The team's own coaches only. Staff manage the team but don't need a family's phone.
  'team.familyContacts': (a, t) => a.role === 'coach' && onTeam(a, t.teamId),

  // Approved parents on the team; never across a block (PRD §9), whichever side made it. Teens
  // are never parents, so they never see athletes' contacts this way.
  'team.athleteContacts': (a, t) => a.role === 'parent' && onTeam(a, t.teamId) && !t.blocked,

  'content.read': canReadContent,

  // Blocked users can't reply to what they can't read.
  'content.reply': canReadContent,
};

export const can = <A extends Action>(actor: Actor, action: A, target: Targets[A]): boolean =>
  RULES[action](actor, target);
