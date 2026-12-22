UPDATE `character_images`
SET `label` = (
  SELECT `co`.`name`
  FROM `character_outfits` AS `co`
  WHERE `co`.`id` = `character_images`.`outfit_id`
)
WHERE `kind` = 'outfit'
  AND `outfit_id` IS NOT NULL
  AND trim(`label`) IN ('', '默认形象', '服装照片', 'outfit')
  AND EXISTS (
    SELECT 1 FROM `character_outfits` AS `co`
    WHERE `co`.`id` = `character_images`.`outfit_id`
      AND trim(`co`.`name`) != ''
      AND trim(`co`.`name`) != '默认服装'
  );
--> statement-breakpoint
UPDATE `character_images`
SET `is_default` = 0
WHERE `kind` = 'outfit'
  AND `is_default` = 1
  AND EXISTS (
    SELECT 1 FROM `character_images` AS `p`
    WHERE `p`.`character_id` = `character_images`.`character_id`
      AND `p`.`kind` = 'portrait'
      AND `p`.`is_default` = 1
  );
--> statement-breakpoint
UPDATE `character_images`
SET `kind` = 'portrait', `outfit_id` = NULL
WHERE `kind` = 'outfit';
