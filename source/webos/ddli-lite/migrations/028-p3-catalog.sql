BEGIN;

-- One catalogue for apps and games: `kind` distinguishes them, every other
-- column is shared, so a detail page, a library entry and a rating row never
-- branch by kind.
CREATE TABLE IF NOT EXISTS aitab_lite.catalog_apps (
  app_id text PRIMARY KEY CHECK (app_id ~ '^[a-z][a-z0-9.-]{2,95}$'),
  kind text NOT NULL CHECK (kind IN ('app','game')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  summary text NOT NULL DEFAULT '' CHECK (length(summary) <= 400),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 20000),
  icon_url text NOT NULL DEFAULT '',
  cover_url text NOT NULL DEFAULT '',
  tags text[] NOT NULL DEFAULT '{}' CHECK (array_position(tags, NULL) IS NULL),
  visibility text NOT NULL CHECK (visibility IN ('public','invitation','private')),
  developer_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','review','published','suspended')),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS catalog_apps_public
  ON aitab_lite.catalog_apps (sort_order, app_id) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS catalog_apps_visibility
  ON aitab_lite.catalog_apps (visibility, status);

-- Immutable release. A frozen row is what a launch resolves to; editing a
-- draft never touches it.
CREATE TABLE IF NOT EXISTS aitab_lite.catalog_releases (
  release_id text PRIMARY KEY,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  version text NOT NULL CHECK (version ~ '^[0-9]+\.[0-9]+\.[0-9]+'),
  channel text NOT NULL CHECK (channel IN ('stable','beta')),
  status text NOT NULL CHECK (status IN ('draft','review','published','frozen')),
  artifact_hash text NOT NULL DEFAULT '' CHECK (artifact_hash = '' OR artifact_hash ~ '^[a-f0-9]{64}$'),
  published_at timestamptz,
  UNIQUE (app_id, version, channel)
);

CREATE INDEX IF NOT EXISTS catalog_releases_app ON aitab_lite.catalog_releases (app_id, status);

-- Device targets carry the verification evidence; a device icon is rendered
-- from this row only, never from a developer's unverified claim.
CREATE TABLE IF NOT EXISTS aitab_lite.catalog_targets (
  release_id text NOT NULL REFERENCES aitab_lite.catalog_releases(release_id) ON DELETE CASCADE,
  device text NOT NULL CHECK (device IN ('desktop','tablet','mobile')),
  display text NOT NULL CHECK (display IN ('window','page','tab','fullscreen','viewport-fullscreen')),
  verified boolean NOT NULL DEFAULT false,
  evidence text NOT NULL DEFAULT '',
  PRIMARY KEY (release_id, device)
);

CREATE TABLE IF NOT EXISTS aitab_lite.catalog_products (
  product_id text PRIMARY KEY,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  sku text NOT NULL,
  price_minor integer NOT NULL CHECK (price_minor >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  UNIQUE (app_id, sku)
);

-- Library: an account holding an app. Adding twice is a no-op, so a retried
-- request cannot inflate a count or duplicate a desktop intent.
CREATE TABLE IF NOT EXISTS aitab_lite.user_apps (
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('free','invitation','purchase','trial')),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, app_id)
);

CREATE TABLE IF NOT EXISTS aitab_lite.desktop_intents (
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  requested_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, app_id)
);

CREATE TABLE IF NOT EXISTS aitab_lite.app_favorites (
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, app_id)
);

CREATE TABLE IF NOT EXISTS aitab_lite.app_ratings (
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, app_id)
);

CREATE INDEX IF NOT EXISTS app_ratings_app ON aitab_lite.app_ratings (app_id);

-- Invitation. The plaintext code never lands here: only its digest, plus the
-- last four characters so a human can match a code against a record.
CREATE TABLE IF NOT EXISTS aitab_lite.invitations (
  id uuid PRIMARY KEY,
  creator_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('app','release','creator')),
  app_id text REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  release_id text REFERENCES aitab_lite.catalog_releases(release_id) ON DELETE CASCADE,
  tag_filter text NOT NULL DEFAULT '',
  include_future boolean NOT NULL DEFAULT false,
  code_hash text NOT NULL UNIQUE CHECK (code_hash ~ '^[a-f0-9]{64}$'),
  code_tail text NOT NULL CHECK (code_tail ~ '^[A-Z0-9]{4}$'),
  quota integer NOT NULL CHECK (quota BETWEEN 1 AND 1000000),
  redeemed_count integer NOT NULL DEFAULT 0 CHECK (redeemed_count >= 0),
  trial_days integer NOT NULL DEFAULT 0 CHECK (trial_days BETWEEN 0 AND 3650),
  claim_deadline timestamptz,
  grant_deadline timestamptz,
  disabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (redeemed_count <= quota),
  CHECK (scope <> 'app' OR app_id IS NOT NULL),
  CHECK (scope <> 'release' OR release_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS invitations_creator ON aitab_lite.invitations (creator_id, created_at DESC);

-- Unique per (invitation, member): a repeated redeem returns the existing row
-- instead of consuming another seat.
CREATE TABLE IF NOT EXISTS aitab_lite.invitation_redemptions (
  invitation_id uuid NOT NULL REFERENCES aitab_lite.invitations(id) ON DELETE CASCADE,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (invitation_id, owner_id)
);

-- A grant records where access came from, so revoking a test invitation cannot
-- touch a purchased entitlement.
CREATE TABLE IF NOT EXISTS aitab_lite.access_grants (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  app_id text NOT NULL REFERENCES aitab_lite.catalog_apps(app_id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('invitation','trial','purchase')),
  invitation_id uuid REFERENCES aitab_lite.invitations(id) ON DELETE SET NULL,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS access_grants_owner ON aitab_lite.access_grants (owner_id, app_id);
CREATE UNIQUE INDEX IF NOT EXISTS access_grants_invitation_once
  ON aitab_lite.access_grants (owner_id, app_id, invitation_id)
  WHERE invitation_id IS NOT NULL AND revoked_at IS NULL;

-- Failed-code counter. Keyed by a digest of the dimension value: no raw code,
-- username or IP address is stored.
CREATE TABLE IF NOT EXISTS aitab_lite.invitation_failures (
  key text PRIMARY KEY CHECK (key ~ '^[a-f0-9]{64}$'),
  window_start timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 1000000)
);

COMMIT;
