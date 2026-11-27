CREATE TABLE billing_wallets (
 owner_id TEXT PRIMARY KEY REFERENCES members(id),
 available_units INTEGER NOT NULL DEFAULT 0 CHECK(available_units BETWEEN 0 AND 9007199254740991),
 frozen_units INTEGER NOT NULL DEFAULT 0 CHECK(frozen_units BETWEEN 0 AND 9007199254740991)
);
CREATE TABLE billing_ledger (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES billing_wallets(owner_id),
 created_at INTEGER NOT NULL, type TEXT NOT NULL, delta_units INTEGER NOT NULL,
 frozen_delta_units INTEGER NOT NULL DEFAULT 0, balance_units INTEGER NOT NULL,
 reference_id TEXT NOT NULL, app_id TEXT, reason TEXT,
 UNIQUE(owner_id,type,reference_id)
);
CREATE TRIGGER billing_ledger_apply BEFORE INSERT ON billing_ledger BEGIN
 SELECT RAISE(ABORT,'BILLING_BALANCE_CONFLICT') WHERE NOT EXISTS(
  SELECT 1 FROM billing_wallets WHERE owner_id=NEW.owner_id
   AND available_units+NEW.delta_units BETWEEN 0 AND 9007199254740991
   AND frozen_units+NEW.frozen_delta_units BETWEEN 0 AND 9007199254740991
   AND available_units+NEW.delta_units=NEW.balance_units
 );
 UPDATE billing_wallets SET available_units=available_units+NEW.delta_units,
  frozen_units=frozen_units+NEW.frozen_delta_units WHERE owner_id=NEW.owner_id;
