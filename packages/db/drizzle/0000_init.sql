CREATE TYPE "public"."lift_status" AS ENUM('open', 'closed', 'hold', 'scheduled', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."trail_difficulty" AS ENUM('green', 'blue', 'black', 'double-black', 'terrain-park');--> statement-breakpoint
CREATE TYPE "public"."trail_status" AS ENUM('open', 'closed', 'groomed', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."weather_point" AS ENUM('base', 'mid', 'summit');--> statement-breakpoint
CREATE TABLE "adapter_run" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "adapter_run_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"job" text NOT NULL,
	"adapter" text,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"duration_ms" integer NOT NULL,
	"ok" boolean NOT NULL,
	"error" text,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cam_snapshot" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cam_snapshot_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"camera_id" text NOT NULL,
	"resort_slug" text NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"blob_url" text NOT NULL,
	"width" integer,
	"height" integer,
	"bytes" integer
);
--> statement-breakpoint
CREATE TABLE "lift_status_snapshot" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "lift_status_snapshot_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"resort_slug" text NOT NULL,
	"source_id" text NOT NULL,
	"name" text NOT NULL,
	"status" "lift_status" NOT NULL,
	"wait_minutes" integer,
	"hours" text,
	"observed_at" timestamp with time zone NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stale" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "snotel_daily" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "snotel_daily_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"station_id" text NOT NULL,
	"date" date NOT NULL,
	"snow_depth_cm" real,
	"swe_mm" real,
	"precip_accum_mm" real,
	"temp_min_c" real,
	"temp_max_c" real,
	"temp_avg_c" real,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "snow_report_snapshot" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "snow_report_snapshot_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"resort_slug" text NOT NULL,
	"new_24h_cm" real,
	"new_48h_cm" real,
	"new_7d_cm" real,
	"base_depth_cm" real,
	"season_total_cm" real,
	"surface" text,
	"open_trails" integer,
	"total_trails" integer,
	"open_lifts" integer,
	"total_lifts" integer,
	"open_acres" real,
	"observed_at" timestamp with time zone NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stale" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trail_status_snapshot" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "trail_status_snapshot_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"resort_slug" text NOT NULL,
	"source_id" text NOT NULL,
	"name" text NOT NULL,
	"status" "trail_status" NOT NULL,
	"difficulty" "trail_difficulty",
	"groomed" boolean,
	"observed_at" timestamp with time zone NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stale" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weather_hourly" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "weather_hourly_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"resort_slug" text NOT NULL,
	"point" "weather_point" NOT NULL,
	"ts" timestamp with time zone NOT NULL,
	"elevation_m" real,
	"temperature_c" real,
	"snowfall_cm" real,
	"snow_depth_cm" real,
	"precipitation_mm" real,
	"wind_speed_kmh" real,
	"wind_gusts_kmh" real,
	"wind_direction_deg" real,
	"weather_code" integer,
	"cloud_cover_pct" real,
	"freezing_level_m" real,
	"is_forecast" boolean DEFAULT false NOT NULL,
	"source" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "adapter_run_job_started_idx" ON "adapter_run" USING btree ("job","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "cam_snapshot_camera_captured_key" ON "cam_snapshot" USING btree ("camera_id","captured_at");--> statement-breakpoint
CREATE INDEX "cam_snapshot_resort_captured_idx" ON "cam_snapshot" USING btree ("resort_slug","captured_at");--> statement-breakpoint
CREATE INDEX "lift_status_snapshot_resort_observed_idx" ON "lift_status_snapshot" USING btree ("resort_slug","observed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "snotel_daily_station_date_key" ON "snotel_daily" USING btree ("station_id","date");--> statement-breakpoint
CREATE INDEX "snow_report_snapshot_resort_observed_idx" ON "snow_report_snapshot" USING btree ("resort_slug","observed_at");--> statement-breakpoint
CREATE INDEX "trail_status_snapshot_resort_observed_idx" ON "trail_status_snapshot" USING btree ("resort_slug","observed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "weather_hourly_resort_point_ts_key" ON "weather_hourly" USING btree ("resort_slug","point","ts");