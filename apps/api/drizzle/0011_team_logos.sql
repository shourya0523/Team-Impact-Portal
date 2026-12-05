ALTER TYPE "public"."media_purpose" ADD VALUE IF NOT EXISTS 'team_logo';--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "logo_media_id" uuid;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_logo_media_id_media_id_fk" FOREIGN KEY ("logo_media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_team_id_idx" ON "media" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "teams_logo_media_id_idx" ON "teams" USING btree ("logo_media_id");--> statement-breakpoint
ALTER TABLE "teams" DROP COLUMN "logo_storage_key";