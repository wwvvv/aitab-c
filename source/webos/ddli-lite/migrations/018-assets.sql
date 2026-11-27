-- Durable catalogue and upload/cleanup journal. Remote operations are never part
-- of a PostgreSQL transaction; journal entries survive failed requests.
BEGIN;
CREATE TABLE aitab_lite.assets (
 id uuid PRIMARY KEY,
 owner_id text REFERENCES aitab_lite.members(id) ON DELETE SET NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 255),
 purpose text NOT NULL CHECK(purpose IN ('wallpaper','icon','component')),
 width integer NOT NULL CHECK(width > 0),
 height integer NOT NULL CHECK(height > 0),
 size bigint NOT NULL CHECK(size > 0),
 thumb_size bigint NOT NULL CHECK(thumb_size > 0),
 remote_path text NOT NULL UNIQUE,
 thumb_path text NOT NULL UNIQUE,
 url text NOT NULL,
 thumb_url text NOT NULL,
 channel text NOT NULL,
 channel_name text NOT NULL DEFAULT '',
 favorite boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'ready' CHECK(status IN ('ready','deleting','delete_failed','deleted')),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(owner_id IS NOT NULL OR status='deleted')
);
CREATE INDEX assets_owner_created ON aitab_lite.assets(owner_id,created_at DESC,id);
CREATE TABLE aitab_lite.asset_uploads (
 id uuid PRIMARY KEY,
 owner_id text NOT NULL REFERENCES aitab_lite.members(id),
 reserved_bytes bigint NOT NULL CHECK(reserved_bytes >= 0),
 original_name text NOT NULL,
 thumb_name text NOT NULL,
 original_path text,
 thumb_path text,
 status text NOT NULL CHECK(status IN ('uploading','cleanup')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX asset_uploads_owner ON aitab_lite.asset_uploads(owner_id);

-- Row locking requires UPDATE privilege. Expose only this fixed read/lock
-- operation instead of granting the runtime any administrator-table mutation.
CREATE FUNCTION aitab_lite.lock_asset_administrator(member text) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,aitab_lite AS $$
BEGIN
 PERFORM 1 FROM aitab_lite.administrators WHERE member_id=member FOR SHARE;
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION aitab_lite.lock_asset_administrator(text) FROM PUBLIC;

-- Serialize image references with deletion, including references copied to a
-- different account and history restores. A tombstone prevents later replay.
-- This is an invoker trigger: no role escalation or runtime DDL is required.
CREATE FUNCTION aitab_lite.guard_asset_references() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog,aitab_lite AS $$
DECLARE
 content text;
BEGIN
 content := to_jsonb(NEW)::text;
 IF position('/file/' in content)=0 THEN
  RETURN NEW;
 END IF;
 PERFORM pg_advisory_xact_lock(1145326667::bigint);
 IF EXISTS (
  SELECT 1 FROM aitab_lite.assets a WHERE a.status<>'ready'
   AND (position(a.url in content)>0 OR position(a.thumb_url in content)>0)
 ) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='ASSET_REFERENCE_UNAVAILABLE';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER documents_asset_references BEFORE INSERT OR UPDATE OF document
 ON aitab_lite.documents FOR EACH ROW
 EXECUTE FUNCTION aitab_lite.guard_asset_references();
CREATE TRIGGER notes_asset_references BEFORE INSERT OR UPDATE OF document
 ON aitab_lite.notes_v2 FOR EACH ROW
 EXECUTE FUNCTION aitab_lite.guard_asset_references();
CREATE TRIGGER notes_snapshot_asset_references BEFORE INSERT OR UPDATE OF legacy_snapshot
 ON aitab_lite.notes_state FOR EACH ROW
 EXECUTE FUNCTION aitab_lite.guard_asset_references();
CREATE TRIGGER history_asset_references BEFORE INSERT OR UPDATE OF snapshot
 ON aitab_lite.history_snapshots FOR EACH ROW
 EXECUTE FUNCTION aitab_lite.guard_asset_references();
CREATE TRIGGER settings_asset_references BEFORE INSERT OR UPDATE
 ON aitab_lite.site_settings FOR EACH ROW
 EXECUTE FUNCTION aitab_lite.guard_asset_references();
CREATE TRIGGER public_wallpaper_asset_references BEFORE INSERT OR UPDATE
 ON aitab_lite.public_wallpapers FOR EACH ROW
 EXECUTE FUNCTION aitab_lite.guard_asset_references();
CREATE TRIGGER public_website_asset_references BEFORE INSERT OR UPDATE
 ON aitab_lite.public_websites FOR EACH ROW
 EXECUTE FUNCTION aitab_lite.guard_asset_references();
CREATE TRIGGER public_widget_asset_references BEFORE INSERT OR UPDATE
 ON aitab_lite.public_widgets FOR EACH ROW
 EXECUTE FUNCTION aitab_lite.guard_asset_references();
CREATE TRIGGER app_catalog_asset_references BEFORE INSERT OR UPDATE
 ON aitab_lite.app_center_apps FOR EACH ROW
 EXECUTE FUNCTION aitab_lite.guard_asset_references();
COMMIT;
