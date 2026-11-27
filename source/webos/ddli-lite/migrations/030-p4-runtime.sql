BEGIN;

-- A launch ticket is the only way an app frame may start. It carries the
-- origin it was issued for, so a ticket minted for the host page cannot be
-- replayed from the runtime origin (or the reverse).
CREATE TABLE IF NOT EXISTS aitab_lite.launch_tickets (
  id uuid PRIMARY KEY,
  ticket_hash text NOT NULL UNIQUE CHECK (ticket_hash ~ '^[a-f0-9]{64}$'),
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  release_id text NOT NULL,
  device text NOT NULL CHECK (device IN ('desktop','tablet','mobile')),
  display text NOT NULL CHECK (display IN ('window','page','tab','fullscreen','viewport-fullscreen')),
  origin text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (consumed_at IS NULL OR consumed_at >= created_at)
);

-- Live tickets per account/app, used to expire the previous ticket when a new
-- one is issued so a stale browser tab cannot start after a reload.
CREATE INDEX IF NOT EXISTS launch_tickets_live
  ON aitab_lite.launch_tickets (owner_id, app_id) WHERE consumed_at IS NULL;

-- One row per running app frame. `nonce` is the bridge credential: it rotates on
-- every accepted bridge message, so a captured nonce is good for exactly one call.
CREATE TABLE IF NOT EXISTS aitab_lite.app_sessions (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  release_id text NOT NULL,
  ticket_id uuid REFERENCES aitab_lite.launch_tickets(id) ON DELETE SET NULL,
  origin text NOT NULL,
  nonce text NOT NULL CHECK (length(nonce) BETWEEN 32 AND 128),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);

CREATE INDEX IF NOT EXISTS app_sessions_live
  ON aitab_lite.app_sessions (owner_id, app_id) WHERE ended_at IS NULL;

CREATE INDEX IF NOT EXISTS app_sessions_owner
  ON aitab_lite.app_sessions (owner_id, created_at DESC);

COMMIT;
