CREATE TYPE "public"."push_state" AS ENUM('pending', 'sent', 'skipped', 'failed');--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "push_state" "push_state" DEFAULT 'pending' NOT NULL;--> statement-breakpoint
-- Notifications written before push sending existed are never pushed.
UPDATE "notifications" SET "push_state" = 'skipped';--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "push_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "push_next_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "notifications_push_pending_idx" ON "notifications" USING btree ("push_next_at") WHERE "notifications"."push_state" = 'pending';