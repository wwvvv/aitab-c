BEGIN;
ALTER TABLE aitab_lite.members ADD COLUMN avatar text NOT NULL DEFAULT '' CHECK (length(avatar)<=43714);
COMMIT;