END;
CREATE TRIGGER billing_ledger_no_update BEFORE UPDATE ON billing_ledger BEGIN SELECT RAISE(ABORT,'BILLING_LEDGER_IMMUTABLE'); END;
CREATE TRIGGER billing_ledger_no_delete BEFORE DELETE ON billing_ledger BEGIN SELECT RAISE(ABORT,'BILLING_LEDGER_IMMUTABLE'); END;
CREATE TABLE billing_products (
 id TEXT NOT NULL, version INTEGER NOT NULL, app_id TEXT NOT NULL, feature TEXT NOT NULL,
 name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('subscription','quota','permanent')),
 price_units INTEGER NOT NULL CHECK(price_units BETWEEN 0 AND 9007199254740991),
 duration_days INTEGER, quantity INTEGER, valid_days INTEGER, policy TEXT NOT NULL,
 published INTEGER NOT NULL CHECK(published IN (0,1)), PRIMARY KEY(id,version)
);
CREATE TABLE billing_packages (
 id TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0), credit_units INTEGER NOT NULL CHECK(credit_units>0),
 published INTEGER NOT NULL CHECK(published IN (0,1)), PRIMARY KEY(id,version)
);
CREATE TABLE billing_ai_prices (
 id TEXT NOT NULL, version INTEGER NOT NULL, model TEXT NOT NULL,
 input_rate INTEGER NOT NULL CHECK(input_rate>=0), output_rate INTEGER NOT NULL CHECK(output_rate>=0),
 max_cost_units INTEGER NOT NULL CHECK(max_cost_units>0), published INTEGER NOT NULL CHECK(published IN (0,1)),
 PRIMARY KEY(id,version)
);
CREATE TABLE billing_requests (
 owner_id TEXT NOT NULL REFERENCES members(id), request_id TEXT NOT NULL,
 operation TEXT NOT NULL, body_hash TEXT NOT NULL, result TEXT NOT NULL,
 PRIMARY KEY(owner_id,request_id)
);
CREATE TABLE billing_orders (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id), kind TEXT NOT NULL,
 state TEXT NOT NULL, app_id TEXT, name TEXT NOT NULL, price_units INTEGER NOT NULL DEFAULT 0,
 amount_minor INTEGER, credit_units INTEGER, product_id TEXT, product_version INTEGER,
 external_id TEXT UNIQUE, created_at INTEGER NOT NULL, reason TEXT
);
CREATE TABLE billing_entitlements (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id), app_id TEXT NOT NULL,
 feature TEXT NOT NULL, kind TEXT NOT NULL, expires_at INTEGER, remaining INTEGER,
 initial_quantity INTEGER, order_id TEXT NOT NULL UNIQUE REFERENCES billing_orders(id),
 revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1))
);
CREATE INDEX billing_entitlement_lookup ON billing_entitlements(owner_id,app_id,feature,revoked,expires_at);
CREATE TABLE billing_feature_runs (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id), request_hash TEXT NOT NULL,
 entitlement_id TEXT NOT NULL REFERENCES billing_entitlements(id), state TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE TABLE billing_ai_usage (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id), request_hash TEXT NOT NULL,
 app_id TEXT NOT NULL, model TEXT NOT NULL, price_id TEXT NOT NULL, price_version INTEGER NOT NULL,
 input_rate INTEGER NOT NULL, output_rate INTEGER NOT NULL, max_cost_units INTEGER NOT NULL,
 input_limit INTEGER NOT NULL, output_limit INTEGER NOT NULL, state TEXT NOT NULL,
 source TEXT NOT NULL CHECK(source IN ('wallet','quota')), entitlement_id TEXT REFERENCES billing_entitlements(id),
 context_entitlement_id TEXT REFERENCES billing_entitlements(id),
 input_tokens INTEGER, output_tokens INTEGER, cost_units INTEGER, reason TEXT, created_at INTEGER NOT NULL,
 settled_at INTEGER
);
CREATE TABLE billing_legacy_migrations (
 owner_id TEXT PRIMARY KEY REFERENCES members(id), price_id TEXT NOT NULL, price_version INTEGER NOT NULL,
 remaining_tokens INTEGER NOT NULL, credit_units INTEGER NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE billing_guards(valid INTEGER NOT NULL CONSTRAINT billing_guard_check CHECK(valid=1));
CREATE TABLE billing_admin_audit (
 id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES members(id), request_id TEXT NOT NULL,
 operation TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(actor_id,request_id)
);
CREATE TABLE billing_legacy_migration_runs (
 owner_id TEXT NOT NULL REFERENCES members(id), run_id TEXT NOT NULL REFERENCES ai_runs(id),
 frozen_tokens INTEGER NOT NULL, used_tokens INTEGER NOT NULL, remaining_tokens INTEGER, credit_units INTEGER,
 PRIMARY KEY(owner_id,run_id)
);
CREATE TRIGGER billing_products_immutable_update BEFORE UPDATE ON billing_products BEGIN SELECT RAISE(ABORT,'BILLING_VERSION_IMMUTABLE'); END;
CREATE TRIGGER billing_products_immutable_delete BEFORE DELETE ON billing_products BEGIN SELECT RAISE(ABORT,'BILLING_VERSION_IMMUTABLE'); END;
CREATE TRIGGER billing_packages_immutable_update BEFORE UPDATE ON billing_packages BEGIN SELECT RAISE(ABORT,'BILLING_VERSION_IMMUTABLE'); END;
CREATE TRIGGER billing_packages_immutable_delete BEFORE DELETE ON billing_packages BEGIN SELECT RAISE(ABORT,'BILLING_VERSION_IMMUTABLE'); END;
CREATE TRIGGER billing_ai_prices_immutable_update BEFORE UPDATE ON billing_ai_prices BEGIN SELECT RAISE(ABORT,'BILLING_VERSION_IMMUTABLE'); END;
CREATE TRIGGER billing_ai_prices_immutable_delete BEFORE DELETE ON billing_ai_prices BEGIN SELECT RAISE(ABORT,'BILLING_VERSION_IMMUTABLE'); END;
CREATE INDEX billing_ledger_owner_history ON billing_ledger(owner_id,created_at DESC,id DESC);
CREATE INDEX billing_orders_owner_history ON billing_orders(owner_id,created_at DESC,id DESC);
CREATE INDEX billing_ai_usage_owner_history ON billing_ai_usage(owner_id,created_at DESC,id DESC);
