BEGIN;
ALTER TABLE aitab_lite.notes_state ADD COLUMN sync_timestamp bigint NOT NULL DEFAULT 0
 CHECK(sync_timestamp BETWEEN 0 AND 9007199254740991);
CREATE TABLE aitab_lite.sync_receipts (
 owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 request_hash text NOT NULL,
 result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,request_id)
);
COMMIT;
