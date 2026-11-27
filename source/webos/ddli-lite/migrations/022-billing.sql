BEGIN;
CREATE TABLE aitab_lite.billing_wallets (
 owner_id text PRIMARY KEY REFERENCES aitab_lite.members(id),
 available_units bigint NOT NULL DEFAULT 0 CHECK(available_units BETWEEN 0 AND 9007199254740991),
 frozen_units bigint NOT NULL DEFAULT 0 CHECK(frozen_units BETWEEN 0 AND 9007199254740991)
);
CREATE TABLE aitab_lite.billing_ledger (
 id text PRIMARY KEY, owner_id text NOT NULL REFERENCES aitab_lite.members(id), created_at bigint NOT NULL,
 type text NOT NULL, delta_units bigint NOT NULL, frozen_delta_units bigint NOT NULL,
 balance_units bigint NOT NULL CHECK(balance_units BETWEEN 0 AND 9007199254740991),
 reference_id text, app_id text, reason text
);
CREATE INDEX billing_ledger_owner_time ON aitab_lite.billing_ledger(owner_id,created_at DESC,id DESC);
CREATE TABLE aitab_lite.billing_configs (
 kind text NOT NULL, id text NOT NULL, version bigint NOT NULL CHECK(version > 0),
 published boolean NOT NULL, data jsonb NOT NULL, created_at bigint NOT NULL,
 PRIMARY KEY(kind,id,version)
);
CREATE INDEX billing_configs_latest ON aitab_lite.billing_configs(kind,id,version DESC);
CREATE TABLE aitab_lite.billing_orders (
 id text PRIMARY KEY, owner_id text NOT NULL REFERENCES aitab_lite.members(id), kind text NOT NULL,
 state text NOT NULL, app_id text, name text NOT NULL, price_units bigint NOT NULL DEFAULT 0,
 amount_minor bigint NOT NULL DEFAULT 0, created_at bigint NOT NULL, data jsonb NOT NULL,
 external_id text UNIQUE
);
CREATE INDEX billing_orders_owner_time ON aitab_lite.billing_orders(owner_id,created_at DESC,id DESC);
CREATE TABLE aitab_lite.billing_entitlements (
 id text PRIMARY KEY, owner_id text NOT NULL REFERENCES aitab_lite.members(id), app_id text NOT NULL,
 feature text NOT NULL, kind text NOT NULL, expires_at bigint, remaining bigint,
 order_id text NOT NULL REFERENCES aitab_lite.billing_orders(id), state text NOT NULL DEFAULT 'active',
 initial_quantity bigint, created_at bigint NOT NULL
);
CREATE INDEX billing_entitlements_lookup ON aitab_lite.billing_entitlements(owner_id,app_id,feature,state,expires_at);
CREATE TABLE aitab_lite.billing_requests (
 owner_id text NOT NULL REFERENCES aitab_lite.members(id), request_id text NOT NULL, request_hash text NOT NULL,
 result jsonb NOT NULL, created_at bigint NOT NULL, PRIMARY KEY(owner_id,request_id)
);
CREATE TABLE aitab_lite.billing_ai_usage (
 id text PRIMARY KEY, owner_id text NOT NULL REFERENCES aitab_lite.members(id), app_id text NOT NULL,
 model text NOT NULL, request_hash text NOT NULL, status text NOT NULL, reserved_units bigint NOT NULL,
 price jsonb NOT NULL, input_limit bigint NOT NULL, output_limit bigint NOT NULL,
 input_tokens bigint, output_tokens bigint, cost_units bigint, created_at bigint NOT NULL, reason text,
 feature_usage_id text, context_usage_id text
);
CREATE INDEX billing_ai_owner_time ON aitab_lite.billing_ai_usage(owner_id,created_at DESC,id DESC);
CREATE TABLE aitab_lite.billing_feature_usage (
 id text PRIMARY KEY, owner_id text NOT NULL REFERENCES aitab_lite.members(id), app_id text NOT NULL,
 feature text NOT NULL, entitlement_id text REFERENCES aitab_lite.billing_entitlements(id), source text NOT NULL,
 status text NOT NULL, created_at bigint NOT NULL
);
CREATE INDEX billing_feature_entitlement ON aitab_lite.billing_feature_usage(entitlement_id,status);
CREATE TABLE aitab_lite.billing_legacy_migrations (
 owner_id text PRIMARY KEY REFERENCES aitab_lite.members(id), model text NOT NULL, price_id text NOT NULL, price_version bigint NOT NULL,
 remaining_tokens bigint NOT NULL, credited_units bigint NOT NULL, rate bigint NOT NULL, reason text NOT NULL, created_at bigint NOT NULL
);
CREATE TABLE aitab_lite.billing_legacy_migration_runs (
 run_id uuid PRIMARY KEY REFERENCES aitab_lite.ai_runs(id), owner_id text NOT NULL REFERENCES aitab_lite.billing_legacy_migrations(owner_id),
 reserved_tokens bigint NOT NULL, used_tokens bigint NOT NULL DEFAULT 0, credited_units bigint, reconciled_at bigint, resolution_reason text
);
COMMIT;
