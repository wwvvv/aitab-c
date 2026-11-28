import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import bcrypt from 'bcryptjs'
import {
  RUNTIME_PRIVILEGES,loadDatabaseMigrations,
  prepareDatabaseMigration,planDatabaseMigrations,migrateDatabase,adoptLegacyV2Database,getDatabaseStatus,
  bootstrapFirstAdministrator,validateFirstAdministrator,buildMigrationPoolOptions,runDatabaseCli
} from '../src/cloud-database.mjs'
import { LEGACY_V2_CATALOG_SQL,LEGACY_V2_BASE_SHA256,LEGACY_V2_CATALOG_SHA256,validateLegacyV2Catalog } from '../src/legacy-v2-schema.mjs'
import {testPgPasswordUrl} from './test-pg-credentials.mjs'
const legacyCatalog=JSON.parse(await readFile(new URL('./fixtures/legacy-v2-catalog.json',import.meta.url),'utf8'))

const migrations=await loadDatabaseMigrations()
const database='ddli_lite_cloud_test',ownerRole='ddli_owner_test',runtimeRole='ddli_runtime_test'
const history=()=>migrations.map(m=>({version:m.version,filename:m.file,sha256:m.sha256}))
const options=pool=>({pool,database,ownerRole,runtimeRole,migrations})
const goodRole={rolsuper:false,rolcreatedb:false,rolcreaterole:false,rolreplication:false,rolbypassrls:false}
function fakePool({initialized=false,legacy=false,rows=[],admin=false,usernameExists=false,failAt,role={},owner={},
  catalog=legacyCatalog,versions=[{version:2}],unsafePrivileges=false}={}) {
  let state={initialized,legacy,rows:[...rows],members:[],admins:admin?['existing']:[]},before
  const queries=[]
  let released=0,ended=0
  const client={
    async query(sql,params=[]) {
      queries.push({sql,params})
      if (failAt?.(sql,params)) throw Object.assign(new Error('injected database failure'),{code:'XX000'})
      if (sql.startsWith('BEGIN')) {before=structuredClone(state);return {rows:[]}}
      if (sql==='ROLLBACK') {state=before;return {rows:[]}}
      if (sql.includes("current_setting('server_version_num')")) return {rows:[{database,version:180006}]}
      if (sql.includes('FROM pg_roles WHERE')) return {rows:[{...goodRole,rolcanlogin:false,...owner}]}
      if (sql.includes('FROM pg_roles r WHERE')) return {rows:[{...goodRole,rolcanlogin:true,memberships:false,...role}]}
      if (sql.includes('FROM pg_database')) return {rows:[{owner:ownerRole}]}
      if (sql.includes("to_regnamespace('aitab_lite')")) return {rows:[{
        schema:state.initialized||state.legacy?'aitab_lite':null,ledger:state.initialized&&!state.legacy?'aitab_lite.schema_migrations':null
      }]}
      if (sql===LEGACY_V2_CATALOG_SQL) return {rows:[{catalog}]}
      if (sql.startsWith('SELECT version FROM aitab_lite.schema_version')) return {rows:versions}
      if (sql.endsWith(' AS unsafe')) return {rows:[{unsafe:unsafePrivileges}]}
      if (sql.startsWith('CREATE TABLE aitab_lite.schema_migrations')) {state.initialized=true;state.legacy=false}
      if (sql.includes(' AS columns ')) return {rows:[{table_name:'members',columns:['id','username','disabled','password_hash']}]}
      if (sql.startsWith('SELECT version,filename,sha256')) return {rows:state.rows}
      if (sql.startsWith('SELECT EXISTS(SELECT 1 FROM aitab_lite.administrators)')) return {rows:[{present:state.admins.length>0}]}
      if (sql.startsWith('SELECT EXISTS(SELECT 1 FROM aitab_lite.members')) return {rows:[{present:usernameExists}]}
      if (sql.includes('CREATE SCHEMA aitab_lite')) state.initialized=true
      if (sql.startsWith('INSERT INTO aitab_lite.schema_migrations')) state.rows.push({version:params[0],filename:params[1],sha256:params[2]})
      if (sql.startsWith('INSERT INTO aitab_lite.members(')) state.members.push(params)
      if (sql.startsWith('INSERT INTO aitab_lite.administrators')) state.admins.push(params[0])
      return {rows:[]}
    },
    release(){released++}
  }
  return {connect:async()=>client,end:async()=>{ended++},queries,
    get state(){return state},get released(){return released},get ended(){return ended}}
}

