-- The error history of the owner. A message can hold private data, so do
-- not send these rows to an outside service.
CREATE TABLE `tracked_error` (
	`id` text PRIMARY KEY NOT NULL,
	`level` text NOT NULL CHECK (`level` IN ('info', 'warning', 'error')),
	`key` text NOT NULL,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`source` text NOT NULL CHECK (`source` IN ('frontend', 'backend')),
	`path` text,
	`details` text,
	`count` integer DEFAULT 1 NOT NULL CHECK (`count` > 0),
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`resolved_at` integer,
	`dismissed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tracked_error_open_key_idx` ON `tracked_error` (`key`) WHERE `resolved_at` IS NULL AND `dismissed_at` IS NULL;--> statement-breakpoint
CREATE INDEX `tracked_error_last_seen_idx` ON `tracked_error` (`last_seen_at`);
