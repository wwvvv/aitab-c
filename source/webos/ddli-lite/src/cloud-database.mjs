// Explicit maintenance only. Never import this module from request/startup code.
import { createHash, randomUUID } from 'node:crypto'
import { open, readFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import { isLoopback, verifyDatabaseIdentity, validateDatabaseTlsName } from './config.mjs'
import { LEGACY_V2_TABLES, readLegacyV2Catalog, validateLegacyV2Catalog, verifyLegacyV2Privileges } from './legacy-v2-schema.mjs'

export const MIGRATION_TABLE = 'schema_migrations'
export const DATABASE_MIGRATIONS = Object.freeze([
  {version:2, file:'schema.sql'},
  {version:3, file:'migrations/003-admin.sql'},
  {version:4, file:'migrations/004-notes-v2.sql'},
  {version:5, file:'migrations/005-history.sql'},
  {version:6, file:'migrations/006-public-websites.sql'},
  {version:7, file:'migrations/007-website-categories.sql'},
  {version:8, file:'migrations/008-site-basics.sql'},
  {version:9, file:'migrations/009-public-wallpapers.sql'},
  {version:10, file:'migrations/010-public-widgets.sql'},
  {version:11, file:'migrations/011-reader.sql'},
  {version:12, file:'migrations/012-native-app-policy.sql'},
  {version:13, file:'migrations/013-ai-usage.sql'},
  {version:14, file:'migrations/014-app-center.sql'},
  {version:15, file:'migrations/015-app-center-stats.sql'},
  {version:16, file:'migrations/016-retire-mini-games.sql'},
  {version:17, file:'migrations/017-app-management.sql'},
  {version:18, file:'migrations/018-assets.sql'},
  {version:19, file:'migrations/019-gallery.sql'},
  {version:20, file:'migrations/020-asset-settings.sql'},
  {version:21, file:'migrations/021-sync.sql'},
  {version:22, file:'migrations/022-billing.sql'},
  {version:23, file:'migrations/023-retire-points.sql'},
  {version:24, file:'migrations/024-app-center-acquisitions.sql'},
  {version:25, file:'migrations/025-member-avatar.sql'},
  {version:26, file:'migrations/026-asset-namespace.sql'}
].map(Object.freeze))
export const DATABASE_TABLES = Object.freeze([
  'members','sessions','login_buckets','documents','schema_version','administrators',
  'site_settings','notes_state','notes_v2','notes_receipts','history_snapshots',
  'history_receipts','sync_receipts','public_websites','public_wallpapers','public_widgets','reader_books',
  'ai_accounts','ai_conversations','ai_runs','app_center_stats','app_center_ratings','app_center_acquisitions','app_center_apps','assets','asset_uploads','asset_settings'
])
const grant = (table, privileges, columnPrivileges = {}) => Object.freeze({
  table, privileges:Object.freeze(privileges), columnPrivileges:Object.freeze(
    Object.fromEntries(Object.entries(columnPrivileges).map(([key, columns]) => [key,Object.freeze(columns)])))
})
export const RUNTIME_PRIVILEGES = Object.freeze([
  grant('members',['SELECT','INSERT','DELETE'],{UPDATE:['disabled','password_hash','nickname','avatar']}),
  grant('sessions',['SELECT','INSERT','DELETE'],{UPDATE:['revoked']}),
  grant('login_buckets',['SELECT','INSERT','UPDATE','DELETE']),
  grant('documents',['SELECT','INSERT','UPDATE','DELETE']),
  grant('schema_version',['SELECT']),
  grant('administrators',['SELECT']),
  grant('site_settings',['SELECT','UPDATE']),
  grant('notes_state',['SELECT','INSERT','UPDATE','DELETE']),
  grant('notes_v2',['SELECT','INSERT','UPDATE','DELETE']),
  grant('notes_receipts',['SELECT','INSERT','DELETE']),
  grant('history_snapshots',['SELECT','INSERT','DELETE']),
  grant('history_receipts',['SELECT','INSERT','DELETE']),
  grant('sync_receipts',['SELECT','INSERT','DELETE']),
  grant('public_websites',['SELECT','INSERT','UPDATE','DELETE']),
  grant('public_wallpapers',['SELECT','INSERT','UPDATE','DELETE']),
  grant('public_widgets',['SELECT','INSERT','UPDATE','DELETE']),
  grant('reader_books',['SELECT','INSERT','UPDATE','DELETE']),
  grant('ai_accounts',['SELECT','DELETE'],{INSERT:['owner_id'],UPDATE:['used','reserved']}),
  grant('ai_conversations',['SELECT','INSERT','DELETE']),
  grant('ai_runs',['SELECT','INSERT','DELETE'],{UPDATE:['status','input_tokens','output_tokens','settled_at']}),
  grant('app_center_stats',['SELECT','INSERT'],{UPDATE:['add_count']}),
  grant('app_center_ratings',['SELECT','INSERT','DELETE'],{UPDATE:['rating','updated_at']}),
  grant('app_center_acquisitions',['SELECT','INSERT','DELETE']),
  grant('app_center_apps',['SELECT','INSERT','DELETE'],{UPDATE:['name','description','url','allow_iframe','show_cursor','featured','tags','icon_url','cover_image','media','published','sort_order','updated_at']}),
  grant('assets',['SELECT','INSERT','UPDATE','DELETE']),
  grant('asset_uploads',['SELECT','INSERT','UPDATE','DELETE']),
  grant('asset_settings',['SELECT','INSERT','UPDATE']),
  grant(MIGRATION_TABLE,['SELECT'])
])
const fail = code => { throw Object.assign(new Error(code), {code}) }
const identifier = value => {
  if (typeof value !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/.test(value)) fail('DB_ROLE_INVALID')
  return '"' + value + '"'
}
const databaseName = value => {
  if (typeof value !== 'string' || !/^ddli_lite_[a-z0-9_]{1,48}$/.test(value)) fail('DB_NAME_INVALID')
  return value
}

// Normalize line endings so Windows-built and Linux-built copies have the same digest.
export function prepareDatabaseMigration({version, file, text}) {
  const normalized = text.replace(/\r\n/g, '\n')
  const match = normalized.match(/^\s*(?:--[^\n]*\n\s*)*BEGIN;\s*([\s\S]*?)\s*COMMIT;\s*$/i)
  // Dollar-quoted function bodies contain PL/pgSQL BEGIN/END, not transaction
  // control. Mask literals/comments before inspecting top-level SQL only.
  const control = match?.[1].replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|(\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$)[\s\S]*?\1/g,' ')
  if (!match || /(?:^|;)\s*(?:BEGIN|COMMIT|ROLLBACK|SAVEPOINT)\b/im.test(control)) fail('DB_MIGRATION_FORMAT_INVALID')
  return Object.freeze({version,file,sql:match[1],sha256:createHash('sha256').update(normalized).digest('hex')})
}
export async function loadDatabaseMigrations({root = new URL('../', import.meta.url)} = {}) {
  const directory = root instanceof URL ? fileURLToPath(root) : resolve(root)
  return Promise.all(DATABASE_MIGRATIONS.map(async item => prepareDatabaseMigration({
    ...item,text:await readFile(resolve(directory,item.file),'utf8')
  })))
}
function validateMigrations(migrations) {
  if (!Array.isArray(migrations) || migrations.length !== DATABASE_MIGRATIONS.length) fail('DB_MIGRATIONS_INCOMPLETE')
  for (let i=0; i<migrations.length; i++) {
    const item=migrations[i], expected=DATABASE_MIGRATIONS[i]
    if (item.version!==expected.version || item.file!==expected.file || !/^[a-f0-9]{64}$/.test(item.sha256) ||
        typeof item.sql!=='string' || !item.sql.trim()) fail('DB_MIGRATIONS_INVALID')
  }
}
export function planDatabaseMigrations(migrations, appliedRows) {
  validateMigrations(migrations)
  if (!Array.isArray(appliedRows) || appliedRows.length>migrations.length) fail('DB_MIGRATION_HISTORY_INVALID')
  const applied=[...appliedRows].sort((a,b)=>a.version-b.version)
  for (let i=0; i<applied.length; i++) {
    const local=migrations[i], row=applied[i]
    if (row.version!==local.version || row.filename!==local.file) fail('DB_MIGRATION_HISTORY_INVALID')
    if (row.sha256!==local.sha256) fail('DB_MIGRATION_CHECKSUM_MISMATCH')
  }
  return {alreadyApplied:applied.map(row=>row.version), pending:migrations.slice(applied.length)}
}
async function verifyIdentity(client,database) {
  databaseName(database)
  const {rows:[row]}=await client.query(
    "SELECT current_database() AS database, current_setting('server_version_num')::integer AS version")
  if (row?.database!==database) fail('DB_TARGET_MISMATCH')
  if (Math.floor(row.version/10000)!==18) fail('DB_POSTGRES_18_REQUIRED')
}
async function verifyOwner(client,database,ownerRole) {
  identifier(ownerRole)
  const {rows:[owner]}=await client.query(
    'SELECT rolname,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=$1',[ownerRole])
  if (!owner || owner.rolcanlogin || owner.rolsuper || owner.rolcreatedb || owner.rolcreaterole ||
      owner.rolreplication || owner.rolbypassrls) fail('DB_OWNER_ROLE_INVALID')
  const {rows:[db]}=await client.query(
    'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=$1',[database])
  if (db?.owner!==ownerRole) fail('DB_OWNER_MISMATCH')
}
async function verifyRuntime(client,runtimeRole,ownerRole) {
  identifier(runtimeRole)
  if (runtimeRole===ownerRole) fail('DB_RUNTIME_ROLE_INVALID')
  const {rows:[role]}=await client.query(
    'SELECT rolname,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,'+
    'EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid) AS memberships FROM pg_roles r WHERE rolname=$1',[runtimeRole])
  if (!role || !role.rolcanlogin || role.rolsuper || role.rolcreatedb || role.rolcreaterole ||
      role.rolreplication || role.rolbypassrls || role.memberships) fail('DB_RUNTIME_ROLE_INVALID')
}
async function transaction(pool,database,work,{readOnly=false}={}) {
  const client=await pool.connect()
  let begun=false
  try {
    await client.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN')
    begun=true
    await client.query("SET LOCAL lock_timeout = '10s'")
    await client.query('SET LOCAL search_path = pg_catalog')
    await verifyIdentity(client,database)
    if (!readOnly) await client.query('SELECT pg_advisory_xact_lock(1145326665,5521730)')
    const result=await work(client)
    await client.query('COMMIT')
    begun=false
    return result
  } catch(error) {
    if (begun) { try {await client.query('ROLLBACK')} catch {} }
    throw error
  } finally { client.release() }
}
async function readHistory(client,{allowLegacy=false}={}) {
  const {rows:[state]}=await client.query(
    "SELECT to_regnamespace('aitab_lite')::text AS schema, to_regclass('aitab_lite.schema_migrations')::text AS ledger")
  if (!state.schema) return {exists:false,rows:[]}
  if (!state.ledger) {
    if (allowLegacy) return {exists:true,legacy:true,rows:[]}
    fail('DB_UNMANAGED_SCHEMA')
  }
  const {rows}=await client.query('SELECT version,filename,sha256 FROM aitab_lite.schema_migrations ORDER BY version')
  if (!rows.length) fail('DB_MIGRATION_HISTORY_INVALID')
  return {exists:true,rows}
}
async function verifyDedicatedSchema(client,ownerRole) {
  const {rows:foreign}=await client.query(
    "SELECT nspname FROM pg_namespace WHERE nspname NOT IN ('public','information_schema','aitab_lite') AND nspname !~ '^pg_'")
  if (foreign.length) fail('DB_NOT_DEDICATED')
  const {rows:publicObjects}=await client.query(
    "SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' LIMIT 1")
  if (publicObjects.length) fail('DB_NOT_DEDICATED')
  const {rows:wrongOwner}=await client.query(
    "SELECT 1 FROM pg_namespace WHERE nspname='aitab_lite' AND pg_get_userbyid(nspowner)<>$1 "+
    "UNION ALL SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "+
    "WHERE n.nspname='aitab_lite' AND pg_get_userbyid(c.relowner)<>$1 LIMIT 1",[ownerRole])
  if (wrongOwner.length) fail('DB_SCHEMA_OWNER_MISMATCH')
}
async function applyRuntimePrivileges(client,database,runtimeRole) {
  const role=identifier(runtimeRole)
  await client.query('REVOKE ALL ON DATABASE '+identifier(database)+' FROM PUBLIC, '+role)
  await client.query('GRANT CONNECT ON DATABASE '+identifier(database)+' TO '+role)
  await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC, '+role)
  await client.query('REVOKE ALL ON SCHEMA aitab_lite FROM PUBLIC, '+role)
  await client.query('GRANT USAGE ON SCHEMA aitab_lite TO '+role)
  await client.query('REVOKE ALL ON ALL TABLES IN SCHEMA aitab_lite FROM PUBLIC, '+role)
  await client.query('REVOKE ALL ON ALL SEQUENCES IN SCHEMA aitab_lite FROM PUBLIC, '+role)
  const {rows:columns}=await client.query(
    "SELECT c.relname AS table_name,array_agg(a.attname::text ORDER BY a.attnum) AS columns "+
    "FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "+
    "JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped "+
    "WHERE n.nspname='aitab_lite' AND c.relkind IN ('r','p') GROUP BY c.relname")
  // Table-level REVOKE does not remove historical column grants.
  for (const row of columns) {
    await client.query('REVOKE ALL PRIVILEGES ('+row.columns.map(identifier).join(',')+') ON TABLE aitab_lite.'+
      identifier(row.table_name)+' FROM PUBLIC, '+role)
  }
  for (const item of RUNTIME_PRIVILEGES) {
    const table='aitab_lite.'+identifier(item.table)
    await client.query('GRANT '+item.privileges.join(',')+' ON TABLE '+table+' TO '+role)
    for (const [privilege,cols] of Object.entries(item.columnPrivileges)) {
      await client.query('GRANT '+privilege+' ('+cols.map(identifier).join(',')+') ON TABLE '+table+' TO '+role)
    }
  }
  await client.query('REVOKE ALL ON FUNCTION aitab_lite.lock_asset_administrator(text) FROM PUBLIC, '+role)
  await client.query('GRANT EXECUTE ON FUNCTION aitab_lite.lock_asset_administrator(text) TO '+role)
}
async function createMigrationLedger(client) {
  await client.query('CREATE TABLE aitab_lite.schema_migrations ('+
    'version integer PRIMARY KEY,filename text NOT NULL UNIQUE,sha256 text NOT NULL CHECK(sha256 ~ \'^[a-f0-9]{64}$\'),'+
    'applied_at timestamptz NOT NULL DEFAULT clock_timestamp())')
}
async function recordMigration(client,item) {
  await client.query('INSERT INTO aitab_lite.schema_migrations(version,filename,sha256) VALUES($1,$2,$3)',
    [item.version,item.file,item.sha256])
}
async function applyDatabaseMigrations({pool,database,ownerRole,runtimeRole,migrations},{adoptV2=false}={}) {
  migrations ??= await loadDatabaseMigrations()
  validateMigrations(migrations)
  databaseName(database); identifier(ownerRole); identifier(runtimeRole)
  return transaction(pool,database,async client=>{
    await verifyOwner(client,database,ownerRole)
    await verifyRuntime(client,runtimeRole,ownerRole)
    await verifyDedicatedSchema(client,ownerRole)
    const history=await readHistory(client,{allowLegacy:adoptV2})
    let baseline
    if (adoptV2) {
      if (!history.legacy) fail('DB_LEGACY_V2_REQUIRED')
      // Block concurrent writes/DDL until the entire adoption and upgrade commits.
      await client.query('LOCK TABLE '+LEGACY_V2_TABLES.map(name=>'aitab_lite.'+identifier(name)).join(',')+' IN ACCESS EXCLUSIVE MODE')
      baseline=validateLegacyV2Catalog(await readLegacyV2Catalog(client),migrations[0])
      const {rows:versions}=await client.query('SELECT version FROM aitab_lite.schema_version ORDER BY version')
      if (versions.length!==1 || versions[0].version!==2) fail('DB_LEGACY_V2_VERSION_INVALID')
      await verifyLegacyV2Privileges(client,ownerRole,runtimeRole)
      history.rows=[{version:2,filename:migrations[0].file,sha256:migrations[0].sha256}]
    }
    const plan=planDatabaseMigrations(migrations,history.rows)
    await client.query('SET LOCAL ROLE '+identifier(ownerRole))
    let ledgerExists=history.exists && !history.legacy
    if (adoptV2) {
      await createMigrationLedger(client)
      await recordMigration(client,migrations[0])
      ledgerExists=true
    }
    for (const item of plan.pending) {
      await client.query(item.sql)
      if (!ledgerExists) {await createMigrationLedger(client);ledgerExists=true}
      await recordMigration(client,item)
    }
    await applyRuntimePrivileges(client,database,runtimeRole)
    return {applied:plan.pending.map(item=>item.version),alreadyApplied:adoptV2 ? [] : plan.alreadyApplied,
      ...(adoptV2 ? {adopted:[2],baseline} : {})}
  })
}
export async function migrateDatabase(options) {
  return applyDatabaseMigrations(options)
}
export async function adoptLegacyV2Database(options) {
  return applyDatabaseMigrations(options,{adoptV2:true})
}
export async function getDatabaseStatus({pool,database,migrations}) {
  migrations ??= await loadDatabaseMigrations()
  return transaction(pool,database,async client=>{
    const history=await readHistory(client)
    const plan=planDatabaseMigrations(migrations,history.rows)
    return {database,initialized:history.exists,ready:plan.pending.length===0,
      applied:plan.alreadyApplied,pending:plan.pending.map(item=>item.version)}
  },{readOnly:true})
}
export function validateFirstAdministrator(username,password) {
  if (typeof username!=='string' || !/^[A-Za-z0-9_]{3,24}$/.test(username)) fail('DB_ADMIN_USERNAME_INVALID')
  if (typeof password!=='string' || password.length<8 || Buffer.byteLength(password,'utf8')>72 || password.includes('\0'))
    fail('DB_ADMIN_PASSWORD_INVALID')
  return {username:username.toLowerCase(),password}
}
export async function bootstrapFirstAdministrator({pool,database,ownerRole,username,password,migrations}) {
  const credentials=validateFirstAdministrator(username,password)
  migrations ??= await loadDatabaseMigrations()
  identifier(ownerRole)
  return transaction(pool,database,async client=>{
    await verifyOwner(client,database,ownerRole)
    const history=await readHistory(client)
    if (!history.exists || planDatabaseMigrations(migrations,history.rows).pending.length) fail('DB_MIGRATIONS_REQUIRED')
    await client.query('SET LOCAL ROLE '+identifier(ownerRole))
    const {rows:[admins]}=await client.query('SELECT EXISTS(SELECT 1 FROM aitab_lite.administrators) AS present')
    if (admins.present) fail('DB_ADMIN_ALREADY_INITIALIZED')
    const {rows:[member]}=await client.query('SELECT EXISTS(SELECT 1 FROM aitab_lite.members WHERE username=$1) AS present',
      [credentials.username])
    if (member.present) fail('DB_ADMIN_USERNAME_EXISTS')
    const memberId=randomUUID()
    const hash=await bcrypt.hash(credentials.password,12)
    await client.query('INSERT INTO aitab_lite.members(id,username,password_hash,nickname) VALUES($1,$2,$3,$4)',
      [memberId,credentials.username,hash,credentials.username])
    await client.query('INSERT INTO aitab_lite.administrators(member_id) VALUES($1)',[memberId])
    await client.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) "+
      "SELECT $1,'desktop',1,default_desktop FROM aitab_lite.site_settings WHERE singleton AND default_desktop IS NOT NULL",[memberId])
    return {created:true,memberId,username:credentials.username}
  })
}

