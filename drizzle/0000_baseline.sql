CREATE TABLE `ai_ats_checks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`application_id` integer NOT NULL,
	`cv_version_id` integer NOT NULL,
	`result` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`cv_version_id`) REFERENCES `cv_versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ai_ats_checks_application_id_idx` ON `ai_ats_checks` (`application_id`);--> statement-breakpoint
CREATE TABLE `application_status_changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`application_id` integer NOT NULL,
	`status` text NOT NULL,
	`changed_on` text NOT NULL,
	`note` text,
	`recorded_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `application_status_changes_application_id_idx` ON `application_status_changes` (`application_id`);--> statement-breakpoint
CREATE TABLE `applications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company` text NOT NULL,
	`position` text NOT NULL,
	`posting_url` text,
	`channel` text NOT NULL,
	`applied_on` text NOT NULL,
	`draft` integer DEFAULT false NOT NULL,
	`archived_at` integer,
	`job_description` text DEFAULT '' NOT NULL,
	`cv_version_id` integer,
	`status` text DEFAULT 'applied' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`follow_up_on` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`cv_version_id`) REFERENCES `cv_versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `applications_cv_version_id_idx` ON `applications` (`cv_version_id`);--> statement-breakpoint
CREATE INDEX `applications_status_idx` ON `applications` (`status`);--> statement-breakpoint
CREATE INDEX `applications_follow_up_on_idx` ON `applications` (`follow_up_on`);--> statement-breakpoint
CREATE TABLE `cover_letters` (
	`application_id` integer PRIMARY KEY NOT NULL,
	`letter` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `cv_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`target_role` text,
	`parent_id` integer,
	`cv` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `cv_versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `lead_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`error` text,
	`leads_found` integer DEFAULT 0 NOT NULL,
	`leads_added` integer DEFAULT 0 NOT NULL,
	`dropped_leads` text DEFAULT '[]' NOT NULL,
	`progress` text
);
--> statement-breakpoint
CREATE TABLE `leads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company` text NOT NULL,
	`role` text NOT NULL,
	`posting_url` text NOT NULL,
	`remote_scope` text NOT NULL,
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
);
--> statement-breakpoint
CREATE UNIQUE INDEX `leads_url_key_unique` ON `leads` (`url_key`);--> statement-breakpoint
CREATE INDEX `leads_company_role_key_idx` ON `leads` (`company_role_key`);--> statement-breakpoint
CREATE INDEX `leads_fit_score_idx` ON `leads` (`fit_score`);--> statement-breakpoint
CREATE TABLE `locked_cv_versions` (
	`cv_version_id` integer PRIMARY KEY NOT NULL,
	`locked_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`cv_version_id`) REFERENCES `cv_versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `search_preferences` (
	`id` integer PRIMARY KEY NOT NULL,
	`target_roles` text NOT NULL,
	`remote_scopes` text NOT NULL,
	`timezone` text NOT NULL,
	`min_salary_usd` integer,
	`excluded_companies` text NOT NULL,
	`base_cv_version_id` integer,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`base_cv_version_id`) REFERENCES `cv_versions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
-- A CV version once used by an application is fixed: changes go into a new version (see isCvVersionInUse).
CREATE TRIGGER `cv_versions_locked_when_used` BEFORE UPDATE ON `cv_versions`
WHEN EXISTS (SELECT 1 FROM `locked_cv_versions` WHERE `cv_version_id` = OLD.`id`)
BEGIN
	SELECT RAISE(ABORT, 'CV version is used by an application and can no longer be edited; duplicate it to make changes');
END;
