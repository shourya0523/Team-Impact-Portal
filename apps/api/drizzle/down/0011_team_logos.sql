-- Reverses 0011_team_logos.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Logos go back to teams.logo_storage_key (the served key). Postgres cannot remove an enum value, so
-- `team_logo` stays in media_purpose; nothing uses it afterwards.
ALTER TABLE "teams" ADD COLUMN "logo_storage_key" text;
UPDATE "teams" t SET "logo_storage_key" = m."final_key" FROM "media" m WHERE m."id" = t."logo_media_id";
ALTER TABLE "teams" DROP COLUMN "logo_media_id";
DELETE FROM "media" WHERE "purpose" = 'team_logo';
ALTER TABLE "media" DROP COLUMN "team_id";
