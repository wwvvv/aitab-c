// Real PG18 contract; use only the existing labelled local TLS test fixture.
import test, {after} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import pg from 'pg'
import bcrypt from 'bcryptjs'
import {loadDatabaseMigrations,migrateDatabase} from '../src/cloud-database.mjs'
import {createAuth} from '../src/auth.mjs'
import {createAuthHandler} from '../src/auth-handler.mjs'
import {buildConfig} from '../src/config.mjs'

const root=fileURLToPath(new URL('../../../../',import.meta.url))
const fixturePath=process.env.DDLI_LITE_PASSWORD_FIXTURE
if(!fixturePath || !path.resolve(fixturePath).startsWith(path.join(root,'runtime','cloud-check-')) ||
   path.basename(fixturePath)!=='fixture.json')throw Error('EXPLICIT_ISOLATED_PASSWORD_FIXTURE_REQUIRED')
// Optional handoff uses a pre-created private file beside the existing test fixture.
const statePath=process.env.DDLI_LITE_PASSWORD_STATE
if(statePath && (path.dirname(path.resolve(statePath))!==path.dirname(path.resolve(fixturePath)) ||
   !statePath.endsWith('.private.json')))throw Error('PASSWORD_STATE_MUST_BE_IN_TEST_PRIVATE_DIRECTORY')
const fixture=JSON.parse(await readFile(fixturePath,'utf8'))
assert.match(fixture.container,/^ddlitab-cloud-check-[0-9]{14}-[a-f0-9]{6}$/)
const inspection=spawnSync('docker',['inspect',fixture.container],{encoding:'utf8',timeout:15000})
if(inspection.status!==0)throw Error('PASSWORD_FIXTURE_INSPECT_FAILED')
const container=JSON.parse(inspection.stdout)[0]
assert.equal(container.Config.Labels.project,'ddlitab-cloud-isolated-check')
assert.ok(container.Mounts.some(mount=>mount.Name===fixture.volume))
const mapping=container.NetworkSettings.Ports['5432/tcp'][0]
assert.equal(mapping.HostIp,'127.0.0.1')
const options={host:'127.0.0.1',port:Number(mapping.HostPort),user:'postgres',password:fixture.password,
  database:fixture.database,ssl:{ca:fixture.ca,rejectUnauthorized:true},max:2,statement_timeout:15000}
const control=new pg.Pool(options),pools=[],roles=[]
const suffix=randomBytes(5).toString('hex'),database='ddli_lite_password_'+suffix,
  ownerRole='ddli_password_owner_'+suffix,runtimeRole='ddli_password_runtime_'+suffix
let createdDatabase=false,retainedState
after(async()=>{
  try{
    for(const pool of pools)await pool.end()
    if(statePath){
      if(retainedState)await writeFile(statePath,JSON.stringify(retainedState,null,2)+'\n',{flag:'r+'})
    }else{
      if(createdDatabase)await control.query('DROP DATABASE '+database)
      for(const role of roles.reverse())await control.query('DROP ROLE '+role)
    }
  }finally{await control.end()}
})

