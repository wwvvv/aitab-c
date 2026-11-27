CREATE TABLE members (
 id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
 nickname TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN (0,1)), created_at INTEGER NOT NULL
);
CREATE TABLE sessions (
 token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1)), created_at INTEGER NOT NULL
);
CREATE INDEX sessions_member ON sessions(member_id);
CREATE TABLE administrators (member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE);
CREATE TABLE site_settings (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), registration_open INTEGER NOT NULL DEFAULT 0 CHECK(registration_open IN (0,1)),
 default_desktop TEXT, revision INTEGER NOT NULL DEFAULT 1, site_basics TEXT NOT NULL
);
INSERT INTO site_settings(singleton,registration_open,default_desktop,revision,site_basics)
VALUES(1,0,NULL,1,'{"name":"AiTab","icon":"","description":"AiTab 个性化新标签页","helpUrl":"","contactUrl":""}');
CREATE TABLE login_buckets (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, attempts INTEGER NOT NULL);
