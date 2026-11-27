BEGIN;
CREATE TABLE aitab_lite.public_wallpapers (
 id text PRIMARY KEY CHECK(id ~ '^[a-f0-9]{24}$'),
 name text NOT NULL DEFAULT '',
 raw text NOT NULL,
 thumb text NOT NULL DEFAULT '',
 categories text[] NOT NULL DEFAULT '{}',
 published boolean NOT NULL DEFAULT false,
 latest_rank integer CHECK(latest_rank>=0),
 hot_rank integer CHECK(hot_rank>=0),
 first_published_at timestamptz
);
COMMIT;
