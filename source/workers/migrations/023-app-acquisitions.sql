CREATE TABLE app_center_acquisitions (
 owner_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 app_key TEXT NOT NULL,
 name TEXT NOT NULL,
 PRIMARY KEY(owner_id,app_key)
);
