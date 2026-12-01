CREATE TABLE `master_profile` (
	`id` integer PRIMARY KEY NOT NULL,
	`cv` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	CONSTRAINT "master_profile_single_row" CHECK("master_profile"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE `cv_versions` ADD `from_master_profile` integer DEFAULT false NOT NULL;