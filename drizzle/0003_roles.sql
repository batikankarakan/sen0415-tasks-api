PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`created_at` integer DEFAULT (strftime('%s','now')) NOT NULL,
	`role` text DEFAULT 'user' NOT NULL,
	CONSTRAINT "users_role_check" CHECK("__new_users"."role" IN ('user', 'admin'))
);
--> statement-breakpoint
-- Edited by hand: drizzle-kit copied "role" from the old table, which has no such column
-- ("SQLITE_ERROR: no such column: role"). Existing users become 'user'.
INSERT INTO `__new_users`("id", "email", "password_hash", "created_at", "role") SELECT "id", "email", "password_hash", "created_at", 'user' FROM `users`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);