// Explicit adoption of the shipped PostgreSQL 18 v2 schema only.
// The fingerprint comes from applying schema.sql to a new isolated PG18 database;
// it must never be learned from the database being adopted.
import { createHash } from 'node:crypto'

export const LEGACY_V2_BASE_SHA256 = 'd7bcdf3e712a2873ecca1a80555c3f84febf83daae4980b0d2361b0d250e92d6'
export const LEGACY_V2_CATALOG_SHA256 = '776e1d867e89af913ecb69bd4ef8c4b02654a47425cb2c71ebce7db0e22a983b'
export const LEGACY_V2_TABLES = Object.freeze(['documents','login_buckets','members','schema_version','sessions'])
export const LEGACY_V2_CATALOG_SQL = String.raw`
SELECT jsonb_build_object(
  'relations', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'schema',n.nspname,'name',c.relname,'kind',c.relkind,'persistence',c.relpersistence,
      'rowSecurity',c.relrowsecurity,'forcedRowSecurity',c.relforcerowsecurity,
      'partition',c.relispartition,'replicaIdentity',c.relreplident,
      'accessMethod',a.amname,'options',c.reloptions,'tablespace',t.spcname
    ) ORDER BY n.nspname,c.relname)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_am a ON a.oid=c.relam LEFT JOIN pg_tablespace t ON t.oid=c.reltablespace
    WHERE n.nspname IN ('aitab_lite','public')
  ),'[]'::jsonb),
  'columns', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'table',c.relname,'position',a.attnum,'name',a.attname,
      'type',format_type(a.atttypid,a.atttypmod),'notNull',a.attnotnull,
      'default',pg_get_expr(d.adbin,d.adrelid,false),'identity',a.attidentity,
      'generated',a.attgenerated,'dropped',a.attisdropped,
      'collation',co.collname,'collationSchema',cn.nspname
    ) ORDER BY c.relname,a.attnum)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0
    LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    LEFT JOIN pg_collation co ON co.oid=a.attcollation
    LEFT JOIN pg_namespace cn ON cn.oid=co.collnamespace
    WHERE n.nspname='aitab_lite' AND c.relkind IN ('r','p','v','m','f')
  ),'[]'::jsonb),
  'constraints', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'table',c.relname,'name',k.conname,'type',k.contype,
      'definition',pg_get_constraintdef(k.oid,false),'validated',k.convalidated,
      'enforced',k.conenforced,'deferrable',k.condeferrable,'deferred',k.condeferred,
      'local',k.conislocal,'inheritanceCount',k.coninhcount,'noInherit',k.connoinherit
    ) ORDER BY c.relname,k.conname)
    FROM pg_constraint k JOIN pg_namespace n ON n.oid=k.connamespace
    LEFT JOIN pg_class c ON c.oid=k.conrelid
    WHERE n.nspname IN ('aitab_lite','public')
  ),'[]'::jsonb),
  'indexes', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'table',t.relname,'name',c.relname,'definition',pg_get_indexdef(i.indexrelid),
      'primary',i.indisprimary,'unique',i.indisunique,'exclusion',i.indisexclusion,
      'immediate',i.indimmediate,'valid',i.indisvalid,'ready',i.indisready,
      'live',i.indislive,'nullsNotDistinct',i.indnullsnotdistinct
    ) ORDER BY t.relname,c.relname)
    FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
    JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('aitab_lite','public')
  ),'[]'::jsonb),
  'triggers', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'table',c.relname,'name',CASE WHEN t.tgisinternal THEN '<internal>' ELSE t.tgname END,
      'internal',t.tgisinternal,'enabled',t.tgenabled,'type',t.tgtype,
      'function',t.tgfoid::regproc::text,'constraint',k.conname
    ) ORDER BY c.relname,t.tgisinternal,t.tgenabled,t.tgtype,t.tgfoid::regproc::text,k.conname)
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_constraint k ON k.oid=t.tgconstraint
    WHERE n.nspname IN ('aitab_lite','public')
  ),'[]'::jsonb),
  'types', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'schema',n.nspname,'name',t.typname,'type',t.typtype,'category',t.typcategory,
      'element',CASE WHEN t.typelem=0 THEN NULL ELSE format_type(t.typelem,NULL) END,
      'relation',c.relname,'notNull',t.typnotnull,'default',t.typdefault
    ) ORDER BY n.nspname,t.typname)
    FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
    LEFT JOIN pg_class c ON c.oid=t.typrelid
    WHERE n.nspname IN ('aitab_lite','public')
  ),'[]'::jsonb),
  'rules', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('table',c.relname,'name',r.rulename,'enabled',r.ev_enabled) ORDER BY c.relname,r.rulename)
    FROM pg_rewrite r JOIN pg_class c ON c.oid=r.ev_class JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('aitab_lite','public')
  ),'[]'::jsonb),
  'policies', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('table',c.relname,'name',p.polname) ORDER BY c.relname,p.polname)
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('aitab_lite','public')
  ),'[]'::jsonb),
  'inheritance', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('child',c.oid::regclass::text,'parent',i.inhparent::regclass::text,'order',i.inhseqno)
      ORDER BY c.relname,i.inhseqno)
    FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('aitab_lite','public')
  ),'[]'::jsonb),
  'extraObjects', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('kind',o.kind,'schema',n.nspname,'name',o.name) ORDER BY o.kind,n.nspname,o.name)
    FROM (
      SELECT 'function' AS kind,pronamespace AS namespace,proname::text AS name FROM pg_proc
      UNION ALL SELECT 'collation',collnamespace,collname::text FROM pg_collation
      UNION ALL SELECT 'conversion',connamespace,conname::text FROM pg_conversion
      UNION ALL SELECT 'operator',oprnamespace,oprname::text FROM pg_operator
      UNION ALL SELECT 'operator-class',opcnamespace,opcname::text FROM pg_opclass
      UNION ALL SELECT 'operator-family',opfnamespace,opfname::text FROM pg_opfamily
      UNION ALL SELECT 'statistics',stxnamespace,stxname::text FROM pg_statistic_ext
      UNION ALL SELECT 'text-config',cfgnamespace,cfgname::text FROM pg_ts_config
      UNION ALL SELECT 'text-dictionary',dictnamespace,dictname::text FROM pg_ts_dict
      UNION ALL SELECT 'text-parser',prsnamespace,prsname::text FROM pg_ts_parser
      UNION ALL SELECT 'text-template',tmplnamespace,tmplname::text FROM pg_ts_template
    ) o JOIN pg_namespace n ON n.oid=o.namespace WHERE n.nspname IN ('aitab_lite','public')
  ),'[]'::jsonb),
  'eventTriggers', COALESCE((SELECT jsonb_agg(jsonb_build_object('name',evtname,'enabled',evtenabled) ORDER BY evtname)
    FROM pg_event_trigger),'[]'::jsonb),
  'extensions', COALESCE((SELECT jsonb_agg(extname ORDER BY extname) FROM pg_extension WHERE extname<>'plpgsql'),'[]'::jsonb)
) AS catalog
`

