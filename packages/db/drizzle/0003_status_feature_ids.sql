ALTER TABLE "lift_status_snapshot" ADD COLUMN "feature_id" text;--> statement-breakpoint
ALTER TABLE "lift_status_snapshot" ADD COLUMN "feature_ids" text[];--> statement-breakpoint
ALTER TABLE "trail_status_snapshot" ADD COLUMN "feature_id" text;--> statement-breakpoint
ALTER TABLE "trail_status_snapshot" ADD COLUMN "feature_ids" text[];