BEGIN;
CREATE TABLE aitab_lite.administrators (
 member_id text PRIMARY KEY REFERENCES aitab_lite.members(id)
);
CREATE TABLE aitab_lite.site_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 registration_open boolean NOT NULL DEFAULT false,
 default_desktop jsonb,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0)
);
INSERT INTO aitab_lite.site_settings(singleton) VALUES(true);
COMMIT;
