-- Only for a NEW dedicated database. Never apply to dalios or old DDLI databases.
-- Explicit migration/provisioning only; no DDL in a request or cold start.
BEGIN;
CREATE SCHEMA aitab_lite;
CREATE TABLE aitab_lite.members (
  id text PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 120),
  disabled boolean NOT NULL DEFAULT false,
  username text UNIQUE CHECK (username IS NULL OR (username=lower(username) AND username ~ '^[a-z0-9_.@+\-]{3,254}$')),
  password_hash text CHECK (password_hash IS NULL OR password_hash ~ '^\$2[aby]\$1[2-6]\$[./A-Za-z0-9]{53}$'),
  nickname text NOT NULL DEFAULT '' CHECK (length(nickname)<=120),
  email text NOT NULL DEFAULT '' CHECK (length(email)<=254),
  CHECK ((username IS NULL) = (password_hash IS NULL))
);
-- Session lifecycle belongs to the isolated authentication adapter. Tokens stored
-- here are SHA-256 digests, never cookies or dalios signing secrets.
CREATE TABLE aitab_lite.sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  member_id text NOT NULL REFERENCES aitab_lite.members(id),
  expires_at timestamptz NOT NULL,
  revoked boolean NOT NULL DEFAULT false
);
CREATE INDEX ON aitab_lite.sessions(member_id);
-- Bucket keys are SHA-256 account identifiers or the single global key. There
-- are no passwords, raw usernames or IP addresses in this admission table.
CREATE TABLE aitab_lite.login_buckets (
  key text PRIMARY KEY CHECK (key='global' OR key ~ '^[a-f0-9]{64}$'),
  window_start timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 1000000)
);
CREATE TABLE aitab_lite.documents (
  owner_id text NOT NULL REFERENCES aitab_lite.members(id),
  kind text NOT NULL CHECK (kind IN ('desktop', 'apps')),
  revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, kind)
);
CREATE TABLE aitab_lite.schema_version (version integer PRIMARY KEY CHECK (version=2));
INSERT INTO aitab_lite.schema_version VALUES (2);
COMMIT;
