-- Additive reader storage for a small private library; explicit migration only.
BEGIN;
CREATE TABLE aitab_lite.reader_books (
 id uuid PRIMARY KEY,
 owner_id text NOT NULL REFERENCES aitab_lite.members(id),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
 author text NOT NULL DEFAULT '' CHECK(length(author)<=160),
 format text NOT NULL CHECK(format IN ('epub','txt')),
 size integer NOT NULL CHECK(size BETWEEN 1 AND 15728640),
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 file bytea NOT NULL CHECK(octet_length(file)=size),
 progress jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(progress)='object'),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 last_read_at timestamptz,
 UNIQUE(owner_id,sha256)
);
CREATE INDEX reader_books_owner_read ON aitab_lite.reader_books(owner_id,last_read_at DESC NULLS LAST);
-- A new catalogue entry only; existing users' desktops and default templates are unchanged.
INSERT INTO aitab_lite.public_widgets(id,original,name,description,icon,categories,sort_order,published,recommended,review_note)
VALUES ('00000000000000000000dd11',
 '{"_id":"00000000000000000000dd11","component":"reader","name":"阅读","description":"个人书架、EPUB/TXT 阅读与继续阅读","type":"component","insetType":"","src":"","backgroundColor":"#e8eee5","size":"2x2","config":{}}'::jsonb,
 '阅读','导入 EPUB / TXT，章节阅读与进度同步。','',ARRAY['efficiency','tool'],0,true,true,'DTab 原生阅读组件；Epub.js 0.3.93 / TXT');
COMMIT;
