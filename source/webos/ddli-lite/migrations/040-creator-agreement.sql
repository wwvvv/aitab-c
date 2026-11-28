-- The approved agreement version is provisioned separately; with no active row,
-- signing and creator writes fail closed. Store exact displayed text and digest.
CREATE TABLE aitab_lite.creator_agreement_version (
  version TEXT PRIMARY KEY,
  content TEXT NOT NULL CHECK (length(content) > 0),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX creator_agreement_one_active ON aitab_lite.creator_agreement_version(active) WHERE active;

CREATE TABLE aitab_lite.creator_qualification (
  member_id TEXT PRIMARY KEY REFERENCES aitab_lite.members(id) ON DELETE CASCADE,
  signed_version TEXT,
  signed_sha256 TEXT,
  signed_at TIMESTAMPTZ,
  restricted BOOLEAN NOT NULL DEFAULT FALSE,
  restricted_at TIMESTAMPTZ,
  restricted_by TEXT REFERENCES aitab_lite.members(id),
  restriction_reason TEXT,
  CHECK ((signed_version IS NULL) = (signed_sha256 IS NULL)),
  CHECK ((signed_version IS NULL) = (signed_at IS NULL))
);
