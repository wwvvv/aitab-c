BEGIN;
CREATE TABLE aitab_lite.public_websites (
 id uuid PRIMARY KEY,
 name text NOT NULL,
 url text NOT NULL,
 icon text NOT NULL DEFAULT '',
 category text NOT NULL DEFAULT 'others',
 description text NOT NULL DEFAULT '',
 sort_order integer NOT NULL DEFAULT 100 CHECK(sort_order>=0),
 published boolean NOT NULL DEFAULT false
);
COMMIT;
