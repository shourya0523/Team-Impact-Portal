-- Reverses 0008_card_versions.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Publish times and the shared contact email are dropped; archived card versions stay as rows.
DROP INDEX "cards_one_draft_key";
DROP INDEX "cards_one_published_key";
ALTER TABLE "users" DROP COLUMN "contact_email";
ALTER TABLE "cards" DROP COLUMN "published_at";
