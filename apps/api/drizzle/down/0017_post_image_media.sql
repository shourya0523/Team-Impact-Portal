-- Reverses 0017_post_image_media.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Each post's photo goes back where the code before 0017 kept it (payload.imageMediaId), so the
-- link isn't lost and running 0017 again restores it.
UPDATE "posts" SET "payload" = jsonb_set("payload", '{imageMediaId}', to_jsonb("image_media_id"::text)) WHERE "image_media_id" IS NOT NULL;
DROP INDEX "posts_image_media_id_key";
ALTER TABLE "posts" DROP CONSTRAINT "posts_image_media_id_media_id_fk";
ALTER TABLE "posts" DROP COLUMN "image_media_id";
