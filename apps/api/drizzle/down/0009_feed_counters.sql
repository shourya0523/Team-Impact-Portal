-- Reverses 0009_feed_counters.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Counters and the RSVP time go; removed communities hold their names again (if two now clash,
-- rename one before rolling back).
ALTER TABLE "posts" DROP CONSTRAINT "posts_like_count_check";
ALTER TABLE "events" DROP CONSTRAINT "events_going_count_check";
ALTER TABLE "posts" DROP COLUMN "like_count";
ALTER TABLE "events" DROP COLUMN "going_count";
ALTER TABLE "rsvps" DROP COLUMN "responded_at";
DROP INDEX "communities_kind_name_key";
CREATE UNIQUE INDEX "communities_kind_name_key" ON "communities" USING btree ("kind",lower("name")) WHERE "communities"."kind" in ('interest', 'medical');
