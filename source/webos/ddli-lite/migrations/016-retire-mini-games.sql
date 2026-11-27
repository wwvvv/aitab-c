BEGIN;
UPDATE aitab_lite.public_widgets
SET published=false, recommended=false, review_note='小游戏已整合到应用中心'
WHERE original->>'component'='games';
COMMIT;
