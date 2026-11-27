BEGIN;
CREATE TABLE aitab_lite.app_center_acquisitions (
 owner_id text NOT NULL REFERENCES aitab_lite.members(id),
 app_key text NOT NULL CHECK(app_key ~ '^(web|widget)-[a-f0-9]{24}$'),
 name text NOT NULL,
 PRIMARY KEY(owner_id,app_key)
);
COMMIT;
