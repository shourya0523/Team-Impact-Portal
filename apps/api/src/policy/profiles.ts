import type {
  CommunityKind,
  ProfileCommunity,
  Role,
  SharedContact,
} from '@team-impact/contracts';

/**
 * What a profile shows its viewer (CLAUDE.md, PRD §2, §5, §6) as pure functions over plain data.
 * Whether a viewer may open a profile at all is `can(..., 'person.read' | 'child.read')` in
 * `@team-impact/contracts`; these decide what the profile lists once it opens.
 */

export interface ListedCommunity {
  id: string;
  name: string;
  kind: CommunityKind;
  private: boolean;
  approved: boolean;
  /** The viewer may see the community exists (`can(..., 'community.see')`). */
  viewerCanSee: boolean;
  /** The profile's owner is on the team (team communities) or a member (interest communities). */
  ownerIsMember: boolean;
}

/**
 * Communities a profile lists: the owner's team communities and open, approved interest
 * communities the viewer can see. Never medical (PRD §5), never private, never Team Impact's, and
 * none at all for recruiters, so a membership the athlete didn't make searchable can't reach the
 * employer side.
 */
export const profileCommunities = (
  viewerRole: Role,
  all: readonly ListedCommunity[],
): ProfileCommunity[] => {
  if (viewerRole === 'recruiter') return [];
  return all.flatMap((c): ProfileCommunity[] => {
    if (!c.viewerCanSee || !c.approved || !c.ownerIsMember) return [];
    if (c.kind === 'team') return [{ id: c.id, name: c.name, kind: 'team' }];
    if (c.kind !== 'interest' || c.private) return [];
    return [{ id: c.id, name: c.name, kind: 'interest' }];
  });
};

/**
 * Teams a person's profile lists. A parent's team points at their child, so only people on it
 * (and the parent, and staff) see it.
 */
export const visibleTeamIds = (
  owner: { id: string; role: Role; teamIds: readonly string[] },
  viewer: { id: string; role: Role; teamIds: readonly string[] },
): string[] =>
  owner.teamIds.filter(
    (teamId) =>
      owner.role !== 'parent' ||
      owner.id === viewer.id ||
      viewer.teamIds.includes(teamId) ||
      viewer.role === 'staff',
  );

/** Profiles show contacts only to the audiences the athlete chose; never on the owner's own page. */
export const profileContact = (
  ownerId: string,
  viewerId: string,
  shared: SharedContact,
): SharedContact => (ownerId === viewerId ? {} : shared);
