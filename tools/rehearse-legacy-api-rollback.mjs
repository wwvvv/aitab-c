#!/usr/bin/env node
// One-off rollback rehearsal in ddli-independent-api:20261029 only.
// Mount the clone's private directory read-only at /upgrade. Never run serve-vps-api.
import {open,readFile,realpath} from 'node:fs/promises'
import {constants} from 'node:fs'
import {createRequire} from 'node:module'
import {createHash,randomBytes,randomUUID,X509Certificate} from 'node:crypto'
import {checkServerIdentity} from 'node:tls'
import {isIP} from 'node:net'
import http from 'node:http'

const DATABASE='ddli_lite_preview',DB_PORT=15440,API_PORT=38285
const SITE='https://web.ddli.cn',API='https://tabapi.ddli.cn',USERNAME='upgrade_rollback'
const ROOT='/app/webos/ddli-lite'
const pinned={
  'src/runtime.mjs':'39dc9c252fe47d31564acdfa4fd5c564b4d782abab1cdd24d7a99b828a42b5a7',
  'src/api-server.mjs':'23739d01c9d93dd24c65fd6011770c0824d5c309db4166cabbe9343180670794',
  'src/auth.mjs':'c0d9ef52da83a62660ce667a0560e250a7a10c2cc757af0cac4972d4b709e5df',
  'src/config.mjs':'4c97c7f9299981287e4614f4882d73b825966d132d290de218739628132258a7',
  'src/documents.mjs':'e5fd7bd4e94eb288363afacacdc2bb72787562f56fcfe5c329ca9d1fa5565cd7',
  'src/handler.mjs':'8c643007a230638f2b58f4de66a980509519d5958c2c870815b4a5219424324b',
  'src/native.mjs':'ea7a4c7c0129781dae87dc4a6afc2dcaae77bb4dbd0db9a2418c5328dfb63714',
  'src/template.mjs':'8cbb6c8725ad09eedb92040856a21004b01e33f576881a56b6f866e4bd03d73b',
  'src/service-auth.mjs':'8e1650ccccb7418d3142ffdbe877be2a04cf9929148651ca2a30450ac957f1c4'
}
const report={startedAt:new Date().toISOString(),passed:false,phase:'guards',
  scope:{oldEntrypointExecuted:false,oldRuntimePinned:true,productionEndpointAllowed:false,
    databaseEndpoint:'127.0.0.1:15440',apiEndpoint:'127.0.0.1:38285',syntheticAccountOnly:true},
  checks:[],requests:[],cleanup:{serverClosed:false,syntheticAccountRemoved:false}}
const fail=code=>{throw Object.assign(new Error(code),{code})}
const ensure=(value,code)=>{if(!value)fail(code)}
// PostgreSQL jsonb preserves values and array order, but may reorder object keys.
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?
  Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value
