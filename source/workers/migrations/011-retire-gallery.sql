DELETE FROM public_widgets
WHERE id='00000000000000000000dd13'
   OR json_extract(original,'$.component')='gallery';

-- Remove only navigation entries, including nested folder entries. Process paths
-- in reverse JSON traversal order so removing array elements cannot shift paths
-- that are still to be processed.
CREATE TABLE gallery_retirement_desktops (source TEXT NOT NULL, owner_id TEXT, document TEXT NOT NULL);
INSERT INTO gallery_retirement_desktops
SELECT 'document',owner_id,document FROM documents WHERE kind='desktop'
UNION ALL
SELECT 'settings',NULL,default_desktop FROM site_settings WHERE default_desktop IS NOT NULL;

CREATE TABLE gallery_retirement_results (source TEXT NOT NULL, owner_id TEXT, document TEXT NOT NULL);
INSERT INTO gallery_retirement_results
WITH RECURSIVE
nodes(source,owner_id,path,value,type) AS (
 SELECT d.source,d.owner_id,'$.navConfig['||n.key||']',n.value,n.type
 FROM gallery_retirement_desktops d, json_each(d.document,'$.navConfig') n
 WHERE json_type(d.document,'$.navConfig')='array'
 UNION ALL
 SELECT n.source,n.owner_id,n.path||'.children['||c.key||']',c.value,c.type
 FROM nodes n, json_each(CASE WHEN n.type='object' THEN n.value ELSE '{}' END,'$.children') c
 WHERE json_type(CASE WHEN n.type='object' THEN n.value ELSE '{}' END,'$.children')='array'
),
paths AS (
 SELECT n.source,n.owner_id,n.path,
        row_number() OVER (PARTITION BY n.source,n.owner_id ORDER BY t.id DESC) AS seq
 FROM nodes n JOIN gallery_retirement_desktops d ON d.source=n.source AND d.owner_id IS n.owner_id,
      json_tree(d.document) t
 WHERE t.fullkey=n.path AND n.type='object' AND json_extract(n.value,'$.component')='gallery'
),
clean(source,owner_id,document,seq) AS (
 SELECT source,owner_id,document,0 FROM gallery_retirement_desktops
 UNION ALL
 SELECT c.source,c.owner_id,json_remove(c.document,p.path),p.seq
 FROM clean c JOIN paths p ON p.source=c.source AND p.owner_id IS c.owner_id AND p.seq=c.seq+1
)
SELECT c.source,c.owner_id,c.document FROM clean c
WHERE c.seq>0 AND NOT EXISTS (
 SELECT 1 FROM paths p WHERE p.source=c.source AND p.owner_id IS c.owner_id AND p.seq=c.seq+1
);

UPDATE documents SET document=(SELECT r.document FROM gallery_retirement_results r WHERE r.source='document' AND r.owner_id=documents.owner_id),
 revision=revision+1
WHERE kind='desktop' AND EXISTS (SELECT 1 FROM gallery_retirement_results r WHERE r.source='document' AND r.owner_id=documents.owner_id);
UPDATE site_settings SET default_desktop=(SELECT document FROM gallery_retirement_results WHERE source='settings'),revision=revision+1
WHERE singleton=1 AND EXISTS (SELECT 1 FROM gallery_retirement_results WHERE source='settings');
DROP TABLE gallery_retirement_results;
DROP TABLE gallery_retirement_desktops;

DROP TABLE duo_photo_album_items;
DROP TABLE duo_photo_albums;
DROP TABLE duo_photos;
DROP TABLE album_accounts;