test('administrator self-password change on real isolated PostgreSQL 18',async t=>{
  const runtimePassword=randomBytes(32).toString('hex'),
    originalPassword=randomBytes(24).toString('base64url'),nextPassword=randomBytes(24).toString('base64url')
  const databaseUrl=new URL('postgresql://127.0.0.1:'+options.port+'/'+database)
  databaseUrl.username=runtimeRole;databaseUrl.password=runtimePassword
  retainedState={createdAt:new Date().toISOString(),fixturePath,container:fixture.container,database,ownerRole,runtimeRole,
    admin:{username:'password-admin',password:originalPassword},ordinary:{username:'password-member',password:originalPassword},
    env:{DDLI_LITE_MODE:'api',DDLI_LITE_ORIGIN:'https://web.ddli.cn',DDLI_API_ORIGIN:'https://tabapi.ddli.cn',
      DDLI_LITE_DATABASE_URL:databaseUrl.href,DDLI_LITE_DB_CA:fixture.ca,DDLI_LITE_DB_TLS_NAME:'127.0.0.1',
      DDLI_LITE_DB_POOL_MAX:'2',DDLI_LITE_CSRF_SECRET:randomBytes(32).toString('hex'),
      DDLI_SERVICE_KEY:randomBytes(32).toString('hex')}}
  await control.query('CREATE ROLE '+ownerRole+' NOLOGIN');roles.push(ownerRole)
  await control.query('CREATE ROLE '+runtimeRole+" LOGIN PASSWORD '"+runtimePassword+"'");roles.push(runtimeRole)
  await control.query('CREATE DATABASE '+database+' OWNER '+ownerRole);createdDatabase=true
  const management=new pg.Pool({...options,database});pools.push(management)
  await migrateDatabase({pool:management,database,ownerRole,runtimeRole,migrations:await loadDatabaseMigrations()})
  const pool=new pg.Pool({...buildConfig(retainedState.env).poolOptions,max:4});pools.push(pool)
  assert.equal((await pool.query('SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()')).rows[0].ssl,true)
  const initialHash=await bcrypt.hash(originalPassword,12)
  for(const id of ['password-admin','password-member'])
    await management.query('INSERT INTO aitab_lite.members(id,username,password_hash,nickname) VALUES($1,$1,$2,$1)',[id,initialHash])
  await management.query("INSERT INTO aitab_lite.administrators(member_id) VALUES('password-admin')")
  await management.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES('password-member','desktop',1,$1)",
    [{schemaVersion:1,navConfig:[],baseConfig:{}}])
  const origin=retainedState.env.DDLI_LITE_ORIGIN,csrfSecret=retainedState.env.DDLI_LITE_CSRF_SECRET
  const auth=createAuth({pool}),handler=createAuthHandler({auth,origin,csrfSecret})
  async function request(route,{method='GET',session,body,csrf=true,handle=handler}={}){
    const response=await handle(new Request(origin+route,{method,headers:{
      origin,'x-dtab-client':'newtab-v1',
      ...(body!==undefined?{'content-type':'application/json'}:{}),
      ...(session?{cookie:session.cookie}:{}),
      ...(session&&csrf?{'x-dtab-csrf':session.csrf}:{}),
    },...(body!==undefined?{body:JSON.stringify(body)}:{})}))
    return {status:response.status,headers:response.headers,body:await response.json()}
  }
  async function login(username,password){
    const result=await request('/dtab/auth/login',{method:'POST',body:{username,password}})
    assert.equal(result.status,200,'fixture login should succeed')
    return {cookie:result.headers.get('set-cookie').split(';')[0],csrf:result.body.data.csrfToken}
  }
  async function snapshot(){
    const state={}
    for(const table of ['members','sessions','documents','administrators'])
      state[table]=(await management.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+table+' t ORDER BY to_jsonb(t)::text')).rows
    return state
  }
  const first=await login('password-admin',originalPassword),second=await login('password-admin',originalPassword),
    member=await login('password-member',originalPassword)
  let current
  await t.test('wrong current password, invalid new password, CSRF and non-admin requests preserve credentials and sessions',async()=>{
    const before=await snapshot()
    const input={currentPassword:originalPassword,newPassword:nextPassword}
    for(const [session,body,csrf,status] of [
      [first,{...input,currentPassword:'incorrect-fixture-password'},true,400],
      [first,{...input,newPassword:'short'},true,400],
      [first,input,false,403],
      [member,input,true,403],
      [undefined,input,true,401],
    ]){
      const result=await request('/dtab/auth/password',{method:'POST',session,body,csrf})
      assert.equal(result.status,status)
      assert.equal(result.headers.get('set-cookie'),null)
      if(status===400)assert.equal(result.body.msg,'当前密码不正确，或新密码不符合要求')
      assert.ok(isDeepStrictEqual(await snapshot(),before),'only rate-attempt counters may change on rejection')
    }
  })
  await t.test('success changes only the actor and revokes all old sessions before a new-password login',async()=>{
    const before=await snapshot()
    const result=await request('/dtab/auth/password',{method:'POST',session:first,
      body:{currentPassword:originalPassword,newPassword:nextPassword}})
    assert.equal(result.status,200)
    retainedState.admin.password=nextPassword
    assert.deepEqual(result.body,{code:200,data:{authenticated:false}})
    assert.equal(result.headers.get('set-cookie'),'ddli_web_token=; HttpOnly; SameSite=Strict; Path=/dtab; Max-Age=0; Secure')
    for(const session of [first,second])assert.equal((await request('/dtab/auth/session',{session})).status,401)
    assert.equal((await request('/dtab/auth/session',{session:member})).status,200)
    assert.equal((await management.query("SELECT 1 FROM aitab_lite.sessions WHERE member_id='password-admin' AND NOT revoked")).rowCount,0)
    const hash=(await management.query("SELECT password_hash FROM aitab_lite.members WHERE id='password-admin'")).rows[0].password_hash
    assert.equal(bcrypt.getRounds(hash),12)
    assert.equal(await bcrypt.compare(nextPassword,hash),true)
    assert.equal(await bcrypt.compare(originalPassword,hash),false)
    const after=await snapshot()
    assert.ok(isDeepStrictEqual(after.documents,before.documents),'existing desktop must remain unchanged')
    assert.ok(isDeepStrictEqual(after.administrators,before.administrators),'administrator membership must remain unchanged')
    assert.ok(isDeepStrictEqual(after.members.find(x=>x.row.id==='password-member'),before.members.find(x=>x.row.id==='password-member')),'other member must remain unchanged')
    assert.equal((await request('/dtab/auth/login',{method:'POST',body:{username:'password-admin',password:originalPassword}})).status,401)
    current=await login('password-admin',nextPassword)
    assert.equal((await request('/dtab/auth/session',{session:current})).status,200)
  })
  await t.test('failure between hash update and session revocation rolls both writes back',async()=>{
    const before=await snapshot();let injected=false
    const failingPool={
      query:(...args)=>pool.query(...args),
      async connect(){
        const db=await pool.connect()
        return {query(sql,params){
          if(sql.startsWith('UPDATE aitab_lite.sessions SET revoked=true')){
            injected=true;throw Error('fixture-session-revocation-failure')
          }
          return db.query(sql,params)
        },release:()=>db.release()}
      },
    }
    const failingHandler=createAuthHandler({auth:createAuth({pool:failingPool}),origin,csrfSecret})
    const result=await request('/dtab/auth/password',{method:'POST',session:current,handle:failingHandler,
      body:{currentPassword:nextPassword,newPassword:randomBytes(24).toString('base64url')}})
    assert.equal(injected,true)
    assert.equal(result.status,502);assert.equal(result.headers.get('set-cookie'),null)
    assert.ok(isDeepStrictEqual(await snapshot(),before),'credential and session writes must roll back together')
    assert.equal((await request('/dtab/auth/session',{session:current})).status,200)
  })
  await t.test('profile avatar and self deletion preserve other accounts',async()=>{
    const avatar='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
    const profile=await request('/dtab/auth/profile',{method:'POST',session:member,body:{avatar}})
    assert.equal(profile.status,200);assert.equal(profile.body.data.user.avatar,avatar)
    assert.equal((await request('/dtab/auth/session',{session:member})).body.data.user.avatar,avatar)
    assert.equal((await request('/dtab/auth/profile',{method:'POST',session:member,body:{avatar,userId:'password-admin'}})).status,400)
    assert.equal((await request('/dtab/auth/delete-account',{method:'POST',session:member,csrf:false,body:{currentPassword:originalPassword}})).status,403)
    assert.equal((await request('/dtab/auth/delete-account',{method:'POST',session:current,body:{currentPassword:nextPassword}})).status,403)
    assert.equal((await request('/dtab/auth/delete-account',{method:'POST',session:member,body:{currentPassword:'wrong'}})).status,400)
    const deleted=await request('/dtab/auth/delete-account',{method:'POST',session:member,body:{currentPassword:originalPassword}})
    assert.equal(deleted.status,200)
    assert.equal((await request('/dtab/auth/session',{session:member})).status,401)
    assert.equal((await request('/dtab/auth/session',{session:current})).status,200)
    assert.equal((await management.query("SELECT 1 FROM aitab_lite.documents WHERE owner_id='password-member'")).rowCount,0)
  })
})
