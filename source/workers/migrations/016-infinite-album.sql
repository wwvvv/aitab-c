CREATE TABLE gallery_settings (
 id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 0,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)), uploads_enabled INTEGER NOT NULL DEFAULT 1 CHECK(uploads_enabled IN (0,1)),
 max_file_bytes INTEGER NOT NULL DEFAULT 10485760 CHECK(max_file_bytes BETWEEN 1 AND 16777216), channel TEXT NOT NULL DEFAULT '', channel_name TEXT NOT NULL DEFAULT ''
);
INSERT INTO gallery_settings(id) VALUES(1);
CREATE TABLE gallery_albums (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE, name TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX gallery_albums_owner ON gallery_albums(owner_id);
CREATE TABLE gallery_photos (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id), album_id TEXT REFERENCES gallery_albums(id) ON DELETE SET NULL,
 name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, created_at INTEGER NOT NULL,
 favorite INTEGER NOT NULL DEFAULT 0 CHECK(favorite IN (0,1)), original_id TEXT, thumbnail_id TEXT,
 state TEXT NOT NULL CHECK(state IN ('pending','ready','deleting','error')), lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX gallery_photos_owner ON gallery_photos(owner_id,state,created_at);
