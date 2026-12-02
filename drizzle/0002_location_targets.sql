-- Existing leads, runs and search preferences are wiped, not converted: the old remote scopes and USD minimum do not map onto location targets.
DELETE FROM `leads`;--> statement-breakpoint
DELETE FROM `lead_runs`;--> statement-breakpoint
DELETE FROM `search_preferences`;--> statement-breakpoint
-- SQLite cannot add NOT NULL columns without defaults, so the leads table is rebuilt (it is empty).
DROP TABLE `leads`;--> statement-breakpoint
CREATE TABLE `leads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company` text NOT NULL,
	`role` text NOT NULL,
	`posting_url` text NOT NULL,
	`location` text NOT NULL,
	`work_mode` text NOT NULL,
	`matched_target` text NOT NULL,
	`salary` text,
	`fit_score` integer NOT NULL,
	`rationale` text NOT NULL,
	`source` text NOT NULL,
	`url_key` text NOT NULL,
	`company_role_key` text NOT NULL,
	`first_run_id` integer,
	`dismissed_at` integer,
	`application_id` integer,
	`last_run_id` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`first_run_id`) REFERENCES `lead_runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`last_run_id`) REFERENCES `lead_runs`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX `leads_url_key_unique` ON `leads` (`url_key`);--> statement-breakpoint
CREATE INDEX `leads_company_role_key_idx` ON `leads` (`company_role_key`);--> statement-breakpoint
CREATE INDEX `leads_fit_score_idx` ON `leads` (`fit_score`);--> statement-breakpoint
ALTER TABLE `search_preferences` ADD `location_targets` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `search_preferences` DROP COLUMN `remote_scopes`;--> statement-breakpoint
ALTER TABLE `search_preferences` DROP COLUMN `min_salary_usd`;
