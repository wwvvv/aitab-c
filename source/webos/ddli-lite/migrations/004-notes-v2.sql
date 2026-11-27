BEGIN;
-- Separate data from the legacy apps snapshot. No implicit migration at startup.
CREATE TABLE aitab_lite.notes_state (
 owner_id text PRIMARY KEY REFERENCES aitab_lite.members(id),
 enabled boolean NOT NULL DEFAULT false,
 cursor bigint NOT NULL DEFAULT 1 CHECK(cursor BETWEEN 1 AND 9007199254740991),
 legacy_snapshot jsonb
);
CREATE TABLE aitab_lite.notes_v2 (
 owner_id text NOT NULL REFERENCES aitab_lite.notes_state(owner_id),
 note_id text NOT NULL,
 cursor bigint NOT NULL CHECK(cursor BETWEEN 1 AND 9007199254740991),
 document jsonb NOT NULL,
 PRIMARY KEY(owner_id,note_id),
 CHECK(jsonb_typeof(document)='object' AND document->>'id'=note_id)
);
CREATE INDEX notes_v2_cursor ON aitab_lite.notes_v2(owner_id,cursor);
CREATE TABLE aitab_lite.notes_receipts (
 owner_id text NOT NULL REFERENCES aitab_lite.notes_state(owner_id),
 device_id text NOT NULL,
 note_id text NOT NULL,
 client_seq bigint NOT NULL CHECK(client_seq BETWEEN 1 AND 9007199254740991),
 request_hash text NOT NULL,
 action text NOT NULL CHECK(action IN ('add','update','delete')),
 result jsonb NOT NULL,
 PRIMARY KEY(owner_id,device_id,note_id,client_seq)
);
COMMIT;
