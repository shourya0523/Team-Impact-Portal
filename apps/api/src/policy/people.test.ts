import { describe, expect, it } from 'vitest';
import type { Actor } from '@team-impact/contracts';
import {
  canUsePeopleDirectory,
  type DirectoryPersonFacts,
  directoryVisible,
  matchesPeopleFilters,
  personIsAlumni,
} from './people';

const TODAY = new Date('2026-12-05T12:00:00Z');
const viewer = (role: Actor['role'], id = 'viewer'): Actor => ({ id, role, teamIds: [] });

const person = (over: Partial<DirectoryPersonFacts> = {}): DirectoryPersonFacts => ({
  id: 'p',
  role: 'athlete',
  teamIds: ['t9'],
  classYear: 2024,
  sports: ['Soccer'],
  city: 'Boston, MA',
  firstName: 'Maya',
  lastName: 'Okafor',
  openToMentoring: true,
  openToHiring: false,
  teamImpactAlum: false,
  suspended: false,
  hiddenByStaff: false,
  blocked: false,
  ...over,
});

describe('people directory visibility', () => {
  it('is closed to recruiters', () => {
    expect(canUsePeopleDirectory(viewer('recruiter'))).toBe(false);
    expect(directoryVisible(viewer('recruiter'), person())).toBe(false);
  });

  it('lists adults of every role but recruiters, to anyone else, across teams', () => {
    for (const role of ['athlete', 'coach', 'parent', 'member', 'staff'] as const) {
      expect(directoryVisible(viewer('athlete'), person({ role })), role).toBe(true);
    }
    for (const v of ['teen', 'member', 'parent', 'staff'] as const) {
      expect(directoryVisible(viewer(v), person()), v).toBe(true);
    }
  });

  it('never lists teens, recruiters, suspended, staff-hidden or blocked accounts, or yourself', () => {
    expect(directoryVisible(viewer('athlete'), person({ role: 'teen', teamIds: [] }))).toBe(false);
    expect(directoryVisible(viewer('staff'), person({ role: 'teen' }))).toBe(false);
    expect(directoryVisible(viewer('athlete'), person({ role: 'recruiter' }))).toBe(false);
    expect(directoryVisible(viewer('athlete'), person({ suspended: true }))).toBe(false);
    expect(directoryVisible(viewer('athlete'), person({ hiddenByStaff: true }))).toBe(false);
    expect(directoryVisible(viewer('athlete'), person({ blocked: true }))).toBe(false);
    expect(directoryVisible(viewer('athlete', 'p'), person())).toBe(false);
  });
});

describe('people directory filters', () => {
  it('treats only athletes past their class year as alumni', () => {
    expect(personIsAlumni(person({ classYear: 2026 }), TODAY)).toBe(true);
    expect(personIsAlumni(person({ classYear: 2027 }), TODAY)).toBe(false);
    expect(personIsAlumni(person({ role: 'member', classYear: 2010 }), TODAY)).toBe(false);
    expect(personIsAlumni(person({ classYear: null }), TODAY)).toBe(false);
  });

  it('narrows by each switch and text filter, and ignores switches set to false', () => {
    const p = person();
    expect(matchesPeopleFilters(p, {}, TODAY)).toBe(true);
    expect(matchesPeopleFilters(p, { alumni: true, mentoring: true }, TODAY)).toBe(true);
    expect(matchesPeopleFilters(p, { hiring: true }, TODAY)).toBe(false);
    expect(matchesPeopleFilters(p, { hiring: false }, TODAY)).toBe(true);
    expect(matchesPeopleFilters(p, { teamImpactAlum: true }, TODAY)).toBe(false);
    expect(matchesPeopleFilters(p, { sport: 'socc' }, TODAY)).toBe(true);
    expect(matchesPeopleFilters(p, { sport: 'tennis' }, TODAY)).toBe(false);
    expect(matchesPeopleFilters(p, { city: 'boston' }, TODAY)).toBe(true);
    expect(matchesPeopleFilters(person({ city: null }), { city: 'boston' }, TODAY)).toBe(false);
    expect(matchesPeopleFilters(p, { q: 'maya ok' }, TODAY)).toBe(true);
    expect(matchesPeopleFilters(p, { q: 'jordan' }, TODAY)).toBe(false);
    expect(matchesPeopleFilters(person({ classYear: 2028 }), { alumni: true }, TODAY)).toBe(false);
  });
});
