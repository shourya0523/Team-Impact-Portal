-- Reverses 0011_list_name_unique.sql. Run with `pnpm --filter @team-impact/api db:rollback`.
-- Lists renamed to break a tie keep their new names; only the index goes.
DROP INDEX IF EXISTS "shortlists_org_name_key";
