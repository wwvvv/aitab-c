BEGIN;

-- One row per upload intent. The object key is generated here, never accepted
-- from the client: a caller that could name its own key could overwrite another
-- uploader's object or write outside its prefix.
--
-- `declared_*` is what the client claims. `actual_*` is what HeadObject reported.
-- Finalize compares them and refuses on any mismatch, so a claim never becomes
-- evidence.
CREATE TABLE IF NOT EXISTS aitab_lite.upload_records (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL DEFAULT '',
  purpose text NOT NULL CHECK (purpose IN ('artifact','asset','export','package')),
  object_key text NOT NULL UNIQUE,
  content_type text NOT NULL,
  declared_size bigint NOT NULL CHECK (declared_size > 0),
  declared_sha256 text NOT NULL CHECK (declared_sha256 ~ '^[a-f0-9]{64}$'),
  mode text NOT NULL CHECK (mode IN ('single','multipart')),
  multipart_upload_id text,
  parts_total integer NOT NULL DEFAULT 1 CHECK (parts_total BETWEEN 1 AND 10000),
  status text NOT NULL CHECK (status IN (
    'registered','uploading','verifying','ready','failed','expired','gc_candidate','deleted')),
  actual_size bigint,
  actual_content_type text,
  actual_sha256 text,
  actual_etag text,
  failure_reason text NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Sweeps look for records that expired without being finalized.
CREATE INDEX IF NOT EXISTS upload_records_open
  ON aitab_lite.upload_records (expires_at) WHERE status IN ('registered','uploading');

CREATE INDEX IF NOT EXISTS upload_records_owner
  ON aitab_lite.upload_records (owner_id, created_at DESC);

-- Declared part sizes, so a caller cannot claim a part it never said it would
-- send. The part ETag is recorded when the object store confirms the part.
CREATE TABLE IF NOT EXISTS aitab_lite.upload_parts (
  upload_id uuid NOT NULL REFERENCES aitab_lite.upload_records(id) ON DELETE CASCADE,
  part_number integer NOT NULL CHECK (part_number BETWEEN 1 AND 10000),
  declared_size bigint NOT NULL CHECK (declared_size > 0),
  etag text,
  uploaded_at timestamptz,
  PRIMARY KEY (upload_id, part_number)
);

-- Every sweep writes one row per examined upload, so a later audit can tell a
-- collected orphan from one that was never looked at.
CREATE TABLE IF NOT EXISTS aitab_lite.upload_gc_log (
  id uuid PRIMARY KEY,
  upload_id uuid,
  object_key text NOT NULL,
  action text NOT NULL CHECK (action IN ('aborted','kept','absent','failed')),
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
