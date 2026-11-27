// Uses only the labelled, newly-created fixture from this project; retains test data.
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import path from 'node:path'
import http from 'node:http'
import {fileURLToPath} from 'node:url'
import {migrateDatabase,bootstrapFirstAdministrator} from '../source/webos/ddli-lite/src/cloud-database.mjs'
import {exportPublicCatalog,importPublicCatalog,catalogTables} from '../source/webos/ddli-lite/src/cloud-catalog.mjs'
import {startDeployment} from '../source/webos/ddli-lite/scripts/serve-vps-api.mjs'
import {startApiServer} from '../source/webos/ddli-lite/src/api-server.mjs'
import {createMakersHandler} from '../source/webos/ddli-lite/src/makers-handler.mjs'
import {preflight,currentSchemaTables} from '../source/webos/ddli-lite/scripts/remote-pg-check.mjs'
import {backupDatabase} from './cloud-backup.mjs'
import {cloudTestCredentials, createFixtureLogin, fixtureDatabaseUrl} from './lib/cloud-test-credentials.mjs'
const {runtimePassword, adminPassword} = cloudTestCredentials(process.env)
const root=fileURLToPath(new URL('..',import.meta.url))
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg'),execute=promisify(execFile)
if(process.argv.length!==4||process.argv[2]!=='--fixture')throw Error('EXPLICIT_FIXTURE_REQUIRED')
const fixtureFile=path.resolve(process.argv[3])
assert.ok(fixtureFile.startsWith(path.join(root,'runtime','cloud-check-'))&&fixtureFile.endsWith(path.sep+'fixture.json'))
const fixture=JSON.parse(await readFile(fixtureFile,'utf8'))
assert.match(fixture.container,/^ddlitab-cloud-check-[0-9]{14}-[a-f0-9]{6}$/)
const runtimeRoot=path.join(root,'runtime'),artifactsRoot=path.join(root,'artifacts')
const within=(parent,child)=>{const rel=path.relative(path.resolve(parent),path.resolve(child));return rel!==''&&rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel)}
assert.ok(within(runtimeRoot,fixture.state),'fixture state must stay under runtime/')
assert.ok(within(artifactsRoot,fixture.artifacts),'fixture artifacts must stay under artifacts/')
const docker=async(args,options={})=>execute('docker',args,{encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024,...options})
const inspected=JSON.parse((await docker(['inspect',fixture.container])).stdout)[0]
assert.equal(inspected.Config.Labels.project,'ddlitab-cloud-isolated-check')
assert.ok(inspected.Mounts.some(mount=>mount.Name===fixture.volume))
assert.equal(inspected.NetworkSettings.Ports['5432/tcp'][0].HostIp,'127.0.0.1')
assert.equal(Number(inspected.NetworkSettings.Ports['5432/tcp'][0].HostPort),fixture.port)
const suffix=randomBytes(5).toString('hex'),database='ddli_lite_cloud_'+suffix,ownerRole='ddli_owner_'+suffix,runtimeRole='ddli_runtime_'+suffix
const adminOptions={host:'127.0.0.1',port:fixture.port,user:'postgres',password:fixture.password,database:fixture.database,ssl:{ca:fixture.ca,rejectUnauthorized:true}}
const control=new Pool(adminOptions),pools=[],checks=[],report={startedAt:new Date().toISOString(),passed:false,container:fixture.container,database,existingDataTouched:false,cloudDeployed:false}
const reportFile=path.join(fixture.artifacts,'integration-'+suffix+'.json')
let service
const pool=options=>{const value=new Pool(options);pools.push(value);return value}
async function fresh(name){
 await control.query('CREATE DATABASE "'+name+'" OWNER "'+ownerRole+'"')
 return pool({...adminOptions,database:name})
}
const digest=async connection=>{
 const tables={}
 for(const name of [...currentSchemaTables,'schema_migrations']){
  const rows=(await connection.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')).rows
  tables[name]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')}
 }
 return tables
}
try{
 await control.query('CREATE ROLE "'+ownerRole+'" NOLOGIN')
 await createFixtureLogin(control, runtimeRole, runtimePassword)
 const admin=await fresh(database)
 const migration=await migrateDatabase({pool:admin,database,ownerRole,runtimeRole})
 assert.deepEqual(migration.applied,[2,3,4,5,6,7,8,9,10])
 const repeated=await migrateDatabase({pool:admin,database,ownerRole,runtimeRole})
 assert.equal(repeated.applied.length,0);assert.equal(repeated.alreadyApplied.length,9)
 checks.push('empty database migration 2–10 and idempotent repeat')
 const password=adminPassword,username='cloudadmin'
 await bootstrapFirstAdministrator({pool:admin,database,ownerRole,username,password})
 await assert.rejects(bootstrapFirstAdministrator({pool:admin,database,ownerRole,username:'secondadmin',password}))
 const env={DDLI_LITE_MODE:'api',DDLI_LITE_ORIGIN:'https://cloud-preview.ddli.test',DDLI_LITE_DATABASE_URL:fixtureDatabaseUrl(runtimeRole,runtimePassword,fixture.port,database),DDLI_LITE_CSRF_SECRET:randomBytes(32).toString('hex'),DDLI_LITE_DB_CA:fixture.ca,DDLI_SERVICE_KEY:randomBytes(32).toString('hex'),DDLI_API_ORIGIN:'https://cloud-api.ddli.test'}
 await writeFile(path.join(fixture.state,'run-'+suffix+'.json'),JSON.stringify({env,username,password,database,ownerRole,runtimeRole},null,2)+'\n',{mode:0o600})
 const readOnly=await preflight(env);assert.equal(readOnly.passed,true,JSON.stringify(readOnly));report.preflight=readOnly
 for(const [table,column] of [['sessions','member_id'],['administrators','member_id'],['schema_version','version']]){
  await admin.query('GRANT UPDATE ('+column+') ON aitab_lite.'+table+' TO "'+runtimeRole+'"')
  assert.equal((await preflight(env)).reason,'RUNTIME_PRIVILEGES_MISMATCH')
  await admin.query('REVOKE UPDATE ('+column+') ON aitab_lite.'+table+' FROM "'+runtimeRole+'"')
 }
 assert.equal((await preflight(env)).passed,true)

 checks.push('restricted runtime role, all current tables and verified TLS preflight')
 const logs=[]
 service=await startDeployment({env,defaults:path.join(root,'source/webos/itab-probe/native-defaults.json'),serverFactory:options=>startApiServer({...options,port:0,logger:event=>logs.push(event)})})
 const api='http://127.0.0.1:'+service.port,site=env.DDLI_LITE_ORIGIN
 assert.equal((await fetch(api+'/healthz')).status,200)
 assert.equal((await fetch(api+'/dtab/desktop',{headers:{host:new URL(env.DDLI_API_ORIGIN).host}})).status,403)
 const makers=createMakersHandler({fetcher:async(url,init)=>{
  const target=new URL(url),headers=new Headers(init.headers);headers.set('host',new URL(env.DDLI_API_ORIGIN).host)
  return new Promise((resolve,reject)=>{
   const request=http.request({hostname:'127.0.0.1',port:service.port,path:target.pathname+target.search,method:init.method,headers:Object.fromEntries(headers),signal:init.signal},response=>{
    const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('error',reject)
    response.on('end',()=>{
     const output=new Headers()
     for(let index=0;index<response.rawHeaders.length;index+=2)output.append(response.rawHeaders[index],response.rawHeaders[index+1])
     resolve(new Response(init.method==='HEAD'||[204,205,304].includes(response.statusCode)?null:Buffer.concat(chunks),{status:response.statusCode,headers:output}))
    })
   });request.on('error',reject);request.end(init.body)
  })
 }})
 const makersEnv={DDLI_LITE_ORIGIN:site,DDLI_SERVICE_KEY:env.DDLI_SERVICE_KEY,DDLI_API_ORIGIN:env.DDLI_API_ORIGIN}
 async function call(route,method='GET',body,session=null){
  const headers=new Headers({origin:site,'x-dtab-client':'newtab-v1'})
  if(body!==undefined)headers.set('content-type','application/json')
  if(session){headers.set('cookie',session.cookie);headers.set('x-dtab-csrf',session.csrf)}
  return makers({env:makersEnv,request:new Request(site+route,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})})})
 }
 async function json(route,method='GET',body,session=null,status=200){
  const response=await call(route,method,body,session)
  assert.equal(response.status,status,method+' '+route)
  return response.json()
 }
 async function login(name,secret){
  const response=await call('/dtab/auth/login','POST',{username:name,password:secret})
  assert.equal(response.status,200,'login')
  return {cookie:response.headers.getSetCookie().find(value=>value.startsWith('ddli_web_token=')).split(';')[0],csrf:(await response.json()).data.csrfToken}
 }
 const account=await login(username,password)
 assert.equal((await json('/dtab/admin/capabilities','GET',undefined,account)).data.notesV2,true)
 for(const route of ['/dtab/admin/websites','/dtab/admin/wallpapers','/dtab/admin/apps','/dtab/admin/capabilities'])assert.equal((await call(route)).status,401)
 assert.equal((await json('/dtab/admin/capabilities','GET',undefined,account)).data.backups.enabled,false)
 for(const kind of ['desktop','apps']){
  const initial=(await json('/dtab/'+kind,'GET',undefined,account)).data
  await json('/dtab/'+kind,'PUT',{expectedRevision:Number(initial.revision),[kind]:initial[kind]},account)
 }
 const note={deviceId:'cloud-fixture',notes:[{action:'add',id:'fixture-note',title:'Fixture',content:'Before snapshot',fixed:false,ct:1,clientSeq:1,version:0}]}
 const pushed=await json('/dtab/notes/push','POST',note,account)
 assert.deepEqual((await json('/dtab/notes/push','POST',note,account)).data,pushed.data)
 const createInput={requestId:randomUUID(),label:'cloud fixture snapshot'},snapshot=(await json('/dtab/history/create','POST',createInput,account)).data
 const preview=(await json('/dtab/history/preview','POST',{snapshotId:snapshot.snapshotId},account)).data
 assert.equal(preview.summary.notes,1)
 await json('/dtab/notes/push','POST',{deviceId:'cloud-fixture',notes:[{action:'update',id:'fixture-note',title:'Fixture',content:'After snapshot',fixed:false,clientSeq:2,version:1}]},account)
 const current=(await json('/dtab/history/preview','POST',{snapshotId:snapshot.snapshotId},account)).data
 await json('/dtab/history/restore','POST',{requestId:randomUUID(),snapshotId:snapshot.snapshotId,scopes:['notes'],expected:current.expected},account)
 const notes=(await json('/dtab/notes/sync','POST',{since:0},account)).data
 assert.ok(JSON.stringify(notes).includes('Before snapshot'));assert.ok(!JSON.stringify(notes).includes('After snapshot'))
 checks.push('actual Makers signing → loopback API HTTP → PG: login, notes idempotency and history restore')
 const friendPassword=randomBytes(16).toString('hex')
 const friend=(await json('/dtab/admin/users','POST',{username:'cloudfriend',password:friendPassword},account)).data
 const ordinary=await login('cloudfriend',friendPassword)
 await json('/dtab/admin/users','GET',undefined,ordinary,403)
 const isolated=(await json('/dtab/notes/sync','POST',{since:0},ordinary)).data
 assert.ok(!JSON.stringify(isolated).includes('Before snapshot'))
 await json('/dtab/admin/users/'+friend.id+'/password','PUT',{password:randomBytes(24).toString('hex')},account)
 await json('/dtab/auth/session','GET',undefined,ordinary,401)
 checks.push('administrator create/reset, ordinary-user rejection and note isolation')
 const website={name:'Cloud fixture website',url:'https://fixture.ddli.test',icon:'',categories:['others'],description:'isolated fixture',sortOrder:1,published:true}
 await json('/dtab/admin/websites','POST',website,account)
 await json('/dtab/admin/wallpapers','POST',{name:'Cloud fixture wallpaper',raw:'https://fixture.ddli.test/image.jpg',thumb:'',categories:['nature'],published:true},account)
 await admin.query("INSERT INTO aitab_lite.public_widgets(id,original,name,categories,sort_order,published,recommended) VALUES($1,$2::jsonb,'Cloud fixture widget','{}',1,true,true)",['a'.repeat(24),JSON.stringify({_id:'a'.repeat(24),name:'Cloud fixture widget',type:'app'})])
 assert.equal((await json('/website/list')).count,1)
 assert.equal((await json('/wallpaper/list')).count,1)
 assert.equal((await call('/wallpaper/main-category','HEAD')).status,200)
 assert.ok(JSON.stringify(await json('/widget/list')).includes('Cloud fixture widget'))
 const settings=(await json('/dtab/admin/settings','GET',undefined,account)).data
 await json('/dtab/admin/settings','PUT',{expectedRevision:Number(settings.revision),siteBasics:{...settings.site_basics,helpUrl:'https://help.ddli.test/docs'}},account)
 const redirect=await call('/dtab/site/help');assert.equal(redirect.status,302);assert.equal(redirect.headers.get('location'),'https://help.ddli.test/docs')
 checks.push('managed public catalogs, category HEAD and controlled help redirect')
 const runtime=pool({...adminOptions,database,user:runtimeRole,password:runtimePassword})
 const catalog=await exportPublicCatalog(runtime)
 assert.deepEqual(Object.keys(catalog.tables),catalogTables)
 assert.ok(!JSON.stringify(catalog).includes(password));assert.ok(!Object.hasOwn(catalog.tables,'members'))
 const copyName=database+'_catalog',copyAdmin=await fresh(copyName)
 await migrateDatabase({pool:copyAdmin,database:copyName,ownerRole,runtimeRole})
 const copy=pool({...adminOptions,database:copyName,user:runtimeRole,password:runtimePassword})
 const originalSite=(await copyAdmin.query('SELECT site_basics FROM aitab_lite.site_settings WHERE singleton')).rows[0].site_basics
 await copyAdmin.query("UPDATE aitab_lite.site_settings SET site_basics=jsonb_set(site_basics,'{name}','\"Keep existing name\"') WHERE singleton")
 await assert.rejects(importPublicCatalog(copy,catalog),error=>error.code==='CATALOG_TARGET_NOT_EMPTY')
 assert.equal((await copyAdmin.query('SELECT site_basics FROM aitab_lite.site_settings WHERE singleton')).rows[0].site_basics.name,'Keep existing name')
 await copyAdmin.query('UPDATE aitab_lite.site_settings SET site_basics=$1::jsonb WHERE singleton',[JSON.stringify(originalSite)])

 assert.equal((await importPublicCatalog(copy,catalog)).imported,true)
 assert.equal((await importPublicCatalog(copy,catalog)).alreadyPresent,true)
 assert.equal((await exportPublicCatalog(copy)).tables.public_websites.length,1)
 await assert.rejects(importPublicCatalog(runtime,{...catalog,tables:{...catalog.tables,members:[]}}))
 checks.push('public-only catalog transfer into clean database, checksum and repeat behavior')
 await service.close();service=null
 const before=await digest(admin)
 const passfile=path.join(fixture.state,'backup-'+suffix+'.pgpass')
 await writeFile(passfile,'127.0.0.1:5432:'+database+':'+runtimeRole+':'+runtimePassword.replace(/[:\\]/g,'\\$&')+'\n',{mode:0o600})
 await docker(['exec',fixture.container,'sh','-ec','cp /fixture/backup-'+suffix+'.pgpass /tmp/backup-'+suffix+'.pgpass; chown postgres:postgres /tmp/backup-'+suffix+'.pgpass; chmod 600 /tmp/backup-'+suffix+'.pgpass'])
 const backup=await backupDatabase({host:'127.0.0.1',port:fixture.port,database,user:runtimeRole,passfile,caFile:path.join(fixture.state,'server.crt'),directory:fixture.artifacts,copyDirectory:path.join(fixture.artifacts,'replica')},{run:async(binary,args)=>{
  const mapped=args.map(value=>value.startsWith(fixture.artifacts)?'/fixture-backups/'+path.relative(fixture.artifacts,value).replaceAll('\\','/'):value)
  return docker(['exec','--user','postgres','-e','PGHOST=127.0.0.1','-e','PGPORT=5432','-e','PGDATABASE='+database,'-e','PGUSER='+runtimeRole,'-e','PGPASSFILE=/tmp/backup-'+suffix+'.pgpass','-e','PGSSLMODE=verify-full','-e','PGSSLROOTCERT=/fixture/server.crt',fixture.container,path.basename(binary),...mapped])
 }})
 assert.equal(backup.passed,true);assert.equal(backup.replicaVerified,true)
 const restoreName=database+'_restore',restore=await fresh(restoreName)
 await docker(['exec','--user','postgres',fixture.container,'pg_restore','--no-owner','--no-acl','--dbname',restoreName,'/fixture-backups/'+backup.name])
 assert.deepEqual(await digest(restore),before)
 assert.deepEqual(await digest(admin),before)
 checks.push('real PG18 custom-format backup, checksum replica and 16-table restore equality; source unchanged')
 assert.ok(logs.length>0);assert.ok(logs.every(event=>!JSON.stringify(event).includes(password)&&!JSON.stringify(event).includes(account.cookie)))
 report.passed=true;report.backup={name:backup.name,bytes:backup.bytes,replicaVerified:true,restorationVerified:true};report.restoredTables=Object.keys(before).length
}catch(error){report.failure={name:error.name,message:String(error.message).slice(0,600)};console.error(JSON.stringify(report.failure));process.exitCode=1}
finally{
 if(service)await service.close().catch(()=>{})
 for(const connection of pools)await connection.end().catch(()=>{})
 await control.end().catch(()=>{})
 Object.assign(report,{checks,finishedAt:new Date().toISOString()})
 await writeFile(reportFile,JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify({passed:report.passed,checks:checks.length,report:reportFile,containerRetained:fixture.container}))
}
