BEGIN;

-- P3 created `catalog_releases` without a modification timestamp because a
-- release was only ever inserted. The P8 lifecycle updates rows in place
-- (candidate → submitted → approved → published), so the column has to exist.
ALTER TABLE aitab_lite.catalog_releases
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

COMMIT;
