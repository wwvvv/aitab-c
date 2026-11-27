BEGIN;

-- Platform-owned switches for the S4 identity surface.
--
-- The row is seeded closed: a fresh database never accepts public registration
-- before an operator opens it. `updated_by` records the administrator who last
-- moved the switch; the audit event written by the same transaction records the
-- value that was committed.
CREATE TABLE IF NOT EXISTS aitab_lite.platform_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  registration_open boolean NOT NULL DEFAULT false,
  updated_by text REFERENCES aitab_lite.members(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO aitab_lite.platform_settings(singleton, registration_open)
VALUES (true, false)
ON CONFLICT (singleton) DO NOTHING;

COMMIT;
