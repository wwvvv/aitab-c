BEGIN;

-- This temporary helper only changes structured asset fields. It leaves link
-- destinations, note contents, titles, external URLs and other text untouched.
CREATE FUNCTION pg_temp.migrate_asset_namespace(value jsonb, field text DEFAULT '', media_item boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE
  result jsonb;
  entry record;
  next_key text;
  item jsonb;
BEGIN
  CASE jsonb_typeof(value)
  WHEN 'object' THEN
    IF value ? 'itabWallOrigin' AND value ? 'aitabWallOrigin'
       AND value->'itabWallOrigin' IS DISTINCT FROM value->'aitabWallOrigin' THEN
      RAISE EXCEPTION 'Conflicting itabWallOrigin and aitabWallOrigin values';
    END IF;
    result := '{}'::jsonb;
    FOR entry IN SELECT key, val FROM jsonb_each(value) AS e(key,val) LOOP
      IF entry.key='itabWallOrigin' AND value ? 'aitabWallOrigin' THEN CONTINUE; END IF;
      next_key := CASE WHEN entry.key='itabWallOrigin' THEN 'aitabWallOrigin' ELSE entry.key END;
      result := result || jsonb_build_object(next_key,pg_temp.migrate_asset_namespace(entry.val,entry.key,false));
    END LOOP;
    RETURN result;
  WHEN 'array' THEN
    result := '[]'::jsonb;
    FOR item IN SELECT v FROM jsonb_array_elements(value) AS a(v) LOOP
      result := result || jsonb_build_array(pg_temp.migrate_asset_namespace(item,'',field IN ('media','screenshots','preview')));
    END LOOP;
    RETURN result;
  WHEN 'string' THEN
    IF media_item OR field IN ('src','imgSrc','icon','iconUrl','icon_url','cover','coverImage','cover_image','raw','thumb','thumbnail','wallpaper','backgroundImage','preview') THEN
      IF starts_with(value #>> '{}','/__ddli/itab-home-widgets/') OR starts_with(value #>> '{}','/ddli.cn/itab-home-widgets/') THEN
        RETURN to_jsonb('/ddli.cn/aitab-home-widgets/' || substr(value #>> '{}',strpos(value #>> '{}','itab-home-widgets/')+length('itab-home-widgets/')));
      END IF;
      IF left(value #>> '{}',8)='/__ddli/' THEN RETURN to_jsonb('/ddli.cn/' || substr(value #>> '{}',9)); END IF;
      IF left(value #>> '{}',13)='/itab-assets/' THEN RETURN to_jsonb('/aitab-assets/' || substr(value #>> '{}',14)); END IF;
    END IF;
    IF field IN ('url','href','link') AND left(value #>> '{}',7)='itab://' THEN
      RETURN to_jsonb('aitab://' || substr(value #>> '{}',8));
    END IF;
    RETURN value;
  ELSE RETURN value;
  END CASE;
END;
$$;

-- Bump both the document revision and sync timestamp so cached clients observe
-- the migrated desktop and do not overwrite it using their previous revision.
WITH converted AS MATERIALIZED (
  SELECT owner_id,pg_temp.migrate_asset_namespace(document) AS document
  FROM aitab_lite.documents WHERE kind='desktop'
), changed AS (
  UPDATE aitab_lite.documents d SET document=c.document,revision=d.revision+1,updated_at=clock_timestamp()
  FROM converted c WHERE d.owner_id=c.owner_id AND d.kind='desktop' AND d.document IS DISTINCT FROM c.document
  RETURNING d.owner_id
)
INSERT INTO aitab_lite.notes_state(owner_id,sync_timestamp)
SELECT owner_id,floor(extract(epoch FROM clock_timestamp())*1000)::bigint FROM changed
ON CONFLICT(owner_id) DO UPDATE SET sync_timestamp=GREATEST(aitab_lite.notes_state.sync_timestamp+1,EXCLUDED.sync_timestamp);

UPDATE aitab_lite.site_settings SET default_desktop=pg_temp.migrate_asset_namespace(default_desktop),revision=revision+1
WHERE default_desktop IS NOT NULL AND default_desktop IS DISTINCT FROM pg_temp.migrate_asset_namespace(default_desktop);
UPDATE aitab_lite.history_snapshots SET snapshot=jsonb_set(snapshot,'{desktop}',pg_temp.migrate_asset_namespace(snapshot->'desktop'))
WHERE jsonb_typeof(snapshot->'desktop')='object'
  AND snapshot->'desktop' IS DISTINCT FROM pg_temp.migrate_asset_namespace(snapshot->'desktop');
UPDATE aitab_lite.public_widgets SET original=pg_temp.migrate_asset_namespace(original)
WHERE original IS DISTINCT FROM pg_temp.migrate_asset_namespace(original);
UPDATE aitab_lite.public_widgets SET icon='/ddli.cn/' || substr(icon,9) WHERE left(icon,8)='/__ddli/';
UPDATE aitab_lite.public_websites SET icon='/ddli.cn/' || substr(icon,9) WHERE left(icon,8)='/__ddli/';
UPDATE aitab_lite.public_wallpapers SET
 raw=CASE WHEN left(raw,8)='/__ddli/' THEN '/ddli.cn/' || substr(raw,9) ELSE raw END,
 thumb=CASE WHEN left(thumb,8)='/__ddli/' THEN '/ddli.cn/' || substr(thumb,9) ELSE thumb END
WHERE left(raw,8)='/__ddli/' OR left(thumb,8)='/__ddli/';
UPDATE aitab_lite.public_widgets SET icon='/aitab-assets/' || substr(icon,14) WHERE left(icon,13)='/itab-assets/';
UPDATE aitab_lite.public_websites SET icon='/aitab-assets/' || substr(icon,14) WHERE left(icon,13)='/itab-assets/';
UPDATE aitab_lite.public_wallpapers SET
 raw=CASE WHEN left(raw,13)='/itab-assets/' THEN '/aitab-assets/' || substr(raw,14) ELSE raw END,
 thumb=CASE WHEN left(thumb,13)='/itab-assets/' THEN '/aitab-assets/' || substr(thumb,14) ELSE thumb END
WHERE left(raw,13)='/itab-assets/' OR left(thumb,13)='/itab-assets/';

DROP FUNCTION pg_temp.migrate_asset_namespace(jsonb,text,boolean);
COMMIT;
