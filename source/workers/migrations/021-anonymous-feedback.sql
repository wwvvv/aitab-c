CREATE TABLE feedback_new (
 id TEXT PRIMARY KEY,
 owner_id TEXT REFERENCES members(id) ON DELETE CASCADE,
 visitor_key TEXT NOT NULL,
 request_id TEXT NOT NULL,
 verification_id TEXT UNIQUE,
 category TEXT NOT NULL,
 content TEXT NOT NULL,
 contact TEXT NOT NULL,
 version TEXT NOT NULL,
 created_at INTEGER NOT NULL UNIQUE,
 UNIQUE(visitor_key, request_id)
);
INSERT INTO feedback_new(id,owner_id,visitor_key,request_id,verification_id,category,content,contact,version,created_at)
 SELECT id,owner_id,'member:'||owner_id,request_id,NULL,category,content,contact,version,created_at FROM feedback;
DROP TABLE feedback;
ALTER TABLE feedback_new RENAME TO feedback;
