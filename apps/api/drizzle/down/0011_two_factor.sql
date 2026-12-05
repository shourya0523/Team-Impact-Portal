-- Reverses 0011_two_factor.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Authenticator secrets and backup codes are deleted for good: after rolling forward again, every
-- recruiter sets up their authenticator app from scratch.
DROP TABLE IF EXISTS "auth_two_factors" CASCADE;
ALTER TABLE "users" DROP COLUMN IF EXISTS "two_factor_enabled";
