-- Reverses 0017_post_image_media.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- The older code supports a single photo, so put the first remaining photo back in the payload.
UPDATE "posts" "p" SET "payload" = jsonb_set("p"."payload", '{imageMediaId}', to_jsonb("pick"."media_id"::text))
FROM (
  SELECT DISTINCT ON ("post_id") "post_id", "media_id"
  FROM "post_images"
  ORDER BY "post_id", "position"
) "pick"
WHERE "p"."id" = "pick"."post_id";
DROP TABLE "post_images";
ALTER TABLE "media" DROP COLUMN "content_hash";
