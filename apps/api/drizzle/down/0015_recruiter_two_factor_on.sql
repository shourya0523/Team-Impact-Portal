-- Reverses 0015_recruiter_two_factor_on.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Drops the rule that recruiters always have two-factor sign-in. The data stays as it is: every
-- recruiter keeps two-factor on (who had it off before 0015 isn't recorded, and turning it off
-- again would only weaken their accounts).
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_recruiter_two_factor_check";
