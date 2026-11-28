BEGIN;

-- S3 connectivity probe. One row is written, read back and deleted by
-- tools/pg-smoke.mjs and by the Worker's test-only diagnostic route. The table
-- is created with IF NOT EXISTS so applying this file twice is a no-op.
CREATE TABLE IF NOT EXISTS aitab_lite.smoke_test (
  id uuid PRIMARY KEY,
  value text NOT NULL CHECK (value ~ '^[a-f0-9]{32}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
