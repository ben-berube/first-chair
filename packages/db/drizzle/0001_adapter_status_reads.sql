CREATE INDEX "adapter_run_job_adapter_started_idx" ON "adapter_run" USING btree ("job","adapter","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "lift_status_snapshot_resort_fetched_idx" ON "lift_status_snapshot" USING btree ("resort_slug","fetched_at");--> statement-breakpoint
CREATE INDEX "snow_report_snapshot_resort_fetched_idx" ON "snow_report_snapshot" USING btree ("resort_slug","fetched_at");--> statement-breakpoint
CREATE INDEX "trail_status_snapshot_resort_fetched_idx" ON "trail_status_snapshot" USING btree ("resort_slug","fetched_at");