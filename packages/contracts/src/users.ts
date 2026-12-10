import { z } from 'zod';
import { Id, PersonName, Timestamp } from './common';
import { Role } from './roles';

/** Enough to show who someone is next to a post, comment, request or note. */
export const UserSummary = z.object({
  id: Id,
  firstName: z.string(),
  lastName: z.string(),
  role: Role,
  avatarUrl: z.url().nullable(),
});
export type UserSummary = z.infer<typeof UserSummary>;

/** Push and email digests. Exact triggers are settled during build. */
export const NotificationPrefs = z.object({
  /** Join requests waiting on a coach, or the result of your own request. */
  approvals: z.boolean(),
  replies: z.boolean(),
  /** Events you RSVP'd to. */
  events: z.boolean(),
  announcements: z.boolean(),
  emailDigest: z.boolean(),
});
export type NotificationPrefs = z.infer<typeof NotificationPrefs>;

/** The signed-in account. Birth date is collected only to check age and is never returned. */
export const Me = UserSummary.extend({
  email: z.string(),
  teamIds: z.array(Id),
  notificationPrefs: NotificationPrefs,
  createdAt: Timestamp,
  /**
   * Whether sign-in asks for a second step after the password: a code emailed to the account's
   * own address, or one from an authenticator app when `authenticatorEnabled`. Always on for
   * recruiters, from the moment their account is made.
   */
  twoFactorEnabled: z.boolean(),
  /**
   * Whether this account must have two-factor sign-in (recruiters). They always do; if it is ever
   * found off, every route but `GET /me` answers 403 `two_factor_required` (a safety net).
   */
  twoFactorRequired: z.boolean(),
  /** Adults only (never teens or staff): shown in the people directory's mentoring filter. */
  openToMentoring: z.boolean(),
  /** Adults only (never teens or staff): shown in the people directory's hiring filter. */
  openToHiring: z.boolean(),
  /** A former Team IMPACT kid, self-declared at sign-up or in Me; shown as a badge. */
  teamImpactAlum: z.boolean(),
  /**
   * Whether an authenticator app is set up: an optional extra to emailed codes, which also gives
   * backup codes. Removing it falls back to emailed codes.
   */
  authenticatorEnabled: z.boolean(),
});
export type Me = z.infer<typeof Me>;

/**
 * Who must have two-factor sign-in: recruiters, who are let in on a verified partner-domain email
 * with no staff approval. Staff aren't here yet: they also use the athlete app, which has no
 * two-factor screens (docs/open-items.md, "Staff two-factor").
 */
export const TWO_FACTOR_ROLES: readonly Role[] = ['recruiter'];
export const requiresTwoFactor = (role: Role) => TWO_FACTOR_ROLES.includes(role);

/** True if two-factor sign-in is required but off: the API refuses everything but `GET /me`. */
export const mustSetUpTwoFactor = (me: Pick<Me, 'twoFactorEnabled' | 'twoFactorRequired'>) =>
  me.twoFactorRequired && !me.twoFactorEnabled;

/**
 * Who may turn on open-to-mentoring and open-to-hiring: any adult account but staff. Teens never
 * (they are visible only to their team), and staff aren't part of the directory.
 */
export const canOfferMentoringOrHiring = (role: Role): boolean =>
  role !== 'staff' && role !== 'teen';

/** Who may say they're a former Team IMPACT kid: every account but staff. */
export const canBeTeamImpactAlum = (role: Role): boolean => role !== 'staff';

/**
 * The API refuses `openToMentoring` / `openToHiring` for roles `canOfferMentoringOrHiring`
 * rejects, and `teamImpactAlum` for staff.
 */
export const UpdateMeRequest = z.object({
  firstName: PersonName.optional(),
  lastName: PersonName.optional(),
  notificationPrefs: NotificationPrefs.partial().optional(),
  openToMentoring: z.boolean().optional(),
  openToHiring: z.boolean().optional(),
  teamImpactAlum: z.boolean().optional(),
});
export type UpdateMeRequest = z.infer<typeof UpdateMeRequest>;

export const PARENT_RELATIONSHIPS = ['parent', 'guardian'] as const;
export const ParentRelationship = z.enum(PARENT_RELATIONSHIPS);
export type ParentRelationship = z.infer<typeof ParentRelationship>;
