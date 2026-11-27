BEGIN;

-- Release lifecycle. The P3 enum covered the states a seeded row needs; a
-- creator upload walks a longer path, and the review decision has to be
-- distinguishable from the file arriving. Old values stay in the list so no
-- existing row becomes invalid.
ALTER TABLE aitab_lite.catalog_releases
  DROP CONSTRAINT IF EXISTS catalog_releases_status_check;

ALTER TABLE aitab_lite.catalog_releases
  ADD CONSTRAINT catalog_releases_status_check
  CHECK (status IN (
    'draft','review','frozen',
    'candidate','submitted','in_review','changes_requested',
    'approved','publishing','published','superseded','suspended','failed'
  ));

-- Where the package bytes live and what they hash to. Both are set at upload and
-- never updated: a new build is a new release row, which is what makes an
-- approval meaningful ("these bytes, this manifest").
ALTER TABLE aitab_lite.catalog_releases
  ADD COLUMN IF NOT EXISTS package_upload_id uuid,
  ADD COLUMN IF NOT EXISTS package_bytes bigint,
  ADD COLUMN IF NOT EXISTS manifest jsonb,
  ADD COLUMN IF NOT EXISTS manifest_hash text,
  ADD COLUMN IF NOT EXISTS report jsonb,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS published_by text;

-- A release that carries a package must also carry its digest: the two are set
-- together, and a row with one but not the other would be an unreviewable build.
ALTER TABLE aitab_lite.catalog_releases
  DROP CONSTRAINT IF EXISTS catalog_releases_package_once;

ALTER TABLE aitab_lite.catalog_releases
  ADD CONSTRAINT catalog_releases_package_once
  CHECK (package_upload_id IS NULL OR artifact_hash <> '');

CREATE INDEX IF NOT EXISTS catalog_releases_review_queue
  ON aitab_lite.catalog_releases (status, submitted_at)
  WHERE status IN ('submitted','in_review');

-- Every review decision is its own row. Nothing is updated in place, so the
-- history of a release is the list of decisions that were made about it, and a
-- later build cannot inherit an earlier approval.
CREATE TABLE IF NOT EXISTS aitab_lite.release_reviews (
  id uuid PRIMARY KEY,
  release_id text NOT NULL REFERENCES aitab_lite.catalog_releases(release_id) ON DELETE CASCADE,
  reviewer_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('approve','request_changes','reject')),
  comment text NOT NULL DEFAULT '' CHECK (length(comment) <= 4000),
  -- The hashes the decision was about. Bound at decision time so the record
  -- answers "what exactly did I approve" without joining to a mutable row.
  artifact_hash text NOT NULL CHECK (artifact_hash ~ '^[a-f0-9]{64}$'),
  manifest_hash text NOT NULL CHECK (manifest_hash ~ '^[a-f0-9]{64}$'),
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  devices jsonb NOT NULL DEFAULT '{}'::jsonb,
  device_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS release_reviews_release
  ON aitab_lite.release_reviews (release_id, created_at DESC);

-- Approving the same (release, artifact, manifest) twice is one approval. The
-- unique index is what stops a double-clicked approve from minting two.
CREATE UNIQUE INDEX IF NOT EXISTS release_reviews_once
  ON aitab_lite.release_reviews (release_id, artifact_hash, manifest_hash, decision);

-- The active release per (app, channel). Publishing is one UPDATE of this row;
-- a failed publish leaves it untouched, so the catalogue never points at a
-- half-prepared build.
CREATE TABLE IF NOT EXISTS aitab_lite.app_release_pointer (
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('stable','beta')),
  release_id text NOT NULL REFERENCES aitab_lite.catalog_releases(release_id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  PRIMARY KEY (app_id, channel)
);

-- Suspension is a property of the app, not of a release: pausing stops new
-- launches while the catalogue and existing sessions learn about it.
CREATE TABLE IF NOT EXISTS aitab_lite.app_publication_state (
  app_id text PRIMARY KEY REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  suspended boolean NOT NULL DEFAULT false,
  reason text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);

-- Preview tickets are a separate table from `launch_tickets` on purpose. A
-- preview runs unreleased bytes on a sandbox origin; a launch ticket opens an
-- approved build with the platform's own permissions. Sharing one table would
-- let a preview credential be presented where a launch credential is expected.
CREATE TABLE IF NOT EXISTS aitab_lite.preview_tickets (
  id uuid PRIMARY KEY,
  ticket_hash text NOT NULL UNIQUE CHECK (ticket_hash ~ '^[a-f0-9]{64}$'),
  release_id text NOT NULL REFERENCES aitab_lite.catalog_releases(release_id) ON DELETE CASCADE,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  audience text NOT NULL CHECK (audience IN ('creator','reviewer')),
  origin text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS preview_tickets_live
  ON aitab_lite.preview_tickets (release_id, owner_id) WHERE consumed_at IS NULL;

-- Publication audit. One row per state change an operator made, so a suspend,
-- a resume, and a rollback are each individually answerable later.
CREATE TABLE IF NOT EXISTS aitab_lite.publication_events (
  id uuid PRIMARY KEY,
  app_id text NOT NULL,
  release_id text,
  action text NOT NULL CHECK (action IN (
    'submit','approve','request_changes','reject','publish','suspend','resume','rollback','supersede')),
  actor_id text NOT NULL DEFAULT '',
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS publication_events_app
  ON aitab_lite.publication_events (app_id, created_at DESC);

-- Creator projects. A project is the durable identity a creator works under;
-- releases hang off the app, and the project records which engine produced
-- them so a manual upload and a future engine build are distinguishable.
CREATE TABLE IF NOT EXISTS aitab_lite.creator_projects (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  engine text NOT NULL CHECK (engine IN ('manual','opengame','openmotion')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, app_id)
);

COMMIT;
