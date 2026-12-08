import type { CommunityKind, Role } from '@team-impact/contracts';

/**
 * Teen visibility (CLAUDE.md hard rules, PRD §2, §6): a teen's name only ever shows in the
 * community of a team they're on. Not another team's, not Team Impact's or an interest one, and
 * not their old team's once a coach removes them. Posting and commenting already refuse it; every
 * read checks again (posts, comments, comment counts), so nothing that slipped in can leak.
 *
 * Pure: the caller looks up the author's role and current team ids (mock: `MockWorld.teamIdsOf`;
 * real: team-community memberships) and the community's kind and team.
 */
export interface AuthorFacts {
  role: Role;
  /** Teams the author is on now. */
  teamIds: readonly string[];
}

export interface PlaceFacts {
  kind: CommunityKind;
  /** Set for a team community, null otherwise. */
  teamId: string | null;
}

/** True when `author` is a teen and `place` is not the community of a team they're on. */
export const teenOutsideTeam = (author: AuthorFacts, place: PlaceFacts): boolean =>
  author.role === 'teen' &&
  (place.kind !== 'team' || place.teamId === null || !author.teamIds.includes(place.teamId));

/**
 * True when a stored notification names a teen where their name may no longer show: a reply they
 * sent while on the team, once they've left it. The in-app list hides it and the push worker
 * doesn't send it (mock and real). `actor` is null when the notification has no actor.
 */
export const formerTeenReply = (
  kind: string,
  actor: AuthorFacts | null,
  place: PlaceFacts,
): boolean => kind === 'reply' && !!actor && teenOutsideTeam(actor, place);
