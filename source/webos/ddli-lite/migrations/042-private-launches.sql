CREATE TABLE aitab_lite.private_launches (
  launch_hash TEXT PRIMARY KEY,
  bootstrap_hash TEXT NOT NULL,
  cookie_hash TEXT,
  session_hash TEXT NOT NULL REFERENCES aitab_lite.sessions(token_hash) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES aitab_lite.members(id),
  app_id TEXT NOT NULL REFERENCES aitab_lite.catalog_apps(app_id),
  version TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX private_launch_expiry ON aitab_lite.private_launches(expires_at);
