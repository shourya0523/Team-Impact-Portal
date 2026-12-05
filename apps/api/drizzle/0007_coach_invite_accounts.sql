-- Real API phases 1-2 (session, sign-up, join, team): what porting those areas needed.
-- A coach who accepts an invite with a new account gives no birth date (the invite contract has
-- none, and the role is an adult's), so users.dob may be null, but only for coaches and staff:
-- every self-sign-up still stores one. And one waiting join request per person per team, so two
-- requests sent at once can't both wait on the coach (earlier duplicates, if any, are declined).
ALTER TABLE "users" ALTER COLUMN "dob" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_dob_check" CHECK ("users"."dob" is not null or "users"."user_type" in ('coach', 'staff'));--> statement-breakpoint
UPDATE "join_requests" AS r SET "status" = 'declined', "decided_at" = now()
  WHERE r."status" = 'pending' AND EXISTS (
    SELECT 1 FROM "join_requests" o
    WHERE o."user_id" = r."user_id" AND o."team_id" = r."team_id" AND o."status" = 'pending'
      AND (o."requested_at", o."id") < (r."requested_at", r."id")
  );--> statement-breakpoint
CREATE UNIQUE INDEX "join_requests_pending_key" ON "join_requests" USING btree ("user_id","team_id") WHERE "join_requests"."status" = 'pending';
