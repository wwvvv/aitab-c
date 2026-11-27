-- Migrate only structured asset fields in desktop and catalog JSON. Notes, titles,
-- link destinations and arbitrary text are intentionally not rewritten.
CREATE TABLE namespace_json (kind TEXT NOT NULL, owner TEXT NOT NULL, item TEXT NOT NULL, document TEXT NOT NULL, PRIMARY KEY(kind,owner,item));
INSERT INTO namespace_json SELECT 'desktop',owner_id,'',document FROM documents WHERE kind='desktop' AND json_valid(document);
INSERT INTO namespace_json SELECT 'template','','',default_desktop FROM site_settings WHERE default_desktop IS NOT NULL AND json_valid(default_desktop);
INSERT INTO namespace_json SELECT 'widget','',id,original FROM public_widgets WHERE json_valid(original);
INSERT INTO namespace_json SELECT 'app_media','',id,media FROM app_center_apps WHERE json_valid(media);
INSERT INTO namespace_json
SELECT 'history',h.owner_id,h.id,COALESCE((SELECT group_concat(content,'') FROM (SELECT content FROM history_snapshot_chunks c WHERE c.owner_id=h.owner_id AND c.id=h.id ORDER BY part)),h.snapshot)
FROM history_snapshots h
WHERE json_valid(COALESCE((SELECT group_concat(content,'') FROM (SELECT content FROM history_snapshot_chunks c WHERE c.owner_id=h.owner_id AND c.id=h.id ORDER BY part)),h.snapshot));

-- Do not discard either value if a document already has both field names.
CREATE TABLE namespace_guard (valid INTEGER NOT NULL CHECK(valid=1));
INSERT INTO namespace_guard
SELECT 0 FROM namespace_json n, json_tree(n.document) j
WHERE j.key='itabWallOrigin' AND (n.kind IN ('desktop','template') OR n.kind='history' AND j.fullkey LIKE '$.desktop.%')
  AND json_type(n.document,j.path || '.aitabWallOrigin') IS NOT NULL
  AND json_extract(n.document,j.fullkey) IS NOT json_extract(n.document,j.path || '.aitabWallOrigin') LIMIT 1;

CREATE TABLE namespace_changes (kind TEXT, owner TEXT, item TEXT, document TEXT, PRIMARY KEY(kind,owner,item));
INSERT INTO namespace_changes
WITH RECURSIVE targets AS (
 SELECT n.kind,n.owner,n.item,j.fullkey,j.path,j.key,j.value,
        row_number() OVER (PARTITION BY n.kind,n.owner,n.item ORDER BY j.id) AS seq
 FROM namespace_json n, json_tree(n.document) j
 WHERE (n.kind<>'history' OR j.fullkey LIKE '$.desktop.%')
   AND ((j.key='itabWallOrigin' AND n.kind IN ('desktop','template','history'))
     OR (j.type='text' AND
         ((substr(j.value,1,8)='/__ddli/' OR substr(j.value,1,13)='/itab-assets/' OR j.value GLOB '/ddli.cn/itab-home-widgets/*') AND
          (n.kind='app_media' AND j.path='$'
           OR j.key IN ('src','imgSrc','icon','iconUrl','icon_url','cover','coverImage','cover_image','raw','thumb','thumbnail','wallpaper','backgroundImage','preview')
           OR (j.key GLOB '[0-9]*' AND (j.path LIKE '%.media' OR j.path LIKE '%.screenshots' OR j.path LIKE '%.preview')))
          OR substr(j.value,1,7)='itab://' AND j.key IN ('url','href','link'))))
), changed(kind,owner,item,seq,document) AS (
 SELECT n.kind,n.owner,n.item,0,n.document FROM namespace_json n
 WHERE EXISTS (SELECT 1 FROM targets t WHERE t.kind=n.kind AND t.owner=n.owner AND t.item=n.item)
 UNION ALL
 SELECT c.kind,c.owner,c.item,t.seq,
   CASE WHEN t.key='itabWallOrigin' THEN
     json_remove(json_set(c.document,t.path || '.aitabWallOrigin',json_extract(c.document,t.fullkey)),t.fullkey)
   ELSE json_set(c.document,t.fullkey,CASE WHEN t.value GLOB '/__ddli/itab-home-widgets/*' OR t.value GLOB '/ddli.cn/itab-home-widgets/*' THEN '/ddli.cn/aitab-home-widgets/' || substr(t.value,instr(t.value,'itab-home-widgets/')+length('itab-home-widgets/'))
     WHEN substr(t.value,1,8)='/__ddli/' THEN '/ddli.cn/' || substr(t.value,9)
     WHEN substr(t.value,1,13)='/itab-assets/' THEN '/aitab-assets/' || substr(t.value,14)
     ELSE 'aitab://' || substr(t.value,8) END) END
 FROM changed c JOIN targets t ON t.kind=c.kind AND t.owner=c.owner AND t.item=c.item AND t.seq=c.seq+1
)
SELECT c.kind,c.owner,c.item,c.document FROM changed c
WHERE c.seq=(SELECT MAX(t.seq) FROM targets t WHERE t.kind=c.kind AND t.owner=c.owner AND t.item=c.item);

UPDATE personal_versions SET version=version+1,timestamp=MAX(timestamp+1,CAST(strftime('%s','now') AS INTEGER)*1000)
WHERE EXISTS(SELECT 1 FROM namespace_changes c WHERE c.kind='desktop' AND c.owner=personal_versions.owner_id);
UPDATE documents SET document=(SELECT document FROM namespace_changes c WHERE c.kind='desktop' AND c.owner=documents.owner_id),
 revision=revision+1,updated_at=MAX(updated_at+1,CAST(strftime('%s','now') AS INTEGER)*1000)