test('the base and migrations form a contiguous, transactional bundle',()=>{
  assert.ok(migrations.length > 0)
  assert.ok(migrations.every((m,i)=>i===0 || m.version===migrations[i-1].version+1))
  for (const migration of migrations) {
    assert.match(migration.sha256,/^[a-f0-9]{64}$/)
    assert.doesNotMatch(migration.sql.replace(/(\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$)[\s\S]*?\1/g,' '),/^\s*(BEGIN|COMMIT);/im)
  }
  assert.equal(migrations[0].file,'schema.sql')
})
test('checksums are portable across CRLF and LF; transaction control cannot escape the caller',()=>{
  const input={version:2,file:'schema.sql',text:'-- header\nBEGIN;\nSELECT 1;\nCOMMIT;\n'}
  assert.equal(prepareDatabaseMigration(input).sha256,prepareDatabaseMigration({...input,text:input.text.replace(/\n/g,'\r\n')}).sha256)
  for (const text of ['SELECT 1;','BEGIN; SELECT 1; COMMIT; SELECT 2;','BEGIN; SELECT 1; COMMIT; BEGIN; SELECT 2; COMMIT;']) {
    assert.throws(()=>prepareDatabaseMigration({...input,text}),{code:'DB_MIGRATION_FORMAT_INVALID'})
  }
})
test('function bodies do not escape migration transaction validation',()=>{
  const text="BEGIN; CREATE FUNCTION demo() RETURNS void LANGUAGE plpgsql AS $body$ BEGIN PERFORM 1; END; $body$; COMMIT;"
  assert.ok(prepareDatabaseMigration({version:18,file:'migrations/018-assets.sql',text}).sql.includes('CREATE FUNCTION'))
  assert.throws(()=>prepareDatabaseMigration({version:18,file:'migrations/018-assets.sql',text:text.replace('; COMMIT;','; COMMIT; BEGIN; COMMIT;')}),{code:'DB_MIGRATION_FORMAT_INVALID'})
})
test('planning only advances a validated prefix and detects edited, unknown, duplicate or missing history',()=>{
  const applied=history()
  const plan=planDatabaseMigrations(migrations,applied.slice(0,3))
  assert.deepEqual(plan.alreadyApplied,applied.slice(0,3).map(x=>x.version))
  assert.deepEqual(plan.pending.map(x=>x.version),migrations.slice(3).map(x=>x.version))
  assert.equal(planDatabaseMigrations(migrations,applied).pending.length,0)
  assert.throws(()=>planDatabaseMigrations(migrations,[{...applied[0],sha256:'f'.repeat(64)}]),{code:'DB_MIGRATION_CHECKSUM_MISMATCH'})
  for (const invalid of [applied.slice(1),[applied[0],applied[0]],[...applied,{version:migrations.at(-1).version+1}]]) {
    assert.throws(()=>planDatabaseMigrations(migrations,invalid),{code:'DB_MIGRATION_HISTORY_INVALID'})
  }
})
test('a fresh migration commits all versions together; replay executes no schema migration SQL',async()=>{
  const pool=fakePool()
  assert.deepEqual(await migrateDatabase(options(pool)),{applied:migrations.map(m=>m.version),alreadyApplied:[]})
  assert.equal(pool.state.rows.length,migrations.length)
  assert.equal(pool.queries.filter(q=>q.sql==='SELECT pg_advisory_xact_lock(1145326665,5521730)').length,1)
  const before=pool.queries.length
  assert.deepEqual(await migrateDatabase(options(pool)),{applied:[],alreadyApplied:migrations.map(m=>m.version)})
  assert.equal(pool.queries.slice(before).some(q=>migrations.some(m=>q.sql===m.sql)),false)
  assert.equal(pool.released,2)
})
test('any failed migration rolls back schema, ledger and transaction and releases the client',async()=>{
  const pool=fakePool({failAt:sql=>sql.includes('CREATE TABLE aitab_lite.public_wallpapers')})
  await assert.rejects(migrateDatabase(options(pool)),{code:'XX000'})
  assert.equal(pool.state.initialized,false)
  assert.equal(pool.state.rows.length,0)
  assert.equal(pool.queries.at(-1).sql,'ROLLBACK')
  assert.equal(pool.released,1)
})
test('an altered checksum aborts before executing grants or schema SQL',async()=>{
  const rows=history();rows[2]={...rows[2],sha256:'0'.repeat(64)}
  const pool=fakePool({initialized:true,rows})
  await assert.rejects(migrateDatabase(options(pool)),{code:'DB_MIGRATION_CHECKSUM_MISMATCH'})
  assert.equal(pool.queries.some(q=>q.sql.startsWith('GRANT ')),false)
})
test('runtime privilege contract permits managed deletion while preventing DDL and changes to session ownership',()=>{
  const members=RUNTIME_PRIVILEGES.find(x=>x.table==='members')
  const sessions=RUNTIME_PRIVILEGES.find(x=>x.table==='sessions')
  assert.deepEqual(members.privileges,['SELECT','INSERT','DELETE'])
  assert.deepEqual(members.columnPrivileges,{UPDATE:['disabled','password_hash','nickname','avatar']})
  assert.deepEqual(sessions.columnPrivileges,{UPDATE:['revoked']})
  assert.deepEqual(RUNTIME_PRIVILEGES.find(x=>x.table==='administrators').privileges,['SELECT'])
  for(const table of ['ai_accounts','ai_conversations','ai_runs']) assert.ok(RUNTIME_PRIVILEGES.find(x=>x.table===table).privileges.includes('DELETE'))
  assert.deepEqual(RUNTIME_PRIVILEGES.find(x=>x.table==='app_center_stats').columnPrivileges,{UPDATE:['add_count']})
  assert.deepEqual(RUNTIME_PRIVILEGES.find(x=>x.table==='app_center_ratings').columnPrivileges,{UPDATE:['rating','updated_at']})
  assert.deepEqual(RUNTIME_PRIVILEGES.find(x=>x.table==='app_center_stats').privileges,['SELECT','INSERT'])
  assert.deepEqual(RUNTIME_PRIVILEGES.find(x=>x.table==='app_center_ratings').privileges,['SELECT','INSERT','DELETE'])
  assert.deepEqual(RUNTIME_PRIVILEGES.find(x=>x.table==='schema_migrations').privileges,['SELECT'])
  assert.ok(RUNTIME_PRIVILEGES.every(x=>x.privileges.every(p=>!['CREATE','TRUNCATE','REFERENCES','TRIGGER'].includes(p))))
})
test('migration removes existing column grants before applying the limited update contract',async()=>{
  const pool=fakePool({initialized:true,rows:history()})
  await migrateDatabase(options(pool))
  const revokes=pool.queries.filter(q=>q.sql.startsWith('REVOKE ALL PRIVILEGES ('))
  assert.equal(revokes.length,1)
  assert.match(revokes[0].sql,/"id","username","disabled","password_hash"/)
  assert.match(revokes[0].sql,/FROM PUBLIC, "ddli_runtime_test"/)
})
test('privileged or role-inheriting runtime accounts, and login owners, are rejected before DDL',async()=>{
  for (const role of [{rolsuper:true},{rolcreatedb:true},{rolcreaterole:true},{rolreplication:true},{rolbypassrls:true},{memberships:true},{rolcanlogin:false}]) {
    const pool=fakePool({role})
    await assert.rejects(migrateDatabase(options(pool)),{code:'DB_RUNTIME_ROLE_INVALID'})
    assert.equal(pool.state.initialized,false)
  }
  await assert.rejects(migrateDatabase(options(fakePool({owner:{rolcanlogin:true}}))),{code:'DB_OWNER_ROLE_INVALID'})
})
test('status is read only and reports pending versions without creating anything',async()=>{
  const pool=fakePool()
  const status=await getDatabaseStatus(options(pool))
  assert.equal(status.ready,false)
  assert.equal(status.pending.length,migrations.length)
  assert.match(pool.queries[0].sql,/READ ONLY/)
  assert.equal(pool.queries.some(q=>/^(CREATE|INSERT|UPDATE|GRANT|REVOKE)/.test(q.sql)),false)
})
test('first administrator receives a cost-12 bcrypt hash, then repeat creation is refused without overwriting it',async()=>{
  const pool=fakePool({initialized:true,rows:history()})
  const password='isolated-test-password'
  const first=await bootstrapFirstAdministrator({...options(pool),username:'Cloud_Admin',password})
  assert.equal(first.username,'cloud_admin')
  assert.equal(first.created,true)
  assert.equal(pool.state.members.length,1)
  const stored=pool.state.members[0][2]
  assert.match(stored,/^\$2[aby]\$12\$/)
  assert.equal(await bcrypt.compare(password,stored),true)
  assert.equal(pool.queries.some(q=>q.params.includes(password)),false)
  await assert.rejects(bootstrapFirstAdministrator({...options(pool),username:'Second_Admin',password}),{code:'DB_ADMIN_ALREADY_INITIALIZED'})
  assert.equal(pool.state.members.length,1)
  assert.equal(pool.state.members[0][2],stored)
})
test('bootstrap refuses uninitialized schema and never promotes an existing member',async()=>{
  await assert.rejects(bootstrapFirstAdministrator({...options(fakePool()),username:'Cloud_Admin',password:'strong-password'}),
    {code:'DB_MIGRATIONS_REQUIRED'})
  const pool=fakePool({initialized:true,rows:history(),usernameExists:true})
  await assert.rejects(bootstrapFirstAdministrator({...options(pool),username:'Cloud_Admin',password:'strong-password'}),
    {code:'DB_ADMIN_USERNAME_EXISTS'})
  assert.equal(pool.state.members.length,0)
  assert.equal(pool.state.admins.length,0)
})
test('administrator validation matches registration username and bcrypt byte limits',()=>{
  assert.equal(validateFirstAdministrator('Cloud_Admin','12345678').username,'cloud_admin')
  for (const username of ['x',' user','user.name','用户管理员','a'.repeat(25)]) {
    assert.throws(()=>validateFirstAdministrator(username,'12345678'),{code:'DB_ADMIN_USERNAME_INVALID'})
  }
  for (const password of ['short','1234567\0','中'.repeat(25)]) {
    assert.throws(()=>validateFirstAdministrator('user',password),{code:'DB_ADMIN_PASSWORD_INVALID'})
  }
})
test('management configuration uses named loopback database and verified TLS, without ambient libpq fields',()=>{
  const config={databaseUrl:`postgres://manager:${testPgPasswordUrl}@127.0.0.1:55444/${database}`}
  const result=buildMigrationPoolOptions(config,database)
  assert.equal(result.port,55444)
  assert.equal(result.ssl.rejectUnauthorized,true)
  assert.equal(result.database,database)
  assert.equal(result.max,1)
  assert.equal('connectionString' in result,false)
  for (const url of [
    config.databaseUrl+'?sslmode=disable',
    config.databaseUrl.replace('127.0.0.1','example.com'),
    config.databaseUrl.replace(database,'postgres'),
    config.databaseUrl.replace(testPgPasswordUrl,''),
    config.databaseUrl+'#unsafe'
  ]) assert.throws(()=>buildMigrationPoolOptions({databaseUrl:url},database),{code:'DB_CONFIG_INVALID'})
})
test('CLI rejects password argv and redacts driver errors including credentials',async()=>{
  const out=[],errors=[]
  const sink={stdout:x=>out.push(x),stderr:x=>errors.push(x)}
  assert.equal(await runDatabaseCli(['bootstrap-admin','--password','do-not-print'],sink),1)
  assert.equal(errors.join('').includes('do-not-print'),false)
  class FailingPool {
    async connect(){throw new Error(`could not authenticate postgres://manager:${testPgPasswordUrl}@127.0.0.1`)}
    async end(){}
  }
  assert.equal(await runDatabaseCli(['status','--database',database],{
    ...sink,Pool:FailingPool,env:{DDLI_LITE_MIGRATION_DATABASE_URL:`postgres://manager:${testPgPasswordUrl}@127.0.0.1/${database}`}
  }),1)
  assert.equal(out.length,0)
  assert.match(errors.at(-1),/DB_OPERATION_FAILED/)
  assert.equal(errors.join('').includes(testPgPasswordUrl),false)
})
test('CLI reads a private configuration file and --help never creates a connection',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'ddli-database-cli-test-'))
  try {
    const file=join(directory,'management.json')
    await writeFile(file,JSON.stringify({databaseUrl:`postgres://manager:${testPgPasswordUrl}@127.0.0.1/${database}`}),{mode:0o600})
    let pool
    class TestPool {constructor(){pool=fakePool();return pool}}
    const out=[],errors=[]
    assert.equal(await runDatabaseCli(['status','--database',database,'--config-file',file],{
      Pool:TestPool,stdout:x=>out.push(x),stderr:x=>errors.push(x),env:{}
    }),0)
    assert.equal(pool.ended,1)
    assert.equal(JSON.parse(out[0]).pending.length,migrations.length)
    assert.equal(out.join('').includes('synthetic-test-secret'),false)
    if(process.platform!=='win32') {
      await chmod(file,0o644)
      assert.equal(await runDatabaseCli(['status','--database',database,'--config-file',file],{
        Pool:TestPool,stdout:x=>out.push(x),stderr:x=>errors.push(x),env:{}
      }),1)
      assert.match(errors.at(-1),/DB_PRIVATE_FILE_REQUIRED/)
    }
    class NeverPool {constructor(){assert.fail('help must not connect')}}
    assert.equal(await runDatabaseCli(['--help'],{Pool:NeverPool,stdout:()=>{}}),0)
  } finally {await rm(directory,{recursive:true,force:true})}
})

