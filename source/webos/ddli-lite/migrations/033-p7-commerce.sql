BEGIN;

-- Product prices are versioned, not edited. An order stores the version it was
-- priced at, so a later price change cannot move money under an existing order.
CREATE TABLE IF NOT EXISTS aitab_lite.commerce_prices (
  price_id text PRIMARY KEY,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  sku text NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  entitlement_kind text NOT NULL CHECK (entitlement_kind IN ('lifetime','period','quota')),
  entitlement_feature text NOT NULL CHECK (length(entitlement_feature) BETWEEN 1 AND 64),
  entitlement_quantity bigint NOT NULL DEFAULT 1 CHECK (entitlement_quantity > 0),
  period_days integer NOT NULL DEFAULT 0 CHECK (period_days BETWEEN 0 AND 3650),
  version bigint NOT NULL CHECK (version > 0),
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (app_id, sku, version)
);

-- One published version per (app, sku). Ordering is by version, so an operator
-- publishing v3 makes v2 historical without touching any order row.
CREATE UNIQUE INDEX IF NOT EXISTS commerce_prices_live
  ON aitab_lite.commerce_prices (app_id, sku) WHERE published;

-- The order is the snapshot. `snapshot` holds what the client was shown and
-- `price_version` names the row that produced it; neither is recomputed later.
-- A client supplies sku and quantity only.
CREATE TABLE IF NOT EXISTS aitab_lite.commerce_orders (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  price_id text NOT NULL REFERENCES aitab_lite.commerce_prices(price_id),
  price_version bigint NOT NULL,
  sku text NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  state text NOT NULL CHECK (state IN (
    'created','pending','paid','refunded','chargeback','cancelled','failed')),
  provider text NOT NULL,
  provider_order_id text,
  idempotency_key text NOT NULL,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  refunded_at timestamptz
);

-- A retried checkout resolves to the same order instead of charging twice.
CREATE UNIQUE INDEX IF NOT EXISTS commerce_orders_idempotent
  ON aitab_lite.commerce_orders (owner_id, idempotency_key);

