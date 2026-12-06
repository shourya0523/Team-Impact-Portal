import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { at, createdAt, id } from './columns';
import {
  channelPreference,
  contactChannel,
  contactScope,
  devicePlatform,
  userStatus,
  userType,
} from './enums';
import { media } from './cards';
import { orgs } from './employer';
import { colleges, joinRequests, teams } from './teams';

/**
 * Everyone who logs in. Minor status is derived from `dob`, never stored, and alumni status from an
 * athlete's class year (contracts `isAlumni`). Type-specific columns are nullable: athletes use
 * college/major/grad_year, recruiters use org_id. The open-to-mentoring / open-to-hiring switches
 * are for adults only (never teens or staff), and team_impact_alum marks a former Team IMPACT kid
 * (open community §4).
 */
export const users = pgTable(
  'users',
  {
    id: id(),
    userType: userType('user_type').notNull(),
    email: text('email').notNull().unique(),
    // Better Auth (TI-101) owns sign-in: passwords live in auth_accounts, never here. It reads the
    // user's display name from `firstName` (its `name` field) and needs `emailVerified`, `image`
    // and `updatedAt`; see src/identity/auth.ts.
    emailVerified: boolean('email_verified').notNull().default(false),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    // Every athlete, parent, member and teen sign-up gives one (the age gate). Recruiters, coaches
    // (by invite) and staff (by script) are adults by role and have none: see users_dob_check.
    dob: date('dob', { mode: 'string' }),
    // When the email was verified; set alongside `emailVerified` by the auth hooks.
    emailVerifiedAt: at('email_verified_at'),
    // Avatar URL (Better Auth's `image`).
    image: text('image'),
    // Better Auth's two-factor plugin: sign-in asks for a second step (an emailed code, or an
    // authenticator app's when one is set up in auth_two_factors). Always true for recruiters, from
    // the moment the account is made: see users_recruiter_two_factor_check and
    // src/identity/two-factor.ts.
    twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
    status: userStatus('status').notNull().default('active'),
    // Requires a published card; enforced in the access layer.
    openToRecruiting: boolean('open_to_recruiting').notNull().default(false),
    channelPreference: channelPreference('channel_preference').notNull().default('both'),
    // Which notifications to get (contracts `NotificationPrefs`). Missing keys are the defaults,
    // so `{}` means every default.
    notificationPrefs: jsonb('notification_prefs')
      .$type<Record<string, boolean>>()
      .notNull()
      .default({}),
    createdAt: createdAt(),
    updatedAt: at('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    // Account deletion: hidden as soon as this is set, hard-deleted with cascade after 30 days (TI-79).
    deletedAt: at('deleted_at'),

    collegeId: uuid('college_id').references(() => colleges.id, { onDelete: 'set null' }),
    hometown: text('hometown'),
    major: text('major'),
    gradYear: integer('grad_year'),
    industry: text('industry'),
    jobTitle: text('job_title'),
    // The people directory's filters (contracts `Me`): adults only, see users_open_to_check.
    openToMentoring: boolean('open_to_mentoring').notNull().default(false),
    openToHiring: boolean('open_to_hiring').notNull().default(false),
    // A former Team IMPACT kid: self-declared, shown as a badge. Never staff.
    teamImpactAlum: boolean('team_impact_alum').notNull().default(false),
    // A verified recruiting org. Where someone works now is current_employer, not this.
    orgId: uuid('org_id').references(() => orgs.id, { onDelete: 'set null' }),
    currentEmployer: text('current_employer'),
    phone: text('phone'),
    // The email an athlete shares on their Impact Card (their login email unless they change it).
    // Null shares none. Never used to sign in.
    contactEmail: text('contact_email'),
    linkedinUrl: text('linkedin_url'),
  },
  (t) => [
    index('users_college_id_idx').on(t.collegeId),
    index('users_org_id_idx').on(t.orgId),
    check(
      'users_dob_check',
      sql`${t.dob} is not null or ${t.userType} in ('coach', 'staff', 'recruiter')`,
    ),
    check(
      'users_open_to_check',
      sql`not (${t.openToMentoring} or ${t.openToHiring}) or ${t.userType} not in ('teen', 'staff')`,
    ),
    check('users_team_impact_alum_check', sql`not ${t.teamImpactAlum} or ${t.userType} <> 'staff'`),
    // A recruiter can never be without two-factor sign-in (migration 0015).
    check(
      'users_recruiter_two_factor_check',
      sql`${t.userType} <> 'recruiter' or ${t.twoFactorEnabled}`,
    ),
    index('users_pending_erasure_idx')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} is not null`),
  ],
);

/** Append-only consent history. The current value of a flag is its latest row. */
export const consentRecords = pgTable(
  'consent_records',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    flag: text('flag').notNull(),
    value: boolean('value').notNull(),
    termsVersion: text('terms_version'),
    createdAt: createdAt(),
  },
  (t) => [index('consent_records_user_flag_idx').on(t.userId, t.flag, t.createdAt)],
);

/** Under-13 profile run by a parent. No login and no birthdate: only an age. */
export const children = pgTable(
  'children',
  {
    id: id(),
    parentUserId: uuid('parent_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Copied from the parent's membership at join time.
    teamId: uuid('team_id').references(() => teams.id, { onDelete: 'set null' }),
    firstName: text('first_name').notNull(),
    lastInitial: text('last_initial'),
    // Set while the child waits on the coach with their parent's join request (team_id still
    // null); approving it sets team_id, declining deletes the child.
    joinRequestId: uuid('join_request_id').references((): AnyPgColumn => joinRequests.id, {
      onDelete: 'set null',
    }),
    // The current photo. Uploaded through media like every other file, never a raw storage key.
    photoMediaId: uuid('photo_media_id').references((): AnyPgColumn => media.id, {
      onDelete: 'set null',
    }),
    age: smallint('age').notNull(),
    bio: text('bio'),
    createdAt: createdAt(),
  },
  (t) => [
    index('children_parent_user_id_idx').on(t.parentUserId),
    index('children_team_id_idx').on(t.teamId),
    index('children_photo_media_id_idx').on(t.photoMediaId),
    index('children_join_request_id_idx').on(t.joinRequestId),
  ],
);

export const blocks = pgTable(
  'blocks',
  {
    id: id(),
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    unique('blocks_blocker_blocked_key').on(t.blockerId, t.blockedId),
    index('blocks_blocked_id_idx').on(t.blockedId),
  ],
);

/** Which contact channels each audience sees. The values themselves live on users. */
export const contactVisibility = pgTable(
  'contact_visibility',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    scope: contactScope('scope').notNull(),
    channel: contactChannel('channel').notNull(),
    visible: boolean('visible').notNull().default(false),
  },
  (t) => [unique('contact_visibility_user_scope_channel_key').on(t.userId, t.scope, t.channel)],
);

export const deviceTokens = pgTable(
  'device_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    platform: devicePlatform('platform').notNull(),
    token: text('token').notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [index('device_tokens_user_id_idx').on(t.userId)],
);
