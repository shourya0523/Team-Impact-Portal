-- Reverses 0017_post_image_media.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Posts lose the link to their photo upload (their photos stop showing).
DROP INDEX "posts_image_media_id_key";
ALTER TABLE "posts" DROP CONSTRAINT "posts_image_media_id_media_id_fk";
ALTER TABLE "posts" DROP COLUMN "image_media_id";