// This separate management configuration never reads runtime app-secret or libpq ambient settings.
export function buildMigrationPoolOptions({databaseUrl,ca,tlsName},database) {
  databaseName(database)
  let url,user,password,name
  try {
    if (typeof databaseUrl!=='string' || databaseUrl.trim()!==databaseUrl) fail('DB_CONFIG_INVALID')
    url=new URL(databaseUrl)
    user=decodeURIComponent(url.username); password=decodeURIComponent(url.password)
    name=decodeURIComponent(url.pathname.slice(1))
  } catch {fail('DB_CONFIG_INVALID')}
  const host=url.hostname.replace(/^\[|\]$/g,'')
  if (!['postgres:','postgresql:'].includes(url.protocol) || url.search || url.hash || !isLoopback(host) ||
      !user || !password || name!==database || [user,password,name,host].some(x=>/[\u0000-\u001f\u007f]/.test(x)))
    fail('DB_CONFIG_INVALID')
  const port=url.port ? Number(url.port) : 5432
  if (!Number.isInteger(port) || port<1 || port>65535) fail('DB_CONFIG_INVALID')
  let tlsIdentity=host
  if (tlsName!==undefined) {
    try {tlsIdentity=validateDatabaseTlsName(tlsName)} catch {fail('DB_CONFIG_INVALID')}
  }
  const ssl={rejectUnauthorized:true,checkServerIdentity:(_host,certificate)=>verifyDatabaseIdentity(tlsIdentity,certificate)}
  if (ca!==undefined) {
    if (typeof ca!=='string' || ca.length>262144 || !/^\s*-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(ca))
      fail('DB_CONFIG_INVALID')
    ssl.ca=ca
  }
  return {host,port,user,password,database,max:1,ssl,connectionTimeoutMillis:5000,idleTimeoutMillis:1000,
    statement_timeout:30000,query_timeout:35000,application_name:'ddli-cloud-maintenance'}
}
async function readPrivateFile(path,maxBytes) {
  let handle
  try {
    handle=await open(path,constants.O_RDONLY|(process.platform==='win32' ? 0 : constants.O_NOFOLLOW||0))
    const stat=await handle.stat()
    if (!stat.isFile() || stat.size<1 || stat.size>maxBytes ||
        process.platform!=='win32' && (stat.mode&0o077)!==0) fail('DB_PRIVATE_FILE_REQUIRED')
    return await handle.readFile('utf8')
  } catch(error) {
    if (error.code==='DB_PRIVATE_FILE_REQUIRED') throw error
    fail('DB_PRIVATE_FILE_UNREADABLE')
  } finally {if(handle) await handle.close()}
}
const CLI_HELP = 'Usage:\n'+
  '  cloud-database migrate --database NAME --owner-role ROLE --runtime-role ROLE [--config-file FILE]\n'+
  '  cloud-database adopt-v2 --database NAME --owner-role ROLE --runtime-role ROLE [--config-file FILE]\n'+
  '  cloud-database status --database NAME [--config-file FILE]\n'+
  '  cloud-database bootstrap-admin --database NAME --owner-role ROLE --username NAME --password-file FILE [--config-file FILE]\n'+
  'Configuration: private JSON {databaseUrl,ca?,tlsName?}, or DDLI_LITE_MIGRATION_DATABASE_URL and optional DDLI_LITE_MIGRATION_DB_CA / DDLI_LITE_MIGRATION_DB_TLS_NAME.\n'+
  'The URL must target the named dedicated database on loopback with verified TLS. Owner is a separate NOLOGIN role.\n'+
  'adopt-v2 explicitly verifies the exact unmanaged v2 schema, records its baseline and applies later migrations atomically.\n'+
  'The administrator password is read only from a private file (0600 on POSIX; restrict its Windows ACL).\n'
