import { PeoplePage, PeopleQuery, searchFilters } from '@team-impact/contracts';
import { canUsePeopleDirectory, PEOPLE_DIRECTORY_REFUSED } from '../../policy';
import type { ZodApp } from '../../zod';
import { peopleFor } from '../people';
import type { MockWorld } from '../world';
import { httpError, paginate, type Guards } from './context';

/**
 * The people directory (open community §4), which replaces "Browse alumni": adults only, never
 * staff-hidden or suspended accounts, never across a block. Recruiters use search and lists.
 */
export const registerPeopleRoutes = (app: ZodApp, world: MockWorld, { viewer }: Guards) => {
  app.get(
    '/people',
    { schema: { querystring: PeopleQuery, response: { 200: PeoplePage } } },
    async (request) => {
      const u = viewer(request);
      if (!canUsePeopleDirectory(u)) throw httpError(403, PEOPLE_DIRECTORY_REFUSED);
      const { cursor, limit, ...filters } = request.query;
      const people = peopleFor(world, u, filters);
      const page = paginate(people, { cursor, limit });
      world.track(u.id, {
        name: 'search.run',
        properties: {
          searchId: world.newId(),
          surface: 'people',
          filters: searchFilters(filters),
          resultCount: people.length,
        },
      });
      return page;
    },
  );
};
