BEGIN;

-- An invitation produces two grants per app when a trial is attached: one
-- `invitation` grant carrying eligibility and one `trial` grant carrying its own
-- expiry. The original unique index keyed only on (owner, app, invitation), so
-- the second insert was silently swallowed and a trial never existed.
--
-- Source belongs in the key: the same invitation may legitimately issue both
-- sources, and revoking one must not touch the other.
DROP INDEX IF EXISTS aitab_lite.access_grants_invitation_once;

CREATE UNIQUE INDEX IF NOT EXISTS access_grants_source_once
  ON aitab_lite.access_grants (owner_id, app_id, invitation_id, source)
  WHERE invitation_id IS NOT NULL AND revoked_at IS NULL;

COMMIT;