function parseArguments(argv) {
  const [command,...args]=argv
  if (!['migrate','adopt-v2','status','bootstrap-admin'].includes(command)) fail('DB_CLI_USAGE')
  const allowed=new Set(['database','config-file',...(['migrate','adopt-v2'].includes(command) ? ['owner-role','runtime-role'] :
    command==='bootstrap-admin' ? ['owner-role','username','password-file'] : [])])
  const options={}
  for (let i=0;i<args.length;i+=2) {
    const key=args[i]?.slice(2),value=args[i+1]
    if (!args[i]?.startsWith('--') || !allowed.has(key) || options[key]!==undefined || !value || value.startsWith('--'))
      fail('DB_CLI_USAGE')
    options[key]=value
  }
  for (const key of [...allowed].filter(key=>key!=='config-file')) if (!options[key]) fail('DB_CLI_USAGE')
  return {command,options}
}
export async function runDatabaseCli(argv=process.argv.slice(2),{
  env=process.env,stdout=text=>process.stdout.write(text),stderr=text=>process.stderr.write(text),Pool
}={}) {
  let pool
  try {
    if (argv.length===1 && ['--help','-h'].includes(argv[0])) {stdout(CLI_HELP);return 0}
    const {command,options}=parseArguments(argv)
    let config
    if (options['config-file']) {
      try {config=JSON.parse(await readPrivateFile(options['config-file'],524288))}
      catch(error) {if(error.code?.startsWith('DB_')) throw error;fail('DB_CONFIG_INVALID')}
      if (!config || typeof config!=='object' || Array.isArray(config) ||
          Object.keys(config).some(key=>!['databaseUrl','ca','tlsName'].includes(key))) fail('DB_CONFIG_INVALID')
    } else config={databaseUrl:env.DDLI_LITE_MIGRATION_DATABASE_URL,ca:env.DDLI_LITE_MIGRATION_DB_CA,
      tlsName:env.DDLI_LITE_MIGRATION_DB_TLS_NAME}
    const poolOptions=buildMigrationPoolOptions(config,options.database)
    const connectionPool=Pool || (await import('pg')).default.Pool
    pool=new connectionPool(poolOptions)
    const common={pool,database:options.database,ownerRole:options['owner-role']}
    let result
    if (command==='migrate') result=await migrateDatabase({...common,runtimeRole:options['runtime-role']})
    else if (command==='adopt-v2') result=await adoptLegacyV2Database({...common,runtimeRole:options['runtime-role']})
    else if (command==='status') result=await getDatabaseStatus(common)
    else {
      const password=(await readPrivateFile(options['password-file'],1024)).replace(/\r?\n$/,'')
      if (/[\r\n]/.test(password)) fail('DB_ADMIN_PASSWORD_INVALID')
      result=await bootstrapFirstAdministrator({...common,username:options.username,password})
    }
    stdout(JSON.stringify(result)+'\n')
    return 0
  } catch(error) {
    const code=/^DB_[A-Z_]+$/.test(error?.code||'') ? error.code : 'DB_OPERATION_FAILED'
    stderr('cloud-database: '+code+'\n')
    return 1
  } finally {if(pool) {try {await pool.end()} catch {}}}
}
