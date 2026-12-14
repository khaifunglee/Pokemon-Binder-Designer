ALTER TABLE `binders` ADD `kind` text DEFAULT 'collection' NOT NULL;--> statement-breakpoint
ALTER TABLE `binders` ADD `template_scope` text;--> statement-breakpoint
ALTER TABLE `slots` ADD `dex_number` integer;--> statement-breakpoint
ALTER TABLE `slots` ADD `seen_card_id` text REFERENCES cards(id);