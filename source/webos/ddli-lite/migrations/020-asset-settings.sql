-- Credentials are encrypted by the server; this table never stores the encryption key.
BEGIN;
CREATE TABLE aitab_lite.asset_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 revision bigint NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 config jsonb NOT NULL CHECK(jsonb_typeof(config)='object' AND NOT (config ? 'token')),
 token_ciphertext text NOT NULL DEFAULT '' CHECK(token_ciphertext='' OR token_ciphertext LIKE 'v1.%'),
 updated_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
