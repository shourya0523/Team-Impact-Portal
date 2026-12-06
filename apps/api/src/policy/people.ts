import { type Actor, can, isAlumni, type PeopleFilters, type Role } from '@team-impact/contracts';

/**
 * The people directory (`GET /people`, open community §4), which replaces "Browse alumni". Pure:
 * the caller looks up each person's facts (mock: `MockWorld`; real: a query whose `WHERE` already
 * leaves out teens, staff-hidden and suspended accounts) and filters the rows through these.
 */

/** One account as the directory needs it. */
export interface DirectoryPersonFacts {
  id: string;
  role: Role;
  teamIds: readonly string[];
  /** Athletes only: decides alumni status (`isAlumni`). */
  classYear: number | null;
  /** Sports of the person's teams. */
  sports: readonly string[];
  /** From their published card, when there is one. */
  city: string | null;
  firstName: string;
  lastName: string;
  openToMentoring: boolean;
  openToHiring: boolean;
  teamImpactAlum: boolean;
  suspended: boolean;
  /** Staff hid the account from the directory. */
  hiddenByStaff: boolean;
  /** The viewer and this person blocked each other. */
  blocked: boolean;
}

/** Recruiters don't get the people directory: they use search and lists. */
export const canUsePeopleDirectory = (viewer: Pick<Actor, 'role'>): boolean =>
  viewer.role !== 'recruiter';

export const PEOPLE_DIRECTORY_REFUSED = 'Recruiters find athletes through search and lists';

/**
 * Whether `person` is listed for `viewer` at all: adults only (never teens, and children have no
 * account), never recruiters (closed to non-recruiters, `person.read`), never staff-hidden or
 * suspended accounts, never across a block, and never the viewer themselves.
 */
export const directoryVisible = (viewer: Actor, person: DirectoryPersonFacts): boolean =>
  canUsePeopleDirectory(viewer) &&
  person.id !== viewer.id &&
  person.role !== 'teen' &&
  person.role !== 'recruiter' &&
  !person.suspended &&
  !person.hiddenByStaff &&
  !person.blocked &&
  can(viewer, 'person.read', {
    id: person.id,
    role: person.role,
    teamIds: person.teamIds,
    card: null,
    blocked: person.blocked,
  });

/** Whether the person is alumni: an athlete whose class year is over. Never any other role. */
export const personIsAlumni = (
  person: Pick<DirectoryPersonFacts, 'role' | 'classYear'>,
  today: Date = new Date(),
): boolean =>
  person.role === 'athlete' && person.classYear !== null && isAlumni(person.classYear, today);

const contains = (value: string, wanted: string) =>
  value.toLowerCase().includes(wanted.trim().toLowerCase());

/**
 * Whether `person` matches the directory's search text and filters. Switches set to `false` don't
 * narrow (they mean "not filtering"); text matches case-insensitively anywhere.
 */
export const matchesPeopleFilters = (
  person: DirectoryPersonFacts,
  filters: Omit<PeopleFilters, 'cursor' | 'limit'>,
  today: Date = new Date(),
): boolean =>
  (!filters.q || contains(`${person.firstName} ${person.lastName}`, filters.q)) &&
  (!filters.alumni || personIsAlumni(person, today)) &&
  (!filters.mentoring || person.openToMentoring) &&
  (!filters.hiring || person.openToHiring) &&
  (!filters.teamImpactAlum || person.teamImpactAlum) &&
  (!filters.sport || person.sports.some((s) => contains(s, filters.sport ?? ''))) &&
  (!filters.city || (!!person.city && contains(person.city, filters.city)));
