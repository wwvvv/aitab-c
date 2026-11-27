// Real PostgreSQL 18 adoption contract. Only the labelled local test fixture is accepted.
import test, {after} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {randomBytes,createHash} from 'node:crypto'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import pg from 'pg'
import bcrypt from 'bcryptjs'
import {loadDatabaseMigrations,migrateDatabase,adoptLegacyV2Database,getDatabaseStatus,bootstrapFirstAdministrator} from '../src/cloud-database.mjs'
import {readLegacyV2Catalog,validateLegacyV2Catalog,LEGACY_V2_TABLES} from '../src/legacy-v2-schema.mjs'
import {createAuth} from '../src/auth.mjs'

const root=fileURLToPath(new URL('../../../../',import.meta.url))
const fixturePath=process.env.DDLI_LITE_LEGACY_FIXTURE
if(!fixturePath || !path.resolve(fixturePath).startsWith(path.join(root,'runtime','cloud-check-')) ||
   path.basename(fixturePath)!=='fixture.json') throw Error('EXPLICIT_ISOLATED_LEGACY_FIXTURE_REQUIRED')
const fixture=JSON.parse(await readFile(fixturePath,'utf8'))
assert.match(fixture.container,/^ddlitab-cloud-check-[0-9]{14}-[a-f0-9]{6}$/)
const inspection=spawnSync('docker',['inspect',fixture.container],{encoding:'utf8',timeout:15000})
if(inspection.status!==0) throw Error('LEGACY_FIXTURE_INSPECT_FAILED')
const container=JSON.parse(inspection.stdout)[0]
assert.equal(container.Config.Labels.project,'ddlitab-cloud-isolated-check')
assert.ok(container.Mounts.some(mount=>mount.Name===fixture.volume))
const mapping=container.NetworkSettings.Ports['5432/tcp'][0]
assert.equal(mapping.HostIp,'127.0.0.1')
const options={host:'127.0.0.1',port:Number(mapping.HostPort),user:'postgres',password:fixture.password,
  database:fixture.database,ssl:{ca:fixture.ca,rejectUnauthorized:true},max:1,statement_timeout:30000}
const control=new pg.Pool(options),pools=[],databases=[]
const suffix=randomBytes(5).toString('hex'),ownerRole='ddli_owner_adopt_'+suffix,
  runtimeRole='ddli_runtime_adopt_'+suffix,otherRole='ddli_other_adopt_'+suffix
const runtimePassword=randomBytes(32).toString('hex'),legacyPassword=randomBytes(24).toString('hex')
const migrations=await loadDatabaseMigrations()
const report={startedAt:new Date().toISOString(),container:fixture.container,passed:false,checks:[],databases:[]}
let rolesCreated=false
async function fresh(label) {
  const database='ddli_lite_adopt_'+suffix+'_'+label
  await control.query('CREATE DATABASE '+database+' OWNER '+ownerRole)
  databases.push(database)
  const pool=new pg.Pool({...options,database});pools.push(pool)
  const client=await pool.connect()
  try{
    await client.query('BEGIN')
    await client.query('SET LOCAL ROLE '+ownerRole)
    await client.query(migrations[0].sql)
    await client.query('REVOKE ALL ON DATABASE '+database+' FROM PUBLIC')
    await client.query('GRANT CONNECT ON DATABASE '+database+' TO '+runtimeRole)
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC')
    await client.query('GRANT USAGE ON SCHEMA aitab_lite TO '+runtimeRole)
    await client.query('GRANT SELECT ON ALL TABLES IN SCHEMA aitab_lite TO '+runtimeRole)
    await client.query('GRANT UPDATE(disabled) ON aitab_lite.members TO '+runtimeRole)
    await client.query('GRANT UPDATE(revoked),INSERT ON aitab_lite.sessions TO '+runtimeRole)
    await client.query('GRANT INSERT,UPDATE,DELETE ON aitab_lite.login_buckets TO '+runtimeRole)
    await client.query('GRANT INSERT,UPDATE ON aitab_lite.documents TO '+runtimeRole)
    await client.query('COMMIT')
  }catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
  report.databases.push(database)
  return {pool,database,ownerRole,runtimeRole,migrations}
}
async function catalog(pool) {
  const client=await pool.connect()
  try{
    await client.query('BEGIN READ ONLY')
    await client.query('SET LOCAL search_path=pg_catalog')
    const result=await readLegacyV2Catalog(client)
    await client.query('ROLLBACK')
    return result
  }finally{client.release()}
}
async function digest(pool) {
  const result={}
  for(const name of LEGACY_V2_TABLES){
    const {rows}=await pool.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')
    result[name]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')}
  }
  return result
}
async function absentLedger(pool) {
  assert.equal((await pool.query("SELECT to_regclass('aitab_lite.schema_migrations') AS ledger")).rows[0].ledger,null)
}
after(async()=>{
  for(const pool of pools)await pool.end()
  for(const database of databases)await control.query('DROP DATABASE '+database)
  if(rolesCreated)for(const role of [runtimeRole,otherRole,ownerRole])await control.query('DROP ROLE '+role)
  await control.end()
  report.finishedAt=new Date().toISOString()
  report.fixtureRetained=true
  report.syntheticTestDatabasesRemoved=true
  await writeFile(path.join(root,'artifacts','legacy-v2-adoption-postgres-20261104.json'),JSON.stringify(report,null,2)+'\n')
})

