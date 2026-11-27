-- Register the native gallery without modifying existing desktops or templates.
BEGIN;
INSERT INTO aitab_lite.public_widgets
 (id,original,name,description,icon,categories,sort_order,published,recommended,review_note,requires_login,tier)
VALUES
 ('00000000000000000000dd13',
  '{"_id":"00000000000000000000dd13","component":"gallery","name":"图库","description":"管理图片与素材","type":"component","insetType":"","src":"","backgroundColor":"","size":"2x2","config":{}}'::jsonb,
  '图库','管理图片与素材','',ARRAY['efficiency','tool'],2,true,false,
  'DTab native gallery; sweet-album MIT; ImgBed storage',true,'free');
COMMIT;
