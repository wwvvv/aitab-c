BEGIN;
CREATE TABLE aitab_lite.app_center_stats (
 app_key text PRIMARY KEY CHECK(app_key ~ '^(web|widget)-[a-f0-9]{24}$'),
 add_count bigint NOT NULL DEFAULT 0 CHECK(add_count>=0 AND add_count<=9007199254740991)
);
CREATE TABLE aitab_lite.app_center_ratings (
 app_key text NOT NULL CHECK(app_key ~ '^(web|widget)-[a-f0-9]{24}$'),
 owner_id text NOT NULL REFERENCES aitab_lite.members(id),
 rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(app_key,owner_id)
);
CREATE INDEX app_center_ratings_owner_id ON aitab_lite.app_center_ratings(owner_id);
COMMIT;
