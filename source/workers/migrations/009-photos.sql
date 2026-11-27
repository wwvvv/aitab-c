CREATE TABLE duo_photos (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 storage_key TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL,
 content_type TEXT NOT NULL,
 size INTEGER NOT NULL,
 favorite INTEGER NOT NULL DEFAULT 0 CHECK(favorite IN (0,1)),
 created_at INTEGER NOT NULL,
 deleted_at INTEGER
);
CREATE INDEX duo_photos_owner ON duo_photos(owner_id,deleted_at,created_at DESC,id);
CREATE TABLE duo_photo_albums (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE INDEX duo_photo_albums_owner ON duo_photo_albums(owner_id,created_at,id);
CREATE TABLE duo_photo_album_items (
 album_id TEXT NOT NULL REFERENCES duo_photo_albums(id) ON DELETE CASCADE,
 photo_id TEXT NOT NULL REFERENCES duo_photos(id) ON DELETE CASCADE,
 PRIMARY KEY(album_id,photo_id)
);
CREATE INDEX duo_photo_album_items_photo ON duo_photo_album_items(photo_id);
