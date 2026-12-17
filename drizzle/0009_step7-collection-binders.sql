CREATE TABLE `card_colours` (
	`card_id` text PRIMARY KEY NOT NULL,
	`image_uri` text NOT NULL,
	`algorithm_version` integer NOT NULL,
	`status` text NOT NULL,
	`art_group` text,
	`hue` real,
	`lightness` real,
	`computed_at` integer NOT NULL,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `binders` ADD `group_order` text;--> statement-breakpoint
ALTER TABLE `cards` ADD `colour_override` text;
--> statement-breakpoint
UPDATE binders SET sort_strategy = 'energy-type' WHERE sort_strategy = 'colour';
