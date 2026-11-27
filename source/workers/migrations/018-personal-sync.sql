ALTER TABLE personal_versions ADD COLUMN timestamp INTEGER NOT NULL DEFAULT 0;
UPDATE personal_versions SET timestamp=MAX(COALESCE((SELECT MAX(updated_at) FROM documents WHERE owner_id=personal_versions.owner_id),0),CAST(strftime('%s','now') AS INTEGER)*1000);
