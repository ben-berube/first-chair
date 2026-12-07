ALTER TABLE "cam_snapshot" ADD COLUMN "sha256" text NOT NULL;--> statement-breakpoint
ALTER TABLE "cam_snapshot" ADD COLUMN "fetched_at" timestamp with time zone DEFAULT now() NOT NULL;