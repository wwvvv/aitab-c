CREATE TABLE asset_settings(singleton INTEGER PRIMARY KEY CHECK(singleton=1),revision INTEGER NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),limit_bytes INTEGER NOT NULL,max_file_bytes INTEGER NOT NULL);
INSERT INTO asset_settings VALUES(1,1,1,1073741824,10485760);
CREATE TABLE assets(id TEXT PRIMARY KEY,owner_id TEXT REFERENCES members(id) ON DELETE SET NULL,name TEXT NOT NULL,purpose TEXT NOT NULL CHECK(purpose IN ('wallpaper','icon','component')),width INTEGER NOT NULL,height INTEGER NOT NULL,size INTEGER NOT NULL,thumb_size INTEGER NOT NULL,remote_path TEXT NOT NULL UNIQUE,thumb_path TEXT NOT NULL UNIQUE,url TEXT NOT NULL,thumb_url TEXT NOT NULL,favorite INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'ready' CHECK(status IN ('ready','deleting','delete_failed','deleted')),created_at INTEGER NOT NULL,CHECK(owner_id IS NOT NULL OR status='deleted'));
CREATE INDEX assets_owner_created ON assets(owner_id,created_at DESC,id);
CREATE TABLE asset_uploads(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES members(id),reserved_bytes INTEGER NOT NULL,original_name TEXT NOT NULL,thumb_name TEXT NOT NULL,original_path TEXT NOT NULL,thumb_path TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('uploading','cleanup')),created_at INTEGER NOT NULL);
CREATE TRIGGER asset_quota BEFORE INSERT ON asset_uploads BEGIN
 SELECT RAISE(ABORT,'ASSET_QUOTA_EXCEEDED') WHERE NEW.reserved_bytes+COALESCE((SELECT sum(size+thumb_size) FROM assets WHERE owner_id=NEW.owner_id AND status<>'deleted'),0)+COALESCE((SELECT sum(reserved_bytes) FROM asset_uploads WHERE owner_id=NEW.owner_id),0)>(SELECT limit_bytes FROM asset_settings WHERE singleton=1);
END;
CREATE TABLE reader_books(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES members(id),title TEXT NOT NULL,author TEXT NOT NULL,format TEXT NOT NULL CHECK(format IN ('epub','txt')),size INTEGER NOT NULL,sha256 TEXT NOT NULL,object_key TEXT NOT NULL UNIQUE,progress TEXT NOT NULL DEFAULT '{}',status TEXT NOT NULL CHECK(status IN ('uploading','ready','deleting','cleanup')),created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,last_read_at INTEGER,UNIQUE(owner_id,sha256));
CREATE INDEX reader_books_owner ON reader_books(owner_id,last_read_at DESC,created_at DESC);
CREATE TRIGGER reader_quota BEFORE INSERT ON reader_books BEGIN
 SELECT RAISE(ABORT,'READER_QUOTA_EXCEEDED') WHERE (SELECT count(*) FROM reader_books WHERE owner_id=NEW.owner_id)>=50 OR NEW.size+COALESCE((SELECT sum(size) FROM reader_books WHERE owner_id=NEW.owner_id),0)>157286400;
END;
CREATE TABLE file_guards(valid INTEGER NOT NULL,CONSTRAINT file_state_conflict CHECK(valid=1));
