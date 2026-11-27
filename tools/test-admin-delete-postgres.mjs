// Disposable PostgreSQL fixture: never pulls an image or connects to a live database.
import {spawnSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import pg from '../source/webos/ddli-lite/node_modules/pg/lib/index.js';
import {migrateDatabase,loadDatabaseMigrations} from '../source/webos/ddli-lite/src/cloud-database.mjs';
import {createAdmin} from '../source/webos/ddli-lite/src/admin.mjs';
import {createAdminHandler} from '../source/webos/ddli-lite/src/admin-handler.mjs';
import {createWebsites} from '../source/webos/ddli-lite/src/websites.mjs';
import {createWallpapers} from '../source/webos/ddli-lite/src/wallpapers.mjs';
import {createWidgets} from '../source/webos/ddli-lite/src/widgets.mjs';
import {sessionHash} from '../source/webos/ddli-lite/src/documents.mjs';
import {csrfFor} from '../source/webos/ddli-api/src/lib/contracts.mjs';

const name='ddlitab-admin-delete-'+randomBytes(8).toString('hex');
const password=randomBytes(32).toString('hex');
const database='ddli_lite_fixture',ownerRole='ddli_delete_owner',runtimeRole='ddli_delete_runtime';
const origin='http://localhost:18139',secret=randomBytes(32).toString('hex');
const tokens={admin:randomBytes(32).toString('hex'),otherAdmin:randomBytes(32).toString('hex'),victim:randomBytes(32).toString('hex'),other:randomBytes(32).toString('hex')};
const website=randomUUID(),wallpaper=randomBytes(12).toString('hex'),widget=randomBytes(12).toString('hex');
const tables=['sessions','documents','notes_state','notes_v2','notes_receipts','history_snapshots','history_receipts','reader_books','ai_accounts','ai_conversations','ai_runs','app_center_ratings','app_center_acquisitions'];
function docker(args,env=process.env){
 const result=spawnSync('docker',args,{env,encoding:'utf8',timeout:60000,windowsHide:true});
 if(result.status!==0)throw Error('Docker operation failed: '+args[0]);
 return result.stdout.trim();
}
let created=false,root,runtime,passed=false;
try{
 docker(['run','--pull=never','-d','--name',name,'--label','io.ddli.scope=admin-delete-disposable-test','-p','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB='+database,'postgres:18.6-alpine'],{...process.env,POSTGRES_PASSWORD:password});
 created=true;
 const port=docker(['port',name,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/)?.[1];
 assert.ok(port,'Expected loopback port');
 root=new pg.Pool({host:'127.0.0.1',port:Number(port),user:'postgres',password,database,connectionTimeoutMillis:1000});
 let ready=false;
 for(let i=0;i<40;i++){try{await root.query('SELECT 1');ready=true;break}catch{await new Promise(resolve=>setTimeout(resolve,500))}}
 assert.ok(ready,'Isolated PostgreSQL not ready');
 await root.query(`CREATE ROLE ${ownerRole} NOLOGIN; CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${password}'; ALTER DATABASE ${database} OWNER TO ${ownerRole}`);
 const migrations=await loadDatabaseMigrations();
 await migrateDatabase({pool:root,database,ownerRole,runtimeRole,migrations});
 runtime=new pg.Pool({host:'127.0.0.1',port:Number(port),user:runtimeRole,password,database});
 for(const [id,token] of Object.entries(tokens)){
  await root.query('INSERT INTO aitab_lite.members(id) VALUES($1)',[id]);
  await root.query("INSERT INTO aitab_lite.sessions(token_hash,member_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[sessionHash(token),id]);
 }
 await root.query("INSERT INTO aitab_lite.administrators(member_id) VALUES ('admin'),('otherAdmin')");
 await root.query("INSERT INTO aitab_lite.public_websites(id,name,url,published) VALUES($1,'delete fixture website','https://example.org',true)",[website]);
 await root.query("INSERT INTO aitab_lite.public_wallpapers(id,name,raw,published) VALUES($1,'delete fixture wallpaper','https://example.org/wallpaper',true)",[wallpaper]);
 await root.query("INSERT INTO aitab_lite.public_widgets(id,original,name,sort_order,published) VALUES($1,$2,'delete fixture widget',0,true)",[widget,JSON.stringify({component:'fixture'})]);
 for(const id of ['victim','other']){
  const conversation=randomUUID(),run=randomUUID(),book=randomUUID(),snapshot=randomUUID(),receipt=randomUUID();
  const desktop={schemaVersion:1,navConfig:[{id:'personal',name:'Personal',children:[{id:website,component:widget,wallpaper}]}],baseConfig:{},unionConfig:[]};
  await root.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES($1,'desktop',1,$2),($1,'apps',1,'{}')",[id,JSON.stringify(desktop)]);
  await root.query('INSERT INTO aitab_lite.notes_state(owner_id) VALUES($1)',[id]);
  await root.query("INSERT INTO aitab_lite.notes_v2(owner_id,note_id,cursor,document) VALUES($1,'note',1,'{\"id\":\"note\"}')",[id]);
  await root.query("INSERT INTO aitab_lite.notes_receipts(owner_id,device_id,note_id,client_seq,request_hash,action,result) VALUES($1,'device','note',1,'hash','add','{}')",[id]);
  await root.query("INSERT INTO aitab_lite.history_snapshots(owner_id,id,ordinal,label,reason,snapshot) VALUES($1,$2,1,'fixture','manual','{}')",[id,snapshot]);
  await root.query("INSERT INTO aitab_lite.history_receipts(owner_id,request_id,request_hash,action,result) VALUES($1,$2,'hash','create','{}')",[id,receipt]);
  await root.query("INSERT INTO aitab_lite.reader_books(id,owner_id,title,format,size,sha256,file) VALUES($1,$2,'fixture','txt',1,$3,$4)",[book,id,'a'.repeat(64),Buffer.from('x')]);
  await root.query('INSERT INTO aitab_lite.ai_accounts(owner_id) VALUES($1)',[id]);
  await root.query("INSERT INTO aitab_lite.ai_conversations(id,owner_id,component) VALUES($1,$2,'reader')",[conversation,id]);
  await root.query("INSERT INTO aitab_lite.ai_runs(id,owner_id,conversation_id,component,request_hash,model,status,reserved_tokens,settlement_token_hash,lease_until) VALUES($1,$2,$3,'reader',$4,'fixture','reserved',1,$4,now()+interval '1 hour')",[run,id,conversation,'b'.repeat(64)]);
  await root.query("INSERT INTO aitab_lite.app_center_ratings(app_key,owner_id,rating) VALUES($1,$2,4)",['widget-'+widget,id]);
  await root.query("INSERT INTO aitab_lite.app_center_acquisitions(owner_id,app_key,name) VALUES($1,$2,'delete fixture widget')",[id,'widget-'+widget]);
 }
 const snapshot=async id=>Object.fromEntries(await Promise.all(tables.map(async table=>[table,(await root.query('SELECT * FROM aitab_lite.'+table+' WHERE '+(table==='sessions'?'member_id':'owner_id')+'=$1 ORDER BY 1',[id])).rows])));
 const otherBefore=await snapshot('other');
 const admin=createAdmin({pool:runtime});
 const handler=createAdminHandler({admin,origin,csrfSecret:secret});
 async function remove(type,id,token=tokens.admin,csrf=true){
  const headers={cookie:'ddli_web_token='+token,origin,'x-dtab-client':'newtab-v1'};
  if(csrf)headers['x-dtab-csrf']=csrfFor(token,secret);
  const response=await handler(new Request(origin+'/dtab/admin/'+type+'/'+id,{method:'DELETE',headers}));
  return {status:response.status,body:await response.json()};
 }
 async function publicContains(service,id){
  for(let page=1;;page++){
   const result=await service.listPublic(new URLSearchParams({page:String(page)}));
   if(result.data.some(row=>row._id===id))return true;
   if(!result.data.length||page*(result.size||40)>=result.count)return false;
  }
 }
 const catalogs=[['websites',website,website,createWebsites({pool:runtime})],['wallpapers',wallpaper,wallpaper,createWallpapers({pool:runtime})],['apps','widget-'+widget,widget,createWidgets({pool:runtime})]];
 for(const [type,key,id,service] of catalogs){
  assert.ok(await publicContains(service,id),type+' initially public');
  assert.equal((await remove(type,key,tokens.other)).status,403);
  assert.equal((await remove(type,key,tokens.admin,false)).status,403);
  const result=await remove(type,key);assert.equal(result.status,200);assert.deepEqual(result.body.data,type==='apps'?{key}:{id});
  assert.equal((await remove(type,key)).status,404);
  assert.ok(!await publicContains(service,id),type+' removed from public list');
  assert.equal((await root.query('SELECT 1 FROM aitab_lite.public_'+(type==='apps'?'widgets':type)+' WHERE id=$1',[id])).rowCount,0);
 }
 assert.deepEqual(await snapshot('other'),otherBefore,'catalog deletion must not alter personal data');
 assert.equal((await remove('users','admin')).status,403);
 assert.equal((await remove('users','otherAdmin')).status,403);
 assert.equal((await remove('users','victim',tokens.other)).status,403);
 const result=await remove('users','victim');assert.equal(result.status,200);assert.deepEqual(result.body.data,{id:'victim'});
 assert.equal((await remove('users','victim')).status,404);
 assert.equal((await root.query("SELECT 1 FROM aitab_lite.members WHERE id='victim'")).rowCount,0);
 for(const [table,rows] of Object.entries(await snapshot('victim')))assert.equal(rows.length,0,table+' retained victim data');
 assert.deepEqual(await snapshot('other'),otherBefore,'other member data changed');
 assert.equal((await root.query("SELECT count(*)::int AS n FROM aitab_lite.administrators")).rows[0].n,2);
 passed=true;console.log('Isolated administrator deletion regression passed');
}catch(error){console.error(String(error.stack||error).replaceAll(password,'[REDACTED]'));process.exitCode=1;}
finally{
 if(runtime)await runtime.end().catch(()=>{passed=false;process.exitCode=1});
 if(root)await root.end().catch(()=>{passed=false;process.exitCode=1});
 if(created){try{docker(['rm','-f',name])}catch(error){passed=false;process.exitCode=1;console.error('Disposable container cleanup failed: '+name)}}
 if(!passed)process.exitCode=1;
}
