ALTER TABLE "posts" ADD COLUMN "image_media_id" uuid;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_image_media_id_media_id_fk" FOREIGN KEY ("image_media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "posts_image_media_id_key" ON "posts" USING btree ("image_media_id");--> statement-breakpoint
-- Backfill: before this migration a photo post kept its upload's id in payload->>'imageMediaId'.
-- Link each to its upload, but only the poster's own ready post_image upload (the join skips
-- dangling or malformed ids, so the foreign key holds), and only the oldest post per upload, so a
-- legacy duplicate can't break the unique index. Compared as text: a malformed id never casts.
UPDATE "posts" SET "image_media_id" = "pick"."media_id"
FROM (
  SELECT DISTINCT ON ("m"."id") "m"."id" AS "media_id", "p"."id" AS "post_id"
  FROM "posts" "p"
  JOIN "media" "m" ON "m"."id"::text = lower("p"."payload"->>'imageMediaId')
  WHERE "m"."purpose" = 'post_image' AND "m"."status" = 'ready' AND "m"."owner_user_id" = "p"."author_id"
  ORDER BY "m"."id", "p"."created_at", "p"."id"
) "pick"
WHERE "posts"."id" = "pick"."post_id" AND "posts"."image_media_id" IS NULL;
