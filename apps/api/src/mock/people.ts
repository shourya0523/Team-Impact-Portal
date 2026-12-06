import type { PeopleFilters, PersonListing } from '@team-impact/contracts';
import {
  type DirectoryPersonFacts,
  directoryVisible,
  matchesPeopleFilters,
  personIsAlumni,
  visibleTeamIds,
} from '../policy';
import { summaryOf, type MockUser } from './fixtures';
import { actorOf } from './policy';
import { blockedBetween } from './safety';
import { isSuspended } from './staff-tools';
import type { MockWorld } from './world';

/**
 * The people directory (`GET /people`, open community §4), on the mock world. The rules are
 * `directoryVisible` / `matchesPeopleFilters` in `src/policy/people.ts`, shared with the real
 * route; this file only looks the facts up.
 */

/** One account as the directory sees it, from `viewer`'s side of any block. */
export const directoryFacts = (
  world: MockWorld,
  person: MockUser,
  viewer: MockUser,
): DirectoryPersonFacts => {
  const teamIds = world.teamIdsOf(person.id);
  const card = world.cards.find((c) => c.face.athleteId === person.id);
  return {
    id: person.id,
    role: person.role,
    teamIds,
    classYear: person.role === 'athlete' ? (card?.face.classYear ?? null) : null,
    sports: teamIds.flatMap((t) => world.teams.find((team) => team.id === t)?.sport ?? []),
    city: card?.visibility.published ? card.face.city : null,
    firstName: person.firstName,
    lastName: person.lastName,
    openToMentoring: person.openToMentoring ?? false,
    openToHiring: person.openToHiring ?? false,
    teamImpactAlum: person.teamImpactAlum ?? false,
    suspended: isSuspended(world, person.id),
    // The mock has no staff "hide from the directory" switch; suspension covers it here.
    hiddenByStaff: false,
    blocked: blockedBetween(world, viewer.id, person.id),
  };
};

/** Everyone `viewer` may find in the directory with these filters, by last then first name. */
export const peopleFor = (
  world: MockWorld,
  viewer: MockUser,
  filters: Omit<PeopleFilters, 'cursor' | 'limit'>,
): PersonListing[] => {
  const actor = actorOf(world, viewer);
  return world.users
    .map((person) => ({ person, facts: directoryFacts(world, person, viewer) }))
    .filter(({ facts }) => directoryVisible(actor, facts) && matchesPeopleFilters(facts, filters))
    .sort(
      (a, b) =>
        a.person.lastName.localeCompare(b.person.lastName) ||
        a.person.firstName.localeCompare(b.person.firstName),
    )
    .map(({ person, facts }) => ({
      user: summaryOf(person),
      teams: visibleTeamIds(
        { id: person.id, role: person.role, teamIds: facts.teamIds },
        { id: viewer.id, role: viewer.role, teamIds: actor.teamIds },
      ).map(world.teamSummary),
      classYear: facts.classYear,
      city: facts.city,
      alumni: personIsAlumni(facts),
      openToMentoring: facts.openToMentoring,
      openToHiring: facts.openToHiring,
      teamImpactAlum: facts.teamImpactAlum,
    }));
};
