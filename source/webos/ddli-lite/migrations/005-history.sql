BEGIN;
CREATE TABLE aitab_lite.history_snapshots (
 owner_id text NOT NULL REFERENCES aitab_lite.members(id),
 id uuid NOT NULL,
 ordinal bigint NOT NULL CHECK(ordinal BETWEEN 1 AND 9007199254740991),
 label text NOT NULL,
 reason text NOT NULL CHECK(reason IN ('manual','before-restore')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 snapshot jsonb NOT NULL,
 PRIMARY KEY(owner_id,id),
 UNIQUE(owner_id,ordinal)
);
CREATE TABLE aitab_lite.history_receipts (
 owner_id text NOT NULL REFERENCES aitab_lite.members(id),
 request_id uuid NOT NULL,
 request_hash text NOT NULL,
 action text NOT NULL CHECK(action IN ('create','restore')),
 result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,request_id)
);
COMMIT;
