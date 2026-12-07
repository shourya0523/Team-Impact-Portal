import type { DeckItem, RecruiterSearchFilters } from '@team-impact/contracts';
import { type DeckCardFacts, deckEligible, identityFilterRefusal } from '../policy';
import type { MockCard, MockList, MockUser } from './fixtures';
import { cardFacts } from './policy';
import type { MockWorld } from './world';

/**
 * A recruiter list's quick-review deck (open community §6), on the mock world. The rules are
 * `deckEligible` / `deckDecisionProblem` in `src/policy/recruiter.ts`, shared with the real routes;
 * this file only looks the facts up.
 */

/** The card as a list's filters see it, with `viewer`'s block towards its owner. */
export const deckFacts = (world: MockWorld, card: MockCard, viewer: MockUser): DeckCardFacts => {
  const team = card.face.teamId ? world.teams.find((t) => t.id === card.face.teamId) : undefined;
  return {
    ...cardFacts(world, card, viewer),
    classYear: card.face.classYear,
    major: card.face.major,
    city: card.face.city,
    region: card.face.region,
    sport: team?.sport ?? null,
    division: team?.division ?? null,
    experience: card.face.experience,
    // Opted in to being found through an official community (`recruiterSearchOptIn`).
    findableCommunityIds: world.communities
      .filter(
        (c) =>
          c.kind === 'interest' &&
          c.official &&
          c.moderation === 'approved' &&
          c.members.some((m) => m.userId === card.face.athleteId && m.recruiterSearchOptIn),
      )
      .map((c) => c.id),
  };
};

/** Where the athlete stands with the list: already on it, or passed for it. */
const standing = (list: MockList, athleteId: string) => ({
  onList: list.entries.some((e) => e.athleteId === athleteId),
  passed: list.passes.some((p) => p.athleteId === athleteId),
});

const flags = (world: MockWorld) => ({ identitySearch: world.flags.identitySearch });

/** Whether this athlete is in the list's deck for `u` right now. */
export const inDeck = (world: MockWorld, list: MockList, athleteId: string, u: MockUser) => {
  const card = world.cards.find((c) => c.face.athleteId === athleteId);
  return (
    !!card &&
    deckEligible(deckFacts(world, card, u), list.filters, standing(list, athleteId), flags(world))
  );
};

/**
 * The list's deck as `u` sees it, in a stable order (by athlete id), from after `cursor` (the last
 * athlete id of the previous page). Keyed on the athlete rather than an offset, so saving or
 * passing a card doesn't shift the next page.
 */
export const deckPage = (
  world: MockWorld,
  list: MockList,
  u: MockUser,
  { cursor, limit }: { cursor?: string; limit: number },
): { items: DeckItem[]; nextCursor: string | null } => {
  const eligible = world.cards
    .filter((card) => inDeck(world, list, card.face.athleteId, u))
    .map((card) => card.face.athleteId)
    .sort()
    .filter((athleteId) => !cursor || athleteId > cursor);
  const ids = eligible.slice(0, limit);
  return {
    items: ids.map((athleteId) => ({
      card: world.cardFor(athleteId, u)!,
      latestNote: world.latestNote(athleteId, list.companyId),
    })),
    nextCursor: eligible.length > limit ? ids.at(-1)! : null,
  };
};

/**
 * Why a list can't have these filters, or null. A community filter follows the identity-search
 * rules: behind the flag, official interest communities only.
 */
export const listFiltersProblem = (
  world: MockWorld,
  filters: RecruiterSearchFilters,
): string | null => {
  if (!filters.communityId) return null;
  const found = world.communities.find((c) => c.id === filters.communityId);
  return identityFilterRefusal(
    world.flags.identitySearch,
    found
      ? {
          kind: found.kind,
          official: found.kind === 'interest' && found.official,
          moderation: found.moderation,
        }
      : null,
  );
};
