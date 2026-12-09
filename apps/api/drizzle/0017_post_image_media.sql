CREATE TABLE "post_images" (
	"post_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"content_hash" text,
	CONSTRAINT "post_images_post_id_position_pk" PRIMARY KEY("post_id","position"),
	CONSTRAINT "post_images_position_check" CHECK ("post_images"."position" between 0 and 5)
);
--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "content_hash" text;--> statement-breakpoint
ALTER TABLE "post_images" ADD CONSTRAINT "post_images_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_images" ADD CONSTRAINT "post_images_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "post_images_media_id_key" ON "post_images" USING btree ("media_id");--> statement-breakpoint
CREATE UNIQUE INDEX "post_images_post_id_content_hash_key" ON "post_images" USING btree ("post_id","content_hash");--> statement-breakpoint
-- Backfill: before this migration a photo post kept its upload's id in payload->>'imageMediaId'.
-- Link each to its upload, but only the poster's own ready post_image upload (the join skips
-- dangling or malformed ids, so the foreign key holds), and only the oldest post per upload, so a
-- legacy duplicate can't break the unique index. Compared as text: a malformed id never casts.
INSERT INTO "post_images" ("post_id", "media_id", "position")
SELECT DISTINCT ON ("m"."id") "p"."id", "m"."id", 0
FROM "posts" "p"
JOIN "media" "m" ON "m"."id"::text = lower("p"."payload"->>'imageMediaId')
WHERE "m"."purpose" = 'post_image' AND "m"."status" = 'ready' AND "m"."owner_user_id" = "p"."author_id"
ORDER BY "m"."id", "p"."created_at", "p"."id";
