CREATE TABLE ai_accounts (
 owner_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 token_limit INTEGER NOT NULL DEFAULT 100000 CHECK(token_limit BETWEEN 0 AND 9007199254740991),
 used INTEGER NOT NULL DEFAULT 0 CHECK(used BETWEEN 0 AND 9007199254740991),
 reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved BETWEEN 0 AND 9007199254740991)
);
CREATE TABLE ai_conversations (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 component TEXT NOT NULL CHECK(component='reader'),
 created_at INTEGER NOT NULL,
 UNIQUE(id,owner_id,component)
);
CREATE TABLE ai_runs (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES ai_accounts(owner_id) ON DELETE CASCADE,
 conversation_id TEXT NOT NULL,
 component TEXT NOT NULL CHECK(component='reader'),
 request_hash TEXT NOT NULL,
 model TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('reserved','settled','released','uncertain')),
 reserved_tokens INTEGER NOT NULL CHECK(reserved_tokens>0),
 input_tokens INTEGER,
 output_tokens INTEGER,
 created_at INTEGER NOT NULL,
 lease_until INTEGER NOT NULL,
 settled_at INTEGER,
 FOREIGN KEY(conversation_id,owner_id,component) REFERENCES ai_conversations(id,owner_id,component) ON DELETE CASCADE
);
CREATE INDEX ai_runs_active_owner ON ai_runs(owner_id,lease_until) WHERE status='reserved';
CREATE TRIGGER ai_reserve AFTER INSERT ON ai_runs BEGIN
 UPDATE ai_accounts SET reserved=reserved+NEW.reserved_tokens WHERE owner_id=NEW.owner_id;
END;
CREATE TRIGGER ai_settle AFTER UPDATE OF settled_at ON ai_runs WHEN OLD.settled_at IS NULL AND NEW.settled_at IS NOT NULL BEGIN
 UPDATE ai_accounts SET used=used+COALESCE(NEW.input_tokens,0)+COALESCE(NEW.output_tokens,0),
 reserved=reserved-CASE WHEN NEW.status='uncertain' THEN 0 ELSE NEW.reserved_tokens END WHERE owner_id=NEW.owner_id;
END;
