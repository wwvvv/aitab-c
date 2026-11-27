BEGIN;
ALTER TABLE aitab_lite.public_widgets
 ADD COLUMN requires_login boolean NOT NULL DEFAULT false,
 ADD COLUMN tier text NOT NULL DEFAULT 'free' CHECK (tier = 'free');
COMMIT;
