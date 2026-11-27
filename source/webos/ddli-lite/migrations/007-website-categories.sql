BEGIN;
ALTER TABLE aitab_lite.public_websites
 ADD COLUMN categories text[] NOT NULL DEFAULT '{}',
 ADD COLUMN background_color text NOT NULL DEFAULT '';
UPDATE aitab_lite.public_websites SET categories=CASE WHEN category='' THEN '{}'::text[] ELSE ARRAY[category] END;
COMMIT;
