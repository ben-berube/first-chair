CREATE TABLE "nws_hourly" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "nws_hourly_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"resort_slug" text NOT NULL,
	"ts" timestamp with time zone NOT NULL,
	"temperature_c" real,
	"wind_speed_kmh" real,
	"wind_direction" text,
	"precip_probability_pct" real,
	"relative_humidity_pct" real,
	"short_forecast" text,
	"is_daytime" boolean,
	"source" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weather_alert" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "weather_alert_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"resort_slug" text NOT NULL,
	"alert_id" text NOT NULL,
	"event" text NOT NULL,
	"headline" text,
	"severity" text,
	"urgency" text,
	"certainty" text,
	"area_desc" text,
	"description" text,
	"instruction" text,
	"url" text,
	"sent_at" timestamp with time zone,
	"onset_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"source" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "nws_hourly_resort_ts_key" ON "nws_hourly" USING btree ("resort_slug","ts");--> statement-breakpoint
CREATE UNIQUE INDEX "weather_alert_resort_alert_key" ON "weather_alert" USING btree ("resort_slug","alert_id");