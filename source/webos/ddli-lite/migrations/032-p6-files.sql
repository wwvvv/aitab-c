BEGIN;

-- A file is a confirmed object plus its metadata. `upload_records` answers "did
-- the bytes arrive"; this table answers "who may use it and for how long".
--
-- `provider` is recorded per row, not read from configuration at access time, so
-- changing the default provider never relocates an existing file. `imgbed` rows
-- are historical: their objects live upstream and are never deleted from here.
CREATE TABLE IF NOT EXISTS aitab_lite.files (
  id uuid PRIMARY KEY,
  upload_id uuid REFERENCES aitab_lite.upload_records(id) ON DELETE SET NULL,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL DEFAULT '',
  project_id text NOT NULL DEFAULT '',
  provider text NOT NULL CHECK (provider IN ('r2','imgbed')),
  object_key text NOT NULL,
  content_type text NOT NULL,
  size bigint NOT NULL CHECK (size > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  etag text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('ready','gc_candidate','deleted','broken')),
  gc_lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One live row per object. A re-register of the same upload resolves to the row
-- that already exists rather than creating a second owner of the same bytes.
CREATE UNIQUE INDEX IF NOT EXISTS files_object_once
  ON aitab_lite.files (provider, object_key) WHERE status <> 'deleted';

CREATE INDEX IF NOT EXISTS files_owner
  ON aitab_lite.files (owner_id, created_at DESC);

-- `project_id` is a namespace inside one account, never a grant: two projects of
-- the same owner may share one CAS object, and no other account may read it.
CREATE TABLE IF NOT EXISTS aitab_lite.file_references (
  id uuid PRIMARY KEY,
  file_id uuid NOT NULL REFERENCES aitab_lite.files(id) ON DELETE CASCADE,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL DEFAULT '',
  project_id text NOT NULL DEFAULT '',
  purpose text NOT NULL CHECK (purpose IN (
    'cover','asset','book','export','package','avatar','attachment')),
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Adding the same reference twice is one reference, not two counts.
CREATE UNIQUE INDEX IF NOT EXISTS file_references_once
  ON aitab_lite.file_references (file_id, owner_id, app_id, project_id, purpose)
  WHERE removed_at IS NULL;

-- The reclaimer reads live counts per file; this partial index keeps that count
-- from scanning removed rows.
CREATE INDEX IF NOT EXISTS file_references_live
  ON aitab_lite.file_references (file_id) WHERE removed_at IS NULL;

-- One row per examined file, so an audit can tell a collected object from one
-- that a sweep never reached.
CREATE TABLE IF NOT EXISTS aitab_lite.file_gc_log (
  id uuid PRIMARY KEY,
  file_id uuid,
  object_key text NOT NULL,
  action text NOT NULL CHECK (action IN (
    'deferred','deleted','absent','broken','kept','failed','restored')),
  live_references integer NOT NULL DEFAULT 0,
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS file_gc_log_key ON aitab_lite.file_gc_log (object_key, created_at DESC);

COMMIT;
