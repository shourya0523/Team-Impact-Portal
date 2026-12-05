-- Reverses 0007_coach_invite_accounts.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Fails if a coach or staff account without a birth date exists: give them one (or delete them)
-- first, since every account had one before 0007.
DROP INDEX IF EXISTS "join_requests_pending_key";
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_dob_check";
ALTER TABLE "users" ALTER COLUMN "dob" SET NOT NULL;
