import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  pgTable,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { at, createdAt, id } from './columns';
import {
  communityKind,
  joinRequestStatus,
  membershipRole,
  membershipSource,
  moderationStatus,
  qrCodeLifetime,
  teamGender,
  teamStatus,
} from './enums';
import { media } from './cards';
import { users } from './identity';

/** Managed list (PRD v2.1, TI-148): staff rename and merge colleges; teams never use free text. */
export const colleges = pgTable('colleges', {
  id: id(),
  name: text('name').notNull().unique(),
  region: text('region'),
  createdAt: createdAt(),
});

export const teams = pgTable(
  'teams',
  {
    id: id(),
    collegeId: uuid('college_id')
      .notNull()
      .references(() => colleges.id),
    sport: text('sport').notNull(),
    gender: teamGender('gender').notNull(),
    // NCAA division; null for club teams or when not entered. The values are the contract's `DIVISIONS`.
    division: text('division').$type<'I' | 'II' | 'III'>(),
    displayName: text('display_name').notNull(),
    about: text('about'),
    // Optional; clients fall back to brand navy (ui-tokens resolveTeamColor).
    color: text('color'),
    // The current logo. Uploaded through media like every other file, never a raw storage key.
    logoMediaId: uuid('logo_media_id').references((): AnyPgColumn => media.id, {
      onDelete: 'set null',
    }),
    status: teamStatus('status').notNull().default('live'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('teams_college_sport_gender_key').on(t.collegeId, t.sport, t.gender),
    index('teams_logo_media_id_idx').on(t.logoMediaId),
  ],
);

/** Staff invite a coach onto a team (TI-149). Only the token's hash is stored. */
export const coachInvites = pgTable(
  'coach_invites',
  {
    id: id(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: at('expires_at').notNull(),
    acceptedAt: at('accepted_at'),
    revokedAt: at('revoked_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('coach_invites_team_id_idx').on(t.teamId),
    index('coach_invites_invited_by_idx').on(t.invitedBy),
  ],
);

/**
 * Where every post and event lives (PRD v2.3 §5). A `team` community comes with its team;
 * `team_impact` is staff-run and open to all; `interest` and `medical` are user-made and can be made
 * `private` at creation, after which joining is a request the creator decides. Only staff set
 * `official`, only on open interest communities. Medical membership is never shown or searchable.
 */
export const communities = pgTable(
  'communities',
  {
    id: id(),
    kind: communityKind('kind').notNull(),
    name: text('name').notNull(),
    about: text('about').notNull().default(''),
    teamId: uuid('team_id')
      .unique()
      .references(() => teams.id, { onDelete: 'cascade' }),
    private: boolean('private').notNull().default(false),
    official: boolean('official').notNull().default(false),
    // Names and descriptions pass moderation like posts; only approved ones are listed.
    status: moderationStatus('status').notNull().default('pending'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('communities_created_by_idx').on(t.createdBy),
    // Names are unique per kind, ignoring case, among the kinds people create. A removed
    // community frees its name; a held one keeps it.
    uniqueIndex('communities_kind_name_key')
      .on(t.kind, sql`lower(${t.name})`)
      .where(sql`${t.kind} in ('interest', 'medical') and ${t.status} <> 'removed'`),
    // There is exactly one Team Impact community.
    uniqueIndex('communities_team_impact_key')
      .on(t.kind)
      .where(sql`${t.kind} = 'team_impact'`),
    check('communities_team_id_check', sql`(${t.kind} = 'team') = (${t.teamId} is not null)`),
    check(
      'communities_private_check',
      sql`not ${t.private} or ${t.kind} in ('interest', 'medical')`,
    ),
    check(
      'communities_official_check',
      sql`not ${t.official} or (${t.kind} = 'interest' and not ${t.private})`,
    ),
  ],
);

/** Confirmed members only: pending requests live in join_requests. */
export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    communityId: uuid('community_id')
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    role: membershipRole('role').notNull().default('member'),
    // e.g. '2025-26'. Lets roster dedupe (TI-36) resolve one athlete across years.
    season: text('season'),
    joinedAt: at('joined_at').notNull().defaultNow(),
    source: membershipSource('source').notNull(),
    // "Recruiters can find me through this community": official interest communities only.
    recruiterSearchOptIn: boolean('recruiter_search_opt_in').notNull().default(false),
    joinCodeId: uuid('join_code_id').references(() => joinCodes.id, { onDelete: 'set null' }),
    // Set when a coach adds another coach directly.
    addedBy: uuid('added_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    unique('memberships_user_community_season_key')
      .on(t.userId, t.communityId, t.season)
      .nullsNotDistinct(),
    index('memberships_community_id_idx').on(t.communityId),
    index('memberships_join_code_id_idx').on(t.joinCodeId),
    index('memberships_added_by_idx').on(t.addedBy),
  ],
);

/**
 * Team QR codes: one week by default, coaches can shorten or revoke. `code` is the token in the QR;
 * `short_code` is what a coach reads out. Both join, so only the team's coaches see them.
 */
export const joinCodes = pgTable(
  'join_codes',
  {
    id: id(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    code: text('code').notNull().unique(),
    shortCode: text('short_code').notNull().unique(),
    label: text('label'),
    lifetime: qrCodeLifetime('lifetime').notNull().default('week'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: at('expires_at')
      .notNull()
      .default(sql`now() + interval '7 days'`),
    revokedAt: at('revoked_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('join_codes_team_id_idx').on(t.teamId),
    index('join_codes_created_by_idx').on(t.createdBy),
  ],
);

export const joinRequests = pgTable(
  'join_requests',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    status: joinRequestStatus('status').notNull().default('pending'),
    // What the requester told the coach. The role is the account's own (`users.user_type`).
    classYear: smallint('class_year'), // athletes
    relationship: text('relationship'), // parents: contracts `ParentRelationship`
    requestedAt: at('requested_at').notNull().defaultNow(),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: at('decided_at'),
    // Why Team Impact declined it (archiving the team), rather than a coach.
    decisionNote: text('decision_note'),
  },
  (t) => [
    // One waiting request per person per team, even when two arrive at once.
    uniqueIndex('join_requests_pending_key')
      .on(t.userId, t.teamId)
      .where(sql`${t.status} = 'pending'`),
    index('join_requests_user_id_idx').on(t.userId),
    index('join_requests_team_status_idx').on(t.teamId, t.status),
    index('join_requests_decided_by_idx').on(t.decidedBy),
  ],
);

/** Requests to join a private interest or medical community. Only its creator decides them. */
export const communityJoinRequests = pgTable(
  'community_join_requests',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    communityId: uuid('community_id')
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    status: joinRequestStatus('status').notNull().default('pending'),
    requestedAt: at('requested_at').notNull().defaultNow(),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: at('decided_at'),
  },
  (t) => [
    uniqueIndex('community_join_requests_pending_key')
      .on(t.communityId, t.userId)
      .where(sql`${t.status} = 'pending'`),
    index('community_join_requests_user_id_idx').on(t.userId),
    index('community_join_requests_decided_by_idx').on(t.decidedBy),
  ],
);