test('the pinned v2 catalog was produced from the unchanged base migration',()=>{
  assert.equal(migrations[0].sha256,LEGACY_V2_BASE_SHA256)
  assert.deepEqual(validateLegacyV2Catalog(legacyCatalog,migrations[0]),{
    schemaSha256:LEGACY_V2_CATALOG_SHA256,baseSha256:LEGACY_V2_BASE_SHA256
  })
  assert.throws(()=>validateLegacyV2Catalog(legacyCatalog,{...migrations[0],sha256:'0'.repeat(64)}),
    {code:'DB_LEGACY_V2_BASELINE_CHANGED'})
})
test('legacy adoption rejects changed defaults, checks, indexes and unknown executable/schema objects',()=>{
  const changes=[
    x=>{x.columns[0].default='42'},
    x=>{x.columns[0].type='integer'},
    x=>{x.columns[0].notNull=false},
    x=>x.columns.push({...x.columns[0],name:'unexpected'}),
    x=>{x.constraints[0].definition='CHECK (true)'},
    x=>{x.constraints[0].validated=false},
    x=>{x.constraints=x.constraints.filter(c=>c.type!=='f')},
    x=>{x.indexes[0].unique=false},
    x=>{x.indexes[0].definition+=' WHERE false'},
    x=>{x.relations[0].rowSecurity=true},
    x=>x.relations.push({...x.relations[0],name:'unexpected'}),
    x=>x.extraObjects.push({kind:'function',schema:'aitab_lite',name:'unexpected'}),
    x=>x.triggers.push({table:'members',name:'unexpected',internal:false}),
    x=>{x.triggers[0].enabled='D'},
    x=>x.types.push({name:'unexpected',type:'d'}),
    x=>x.rules.push({table:'members',name:'unexpected'}),
    x=>x.eventTriggers.push({name:'unexpected',enabled:'O'})
  ]
  for(const change of changes){
    const altered=structuredClone(legacyCatalog);change(altered)
    assert.throws(()=>validateLegacyV2Catalog(altered,migrations[0]),{code:'DB_LEGACY_V2_SCHEMA_MISMATCH'})
  }
})
test('ordinary migrate/status still refuse unmanaged schemas and never silently adopt',async()=>{
  for(const operation of [migrateDatabase,getDatabaseStatus]){
    const pool=fakePool({legacy:true})
    await assert.rejects(operation(options(pool)),{code:'DB_UNMANAGED_SCHEMA'})
    assert.equal(pool.queries.some(q=>q.sql.startsWith('CREATE TABLE')),false)
    assert.equal(pool.state.rows.length,0)
  }
})
test('explicit adoption records the verified baseline without replaying base DDL and commits later migrations',async()=>{
  const pool=fakePool({legacy:true})
  const result=await adoptLegacyV2Database(options(pool))
  assert.deepEqual(result.applied,migrations.slice(1).map(m=>m.version))
  assert.deepEqual(result.adopted,[2])
  assert.deepEqual(result.alreadyApplied,[])
  assert.equal(result.baseline.schemaSha256,LEGACY_V2_CATALOG_SHA256)
  assert.equal(pool.queries.some(q=>q.sql===migrations[0].sql),false)
  assert.equal(pool.queries.filter(q=>q.sql.startsWith('LOCK TABLE ')).length,1)
  assert.equal(pool.state.rows.length,migrations.length)
  assert.equal(pool.queries.at(-1).sql,'COMMIT')
  assert.deepEqual(await migrateDatabase(options(pool)),{applied:[],alreadyApplied:migrations.map(m=>m.version)})
})
test('explicit adoption refuses fresh or already managed databases',async()=>{
  for(const pool of [fakePool(),fakePool({initialized:true,rows:history()})]){
    await assert.rejects(adoptLegacyV2Database(options(pool)),{code:'DB_LEGACY_V2_REQUIRED'})
    assert.equal(pool.queries.some(q=>q.sql.startsWith('CREATE TABLE')),false)
  }
})
test('adoption verifies the exact single version marker and declared ACL beneficiaries before a ledger write',async()=>{
  for(const versions of [[],[{version:3}],[{version:2},{version:3}]]){
    const pool=fakePool({legacy:true,versions})
    await assert.rejects(adoptLegacyV2Database(options(pool)),{code:'DB_LEGACY_V2_VERSION_INVALID'})
    assert.equal(pool.state.rows.length,0)
  }
  const pool=fakePool({legacy:true,unsafePrivileges:true})
  await assert.rejects(adoptLegacyV2Database(options(pool)),{code:'DB_LEGACY_V2_PRIVILEGES_UNEXPECTED'})
  assert.equal(pool.queries.some(q=>q.sql.startsWith('CREATE TABLE')),false)
})
test('adoption rolls back the ledger and all later migrations if an upgrade step fails',async()=>{
  const pool=fakePool({legacy:true,failAt:sql=>sql===migrations[6].sql})
  await assert.rejects(adoptLegacyV2Database(options(pool)),{code:'XX000'})
  assert.equal(pool.state.legacy,true)
  assert.equal(pool.state.rows.length,0)
  assert.equal(pool.queries.at(-1).sql,'ROLLBACK')
  assert.equal(pool.released,1)
})
test('management TLS identity override verifies its SAN while preserving loopback TCP and CA validation',()=>{
  const base={databaseUrl:`postgres://manager:${testPgPasswordUrl}@127.0.0.1:55444/${database}`}
  const cert={subjectaltname:'DNS:database.example.test',subject:{CN:'unrelated.example.test'}}
  const result=buildMigrationPoolOptions({...base,tlsName:'database.example.test'},database)
  assert.equal(result.host,'127.0.0.1')
  assert.equal(result.ssl.rejectUnauthorized,true)
  assert.equal(result.ssl.checkServerIdentity('127.0.0.1',cert),undefined)
  assert.equal(result.ssl.checkServerIdentity('127.0.0.1',{subjectaltname:'DNS:wrong.example.test'}).code,'ERR_TLS_CERT_ALTNAME_INVALID')
  assert.equal(buildMigrationPoolOptions(base,database).ssl.checkServerIdentity('127.0.0.1',cert).code,'ERR_TLS_CERT_ALTNAME_INVALID')
  for(const tlsName of ['',null,'https://database.example.test','name:5432','*.example.test','bad name','[::1]']){
    assert.throws(()=>buildMigrationPoolOptions({...base,tlsName},database),{code:'DB_CONFIG_INVALID'})
  }
})
test('the explicit adoption CLI accepts the same private TLS identity configuration and reports no credentials',async()=>{
  let pool,received
  class LegacyPool {constructor(config){received=config;pool=fakePool({legacy:true});return pool}}
  const out=[],errors=[]
  const result=await runDatabaseCli(['adopt-v2','--database',database,'--owner-role',ownerRole,'--runtime-role',runtimeRole],{
    Pool:LegacyPool,env:{
      DDLI_LITE_MIGRATION_DATABASE_URL:`postgres://manager:${testPgPasswordUrl}@127.0.0.1/${database}`,
      DDLI_LITE_MIGRATION_DB_TLS_NAME:'database.example.test'
    },stdout:x=>out.push(x),stderr:x=>errors.push(x)
  })
  assert.equal(result,0)
  assert.deepEqual(JSON.parse(out[0]).adopted,[2])
  assert.equal(pool.ended,1)
  assert.equal(received.host,'127.0.0.1')
  assert.equal(errors.length,0)
  assert.equal(out.join('').includes('synthetic-secret'),false)
})

