ALTER TABLE asset_settings ADD COLUMN wallpaper_slots INTEGER NOT NULL DEFAULT 5 CHECK(wallpaper_slots BETWEEN 1 AND 1000);
ALTER TABLE asset_settings ADD COLUMN book_slots INTEGER NOT NULL DEFAULT 10 CHECK(book_slots BETWEEN 1 AND 1000);
ALTER TABLE asset_settings ADD COLUMN max_book_bytes INTEGER NOT NULL DEFAULT 15728640 CHECK(max_book_bytes BETWEEN 1 AND 15728640);
ALTER TABLE asset_uploads ADD COLUMN purpose TEXT NOT NULL DEFAULT 'component' CHECK(purpose IN ('wallpaper','icon','component'));
CREATE TRIGGER system_wallpaper_slots BEFORE INSERT ON asset_uploads WHEN NEW.purpose='wallpaper' BEGIN
 SELECT RAISE(ABORT,'SYSTEM_WALLPAPER_SLOTS') WHERE
 (SELECT count(*) FROM assets WHERE owner_id=NEW.owner_id AND purpose='wallpaper' AND status<>'deleted')+
 (SELECT count(*) FROM asset_uploads WHERE owner_id=NEW.owner_id AND purpose='wallpaper') >=
 (SELECT wallpaper_slots FROM asset_settings WHERE singleton=1);
END;
CREATE TRIGGER system_book_slots BEFORE INSERT ON reader_books BEGIN
 SELECT RAISE(ABORT,'SYSTEM_BOOK_SLOTS') WHERE (SELECT count(*) FROM reader_books WHERE owner_id=NEW.owner_id)>=(SELECT book_slots FROM asset_settings WHERE singleton=1);
 SELECT RAISE(ABORT,'SYSTEM_BOOK_SIZE') WHERE NEW.size>(SELECT max_book_bytes FROM asset_settings WHERE singleton=1);
END;
CREATE INDEX stored_objects_r2_key ON stored_objects(json_extract(manifest,'$.key')) WHERE provider='r2';
