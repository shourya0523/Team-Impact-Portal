import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  check,
  index,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { at, createdAt, id } from './columns';
import {
  moderationAction,
  reportSeverity,
  reportState,
  targetType,
  ticketResolution,
  ticketStatus,
} from './enums';
import { users } from './identity';

/**
 * Staff moderation tickets (PRD §9, Notion "Moderation"). Reports on one item collect into its one
 * open ticket; the moderation screen opens one for an item it holds (open) or blocks (resolved as
 * removed), with the categories it flagged. Reports, log entries and suspensions point back here.
 */
export const moderationTickets = pgTable(
  'moderation_tickets',
  {
    id: id(),
    targetType: targetType('target_type').notNull(),
    targetId: uuid('target_id').notNull(),
    /** Enough to judge it at a glance: the post text, the community name, the profile's name. */
    preview: text('preview').notNull(),
    /** Categories the automated screen flagged; empty for reports. */
    flags: text('flags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    status: ticketStatus('status').notNull().default('open'),
    resolution: ticketResolution('resolution'),
    resolvedAt: at('resolved_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('moderation_tickets_open_target_key')
      .on(t.targetType, t.targetId)
      .where(sql`${t.status} = 'open'`),
    index('moderation_tickets_queue_idx').on(t.status, t.createdAt),
    check(
      'moderation_tickets_resolution_check',
      sql`(${t.status} = 'resolved') = (${t.resolution} is not null)`,
    ),
  ],
);

export const reports = pgTable(
  'reports',
  {
    id: id(),
    reporterId: uuid('reporter_id').references(() => users.id, { onDelete: 'set null' }),
    ticketId: uuid('ticket_id').references(() => moderationTickets.id, { onDelete: 'set null' }),
    /** The reporter's own words, for staff only. */
    note: text('note'),
    targetType: targetType('target_type').notNull(),
    targetId: uuid('target_id').notNull(),
    reason: text('reason').notNull(),
    state: reportState('state').notNull().default('open'),
    severity: reportSeverity('severity'),
    createdAt: createdAt(),
  },
  (t) => [
    index('reports_reporter_id_idx').on(t.reporterId),
    index('reports_ticket_id_idx').on(t.ticketId),
    index('reports_target_idx').on(t.targetType, t.targetId),
    index('reports_queue_idx').on(t.state, t.severity),
  ],
);

/**
 * Append-only moderation history; appeals and their outcomes chain through parent_action_id. A null
 * actor is the automated classifier.
 */
export const moderationActions = pgTable(
  'moderation_actions',
  {
    id: id(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    targetType: targetType('target_type').notNull(),
    targetId: uuid('target_id').notNull(),
    action: moderationAction('action').notNull(),
    parentActionId: uuid('parent_action_id').references((): AnyPgColumn => moderationActions.id),
    ticketId: uuid('ticket_id').references(() => moderationTickets.id, { onDelete: 'set null' }),
    reason: text('reason'),
    contentSnapshot: jsonb('content_snapshot'),
    createdAt: createdAt(),
  },
  (t) => [
    index('moderation_actions_actor_id_idx').on(t.actorId),
    index('moderation_actions_parent_id_idx').on(t.parentActionId),
    index('moderation_actions_ticket_id_idx').on(t.ticketId),
    index('moderation_actions_target_idx').on(t.targetType, t.targetId),
  ],
);

/**
 * Product analytics and audit trail, including team/coach changes and identity searches. Event
 * names and properties are `TRACKED_EVENTS` in contracts, written through `track()`
 * (src/events-log.ts). Both user columns cascade, so the TI-79 hard delete removes what someone
 * did and what was shown about them. Rows older than `EVENTS_LOG_RETENTION_DAYS` are pruned daily.
 */
export const eventsLog = pgTable(
  'events_log',
  {
    id: id(),
    /** Who did it; null for the system. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    event: text('event').notNull(),
    /** Who it's about, for events that have a subject (PRD §12: what was shown to whom). */
    subjectId: uuid('subject_id').references(() => users.id, { onDelete: 'cascade' }),
    properties: jsonb('properties').$type<Record<string, unknown>>().notNull().default({}),
    occurredAt: at('occurred_at').notNull().defaultNow(),
  },
  (t) => [
    index('events_log_user_id_idx').on(t.userId),
    index('events_log_subject_id_idx').on(t.subjectId),
    index('events_log_event_occurred_idx').on(t.event, t.occurredAt),
    index('events_log_occurred_at_idx').on(t.occurredAt),
  ],
);