WHERE kind='desktop' AND EXISTS(SELECT 1 FROM namespace_changes c WHERE c.kind='desktop' AND c.owner=documents.owner_id);
UPDATE site_settings SET default_desktop=(SELECT document FROM namespace_changes WHERE kind='template')
WHERE EXISTS(SELECT 1 FROM namespace_changes WHERE kind='template');
UPDATE public_widgets SET original=(SELECT document FROM namespace_changes c WHERE c.kind='widget' AND c.item=public_widgets.id)
WHERE EXISTS(SELECT 1 FROM namespace_changes c WHERE c.kind='widget' AND c.item=public_widgets.id);
UPDATE app_center_apps SET media=(SELECT document FROM namespace_changes c WHERE c.kind='app_media' AND c.item=app_center_apps.id)
WHERE EXISTS(SELECT 1 FROM namespace_changes c WHERE c.kind='app_media' AND c.item=app_center_apps.id);
UPDATE public_websites SET icon='/ddli.cn/' || substr(icon,9) WHERE substr(icon,1,8)='/__ddli/';
UPDATE public_wallpapers SET raw=CASE WHEN substr(raw,1,8)='/__ddli/' THEN '/ddli.cn/' || substr(raw,9) ELSE raw END,
 thumb=CASE WHEN substr(thumb,1,8)='/__ddli/' THEN '/ddli.cn/' || substr(thumb,9) ELSE thumb END
WHERE substr(raw,1,8)='/__ddli/' OR substr(thumb,1,8)='/__ddli/';
UPDATE public_widgets SET icon='/ddli.cn/' || substr(icon,9) WHERE substr(icon,1,8)='/__ddli/';
UPDATE public_websites SET icon='/aitab-assets/' || substr(icon,14) WHERE substr(icon,1,13)='/itab-assets/';
UPDATE public_widgets SET icon='/aitab-assets/' || substr(icon,14) WHERE substr(icon,1,13)='/itab-assets/';
UPDATE public_wallpapers SET raw=CASE WHEN substr(raw,1,13)='/itab-assets/' THEN '/aitab-assets/' || substr(raw,14) ELSE raw END,
 thumb=CASE WHEN substr(thumb,1,13)='/itab-assets/' THEN '/aitab-assets/' || substr(thumb,14) ELSE thumb END
WHERE substr(raw,1,13)='/itab-assets/' OR substr(thumb,1,13)='/itab-assets/';
UPDATE app_center_apps SET icon_url=CASE WHEN substr(icon_url,1,13)='/itab-assets/' THEN '/aitab-assets/' || substr(icon_url,14) ELSE icon_url END,
 cover_image=CASE WHEN substr(cover_image,1,13)='/itab-assets/' THEN '/aitab-assets/' || substr(cover_image,14) ELSE cover_image END
WHERE substr(icon_url,1,13)='/itab-assets/' OR substr(cover_image,1,13)='/itab-assets/';
UPDATE app_center_apps SET icon_url=CASE WHEN substr(icon_url,1,8)='/__ddli/' THEN '/ddli.cn/' || substr(icon_url,9) ELSE icon_url END,
 cover_image=CASE WHEN substr(cover_image,1,8)='/__ddli/' THEN '/ddli.cn/' || substr(cover_image,9) ELSE cover_image END
WHERE substr(icon_url,1,8)='/__ddli/' OR substr(cover_image,1,8)='/__ddli/';

-- Re-split changed history at character boundaries; overlap reference_text for
-- asset retention checks exactly as for newly written history chunks.
UPDATE history_snapshots SET snapshot=(SELECT document FROM namespace_changes c WHERE c.kind='history' AND c.owner=history_snapshots.owner_id AND c.item=history_snapshots.id),
 reference_text=(SELECT document FROM namespace_changes c WHERE c.kind='history' AND c.owner=history_snapshots.owner_id AND c.item=history_snapshots.id)
WHERE NOT EXISTS(SELECT 1 FROM history_snapshot_chunks x WHERE x.owner_id=history_snapshots.owner_id AND x.id=history_snapshots.id)
 AND EXISTS(SELECT 1 FROM namespace_changes c WHERE c.kind='history' AND c.owner=history_snapshots.owner_id AND c.item=history_snapshots.id);
CREATE TABLE namespace_chunked AS SELECT c.owner,c.item,c.document FROM namespace_changes c WHERE c.kind='history' AND EXISTS(SELECT 1 FROM history_snapshot_chunks x WHERE x.owner_id=c.owner AND x.id=c.item);
DELETE FROM history_snapshot_chunks WHERE EXISTS(SELECT 1 FROM namespace_chunked c WHERE c.owner=history_snapshot_chunks.owner_id AND c.item=history_snapshot_chunks.id);
INSERT INTO history_snapshot_chunks(owner_id,id,part,content,reference_text)
WITH RECURSIVE pieces(owner,item,document,part,start) AS (
 SELECT owner,item,document,0,1 FROM namespace_chunked
 UNION ALL SELECT owner,item,document,part+1,start+50000 FROM pieces WHERE start+50000<=length(document)
)
SELECT owner,item,part,substr(document,start,50000),substr(document,max(1,start-2048),50000+2048+min(2048,start-1)) FROM pieces;
DROP TABLE namespace_chunked;
DROP TABLE namespace_changes;
DROP TABLE namespace_guard;
DROP TABLE namespace_json;
