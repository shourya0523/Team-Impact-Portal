import type { PeoplePage, PeopleQuery } from '@team-impact/contracts';
import { request } from './client';

/** The directory's search and switches, as the screen holds them (paging is added here). */
export type PeopleSearch = Omit<PeopleQuery, 'cursor' | 'limit'>;

/** `?q=…&alumni=true&cursor=…`: only the values that are set; switches go as "true" (off is left out). */
const peoplePath = (search: PeopleSearch, cursor?: string) => {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === '' || value === 'false') continue;
    q.set(key, String(value));
  }
  if (cursor) q.set('cursor', cursor);
  const s = q.toString();
  return s ? `/people?${s}` : '/people';
};

/** The people directory (open community §4), which replaced "Browse alumni". Not for recruiters. */
export const people = {
  people: (search: PeopleSearch, cursor?: string) =>
    request<PeoplePage>(peoplePath(search, cursor)),
};

export { peoplePath };
