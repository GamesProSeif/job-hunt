CREATE TABLE `run_events` (
	`run_id` integer NOT NULL,
	`seq` integer NOT NULL,
	`at` integer NOT NULL,
	`type` text NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`run_id`, `seq`),
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`input` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	`error` text,
	`result` text
);
--> statement-breakpoint
CREATE INDEX `runs_status_idx` ON `runs` (`status`);--> statement-breakpoint
-- Lead runs become runs of kind 'lead-search', keeping their ids so the leads' first and last run references hold. The
-- counts and dropped leads move into the result; the progress snapshot is dropped (progress is folded from run events).
-- A run still marked running was cut off by the app stopping, so it becomes interrupted.
INSERT INTO `runs` (`id`, `kind`, `status`, `created_at`, `started_at`, `finished_at`, `error`, `result`)
SELECT `id`, 'lead-search', CASE `status` WHEN 'running' THEN 'interrupted' ELSE `status` END, `started_at`, `started_at`, `finished_at`,
	CASE `status` WHEN 'running' THEN 'The run was interrupted before it finished.' ELSE `error` END,
	json_object('leadsFound', `leads_found`, 'leadsAdded', `leads_added`, 'droppedLeads', json(`dropped_leads`))
FROM `lead_runs`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_leads` (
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
	FOREIGN KEY (`first_run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`last_run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_leads`("id", "company", "role", "posting_url", "location", "work_mode", "matched_target", "salary", "fit_score", "rationale", "source", "url_key", "company_role_key", "first_run_id", "dismissed_at", "application_id", "last_run_id", "created_at", "updated_at") SELECT "id", "company", "role", "posting_url", "location", "work_mode", "matched_target", "salary", "fit_score", "rationale", "source", "url_key", "company_role_key", "first_run_id", "dismissed_at", "application_id", "last_run_id", "created_at", "updated_at" FROM `leads`;--> statement-breakpoint
DROP TABLE `leads`;--> statement-breakpoint
ALTER TABLE `__new_leads` RENAME TO `leads`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `leads_url_key_unique` ON `leads` (`url_key`);--> statement-breakpoint
CREATE INDEX `leads_company_role_key_idx` ON `leads` (`company_role_key`);--> statement-breakpoint
CREATE INDEX `leads_fit_score_idx` ON `leads` (`fit_score`);--> statement-breakpoint
-- Nothing references lead_runs any more: the leads were rebuilt to reference runs.
DROP TABLE `lead_runs`;