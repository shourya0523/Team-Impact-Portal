import { z } from 'zod';
import { ClassYear, PageQuery, page } from './common';
import { TeamSummary } from './teams';
import { UserSummary } from './users';

/**
 * The people directory (open community §4), which replaces "Browse alumni": `GET /people`.
 * Adults only (never teens or children), never accounts staff hid or suspended, never across a
 * block. Recruiters don't get it (they use search and lists). Query values arrive as strings, so
 * the switches are `"true"` / `"false"`.
 */
export const PeopleQuery = PageQuery.extend({
  /** Matched case-insensitively against first and last name. */
  q: z.string().trim().min(1).max(80).optional(),
  /** Athletes whose class year is over (`isAlumni`). */
  alumni: z.stringbool().optional(),
  /** Open to mentoring. */
  mentoring: z.stringbool().optional(),
  /** Open to hiring. */
  hiring: z.stringbool().optional(),
  /** Former Team IMPACT kids. */
  teamImpactAlum: z.stringbool().optional(),
  /** Matched against the sports of the person's teams, case-insensitively, anywhere. */
  sport: z.string().trim().min(1).max(60).optional(),
  /** Matched against the city on the person's published card, case-insensitively, anywhere. */
  city: z.string().trim().min(1).max(80).optional(),
});
export type PeopleQuery = z.input<typeof PeopleQuery>;
export type PeopleFilters = z.output<typeof PeopleQuery>;

/** One person in the directory. No contact details: those stay on the profile and card. */
export const PersonListing = z.object({
  user: UserSummary,
  /** Teams the viewer may know about (a parent's teams only to people on them). */
  teams: z.array(TeamSummary),
  /** Athletes only; null for other roles. */
  classYear: ClassYear.nullable(),
  /** From the published card, when there is one. */
  city: z.string().nullable(),
  alumni: z.boolean(),
  openToMentoring: z.boolean(),
  openToHiring: z.boolean(),
  teamImpactAlum: z.boolean(),
});
export type PersonListing = z.infer<typeof PersonListing>;

export const PeoplePage = page(PersonListing);
export type PeoplePage = z.infer<typeof PeoplePage>;
