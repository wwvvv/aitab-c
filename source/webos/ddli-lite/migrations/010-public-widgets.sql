BEGIN;
CREATE TABLE aitab_lite.public_widgets (
 id text PRIMARY KEY,
 original jsonb NOT NULL,
 name text NOT NULL,
 description text NOT NULL DEFAULT '',
 icon text NOT NULL DEFAULT '',
 categories text[] NOT NULL DEFAULT '{}',
 sort_order integer NOT NULL CHECK(sort_order>=0),
 published boolean NOT NULL DEFAULT false,
 recommended boolean NOT NULL DEFAULT false,
 review_note text NOT NULL DEFAULT ''
);
COMMIT;
