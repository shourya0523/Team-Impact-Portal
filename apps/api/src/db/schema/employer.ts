import { sql } from 'drizzle-orm';
import { index, jsonb, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { at, createdAt, id } from './columns';
import { orgStatus, orgTier, shortlistEntryStatus } from './enums';
import { users } from './identity';

/** Companies. Any verified email on one of their domains is admitted as a recruiter (no seats). */
export const orgs = pgTable('orgs', {
  id: id(),
  name: text('name').notNull(),
  tier: orgTier('tier').notNull().default('standard'),
  status: orgStatus('status').notNull().default('active'),
  createdAt: createdAt(),
});

export const orgDomains = pgTable(
  'org_domains',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id, { onDelete: 'cascade' }),
    domain: text('domain').notNull().unique(),
  },
  (t) => [index('org_domains_org_id_idx').on(t.orgId)],
);

export const savedSearches = pgTable(
  'saved_searches',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    filterJson: jsonb('filter_json').notNull(),
    lastRunAt: at('last_run_at'),
    lastResultIds: jsonb('last_result_ids'),
  },
  (t) => [
    index('saved_searches_org_id_idx').on(t.orgId),
    index('saved_searches_created_by_idx').on(t.createdBy),
  ],
);

/**
 * Lists shared across a company: each is a screening pipeline (open community §6). `filter_json`
 * holds the list's recruiter search filters (contracts `RecruiterSearchFilters`); its quick-review
 * deck shows only cards matching them.
 */
export const shortlists = pgTable(
  'shortlists',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    filterJson: jsonb('filter_json').$type<Record<string, unknown>>().notNull().default({}),
    // Contracts `RecruiterList`: a hex colour and what the list is for. Null colour: the route's
    // default.
    color: text('color'),
    note: text('note'),
    createdAt: createdAt(),
    updatedAt: at('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('shortlists_org_id_idx').on(t.orgId),
    index('shortlists_created_by_idx').on(t.createdBy),
    // Names are unique within a company, ignoring case and outer spaces (policy `listNameKey`).
    uniqueIndex('shortlists_org_name_key').on(t.orgId, sql`lower(btrim(${t.name}))`),
  ],
);

/**
 * athlete_id goes null when the athlete's account is erased, so the entry reads "profile withdrawn"
 * instead of breaking the list. The erasure job also sets status to withdrawn.
 */
export const shortlistEntries = pgTable(
  'shortlist_entries',
  {
    id: id(),
    shortlistId: uuid('shortlist_id')
      .notNull()
      .references(() => shortlists.id, { onDelete: 'cascade' }),
    athleteId: uuid('athlete_id').references(() => users.id, { onDelete: 'set null' }),
    addedBy: uuid('added_by').references(() => users.id, { onDelete: 'set null' }),
    addedAt: at('added_at').notNull().defaultNow(),
    status: shortlistEntryStatus('status').notNull().default('active'),
  },
  (t) => [
    unique('shortlist_entries_list_athlete_key').on(t.shortlistId, t.athleteId),
    index('shortlist_entries_athlete_id_idx').on(t.athleteId),
    index('shortlist_entries_added_by_idx').on(t.addedBy),
  ],
);

/**
 * Athletes a recruiter passed in a list's quick-review deck (open community §6): they don't come up
 * in that list's deck again, and nowhere else is affected. Goes with the list; erasing the athlete
 * deletes the pass (unlike an entry, a pass with no athlete says nothing). The athlete is never
 * told.
 */
export const shortlistPasses = pgTable(
  'shortlist_passes',
  {
    id: id(),
    shortlistId: uuid('shortlist_id')
      .notNull()
      .references(() => shortlists.id, { onDelete: 'cascade' }),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Who passed. Null once their account is gone; the pass still holds for the list.
    recruiterId: uuid('recruiter_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    unique('shortlist_passes_list_athlete_key').on(t.shortlistId, t.athleteId),
    index('shortlist_passes_athlete_id_idx').on(t.athleteId),
    index('shortlist_passes_recruiter_id_idx').on(t.recruiterId),
  ],
);

export const shortlistNotes = pgTable(
  'shortlist_notes',
  {
    id: id(),
    shortlistEntryId: uuid('shortlist_entry_id')
      .notNull()
      .references(() => shortlistEntries.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('shortlist_notes_entry_id_idx').on(t.shortlistEntryId),
    index('shortlist_notes_author_id_idx').on(t.authorId),
  ],
);

/**
 * Company-wide notes on an athlete (contracts `RecruiterNote`). They belong to the company, not a
 * list, so deleting a list or the colleague who wrote one keeps them. The athlete never sees them.
 * The newest one per (org, athlete) is the "latest note" on every list. Erasing the athlete's
 * account deletes them.
 */
export const recruiterNotes = pgTable(
  'recruiter_notes',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id, { onDelete: 'cascade' }),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('recruiter_notes_org_athlete_created_idx').on(t.orgId, t.athleteId, t.createdAt),
    index('recruiter_notes_athlete_id_idx').on(t.athleteId),
    index('recruiter_notes_author_id_idx').on(t.authorId),
  ],
);
