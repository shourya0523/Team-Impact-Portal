import type { CommunityKind } from '@team-impact/contracts';

/**
 * Staff decisions on moderation tickets and communities (PRD §5, §9, Notion "Moderation"), as pure
 * rules both the mock and the database routes apply.
 */

export type Resolution = 'remove' | 'dismiss';
export type AuthorAction = 'warn' | 'suspend';

export const ALREADY_DECIDED = 'This ticket is already decided';

/**
 * What resolving a ticket does. A decided ticket stays decided: it is reopened only to act on the
 * author (e.g. of what the screen blocked), which must not log a second decision on the item, and
 * a different decision is a conflict.
 */
export const ticketDecision = (
  ticket: { status: 'open' | 'resolved'; resolution: Resolution | null },
  requested: Resolution,
): 'conflict' | 'decide' | 'already-decided' => {
  if (ticket.status !== 'resolved') return 'decide';
  return ticket.resolution === requested ? 'already-decided' : 'conflict';
};

/**
 * The author action to carry out: a retried request must not warn or suspend the author a second
 * time from the same ticket. `alreadyLogged` is the actions the log holds for this ticket.
 */
export const authorActionToTake = (
  requested: AuthorAction | undefined,
  alreadyLogged: readonly string[],
): AuthorAction | undefined =>
  requested && !alreadyLogged.includes(requested) ? requested : undefined;

/** Why a ticket's item has no author account to warn or suspend. */
export const noAuthorMessage = (targetKind: string) =>
  targetKind === 'profile'
    ? 'Children have no account to warn or suspend. Talk to their parent and coach.'
    : 'This item has no author account to act on';

export interface CommunityFacts {
  kind: CommunityKind;
  private: boolean;
  /** `approved`, `in_review` or `removed`. */
  moderation: string;
}

/**
 * Why staff can't set `official` on a community, or null. Only open, approved interest
 * communities can be official (CLAUDE.md: a private community can never be official). Turning it
 * off is always allowed for an interest community.
 */
export const officialRefusal = (c: CommunityFacts, official: boolean): string | null => {
  if (c.kind !== 'interest') return 'Only interest communities can be official';
  if (official && c.private) return 'Private communities can’t be official';
  if (official && c.moderation !== 'approved') {
    return 'Approve the community before marking it official';
  }
  return null;
};

/** Why `from` can't merge into `into`, or null. `sameId` is whether they are one community. */
export const mergeRefusal = (
  from: Pick<CommunityFacts, 'kind' | 'private'>,
  into: Pick<CommunityFacts, 'kind' | 'private'>,
  sameId: boolean,
): string | null => {
  if (sameId) return 'Pick a different community to merge into';
  if (from.kind !== into.kind) return 'Only communities of the same kind merge';
  if (from.kind === 'team' || from.kind === 'team_impact' || into.kind === 'team') {
    return 'Team and Team Impact communities can’t be merged';
  }
  // Members-only posts can't move somewhere anyone can read them.
  if (from.private && !into.private) {
    return 'A private community can only merge into another private one';
  }
  return null;
};

/** Why staff can't remove a community, or null. */
export const removalRefusal = (kind: CommunityKind): string | null =>
  kind === 'team' || kind === 'team_impact'
    ? 'Team and Team Impact communities can’t be removed'
    : null;