const digest=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
let management,runtime,server,created=false,memberId,preservedBefore,ledgerBefore
async function privateJson(file){
  ensure(file.startsWith('/upgrade/')&&await realpath(file)===file,'REHEARSAL_PRIVATE_PATH_REQUIRED')
  const handle=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW)
  try{
    const stat=await handle.stat()
    ensure(stat.isFile()&&stat.size>0&&stat.size<1048576&&(stat.mode&0o077)===0,'REHEARSAL_PRIVATE_MODE_REQUIRED')
    return JSON.parse(await handle.readFile('utf8'))
  }finally{await handle.close()}
}
function urlOptions(value,user){
  const url=new URL(value)
  ensure(['postgres:','postgresql:'].includes(url.protocol)&&!url.search&&!url.hash&&
    url.hostname==='127.0.0.1'&&Number(url.port)===DB_PORT&&
    decodeURIComponent(url.pathname.slice(1))===DATABASE&&decodeURIComponent(url.username)===user&&
    !!url.password,'REHEARSAL_CLONE_ENDPOINT_REQUIRED')
  return {host:'127.0.0.1',port:DB_PORT,database:DATABASE,user,password:decodeURIComponent(url.password)}
}
function identity(value){
  ensure(typeof value==='string'&&value.length>0&&value.length<=253&&!/[%\[\]\s]/.test(value)&&
    (isIP(value)||!/^[0-9.]+$/.test(value)&&value.split('.').every(x=>/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(x))),
    'REHEARSAL_TLS_IDENTITY_REQUIRED')
  return value
}
function ssl(ca,name){
  ensure(typeof ca==='string'&&ca.length<262144&&/^\s*-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(ca),
    'REHEARSAL_CA_REQUIRED')
  return {ca,rejectUnauthorized:true,checkServerIdentity:(_host,certificate)=>{
    if(isIP(name)!==6)return checkServerIdentity(name,certificate)
    try{if(new X509Certificate(certificate.raw).checkIP(name))return undefined}catch{}
    return Object.assign(new Error('Certificate identity mismatch'),{code:'ERR_TLS_CERT_ALTNAME_INVALID'})
  }}
}
async function unchangedData(){
  const result={}
  for(const [table,column] of [['members','id'],['documents','owner_id'],['sessions','member_id']]){
    const {rows:[row]}=await management.query(
      "SELECT count(*)::integer AS count,md5(COALESCE(string_agg(to_jsonb(t)::text,E'\\n' ORDER BY to_jsonb(t)::text),'')) AS digest "+
      'FROM aitab_lite.'+table+' t WHERE '+column+'<>$1',[memberId])
    result[table]=row
  }
  return result
}
async function ledger(){
  const versions=(await management.query('SELECT version FROM aitab_lite.schema_version ORDER BY version')).rows
  const rows=(await management.query('SELECT version,filename,sha256 FROM aitab_lite.schema_migrations ORDER BY version')).rows
  ensure(versions.length===1&&versions[0].version===2&&JSON.stringify(rows.map(x=>x.version))==='[2,3,4,5,6,7,8,9,10]',
    'REHEARSAL_UPGRADED_SCHEMA_REQUIRED')
  return rows
}
try{
  ensure(process.platform==='linux'&&process.argv.length===2,'REHEARSAL_OLD_LINUX_IMAGE_REQUIRED')
  for(const [file,hash] of Object.entries(pinned)){
    ensure(createHash('sha256').update(await readFile(ROOT+'/'+file)).digest('hex')===hash,'REHEARSAL_OLD_IMAGE_SOURCE_MISMATCH')
  }
  const api=await privateJson('/upgrade/api-config.private.json')
  const migration=await privateJson('/upgrade/migration-config.private.json')
  ensure(api.DDLI_LITE_ORIGIN===SITE&&api.DDLI_API_ORIGIN===API&&api.DDLI_LITE_MODE==='api','REHEARSAL_ORIGIN_REQUIRED')
  ensure(typeof api.DDLI_LITE_CSRF_SECRET==='string'&&api.DDLI_LITE_CSRF_SECRET.length>=32&&
    /^[a-f0-9]{64}$/.test(api.DDLI_SERVICE_KEY||''),'REHEARSAL_AUTH_CONFIG_REQUIRED')
  const runtimeOptions=urlOptions(api.DDLI_LITE_DATABASE_URL,'ddli_runtime')
  const managementOptions=urlOptions(migration.databaseUrl,'ddli_admin')
  const tlsName=identity(api.DDLI_LITE_DB_TLS_NAME)
  ensure(identity(migration.tlsName)===tlsName,'REHEARSAL_TLS_IDENTITY_MISMATCH')
  const require=createRequire(ROOT+'/scripts/serve-vps-api.mjs'),{Pool}=require('pg'),bcrypt=require('bcryptjs')
  management=new Pool({...managementOptions,ssl:ssl(migration.ca,tlsName),max:1,connectionTimeoutMillis:5000,
    statement_timeout:15000,application_name:'ddli-legacy-rollback-clone-check'})
  report.phase='clone-identity'
  const {rows:[db]}=await management.query(
    "SELECT current_database() AS database,current_user AS role,current_setting('server_version_num')::integer AS version,"+
    "(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS ssl")
  ensure(db.database===DATABASE&&db.role==='ddli_admin'&&Math.floor(db.version/10000)===18&&db.ssl===true,
    'REHEARSAL_CLONE_IDENTITY_MISMATCH')
  ledgerBefore=await ledger()
  memberId='rollback-rehearsal-'+randomUUID()
  preservedBefore=await unchangedData()
  ensure(!(await management.query('SELECT EXISTS(SELECT 1 FROM aitab_lite.members WHERE username=$1) AS present',[USERNAME])).rows[0].present,
    'REHEARSAL_ACCOUNT_ALREADY_EXISTS')
  const password=randomBytes(32).toString('hex')
  await management.query('INSERT INTO aitab_lite.members(id,username,password_hash,nickname) VALUES($1,$2,$3,$4)',
    [memberId,USERNAME,await bcrypt.hash(password,12),'Synthetic rollback rehearsal'])
  created=true
  report.checks.push('upgraded clone, PG18, verified TLS, pinned old modules and separate synthetic account')
  const [{createRuntime},{startApiServer},{loadInitialDesktop},{createTemplate},{signServiceRequest}]=await Promise.all([
    import(ROOT+'/src/runtime.mjs'),import(ROOT+'/src/api-server.mjs'),import(ROOT+'/src/native.mjs'),
    import(ROOT+'/src/template.mjs'),import(ROOT+'/src/service-auth.mjs')
  ])
  // Old buildConfig expects makers + a non-loopback certificate identity. The
  // dedicated adapter changes the TCP destination only to this exact clone.
  const legacyUrl=new URL(api.DDLI_LITE_DATABASE_URL)
  legacyUrl.hostname=isIP(tlsName)===6?'['+tlsName+']':tlsName
  const legacyEnv={DDLI_LITE_MODE:'makers',DDLI_LITE_ORIGIN:SITE,
    DDLI_LITE_DATABASE_URL:legacyUrl.href,DDLI_LITE_CSRF_SECRET:api.DDLI_LITE_CSRF_SECRET,
    DDLI_LITE_DB_CA:api.DDLI_LITE_DB_CA,DDLI_LITE_DB_POOL_MAX:'1'}
  class ClonePool extends Pool {
    constructor(options){
      ensure(options.database===DATABASE&&options.user==='ddli_runtime'&&Number(options.port)===DB_PORT&&
        options.host===tlsName&&options.password===runtimeOptions.password&&options.ssl?.rejectUnauthorized===true,
        'REHEARSAL_RUNTIME_CLONE_GUARD')
      super({...options,...runtimeOptions,ssl:ssl(api.DDLI_LITE_DB_CA,tlsName),max:1,
        application_name:'ddli-old-runtime-upgraded-clone-check'})
    }
  }
  const initialDesktop=await loadInitialDesktop('/app/webos/itab-probe/native-defaults.json')
  report.phase='old-runtime-start'
  runtime=await createRuntime({env:legacyEnv,Pool:ClonePool,initialDesktop})
  server=await startApiServer({runtime,key:api.DDLI_SERVICE_KEY,apiOrigin:API,port:API_PORT,probe:false})
  ensure(server.port===API_PORT,'REHEARSAL_API_PORT_MISMATCH')
  async function call(target,method='GET',body,session=null,{expected=200,signed=true,csrf=true,origin=SITE}={}){
    const bytes=body===undefined?Buffer.alloc(0):Buffer.from(JSON.stringify(body))
    const headers=new Headers({origin,'x-dtab-client':'newtab-v1'})
    if(body!==undefined)headers.set('content-type','application/json')
    if(session){headers.set('cookie',session.cookie);if(csrf)headers.set('x-dtab-csrf',session.csrf)}
    if(signed)for(const [key,value] of Object.entries(signServiceRequest({key:api.DDLI_SERVICE_KEY,method,target,headers,body:bytes})))headers.set(key,value)
    const response=await new Promise((resolve,reject)=>{
      const request=http.request({hostname:'127.0.0.1',port:API_PORT,method,path:target,
        headers:{...Object.fromEntries(headers),host:new URL(API).host},timeout:8000},res=>{
        const chunks=[];let size=0
        res.on('data',chunk=>{size+=chunk.length;if(size>2500000)res.destroy(Object.assign(new Error('Too large'),{code:'REHEARSAL_RESPONSE_LIMIT'}));else chunks.push(chunk)})
        res.on('error',reject)
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString('utf8')}))
      })
      request.on('timeout',()=>request.destroy(Object.assign(new Error('Timeout'),{code:'REHEARSAL_HTTP_TIMEOUT'})))
      request.on('error',reject);request.end(bytes)
    })
    report.requests.push({method,target,status:response.status,expected})
    ensure(response.status===expected,'REHEARSAL_HTTP_STATUS_MISMATCH')
    return {...response,json:response.text?JSON.parse(response.text):null}
  }
  report.phase='old-auth-http'
  await call('/dtab/auth/session','GET',undefined,null,{expected:403,signed:false})
  await call('/dtab/auth/session','GET',undefined,null,{expected:401})
  await call('/dtab/auth/login','POST',{username:USERNAME,password},null,{expected:403,origin:'https://invalid.example.test'})
  const login=await call('/dtab/auth/login','POST',{username:USERNAME,password})
  const setCookie=(login.headers['set-cookie']||[]).find(value=>value.startsWith('ddli_web_token='))
  ensure(setCookie&&['HttpOnly','SameSite=Strict','Path=/dtab','Secure'].every(x=>setCookie.includes(x))&&
    login.json?.data?.authenticated===true,'REHEARSAL_SESSION_COOKIE_INVALID')
  const session={cookie:setCookie.split(';')[0],csrf:login.json.data.csrfToken}
  ensure((await call('/dtab/auth/session','GET',undefined,session)).json?.data?.authenticated===true,'REHEARSAL_SESSION_INVALID')
  report.checks.push('old login/session, exact Origin, HMAC and secure web cookie contract')
  report.phase='old-document-http'
  const desktop=(await call('/dtab/desktop','GET',undefined,session)).json.data
  const written=(await call('/dtab/desktop','PUT',{expectedRevision:desktop.revision,desktop:desktop.desktop},session)).json.data
  ensure(written.revision===desktop.revision+1,'REHEARSAL_DESKTOP_REVISION_INVALID')
  const afterDesktop=(await call('/dtab/desktop','GET',undefined,session)).json.data
  ensure(digest(afterDesktop.desktop)===digest(desktop.desktop),'REHEARSAL_DESKTOP_CONTENT_INVALID')
  const apps=(await call('/dtab/apps','GET',undefined,session)).json.data
  const appsWritten=(await call('/dtab/apps','PUT',{expectedRevision:apps.revision,apps:apps.apps},session)).json.data
  ensure(appsWritten.revision===apps.revision+1,'REHEARSAL_APPS_REVISION_INVALID')
  ensure(digest((await call('/dtab/apps','GET',undefined,session)).json.data.apps)===digest(apps.apps),'REHEARSAL_APPS_CONTENT_INVALID')
  const template=createTemplate(initialDesktop).snapshot(),intent={expectedRevision:written.revision,kind:'icon',
    requestId:randomUUID(),templateVersion:String(template.version),templateContentHash:template.contentHash}
  await call('/dtab/desktop/reset','POST',intent,session,{expected:403,csrf:false})
  const reset=(await call('/dtab/desktop/reset','POST',intent,session)).json.data
  ensure(reset.revision===written.revision+1&&reset.reset?.replayed===false,'REHEARSAL_RESET_INVALID')
  const replay=(await call('/dtab/desktop/reset','POST',intent,session)).json.data
  ensure(replay.revision===reset.revision&&replay.reset?.replayed===true,'REHEARSAL_RESET_REPLAY_INVALID')
  ensure(digest((await call('/dtab/apps','GET',undefined,session)).json.data.apps)===digest(apps.apps),'REHEARSAL_RESET_CHANGED_APPS')
  report.checks.push('old desktop/apps reads and writes; CSRF gate; desktop reset and idempotent replay')
  report.phase='old-logout-http'
  await call('/ddli.cn/probe','GET',undefined,null,{expected:404})
  await call('/dtab/notes/sync','POST',{since:0},session,{expected:404})
  await call('/dtab/admin/users','GET',undefined,session,{expected:404})
  await call('/dtab/auth/logout','POST',undefined,session)
  await call('/dtab/auth/session','GET',undefined,session,{expected:401})
  report.checks.push('old logout revokes session; disabled probe and newer routes stay unavailable')
  ensure(digest(await unchangedData())===digest(preservedBefore),'REHEARSAL_EXISTING_DATA_CHANGED')
  ensure(digest(await ledger())===digest(ledgerBefore),'REHEARSAL_LEDGER_CHANGED')
  report.checks.push('pre-existing members, documents and sessions unchanged; migrated ledger and version2 preserved')
  report.passed=true
}catch(error){
  report.failure={phase:report.phase,code:/^[A-Z0-9_]{2,80}$/.test(error?.code||'')?error.code:'REHEARSAL_FAILED'}
}finally{
  try{if(server)await server.close();report.cleanup.serverClosed=true}catch{report.passed=false;report.cleanup.serverClosed=false}
  try{if(runtime)await runtime.close()}catch{report.passed=false;report.cleanup.runtimeCloseFailed=true}
  if(management&&created){
    try{
      const client=await management.connect()
      try{
        await client.query('BEGIN')
        await client.query('DELETE FROM aitab_lite.sessions WHERE member_id=$1',[memberId])
        await client.query('DELETE FROM aitab_lite.documents WHERE owner_id=$1',[memberId])
        await client.query('DELETE FROM aitab_lite.members WHERE id=$1 AND username=$2',[memberId,USERNAME])
        await client.query('COMMIT')
        report.cleanup.syntheticAccountRemoved=true
      }catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
      ensure(digest(await unchangedData())===digest(preservedBefore),'REHEARSAL_EXISTING_DATA_CHANGED')
    }catch{report.passed=false;report.cleanup.syntheticCleanupFailed=true}
  }
  if(management)await management.end().catch(()=>{report.passed=false;report.cleanup.poolCloseFailed=true})
  report.finishedAt=new Date().toISOString()
  report.limitations=['Old runtime and HTTP modules are exercised with a clone-only adapter; the hardcoded original serve-vps-api entrypoint is not executed.',
    'This proves basic runtime/schema compatibility, not a lossless downgrade after Notes V2 or other new business writes.']
  console.log(JSON.stringify(report))
  process.exitCode=report.passed?0:1
}
