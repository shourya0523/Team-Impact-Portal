-- Real API phases 4 and 5 (communities, posts, events): counters the feed ranks on, the time an
-- RSVP was given (the organizer's list is in that order), and community names freed when staff
-- remove a community. like_count / going_count are kept in step with reactions / rsvps in the same
-- transaction as each rally or RSVP; existing rows are backfilled at the end.
DROP INDEX "communities_kind_name_key";--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "going_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "like_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "rsvps" ADD COLUMN "responded_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "communities_kind_name_key" ON "communities" USING btree ("kind",lower("name")) WHERE "communities"."kind" in ('interest', 'medical') and "communities"."status" <> 'removed';--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_going_count_check" CHECK ("events"."going_count" >= 0);--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_like_count_check" CHECK ("posts"."like_count" >= 0);--> statement-breakpoint
UPDATE "posts" SET "like_count" = (SELECT count(*) FROM "reactions" r WHERE r."post_id" = "posts"."id" AND r."kind" = 'like');--> statement-breakpoint
UPDATE "events" SET "going_count" = (SELECT count(*) FROM "rsvps" r WHERE r."event_id" = "events"."id" AND r."state" = 'going');
