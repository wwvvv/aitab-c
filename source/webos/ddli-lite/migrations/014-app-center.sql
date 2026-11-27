-- Add the catalogue entry without changing desktops or existing widgets.
BEGIN;
INSERT INTO aitab_lite.public_widgets
 (id,original,name,description,icon,categories,sort_order,published,recommended,requires_login,tier,review_note)
VALUES
 ('00000000000000000000dd12',
  '{"_id":"00000000000000000000dd12","component":"appcenter","name":"App Center","description":"浏览应用，添加到桌面后点击图标运行","type":"component","insetType":"","src":"","backgroundColor":"","size":"2x2","config":{}}'::jsonb,
  'App Center','浏览应用，添加到桌面后点击图标运行','',ARRAY['efficiency','tool'],1,true,true,false,'free','dalios 网页应用目录；原生弹窗运行');
COMMIT;
