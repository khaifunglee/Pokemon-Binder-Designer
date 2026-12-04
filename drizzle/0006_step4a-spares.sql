ALTER TABLE `collection` ADD `has_spares` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `collection` SET `has_spares` = 1 WHERE `quantity_owned` > 1;--> statement-breakpoint
INSERT INTO `collection` (`card_id`, `variant`, `quantity_owned`, `has_spares`)
  SELECT DISTINCT `card_id`, `variant`, 1, 1 FROM `slots`
  WHERE `card_id` IS NOT NULL AND `variant` IS NOT NULL AND `quantity` > 1
  ON CONFLICT (`card_id`, `variant`) DO UPDATE SET `has_spares` = 1;--> statement-breakpoint
CREATE TEMP TABLE `stack_clears` AS
  WITH `ordered` AS (
    SELECT s.`id`, s.`card_id`, s.`variant`,
      FIRST_VALUE(s.`variant`) OVER (
        PARTITION BY p.`binder_id`, s.`card_id` ORDER BY p.`page_index`, s.`slot_index`
      ) AS `keeper_variant`
    FROM `slots` s
    JOIN `pages` p ON p.`id` = s.`page_id`
    JOIN `binders` b ON b.`id` = p.`binder_id`
    WHERE b.`variant_stacking` = 1 AND s.`card_id` IS NOT NULL AND s.`variant` IS NOT NULL
  )
  SELECT `id`, `card_id`, `variant` FROM `ordered` WHERE `variant` <> `keeper_variant`;--> statement-breakpoint
INSERT INTO `collection` (`card_id`, `variant`, `quantity_owned`, `has_spares`)
  SELECT DISTINCT `card_id`, `variant`, 1, 0 FROM `stack_clears` WHERE true
  ON CONFLICT (`card_id`, `variant`) DO NOTHING;--> statement-breakpoint
UPDATE `slots` SET `card_id` = NULL, `variant` = NULL, `condition` = NULL
  WHERE `id` IN (SELECT `id` FROM `stack_clears`);--> statement-breakpoint
DROP TABLE `stack_clears`;--> statement-breakpoint
UPDATE `slots` SET `quantity` = 1;--> statement-breakpoint
UPDATE `collection` SET `quantity_owned` = 1;
