BEGIN;

ALTER TABLE aitab_lite.catalog_apps
  ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'zip' CHECK (type='zip');

ALTER TABLE aitab_lite.catalog_releases
  ADD COLUMN IF NOT EXISTS nickname_auth boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS extracted_prefix text;

ALTER TABLE aitab_lite.release_reviews
  ADD COLUMN IF NOT EXISTS checklist jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE aitab_lite.preview_tickets
  ADD COLUMN IF NOT EXISTS preview_session_hash text,
  ADD COLUMN IF NOT EXISTS preview_session_expires_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS preview_session_hash_key ON aitab_lite.preview_tickets(preview_session_hash) WHERE preview_session_hash IS NOT NULL;
COMMIT;
