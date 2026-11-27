CREATE TABLE feedback (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 request_id TEXT NOT NULL,
 category TEXT NOT NULL,
 content TEXT NOT NULL,
 contact TEXT NOT NULL,
 version TEXT NOT NULL,
 created_at INTEGER NOT NULL UNIQUE,
 UNIQUE(owner_id, request_id)
);
