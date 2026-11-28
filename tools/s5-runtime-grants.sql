-- psql, one transaction in the approved isolated test database. The operator
-- supplies runtime_role (fresh, non-owner, no memberships) and s5_database.
-- No role creation, credentials, default grants, ownership or schema changes.
\set ON_ERROR_STOP on
SELECT current_database() = :'s5_database' AS target_matches \gset
\if :target_matches
GRANT CONNECT ON DATABASE :"s5_database" TO :"runtime_role";
GRANT USAGE ON SCHEMA aitab_lite TO :"runtime_role";
GRANT SELECT (singleton,registration_open) ON aitab_lite.platform_settings TO :"runtime_role";
GRANT SELECT (member_id,role) ON aitab_lite.admin_roles TO :"runtime_role";
GRANT SELECT (id,username,password_hash,nickname,avatar,email,disabled), UPDATE (password_hash) ON aitab_lite.members TO :"runtime_role";
GRANT SELECT (token_hash,member_id,expires_at,revoked), INSERT (token_hash,member_id,expires_at,revoked,created_at), UPDATE (revoked) ON aitab_lite.sessions TO :"runtime_role";
GRANT SELECT (key,attempts,window_start), INSERT (key,attempts,window_start), UPDATE (attempts,window_start), DELETE ON aitab_lite.login_buckets TO :"runtime_role";
GRANT SELECT (app_id,kind,name,summary,description,icon_url,cover_url,tags,visibility,developer_id,status,sort_order), UPDATE (updated_at) ON aitab_lite.catalog_apps TO :"runtime_role";
GRANT SELECT (release_id,app_id,status) ON aitab_lite.catalog_releases TO :"runtime_role";
GRANT SELECT (release_id,device,display,verified) ON aitab_lite.catalog_targets TO :"runtime_role";
GRANT SELECT (owner_id,app_id,revoked_at,expires_at) ON aitab_lite.access_grants TO :"runtime_role";
GRANT SELECT (owner_id,app_id,source,added_at), INSERT (owner_id,app_id,source) ON aitab_lite.user_apps TO :"runtime_role";
GRANT SELECT (owner_id,app_id), INSERT (owner_id,app_id), DELETE ON aitab_lite.app_favorites TO :"runtime_role";
GRANT SELECT (owner_id,app_id,rating), INSERT (owner_id,app_id,rating,updated_at), UPDATE (rating,updated_at), DELETE ON aitab_lite.app_ratings TO :"runtime_role";
GRANT SELECT (owner_id,kind,revision,document), INSERT (owner_id,kind,revision,document), UPDATE (revision,document,updated_at) ON aitab_lite.documents TO :"runtime_role";
GRANT SELECT (owner_id,request_id,request_hash,result), INSERT (owner_id,request_id,request_hash,result), UPDATE (created_at) ON aitab_lite.sync_receipts TO :"runtime_role";
GRANT INSERT (actor_id,actor_role,action,resource_type,resource_id,request_id,result,detail) ON aitab_lite.audit_events TO :"runtime_role";
GRANT USAGE ON SEQUENCE aitab_lite.audit_events_id_seq TO :"runtime_role";
\else
DO $$ BEGIN RAISE EXCEPTION 'Incorrect S5 target database'; END $$;
\endif
