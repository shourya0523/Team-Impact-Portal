-- Reverses 0016_open_community.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- The schema comes back exactly; some data can't:
-- - Members become `alumni_mentor` (the only adult self-sign-up role they map to). Alumni athletes
--   stay `athlete`: alumni_athlete isn't restored from class years.
-- - `mentoring` / `hiring` come back true where the new switches are on, otherwise null.
-- - Care & resources communities become `medical` again, except official ones (the old schema
--   never let a medical community be official), which stay `interest`. Names renamed by 0016 keep
--   their new name. Every community comes back open (`private` false); join requests that 0016
--   turned into memberships stay memberships, and the table comes back empty.
-- - List filters and passes are dropped; `is_default` comes back false.
DROP TABLE "shortlist_passes";
ALTER TABLE "shortlists" ADD COLUMN "is_default" boolean DEFAULT false NOT NULL;
ALTER TABLE "shortlists" DROP COLUMN "filter_json";

CREATE TABLE "community_join_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"community_id" uuid NOT NULL,
	"status" "join_request_status" DEFAULT 'pending' NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone
);
ALTER TABLE "community_join_requests" ADD CONSTRAINT "community_join_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "community_join_requests" ADD CONSTRAINT "community_join_requests_community_id_communities_id_fk" FOREIGN KEY ("community_id") REFERENCES "public"."communities"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "community_join_requests" ADD CONSTRAINT "community_join_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
CREATE UNIQUE INDEX "community_join_requests_pending_key" ON "community_join_requests" USING btree ("community_id","user_id") WHERE "community_join_requests"."status" = 'pending';
CREATE INDEX "community_join_requests_user_id_idx" ON "community_join_requests" USING btree ("user_id");
CREATE INDEX "community_join_requests_decided_by_idx" ON "community_join_requests" USING btree ("decided_by");

ALTER TABLE "communities" ADD COLUMN "private" boolean DEFAULT false NOT NULL;
DROP INDEX "communities_kind_name_key";
DROP INDEX "communities_team_impact_key";
ALTER TABLE "communities" DROP CONSTRAINT "communities_team_id_check";
ALTER TABLE "communities" DROP CONSTRAINT "communities_official_check";
ALTER TABLE "communities" DROP CONSTRAINT "communities_category_check";
ALTER TYPE "public"."community_kind" RENAME TO "community_kind_old";
CREATE TYPE "public"."community_kind" AS ENUM('team', 'team_impact', 'medical', 'interest');
ALTER TABLE "communities" ALTER COLUMN "kind" SET DATA TYPE "public"."community_kind" USING (CASE WHEN "category" = 'care_resources' AND NOT "official" THEN 'medical' ELSE "kind"::text END)::"public"."community_kind";
DROP TYPE "public"."community_kind_old";
ALTER TABLE "communities" DROP COLUMN "category";
DROP TYPE "public"."community_category";
CREATE UNIQUE INDEX "communities_kind_name_key" ON "communities" USING btree ("kind",lower("name")) WHERE "communities"."kind" in ('interest', 'medical') and "communities"."status" <> 'removed';
CREATE UNIQUE INDEX "communities_team_impact_key" ON "communities" USING btree ("kind") WHERE "communities"."kind" = 'team_impact';
ALTER TABLE "communities" ADD CONSTRAINT "communities_team_id_check" CHECK (("communities"."kind" = 'team') = ("communities"."team_id" is not null));
ALTER TABLE "communities" ADD CONSTRAINT "communities_private_check" CHECK (not "communities"."private" or "communities"."kind" in ('interest', 'medical'));
ALTER TABLE "communities" ADD CONSTRAINT "communities_official_check" CHECK (not "communities"."official" or ("communities"."kind" = 'interest' and not "communities"."private"));

ALTER TABLE "users" ADD COLUMN "hiring" boolean;
ALTER TABLE "users" ADD COLUMN "mentoring" boolean;
UPDATE "users" SET "hiring" = CASE WHEN "open_to_hiring" THEN true END, "mentoring" = CASE WHEN "open_to_mentoring" THEN true END;
ALTER TABLE "users" DROP CONSTRAINT "users_open_to_check";
ALTER TABLE "users" DROP CONSTRAINT "users_team_impact_alum_check";
ALTER TABLE "users" DROP CONSTRAINT "users_dob_check";
ALTER TABLE "users" DROP CONSTRAINT "users_recruiter_two_factor_check";
ALTER TYPE "public"."user_type" RENAME TO "user_type_old";
CREATE TYPE "public"."user_type" AS ENUM('athlete', 'alumni_athlete', 'alumni_mentor', 'recruiter', 'staff', 'coach', 'parent', 'teen');
ALTER TABLE "users" ALTER COLUMN "user_type" SET DATA TYPE "public"."user_type" USING (CASE "user_type"::text WHEN 'member' THEN 'alumni_mentor' ELSE "user_type"::text END)::"public"."user_type";
DROP TYPE "public"."user_type_old";
ALTER TABLE "users" ADD CONSTRAINT "users_dob_check" CHECK ("users"."dob" is not null or "users"."user_type" in ('coach', 'staff', 'recruiter'));
ALTER TABLE "users" ADD CONSTRAINT "users_recruiter_two_factor_check" CHECK ("users"."user_type" <> 'recruiter' or "users"."two_factor_enabled");
ALTER TABLE "users" DROP COLUMN "open_to_mentoring";
ALTER TABLE "users" DROP COLUMN "open_to_hiring";
ALTER TABLE "users" DROP COLUMN "team_impact_alum";