const fail = code => {throw Object.assign(new Error(code),{code})}
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value==='object' ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])) : value

export function legacyV2CatalogSha256(catalog) {
  return createHash('sha256').update(JSON.stringify(canonical(catalog))).digest('hex')
}
export function validateLegacyV2Catalog(catalog,baseMigration) {
  if (baseMigration?.version!==2 || baseMigration.file!=='schema.sql' ||
      baseMigration.sha256!==LEGACY_V2_BASE_SHA256) fail('DB_LEGACY_V2_BASELINE_CHANGED')
  if (!catalog || legacyV2CatalogSha256(catalog)!==LEGACY_V2_CATALOG_SHA256) fail('DB_LEGACY_V2_SCHEMA_MISMATCH')
  return {schemaSha256:LEGACY_V2_CATALOG_SHA256,baseSha256:LEGACY_V2_BASE_SHA256}
}
export async function readLegacyV2Catalog(client) {
  // search_path=pg_catalog is set by the maintenance transaction.
  const {rows:[row]}=await client.query(LEGACY_V2_CATALOG_SQL)
  if (!row?.catalog) fail('DB_LEGACY_V2_SCHEMA_MISMATCH')
  return row.catalog
}
export async function verifyLegacyV2Privileges(client,ownerRole,runtimeRole) {
  const {rows:[row]}=await client.query(
    "SELECT EXISTS(SELECT 1 FROM ("+
    "SELECT 'schema' AS kind,a.* FROM pg_namespace n CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a WHERE n.nspname='aitab_lite' "+
    "UNION ALL SELECT 'table',a.* FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE n.nspname='aitab_lite' AND c.relkind='r' "+
    "UNION ALL SELECT 'column',a.* FROM pg_attribute col JOIN pg_class c ON c.oid=col.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(col.attacl) a WHERE n.nspname='aitab_lite' AND col.attnum>0"+
    ") grants WHERE grantee NOT IN ($1::regrole::oid,$2::regrole::oid) "+
    "OR grantee=$2::regrole::oid AND (is_grantable OR privilege_type IN ('CREATE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'))) "+
    "OR has_database_privilege($2,current_database(),'CREATE') "+
    "OR has_schema_privilege($2,'aitab_lite','CREATE') OR has_schema_privilege($2,'public','CREATE') AS unsafe",
    [ownerRole,runtimeRole])
  if (!row || row.unsafe!==false) fail('DB_LEGACY_V2_PRIVILEGES_UNEXPECTED')
}
