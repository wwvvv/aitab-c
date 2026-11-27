DROP TRIGGER IF EXISTS asset_quota;
DROP TRIGGER IF EXISTS reader_quota;
ALTER TABLE asset_settings DROP COLUMN limit_bytes;
CREATE TABLE stored_objects(
 id TEXT PRIMARY KEY,
 storage_key TEXT NOT NULL UNIQUE,
 owner_id TEXT REFERENCES members(id) ON DELETE SET NULL,
 owner_name TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('wallpaper','icon','component','album','book','file')),
 name TEXT NOT NULL,
 content_type TEXT NOT NULL,
 size INTEGER NOT NULL DEFAULT 0,
 provider TEXT NOT NULL,
 manifest TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('uploading','ready','removed','failed')),
 created_at INTEGER NOT NULL,
 removed_at INTEGER
);
CREATE INDEX stored_objects_owner ON stored_objects(owner_id,created_at DESC,id);
CREATE INDEX stored_objects_purpose ON stored_objects(purpose,created_at DESC,id);
