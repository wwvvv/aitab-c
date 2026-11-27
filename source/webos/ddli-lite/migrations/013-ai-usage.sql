BEGIN;
CREATE TABLE aitab_lite.ai_accounts (
 owner_id text PRIMARY KEY REFERENCES aitab_lite.members(id),
 token_limit bigint NOT NULL DEFAULT 100000 CHECK(token_limit>=0 AND token_limit<=9007199254740991),
 used bigint NOT NULL DEFAULT 0 CHECK(used>=0 AND used<=9007199254740991),
 reserved bigint NOT NULL DEFAULT 0 CHECK(reserved>=0 AND reserved<=9007199254740991)
);
CREATE TABLE aitab_lite.ai_conversations (
 id uuid PRIMARY KEY,
 owner_id text NOT NULL REFERENCES aitab_lite.members(id),
 component text NOT NULL CHECK(component IN ('reader')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,owner_id,component)
);
CREATE TABLE aitab_lite.ai_runs (
 id uuid PRIMARY KEY,
 owner_id text NOT NULL REFERENCES aitab_lite.ai_accounts(owner_id),
 conversation_id uuid NOT NULL,
 component text NOT NULL,
 request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
 model text NOT NULL CHECK(length(model) BETWEEN 1 AND 160),
 status text NOT NULL CHECK(status IN ('reserved','settled','released','uncertain')),
 reserved_tokens bigint NOT NULL CHECK(reserved_tokens BETWEEN 1 AND 100000),
 input_tokens bigint CHECK(input_tokens>=0 AND input_tokens<=9007199254740991),
 output_tokens bigint CHECK(output_tokens>=0 AND output_tokens<=9007199254740991),
 settlement_token_hash text NOT NULL CHECK(settlement_token_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 lease_until timestamptz NOT NULL,
 settled_at timestamptz,
 FOREIGN KEY(conversation_id,owner_id,component) REFERENCES aitab_lite.ai_conversations(id,owner_id,component)
);
CREATE INDEX ai_runs_active_owner ON aitab_lite.ai_runs(owner_id,lease_until) WHERE status='reserved';
COMMIT;