CREATE INDEX IF NOT EXISTS commerce_orders_owner
  ON aitab_lite.commerce_orders (owner_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS commerce_orders_provider
  ON aitab_lite.commerce_orders (provider, provider_order_id)
  WHERE provider_order_id IS NOT NULL;

-- Provider events land here first. `(provider, event_id)` unique is the whole
-- idempotency story for webhooks: a redelivery inserts nothing and the handler
-- is not called a second time. `sequence` carries the provider's ordering so a
-- late `created` after a `paid` cannot walk the order backwards.
CREATE TABLE IF NOT EXISTS aitab_lite.commerce_events (
  id uuid PRIMARY KEY,
  provider text NOT NULL,
  event_id text NOT NULL,
  provider_order_id text,
  type text NOT NULL,
  sequence bigint NOT NULL DEFAULT 0,
  payload jsonb NOT NULL,
  signature_ok boolean NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  outcome text NOT NULL DEFAULT '',
  UNIQUE (provider, event_id)
);

CREATE INDEX IF NOT EXISTS commerce_events_unprocessed
  ON aitab_lite.commerce_events (received_at) WHERE processed_at IS NULL;

-- Append-only. Never updated, never deleted: a refund is a new row, not an edit
-- to the payment it reverses. `balance_minor` is the running balance in one
-- currency for one account, so a mismatch is visible as arithmetic.
CREATE TABLE IF NOT EXISTS aitab_lite.commerce_ledger (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  delta_minor bigint NOT NULL,
  balance_minor bigint NOT NULL CHECK (balance_minor >= 0),
  kind text NOT NULL CHECK (kind IN ('payment','refund','chargeback','adjustment')),
  order_id uuid REFERENCES aitab_lite.commerce_orders(id) ON DELETE SET NULL,
  event_id uuid REFERENCES aitab_lite.commerce_events(id) ON DELETE SET NULL,
  app_id text NOT NULL DEFAULT '',
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS commerce_ledger_owner
  ON aitab_lite.commerce_ledger (owner_id, currency, created_at DESC);

-- One ledger row per order transition that moves money. A duplicate webhook
-- that slipped past the event dedupe still cannot post twice.
CREATE UNIQUE INDEX IF NOT EXISTS commerce_ledger_once
  ON aitab_lite.commerce_ledger (order_id, kind, currency)
  WHERE order_id IS NOT NULL AND kind IN ('payment','refund','chargeback');

CREATE TABLE IF NOT EXISTS aitab_lite.commerce_entitlements (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  feature text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('lifetime','period','quota')),
  quantity bigint NOT NULL CHECK (quantity > 0),
  remaining bigint,
  order_id uuid NOT NULL REFERENCES aitab_lite.commerce_orders(id) ON DELETE CASCADE,
  state text NOT NULL CHECK (state IN ('active','revoked','expired')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One entitlement per order. A duplicated grant is impossible without a
-- duplicated order, and duplicate orders are prevented above.
CREATE UNIQUE INDEX IF NOT EXISTS commerce_entitlements_once
  ON aitab_lite.commerce_entitlements (order_id, feature);

CREATE INDEX IF NOT EXISTS commerce_entitlements_lookup
  ON aitab_lite.commerce_entitlements (owner_id, app_id, feature, state);

-- AI pricing is versioned like product pricing, and a charge names the version
-- it was reserved at. A price change never re-prices an in-flight run.
CREATE TABLE IF NOT EXISTS aitab_lite.ai_prices (
  price_id text PRIMARY KEY,
  model text NOT NULL,
  version bigint NOT NULL CHECK (version > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  input_micro_per_mtok bigint NOT NULL CHECK (input_micro_per_mtok >= 0),
  output_micro_per_mtok bigint NOT NULL CHECK (output_micro_per_mtok >= 0),
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (model, version)
);

CREATE UNIQUE INDEX IF NOT EXISTS ai_prices_live
  ON aitab_lite.ai_prices (model) WHERE published;

-- Budget is per (account, app). appA's purchase never becomes appB's balance:
-- the grant lands on one row and every reserve filters by app_id.
CREATE TABLE IF NOT EXISTS aitab_lite.ai_budgets (
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  granted_micro bigint NOT NULL DEFAULT 0 CHECK (granted_micro >= 0),
  reserved_micro bigint NOT NULL DEFAULT 0 CHECK (reserved_micro >= 0),
  used_micro bigint NOT NULL DEFAULT 0 CHECK (used_micro >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, app_id),
  CHECK (reserved_micro + used_micro <= granted_micro)
);

-- Every AI call is one row. `status` walks reserved -> settled | released |
-- uncertain. `price_version` is fixed at reserve time.
CREATE TABLE IF NOT EXISTS aitab_lite.ai_charges (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL,
  model text NOT NULL,
  price_id text NOT NULL REFERENCES aitab_lite.ai_prices(price_id),
  price_version bigint NOT NULL,
  currency text NOT NULL,
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  reserved_micro bigint NOT NULL CHECK (reserved_micro > 0),
  status text NOT NULL CHECK (status IN ('reserved','settled','released','uncertain')),
  provider_task_id text,
  input_tokens bigint,
  output_tokens bigint,
  settled_micro bigint,
  lease_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  reason text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS ai_charges_open
  ON aitab_lite.ai_charges (lease_until) WHERE status IN ('reserved','uncertain');

CREATE INDEX IF NOT EXISTS ai_charges_owner
  ON aitab_lite.ai_charges (owner_id, app_id, created_at DESC);

-- One charge per idempotency key, so a retried submit does not reserve twice.
CREATE UNIQUE INDEX IF NOT EXISTS ai_charges_request_once
  ON aitab_lite.ai_charges (owner_id, app_id, request_hash);

-- A background job. `fencing_token` increments on every lease acquisition, and
-- every write from a worker carries the token it holds; a stale worker's write
-- matches no row.
CREATE TABLE IF NOT EXISTS aitab_lite.jobs (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL DEFAULT '',
  project_id text NOT NULL DEFAULT '',
  operation text NOT NULL,
  engine text NOT NULL,
  status text NOT NULL CHECK (status IN (
    'queued','running','awaiting_input','succeeded','failed',
    'cancel_requested','cancelled','reconciling')),
  attempt integer NOT NULL DEFAULT 0,
  lease_until timestamptz,
  fencing_token bigint NOT NULL DEFAULT 0,
  provider_task_id text,
  charge_id uuid REFERENCES aitab_lite.ai_charges(id) ON DELETE SET NULL,
  input_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  budget jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  result jsonb,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS jobs_owner
  ON aitab_lite.jobs (owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS jobs_runnable
  ON aitab_lite.jobs (lease_until) WHERE status IN ('queued','running');

-- Inbox for job events. `(job_id, event_id)` unique makes at-least-once
-- delivery harmless; the handler reads `outcome` to learn it already ran.
CREATE TABLE IF NOT EXISTS aitab_lite.job_events (
  id uuid PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES aitab_lite.jobs(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  type text NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  outcome text NOT NULL DEFAULT '',
  UNIQUE (job_id, event_id)
);

-- Saved results, one row per (job, kind). A retry that re-saves the same output
-- resolves to the existing row and does not call the model again.
CREATE TABLE IF NOT EXISTS aitab_lite.job_outputs (
  id uuid PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES aitab_lite.jobs(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('result','artifact','log')),
  ref text NOT NULL,
  digest text NOT NULL DEFAULT '',
  bytes bigint NOT NULL DEFAULT 0 CHECK (bytes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, kind)
);

-- Transactional outbox. Written in the same statement batch as the business
-- change, published by a retrying sweep, never a fire-and-forget notification.
CREATE TABLE IF NOT EXISTS aitab_lite.outbox (
  id uuid PRIMARY KEY,
  topic text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS outbox_pending
  ON aitab_lite.outbox (created_at) WHERE published_at IS NULL;

COMMIT;
