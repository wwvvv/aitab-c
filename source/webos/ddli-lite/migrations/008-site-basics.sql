BEGIN;
ALTER TABLE aitab_lite.site_settings ADD COLUMN site_basics jsonb NOT NULL
 DEFAULT '{"name":"DDLI Tab","icon":"","description":"DDLI Tab 个性化新标签页","helpUrl":"","contactUrl":""}'::jsonb;
COMMIT;
