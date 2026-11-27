// Explicit offline maintenance: back up first and stop all application clients.
// This is deliberately separate from startup and normal versioned migrations.
import {readFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import pg from 'pg'
import {buildMigrationPoolOptions, DATABASE_MIGRATIONS, loadDatabaseMigrations} from '../src/cloud-database.mjs'

const oldSchema='itab_lite', newSchema='aitab_lite'
const fail=code=>{throw Object.assign(new Error(code),{code})}
const digest=text=>createHash('sha256').update(text.replace(/\r\n/g,'\n')).digest('hex')
const root=fileURLToPath(new URL('../',import.meta.url))

async function main() {
  const local=process.argv[2]==='--local'
  const [database,ownerRole]=local ? ['ddli_lite_local','postgres'] : process.argv.slice(2)
  if (local ? process.argv.length!==3 : process.argv.length!==4 || !database || !/^[a-z_][a-z0-9_]{0,62}$/.test(ownerRole||''))
    fail('DB_USAGE')
  let options
  if (local) {
    const inspected=spawnSync('docker',['inspect','ddli-lite-local-pg18'],{encoding:'utf8'})
    if (inspected.status!==0) fail('DB_LOCAL_CONTAINER_INVALID')
    const container=JSON.parse(inspected.stdout)[0]
    if (container?.Config?.Labels?.['io.ddli.scope']!=='lite-local-persistent' ||
        !container.Mounts?.some(m=>m.Name==='ddli-lite-local-pg18-data' && m.Destination==='/var/lib/postgresql'))
      fail('DB_LOCAL_CONTAINER_INVALID')
    const config=JSON.parse(await readFile(new URL('../.env.local',import.meta.url),'utf8'))
    if (typeof config.adminPassword!=='string' || !config.adminPassword) fail('DB_CONFIG_INVALID')
    options={host:'127.0.0.1',port:15438,user:'postgres',password:config.adminPassword,database,max:1,connectionTimeoutMillis:5000}
  } else options=buildMigrationPoolOptions({databaseUrl:process.env.DDLI_LITE_MIGRATION_DATABASE_URL,
    ca:process.env.DDLI_LITE_MIGRATION_DB_CA,tlsName:process.env.DDLI_LITE_MIGRATION_DB_TLS_NAME},database)
  const migrations=await loadDatabaseMigrations()
  const oldDigests=await Promise.all(DATABASE_MIGRATIONS.map(async item=>
    digest((await readFile(resolve(root,item.file),'utf8')).replaceAll(newSchema,oldSchema))))
  const pool=new pg.Pool(options)
  const client=await pool.connect()
  let begun=false
  try {
    await client.query('BEGIN'); begun=true
    await client.query("SET LOCAL lock_timeout = '10s'")
    await client.query('SET LOCAL search_path = pg_catalog')
    const {rows:[identity]}=await client.query("SELECT current_database() AS database,current_setting('server_version_num')::int AS version,pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=current_database()")
    if (identity?.database!==database || Math.floor(identity.version/10000)!==18 || identity.owner!==ownerRole) fail('DB_TARGET_INVALID')
    const {rows:[owner]}=await client.query('SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=$1',[ownerRole])
    if (!owner || !local && Object.values(owner).some(Boolean)) fail('DB_OWNER_ROLE_INVALID')
    await client.query('SELECT pg_advisory_xact_lock(1145326665,5521730)')
    const {rows:schemas}=await client.query('SELECT nspname,pg_get_userbyid(nspowner) AS owner FROM pg_namespace WHERE nspname=ANY($1::text[])',[[oldSchema,newSchema]])
    if (schemas.length===2) fail('DB_BOTH_SCHEMAS_EXIST')
    if (!schemas.length) fail('DB_SCHEMA_NOT_FOUND')
    if (schemas[0].owner!==ownerRole) fail('DB_SCHEMA_OWNER_MISMATCH')
    if (schemas[0].nspname===newSchema) {
      await client.query('COMMIT'); begun=false
      console.log('Schema already renamed; no changes made.')
      return
    }
    // ALTER ROLE/ALTER DATABASE settings require separately approved privilege changes.
    const {rows:settings}=await client.query("SELECT 1 FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) c WHERE (s.setdatabase=0 OR s.setdatabase=(SELECT oid FROM pg_database WHERE datname=current_database())) AND c ILIKE $1 LIMIT 1",['%'+oldSchema+'%'])
    if (settings.length) fail('DB_OLD_ROLE_OR_DATABASE_SETTING')
    const {rows:foreignFunctions}=await client.query("SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname<>$1 AND (p.prosrc ILIKE $2 OR array_to_string(p.proconfig,',') ILIKE $2) LIMIT 1",[oldSchema,'%'+oldSchema+'%'])
    if (foreignFunctions.length) fail('DB_EXTERNAL_FUNCTION_REFERENCE')
    const {rows:functions}=await client.query("SELECT p.oid::regprocedure::text AS name,pg_get_functiondef(p.oid) AS definition,pg_get_userbyid(p.proowner) AS owner FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=$1 AND p.prokind IN ('f','p') AND (p.prosrc ILIKE $2 OR array_to_string(p.proconfig,',') ILIKE $2)",[oldSchema,'%'+oldSchema+'%'])
    if (functions.some(fn=>fn.owner!==ownerRole)) fail('DB_FUNCTION_OWNER_MISMATCH')
    // Only managed histories can be converted; never guess or overwrite mismatched history.
    const {rows:[ledger]}=await client.query("SELECT to_regclass('itab_lite.schema_migrations') IS NOT NULL AS present")
    let rows=[]
    if (ledger.present) {
      rows=(await client.query('SELECT version,filename,sha256 FROM itab_lite.schema_migrations ORDER BY version FOR UPDATE')).rows
      if (!rows.length || rows.length>migrations.length || rows.some((row,i)=>row.version!==migrations[i].version || row.filename!==migrations[i].file || row.sha256!==oldDigests[i])) fail('DB_MIGRATION_HISTORY_MISMATCH')
    }
    await client.query('SET LOCAL ROLE "'+ownerRole+'"')
    await client.query('ALTER SCHEMA itab_lite RENAME TO aitab_lite')
    for (const fn of functions) await client.query(fn.definition.replace(/\bitab_lite\b/gi,newSchema))
    for (let i=0;i<rows.length;i++) await client.query('UPDATE aitab_lite.schema_migrations SET sha256=$1 WHERE version=$2',[migrations[i].sha256,rows[i].version])
    await client.query('COMMIT'); begun=false
    console.log(ledger.present ? 'Schema renamed and migration history updated.' : 'Schema renamed; no migration history was present.')
  } catch (error) {
    if (begun) {try {await client.query('ROLLBACK')} catch {}}
    throw error
  } finally {client.release();await pool.end()}
}
main().catch(error=>{console.error('rename-pg-schema: '+(/^DB_[A-Z_]+$/.test(error?.code||'') ? error.code : 'DB_OPERATION_FAILED'));process.exitCode=1})
