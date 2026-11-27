CREATE TABLE app_storage_settings (
 app_id TEXT PRIMARY KEY CHECK(app_id IN ('gallery','ai-image')),
 revision INTEGER NOT NULL DEFAULT 0,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 origin TEXT NOT NULL DEFAULT '',
 channel TEXT NOT NULL DEFAULT 'telegram',
 channel_name TEXT NOT NULL DEFAULT '',
 token_ciphertext TEXT
);
INSERT INTO app_storage_settings(app_id) VALUES ('gallery'),('ai-image');
