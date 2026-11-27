CREATE TABLE album_accounts (
 owner_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE RESTRICT,
 created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
);

UPDATE public_widgets SET
 name='相册',
 description='整理照片、相册与拍摄信息',
 original=json_set(original,'$.name','相册','$.description','整理照片、相册与拍摄信息'),
 review_note='AiTab 相册；Memora MIT；私有 R2 存储'
WHERE id='00000000000000000000dd13' AND name='图库';
