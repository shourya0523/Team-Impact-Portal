-- Reverses 0014_recruiter_no_dob.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Puts back the rule that only coaches and staff may have no birth date. Recruiters who signed up
-- after 0014 have none, and no birth date is made up for them: when such rows exist the constraint
-- comes back NOT VALID (Postgres skips the rows already there but checks every new insert and
-- update); otherwise it comes back exactly as before.
ALTER TABLE "users" DROP CONSTRAINT "users_dob_check";
-- One statement (the rollback test splits on line-ending semicolons, so the inner ones sit mid-line).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "users" WHERE "dob" IS NULL AND "user_type" = 'recruiter') THEN ALTER TABLE "users" ADD CONSTRAINT "users_dob_check" CHECK ("users"."dob" is not null or "users"."user_type" in ('coach', 'staff')) NOT VALID; ELSE ALTER TABLE "users" ADD CONSTRAINT "users_dob_check" CHECK ("users"."dob" is not null or "users"."user_type" in ('coach', 'staff')); END IF; END $$;
