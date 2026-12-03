-- Setup is finished when a stored flag says so. An install that already has a master profile was set up before the setup wizard existed.
INSERT OR IGNORE INTO `settings` (`key`, `value`) SELECT 'setup:finished', 'true' WHERE EXISTS (SELECT 1 FROM `master_profile`);
