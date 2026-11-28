-- Forward-only runtime service storage. Do not remove or rewrite existing records.
ALTER TABLE aitab_lite.catalog_apps
  ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'zip' CHECK (type = 'zip');
ALTER TABLE aitab_lite.catalog_releases
  ADD COLUMN IF NOT EXISTS nickname_auth boolean NOT NULL DEFAULT false;
ALTER TABLE aitab_lite.release_reviews
  ADD COLUMN IF NOT EXISTS checklist jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS aitab_lite.rt_cloud_records (
  app_id text NOT NULL,
  user_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  id char(24) NOT NULL CHECK (id ~ '^[0-9a-f]{24}$'),
  collection text NOT NULL CHECK (length(collection) > 0),
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  content_bytes integer NOT NULL CHECK (content_bytes BETWEEN 0 AND 65536),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, user_id, id)
);
CREATE INDEX IF NOT EXISTS rt_cloud_records_coll
  ON aitab_lite.rt_cloud_records (app_id, user_id, collection, id);

CREATE TABLE IF NOT EXISTS aitab_lite.rt_leaderboard_scores (
  app_id text NOT NULL,
  board smallint NOT NULL CHECK (board BETWEEN 1 AND 5),
  period text NOT NULL CHECK (period IN ('all','month','week','day')),
  period_start date NOT NULL,
  user_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  score double precision NOT NULL CHECK (score BETWEEN -1000000 AND 1000000),
  reached_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, board, period, period_start, user_id)
);
CREATE INDEX IF NOT EXISTS rt_leaderboard_rank
  ON aitab_lite.rt_leaderboard_scores (app_id, board, period, period_start, score DESC, reached_at ASC, user_id);

CREATE TABLE IF NOT EXISTS aitab_lite.rt_ai_usage (
  user_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  day_bj date NOT NULL,
  n integer NOT NULL DEFAULT 0 CHECK (n BETWEEN 0 AND 100),
  PRIMARY KEY (user_id, day_bj)
);

CREATE TABLE IF NOT EXISTS aitab_lite.app_capability_grants (
  app_id text NOT NULL,
  capability text NOT NULL CHECK (capability IN ('cloud_storage','ai_text','reward')),
  granted_by text NOT NULL REFERENCES aitab_lite.members(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, capability)
);
