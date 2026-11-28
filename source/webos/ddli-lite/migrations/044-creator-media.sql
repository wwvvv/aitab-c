BEGIN;

CREATE TABLE aitab_lite.creator_app_media (
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  slot text NOT NULL CHECK (slot IN ('icon','cover')),
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  source_file_id uuid NOT NULL REFERENCES aitab_lite.files(id),
  staged_key text NOT NULL,
  content_hash text NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, slot)
);

CREATE TABLE aitab_lite.creator_release_media (
  release_id text NOT NULL REFERENCES aitab_lite.catalog_releases(release_id) ON DELETE CASCADE,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  slot text NOT NULL CHECK (slot IN ('icon','cover')),
  staged_key text NOT NULL,
  content_hash text NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  release_key text NOT NULL,
  PRIMARY KEY (release_id, slot)
);
CREATE INDEX creator_release_media_lookup ON aitab_lite.creator_release_media(app_id,slot,content_hash);

COMMIT;
