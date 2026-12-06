-- Reverses 0012_push_outbox.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Notifications stay; only their push bookkeeping goes (anything still pending is not pushed).
DROP INDEX IF EXISTS "notifications_push_pending_idx";
ALTER TABLE "notifications" DROP COLUMN "push_next_at";
ALTER TABLE "notifications" DROP COLUMN "push_attempts";
ALTER TABLE "notifications" DROP COLUMN "push_state";
DROP TYPE "public"."push_state";
