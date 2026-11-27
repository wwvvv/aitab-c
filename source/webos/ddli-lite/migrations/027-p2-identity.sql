BEGIN;

-- The baseline schema pinned password_hash to bcrypt. P2 moves to Argon2id, so
-- the format constraint widens to accept both: existing bcrypt rows stay valid
-- and get re-hashed on their next successful login.
ALTER TABLE aitab_lite.members DROP CONSTRAINT IF EXISTS members_password_hash_check;
ALTER TABLE aitab_lite.members
  ADD CONSTRAINT members_password_hash_check
  CHECK (
    password_hash IS NULL
    OR password_hash ~ '^\$argon2id\$v=19\$m=[0-9]+,t=[0-9]+,p=[0-9]+\$'
    OR password_hash ~ '^\$2[aby]\$[0-9]{2}\$'
  );

-- A session records when it was created so expiry and rotation are auditable.
ALTER TABLE aitab_lite.sessions
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- Administrator roles. The baseline `administrators` table only marks "is admin";
-- P2 needs per-operation roles so a reviewer cannot move money.
CREATE TABLE IF NOT EXISTS aitab_lite.admin_roles (
  member_id text NOT NULL REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('platform_admin','app_reviewer','operations','support','finance')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  granted_by text REFERENCES aitab_lite.members(id),
  PRIMARY KEY (member_id, role)
);

-- Every allow/deny decision worth auditing lands here. Detail holds the redacted
-- change set; secrets and full request bodies never enter it.
CREATE TABLE IF NOT EXISTS aitab_lite.audit_events (
  id bigserial PRIMARY KEY,
  actor_id text,
  actor_role text,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  request_id text,
  result text NOT NULL CHECK (result IN ('allow','deny')),
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_events_actor ON aitab_lite.audit_events(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_resource ON aitab_lite.audit_events(resource_type, resource_id);

-- Session lookups by member drive "revoke all sessions" on password change.
CREATE INDEX IF NOT EXISTS sessions_member_live ON aitab_lite.sessions(member_id) WHERE revoked = false;

COMMIT;