test('verified legacy v2 adoption on real isolated PG18',async t=>{
  await control.query('CREATE ROLE '+ownerRole+' NOLOGIN')
  await control.query('CREATE ROLE '+runtimeRole+" LOGIN PASSWORD '"+runtimePassword+"'")
  await control.query('CREATE ROLE '+otherRole+' NOLOGIN')
  rolesCreated=true
  await t.test('default migration rejects an untracked v2 database',async()=>{
    const target=await fresh('guard')
    await assert.rejects(migrateDatabase(target),{code:'DB_UNMANAGED_SCHEMA'})
    await absentLedger(target.pool)
    validateLegacyV2Catalog(await catalog(target.pool),migrations[0])
    report.checks.push('ordinary migrate leaves an unmanaged v2 schema unchanged')
  })
  const mutations=[
    ['default',"ALTER TABLE aitab_lite.members ALTER COLUMN disabled SET DEFAULT true",'DB_LEGACY_V2_SCHEMA_MISMATCH'],
    ['constraint',"ALTER TABLE aitab_lite.members DROP CONSTRAINT members_id_check; ALTER TABLE aitab_lite.members ADD CONSTRAINT members_id_check CHECK (length(id)>0)",'DB_LEGACY_V2_SCHEMA_MISMATCH'],
    ['index',"DROP INDEX aitab_lite.sessions_member_id_idx",'DB_LEGACY_V2_SCHEMA_MISMATCH'],
    ['unknown',"CREATE FUNCTION aitab_lite.unexpected() RETURNS integer LANGUAGE sql IMMUTABLE AS $$SELECT 1$$",'DB_LEGACY_V2_SCHEMA_MISMATCH'],
    ['acl','GRANT SELECT ON aitab_lite.members TO '+otherRole,'DB_LEGACY_V2_PRIVILEGES_UNEXPECTED'],
    ['schema_ddl','GRANT CREATE ON SCHEMA public TO '+runtimeRole,'DB_LEGACY_V2_PRIVILEGES_UNEXPECTED'],
    ['database_ddl',target=>'GRANT CREATE ON DATABASE '+target.database+' TO '+runtimeRole,'DB_LEGACY_V2_PRIVILEGES_UNEXPECTED'],
    ['version','DELETE FROM aitab_lite.schema_version','DB_LEGACY_V2_VERSION_INVALID']
  ]
  for(const [label,sql,code] of mutations)await t.test('refuses '+label+' drift before recording any baseline',async()=>{
    const target=await fresh(label)
    await target.pool.query(typeof sql==='function' ? sql(target) : sql)
    await assert.rejects(adoptLegacyV2Database(target),{code})
    await absentLedger(target.pool)
    assert.equal((await target.pool.query("SELECT to_regclass('aitab_lite.administrators') AS value")).rows[0].value,null)
    report.checks.push('rejected '+label+' drift without ledger or new tables')
  })
  await t.test('a later migration failure rolls back adoption and every new object',async()=>{
    const target=await fresh('rollback'),before=await digest(target.pool)
    const broken=migrations.map(item=>item.version===9 ? {...item,sql:item.sql+'\nSELECT 1/0;'} : item)
    await assert.rejects(adoptLegacyV2Database({...target,migrations:broken}),{code:'22012'})
    await absentLedger(target.pool)
    validateLegacyV2Catalog(await catalog(target.pool),migrations[0])
    assert.deepEqual(await digest(target.pool),before)
    report.checks.push('real transaction rollback preserves all v2 data and schema')
  })
  await t.test('successful adoption preserves legacy data, old login and least privileges, without promoting old members',async()=>{
    const target=await fresh('success'),{pool,database}=target
    await pool.query('INSERT INTO aitab_lite.members(id,username,password_hash,nickname) VALUES($1,$2,$3,$4)',
      ['legacy-fixture-member','legacy_user',await bcrypt.hash(legacyPassword,12),'Fixture'])
    await pool.query("INSERT INTO aitab_lite.sessions(token_hash,member_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      ['a'.repeat(64),'legacy-fixture-member'])
    await pool.query("INSERT INTO aitab_lite.login_buckets(key,window_start,attempts) VALUES('global',now(),1)")
    await pool.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES($1,'apps',1,$2::jsonb)",
      ['legacy-fixture-member',JSON.stringify({apps:[]})])
    const before=await digest(pool),result=await adoptLegacyV2Database(target)
    assert.deepEqual(result.adopted,[2]);assert.deepEqual(result.applied,[3,4,5,6,7,8,9,10])
    assert.deepEqual(await digest(pool),before)
    assert.deepEqual((await pool.query('SELECT version FROM aitab_lite.schema_version')).rows,[{version:2}])
    assert.equal((await getDatabaseStatus(target)).ready,true)
    assert.deepEqual(await migrateDatabase(target),{applied:[],alreadyApplied:[2,3,4,5,6,7,8,9,10]})
    const runtime=new pg.Pool({...options,database,user:runtimeRole,password:runtimePassword});pools.push(runtime)
    const auth=createAuth({pool:runtime}),login=await auth.login('legacy_user',legacyPassword)
    assert.ok(await auth.session(login.token))
    await assert.rejects(runtime.query('CREATE TABLE aitab_lite.denied(id int)'),{code:'42501'})
    await assert.rejects(runtime.query('TRUNCATE aitab_lite.members CASCADE'),{code:'42501'})
    await assert.rejects(runtime.query("UPDATE aitab_lite.members SET username='forbidden'"),{code:'42501'})
    const permissions=(await pool.query(
      "SELECT has_table_privilege($1,'aitab_lite.members','INSERT') AS insert,"+
      "has_column_privilege($1,'aitab_lite.members','password_hash','UPDATE') AS password_update,"+
      "has_table_privilege($1,'aitab_lite.administrators','INSERT') AS admin_insert",[runtimeRole])).rows[0]
    assert.deepEqual(permissions,{insert:true,password_update:true,admin_insert:false})
    assert.equal((await pool.query('SELECT count(*)::integer AS count FROM aitab_lite.administrators')).rows[0].count,0)
    await bootstrapFirstAdministrator({...target,username:'new_admin',password:randomBytes(24).toString('hex')})
    assert.equal((await pool.query('SELECT EXISTS(SELECT 1 FROM aitab_lite.administrators WHERE member_id=$1) AS promoted',
      ['legacy-fixture-member'])).rows[0].promoted,false)
    report.preservedLegacyData=before
    report.applied=result
    report.checks.push('all five legacy table digests unchanged at commit; old login still works; runtime permissions bounded; old member not promoted')
  })
  report.passed=report.checks.length===11
})
