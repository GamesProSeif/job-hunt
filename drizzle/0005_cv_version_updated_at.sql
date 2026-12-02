ALTER TABLE `cv_versions` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Versions made before this column were last edited when created. The lock trigger refuses updates to a locked version, so it is dropped for the backfill and put back as it was.
DROP TRIGGER `cv_versions_locked_when_used`;--> statement-breakpoint
UPDATE `cv_versions` SET `updated_at` = `created_at`;--> statement-breakpoint
CREATE TRIGGER `cv_versions_locked_when_used` BEFORE UPDATE ON `cv_versions`
WHEN EXISTS (SELECT 1 FROM `locked_cv_versions` WHERE `cv_version_id` = OLD.`id`)
BEGIN
	SELECT RAISE(ABORT, 'CV version is used by an application and can no longer be edited; duplicate it to make changes');
END;
