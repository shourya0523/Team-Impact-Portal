-- List names are unique within a company, ignoring case and outer spaces (policy `listNameKey`).
-- Until now only the API checked that, so a race (or data written outside the API) could have left
-- duplicates, and the index below would then fail to build. Before building it, every duplicate
-- but the oldest (by created_at, then id) is renamed deterministically to "<name> (2)", "(3)", ...,
-- taking the lowest number not already used by another list at the same company. The seed has no
-- duplicates, so on a fresh or seeded database this renames nothing.
DO $$
DECLARE
  dup record;
  k integer;
BEGIN
  FOR dup IN
    SELECT ranked.id, ranked.org_id, btrim(ranked.name) AS base
    FROM (
      SELECT id, org_id, name,
        row_number() OVER (PARTITION BY org_id, lower(btrim(name)) ORDER BY created_at, id) AS n
      FROM shortlists
    ) AS ranked
    WHERE ranked.n > 1
    ORDER BY ranked.org_id, lower(btrim(ranked.name)), ranked.n
  LOOP
    k := 2;
    WHILE EXISTS (
      SELECT 1 FROM shortlists
      WHERE org_id = dup.org_id AND lower(btrim(name)) = lower(dup.base || ' (' || k || ')')
    ) LOOP
      k := k + 1;
    END LOOP;
    UPDATE shortlists SET name = dup.base || ' (' || k || ')' WHERE id = dup.id;
  END LOOP;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX "shortlists_org_name_key" ON "shortlists" USING btree ("org_id",lower(btrim("name")));
