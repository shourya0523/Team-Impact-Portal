-- Real API phase 3 (profiles and cards): a card's versions and its shared email.
-- cards.published_at orders the history; status says which row is live (`published`, at most one
-- per athlete), replaced or unpublished (`archived`) or unsaved edits (`draft`, version 0, at most
-- one per athlete). users.contact_email is the email an athlete shares on their card; it starts as
-- their login email for anyone who already has a card.
ALTER TABLE "cards" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "contact_email" text;--> statement-breakpoint
CREATE UNIQUE INDEX "cards_one_published_key" ON "cards" USING btree ("athlete_id") WHERE "cards"."status" = 'published';--> statement-breakpoint
CREATE UNIQUE INDEX "cards_one_draft_key" ON "cards" USING btree ("athlete_id") WHERE "cards"."status" = 'draft';
--> statement-breakpoint
UPDATE "users" SET "contact_email" = "email" WHERE "id" IN (SELECT "athlete_id" FROM "cards" WHERE "athlete_id" IS NOT NULL);
