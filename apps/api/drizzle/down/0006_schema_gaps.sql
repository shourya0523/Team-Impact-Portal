-- Reverses 0006_schema_gaps.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Company-wide notes, tickets and the new columns are dropped; shortlist_notes is untouched.
DROP INDEX IF EXISTS "communities_team_impact_key";
ALTER TABLE "reports" DROP COLUMN "ticket_id";
ALTER TABLE "reports" DROP COLUMN "note";
ALTER TABLE "moderation_actions" DROP COLUMN "ticket_id";
ALTER TABLE "join_requests" DROP COLUMN "class_year";
ALTER TABLE "join_requests" DROP COLUMN "relationship";
ALTER TABLE "join_requests" DROP COLUMN "decision_note";
ALTER TABLE "users" DROP COLUMN "notification_prefs";
ALTER TABLE "children" DROP COLUMN "join_request_id";
ALTER TABLE "children" DROP COLUMN "last_initial";
ALTER TABLE "shortlists" DROP COLUMN "color";
ALTER TABLE "shortlists" DROP COLUMN "note";
ALTER TABLE "shortlists" DROP COLUMN "created_at";
ALTER TABLE "shortlists" DROP COLUMN "updated_at";
ALTER TABLE "cards" DROP COLUMN "updated_at";
DROP TABLE "moderation_tickets";
DROP TABLE "recruiter_notes";
DROP TYPE "public"."ticket_status";
DROP TYPE "public"."ticket_resolution";
-- Postgres can't drop an enum value: unsuspensions become overturns, and the type is rebuilt.
UPDATE "moderation_actions" SET "action" = 'overturn' WHERE "action" = 'unsuspend';
ALTER TYPE "public"."moderation_action" RENAME TO "moderation_action_old";
CREATE TYPE "public"."moderation_action" AS ENUM('dismiss', 'remove', 'warn', 'suspend', 'appeal', 'uphold', 'overturn');
ALTER TABLE "moderation_actions" ALTER COLUMN "action" TYPE "public"."moderation_action" USING "action"::text::"public"."moderation_action";
DROP TYPE "public"."moderation_action_old";
