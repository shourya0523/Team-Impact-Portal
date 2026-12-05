-- Real API phase 0: what the mock world holds that the schema had no place for
-- (docs/real-api-migration.md, "Collection → table map").
-- moderation_tickets (reports and screen holds collect into one; reports and log entries point at
-- it), recruiter_notes (company-wide, outlive lists), list colour/note/timestamps, join-request
-- answers, pending children, notification prefs, cards.updated_at, the staff log's `unsuspend`,
-- and one Team Impact community. Existing reports keep ticket_id null; staging reseeds.
CREATE TYPE "public"."ticket_resolution" AS ENUM('remove', 'dismiss');--> statement-breakpoint
CREATE TYPE "public"."ticket_status" AS ENUM('open', 'resolved');--> statement-breakpoint
ALTER TYPE "public"."moderation_action" ADD VALUE 'unsuspend';--> statement-breakpoint
CREATE TABLE "recruiter_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"athlete_id" uuid NOT NULL,
	"author_id" uuid,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moderation_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_type" "target_type" NOT NULL,
	"target_id" uuid NOT NULL,
	"preview" text NOT NULL,
	"flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "ticket_status" DEFAULT 'open' NOT NULL,
	"resolution" "ticket_resolution",
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_tickets_resolution_check" CHECK (("moderation_tickets"."status" = 'resolved') = ("moderation_tickets"."resolution" is not null))
);
--> statement-breakpoint
ALTER TABLE "cards" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "shortlists" ADD COLUMN "color" text;--> statement-breakpoint
ALTER TABLE "shortlists" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "shortlists" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "shortlists" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "children" ADD COLUMN "last_initial" text;--> statement-breakpoint
ALTER TABLE "children" ADD COLUMN "join_request_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notification_prefs" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "join_requests" ADD COLUMN "class_year" smallint;--> statement-breakpoint
ALTER TABLE "join_requests" ADD COLUMN "relationship" text;--> statement-breakpoint
ALTER TABLE "join_requests" ADD COLUMN "decision_note" text;--> statement-breakpoint
ALTER TABLE "moderation_actions" ADD COLUMN "ticket_id" uuid;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "ticket_id" uuid;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "recruiter_notes" ADD CONSTRAINT "recruiter_notes_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiter_notes" ADD CONSTRAINT "recruiter_notes_athlete_id_users_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiter_notes" ADD CONSTRAINT "recruiter_notes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recruiter_notes_org_athlete_created_idx" ON "recruiter_notes" USING btree ("org_id","athlete_id","created_at");--> statement-breakpoint
CREATE INDEX "recruiter_notes_athlete_id_idx" ON "recruiter_notes" USING btree ("athlete_id");--> statement-breakpoint
CREATE INDEX "recruiter_notes_author_id_idx" ON "recruiter_notes" USING btree ("author_id");--> statement-breakpoint
CREATE UNIQUE INDEX "moderation_tickets_open_target_key" ON "moderation_tickets" USING btree ("target_type","target_id") WHERE "moderation_tickets"."status" = 'open';--> statement-breakpoint
CREATE INDEX "moderation_tickets_queue_idx" ON "moderation_tickets" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "children" ADD CONSTRAINT "children_join_request_id_join_requests_id_fk" FOREIGN KEY ("join_request_id") REFERENCES "public"."join_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_actions" ADD CONSTRAINT "moderation_actions_ticket_id_moderation_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."moderation_tickets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_ticket_id_moderation_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."moderation_tickets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "children_join_request_id_idx" ON "children" USING btree ("join_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "communities_team_impact_key" ON "communities" USING btree ("kind") WHERE "communities"."kind" = 'team_impact';--> statement-breakpoint
CREATE INDEX "moderation_actions_ticket_id_idx" ON "moderation_actions" USING btree ("ticket_id");--> statement-breakpoint
CREATE INDEX "reports_ticket_id_idx" ON "reports" USING btree ("ticket_id");--> statement-breakpoint
-- Notes kept per list entry so far become company-wide notes on the athlete.
INSERT INTO "recruiter_notes" ("org_id", "athlete_id", "author_id", "body", "created_at")
  SELECT s."org_id", e."athlete_id", n."author_id", n."body", n."created_at"
  FROM "shortlist_notes" n
  JOIN "shortlist_entries" e ON e."id" = n."shortlist_entry_id"
  JOIN "shortlists" s ON s."id" = e."shortlist_id"
  WHERE e."athlete_id" IS NOT NULL;
