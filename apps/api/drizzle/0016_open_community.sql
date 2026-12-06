-- Open community (docs/open-community.md, Dec 2026).
-- Roles (§1): `alumni_athlete` and `alumni_mentor` leave `user_type` and `member` joins it. Alumni
-- athletes become `athlete` (alumni is now a status derived from the card's class year); alumni
-- mentors become `member` with `team_impact_alum = true`. Postgres can't drop an enum value, so the
-- type is rebuilt and the column converted in one ALTER; `users_dob_check` and
-- `users_recruiter_two_factor_check` (0015) name the type's values, so they are dropped first and put
-- back unchanged after.
-- People directory (§4): `open_to_mentoring`, `open_to_hiring` and `team_impact_alum` replace the
-- alumni-only, nullable `mentoring` / `hiring` columns (their values carry over for adults; teens and
-- staff never get them, see users_open_to_check).
-- Communities (§5): every community is open. `private` goes, pending `community_join_requests`
-- become memberships (source `join_request`) and the table is dropped. The `medical` kind goes:
-- those communities become `interest` with the new `category = 'care_resources'`. Interest names
-- stay unique ignoring case, now across both categories: where a former medical community has the
-- same name as a live interest community, the interest one keeps it and the former medical one is
-- renamed "<name> (2)", "(3)", ..., taking the lowest number no live interest or medical community
-- uses (in created_at, then id order). Removed communities never block a name and aren't renamed.
-- Recruiter lists (§6): `shortlists.filter_json` holds the list's search filters, `is_default` goes,
-- and `shortlist_passes` records athletes passed in a list's deck.
-- Both type rebuilds rewrite their table under an exclusive lock: fine at pilot size.

-- Users -------------------------------------------------------------------------------------------
ALTER TABLE "users" ADD COLUMN "open_to_mentoring" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "open_to_hiring" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "team_impact_alum" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "users" SET "open_to_mentoring" = coalesce("mentoring", false), "open_to_hiring" = coalesce("hiring", false) WHERE "user_type" NOT IN ('teen', 'staff');--> statement-breakpoint
UPDATE "users" SET "team_impact_alum" = true WHERE "user_type" = 'alumni_mentor';--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "mentoring";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "hiring";--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_dob_check";--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_recruiter_two_factor_check";--> statement-breakpoint
ALTER TYPE "public"."user_type" RENAME TO "user_type_old";--> statement-breakpoint
CREATE TYPE "public"."user_type" AS ENUM('athlete', 'recruiter', 'staff', 'coach', 'parent', 'teen', 'member');--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "user_type" SET DATA TYPE "public"."user_type" USING (CASE "user_type"::text WHEN 'alumni_athlete' THEN 'athlete' WHEN 'alumni_mentor' THEN 'member' ELSE "user_type"::text END)::"public"."user_type";--> statement-breakpoint
DROP TYPE "public"."user_type_old";--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_dob_check" CHECK ("users"."dob" is not null or "users"."user_type" in ('coach', 'staff', 'recruiter'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_recruiter_two_factor_check" CHECK ("users"."user_type" <> 'recruiter' or "users"."two_factor_enabled");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_open_to_check" CHECK (not ("users"."open_to_mentoring" or "users"."open_to_hiring") or "users"."user_type" not in ('teen', 'staff'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_team_impact_alum_check" CHECK (not "users"."team_impact_alum" or "users"."user_type" <> 'staff');--> statement-breakpoint

-- Communities -------------------------------------------------------------------------------------
CREATE TYPE "public"."community_category" AS ENUM('general', 'care_resources');--> statement-breakpoint
ALTER TABLE "communities" ADD COLUMN "category" "community_category" DEFAULT 'general' NOT NULL;--> statement-breakpoint
UPDATE "communities" SET "category" = 'care_resources' WHERE "kind" = 'medical';--> statement-breakpoint
DO $$
DECLARE
  clash record;
  k integer;
BEGIN
  FOR clash IN
    SELECT m.id, m.name AS base
    FROM communities m
    WHERE m.kind = 'medical' AND m.status <> 'removed'
      AND EXISTS (
        SELECT 1 FROM communities i
        WHERE i.kind = 'interest' AND i.status <> 'removed' AND lower(i.name) = lower(m.name)
      )
    ORDER BY m.created_at, m.id
  LOOP
    k := 2;
    WHILE EXISTS (
      SELECT 1 FROM communities o
      WHERE o.kind IN ('interest', 'medical') AND o.status <> 'removed'
        AND lower(o.name) = lower(clash.base || ' (' || k || ')')
    ) LOOP
      k := k + 1;
    END LOOP;
    UPDATE communities SET name = clash.base || ' (' || k || ')' WHERE id = clash.id;
  END LOOP;
END $$;--> statement-breakpoint
DROP INDEX "communities_kind_name_key";--> statement-breakpoint
DROP INDEX "communities_team_impact_key";--> statement-breakpoint
ALTER TABLE "communities" DROP CONSTRAINT "communities_team_id_check";--> statement-breakpoint
ALTER TABLE "communities" DROP CONSTRAINT "communities_private_check";--> statement-breakpoint
ALTER TABLE "communities" DROP CONSTRAINT "communities_official_check";--> statement-breakpoint
ALTER TYPE "public"."community_kind" RENAME TO "community_kind_old";--> statement-breakpoint
CREATE TYPE "public"."community_kind" AS ENUM('team', 'team_impact', 'interest');--> statement-breakpoint
ALTER TABLE "communities" ALTER COLUMN "kind" SET DATA TYPE "public"."community_kind" USING (CASE "kind"::text WHEN 'medical' THEN 'interest' ELSE "kind"::text END)::"public"."community_kind";--> statement-breakpoint
DROP TYPE "public"."community_kind_old";--> statement-breakpoint
INSERT INTO "memberships" ("user_id", "community_id", "source") SELECT "user_id", "community_id", 'join_request' FROM "community_join_requests" WHERE "status" = 'pending' ON CONFLICT DO NOTHING;--> statement-breakpoint
DROP TABLE "community_join_requests";--> statement-breakpoint
ALTER TABLE "communities" DROP COLUMN "private";--> statement-breakpoint
CREATE UNIQUE INDEX "communities_kind_name_key" ON "communities" USING btree ("kind",lower("name")) WHERE "communities"."kind" = 'interest' and "communities"."status" <> 'removed';--> statement-breakpoint
CREATE UNIQUE INDEX "communities_team_impact_key" ON "communities" USING btree ("kind") WHERE "communities"."kind" = 'team_impact';--> statement-breakpoint
ALTER TABLE "communities" ADD CONSTRAINT "communities_team_id_check" CHECK (("communities"."kind" = 'team') = ("communities"."team_id" is not null));--> statement-breakpoint
ALTER TABLE "communities" ADD CONSTRAINT "communities_official_check" CHECK (not "communities"."official" or "communities"."kind" = 'interest');--> statement-breakpoint
ALTER TABLE "communities" ADD CONSTRAINT "communities_category_check" CHECK ("communities"."category" = 'general' or "communities"."kind" = 'interest');--> statement-breakpoint

-- Recruiter lists ---------------------------------------------------------------------------------
ALTER TABLE "shortlists" ADD COLUMN "filter_json" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "shortlists" DROP COLUMN "is_default";--> statement-breakpoint
CREATE TABLE "shortlist_passes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shortlist_id" uuid NOT NULL,
	"athlete_id" uuid NOT NULL,
	"recruiter_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shortlist_passes_list_athlete_key" UNIQUE("shortlist_id","athlete_id")
);
--> statement-breakpoint
ALTER TABLE "shortlist_passes" ADD CONSTRAINT "shortlist_passes_shortlist_id_shortlists_id_fk" FOREIGN KEY ("shortlist_id") REFERENCES "public"."shortlists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shortlist_passes" ADD CONSTRAINT "shortlist_passes_athlete_id_users_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shortlist_passes" ADD CONSTRAINT "shortlist_passes_recruiter_id_users_id_fk" FOREIGN KEY ("recruiter_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shortlist_passes_athlete_id_idx" ON "shortlist_passes" USING btree ("athlete_id");--> statement-breakpoint
CREATE INDEX "shortlist_passes_recruiter_id_idx" ON "shortlist_passes" USING btree ("recruiter_id");
