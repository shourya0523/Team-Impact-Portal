import { z } from 'zod';

/**
 * Account roles (PRD §2, open community Dec 2026). Children under 13 have no login, so they are
 * not a role: they exist only as a profile run by a parent. Alumni is a status of an athlete
 * (`isAlumni`), not a role; `member` is the general adult account for everyone else in the
 * community (supporters, friends, former Team IMPACT kids, volunteers).
 */
export const ROLES = [
  'staff',
  'coach',
  'athlete',
  'parent',
  'teen',
  'recruiter',
  'member',
] as const;

export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

/**
 * Every account but staff has an Impact Card; its face depends on the owner's role. Teen cards
 * stay with their own team (`can(..., 'card.read')`).
 */
export const hasImpactCard = (role: Role): boolean => role !== 'staff';

/**
 * Roles anyone can sign up as in the app. Coaches are invited, staff are made by script, and
 * recruiters sign up on the portal with a verified work email.
 */
export const SELF_SIGNUP_ROLES = [
  'athlete',
  'parent',
  'teen',
  'member',
] as const satisfies readonly Role[];
export const SelfSignupRole = z.enum(SELF_SIGNUP_ROLES);
export type SelfSignupRole = z.infer<typeof SelfSignupRole>;

/** Under 13 is a child (no account), 13–17 a teen, 18 and over an adult. */
export type AgeBand = 'child' | 'teen' | 'adult';

/** Whole years between an ISO `YYYY-MM-DD` birth date and `today`, in UTC. */
export const ageOn = (birthDate: string, today: Date = new Date()): number => {
  const [year = 0, month = 0, day = 0] = birthDate.split('-').map(Number);
  const beforeBirthday =
    today.getUTCMonth() + 1 < month ||
    (today.getUTCMonth() + 1 === month && today.getUTCDate() < day);
  return today.getUTCFullYear() - year - (beforeBirthday ? 1 : 0);
};

/** UTC−12, the furthest-behind time zone. */
const LATEST_UTC_OFFSET_MS = 12 * 60 * 60 * 1000;

/** The oldest age sign-up accepts; anything above is a typo. */
export const MAX_SIGNUP_AGE = 120;

/**
 * Age for sign-up: a birthday counts only once it has started in every time zone, so no one is
 * let in (or into the adult account) a few hours early. The client and both servers use this one rule.
 */
export const signupAgeOn = (birthDate: string, today: Date = new Date()): number =>
  ageOn(birthDate, new Date(today.getTime() - LATEST_UTC_OFFSET_MS));

export const ageBand = (age: number): AgeBand => (age < 13 ? 'child' : age < 18 ? 'teen' : 'adult');

/** The month (1-12) a class year ends: an athlete is alumni from 1 July of their class year. */
export const ALUMNI_FROM_MONTH = 7;

/**
 * Whether an athlete of `classYear` is alumni on `today`: true from 1 July of the class year
 * onward, in UTC. Alumni keep their team membership and show with an "Alum" badge.
 */
export const isAlumni = (classYear: number, today: Date = new Date()): boolean => {
  const year = today.getUTCFullYear();
  return year > classYear || (year === classYear && today.getUTCMonth() + 1 >= ALUMNI_FROM_MONTH);
};
