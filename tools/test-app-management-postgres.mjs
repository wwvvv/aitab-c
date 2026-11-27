// Disposable PostgreSQL fixture only: never pulls an image or connects to a live database.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import pg from '../source/webos/ddli-lite/node_modules/pg/lib/index.js';
import {migrateDatabase,loadDatabaseMigrations} from '../source/webos/ddli-lite/src/cloud-database.mjs';
import {appCenterCatalog} from '../source/webos/ddli-lite/src/app-center-catalog.mjs';
import {createApplications} from '../source/webos/ddli-lite/src/applications.mjs';
import {createAppCenterStats} from '../source/webos/ddli-lite/src/app-center-stats.mjs';
import {exportPublicCatalog,importPublicCatalog} from '../source/webos/ddli-lite/src/cloud-catalog.mjs';
import {sessionHash} from '../source/webos/ddli-lite/src/documents.mjs';

const name='ddlitab-app-management-'+randomBytes(8).toString('hex');
const password=randomBytes(32).toString('hex');
const database='ddli_lite_fixture',targetDatabase='ddli_lite_consumer',ownerRole='ddli_apps_owner',runtimeRole='ddli_apps_runtime';
const tokens=[randomBytes(32).toString('hex'),randomBytes(32).toString('hex')];
const widgetId=randomBytes(12).toString('hex'),pdfId=randomBytes(12).toString('hex'),gamesId=randomBytes(12).toString('hex');
function docker(args,env=process.env){
 const result=spawnSync('docker',args,{env,encoding:'utf8',timeout:60000,windowsHide:true});
 if(result.status!==0)throw Error('Docker operation failed: '+args[0]);
 return result.stdout.trim();
}
const params=value=>new URLSearchParams(value);
const input=row=>row.kind==='web'?{name:row.name,description:row.description,icon:row.icon,cover:row.cover,media:row.media,tags:row.tags,featured:row.featured,published:row.published,sortOrder:row.sortOrder,url:row.url,allowIframe:row.allowIframe,showCursor:row.showCursor}:{name:row.name,description:row.description,icon:row.icon,nativeCategories:row.nativeCategories,featured:row.featured,published:row.published,sortOrder:row.sortOrder};
let created=false,root,runtime,target,targetRuntime,passed=false;
try{
 docker(['run','--pull=never','-d','--name',name,'--label','io.ddli.scope=app-management-disposable-test','-p','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB='+database,'postgres:18.6-alpine'],{...process.env,POSTGRES_PASSWORD:password});
 created=true;
 const port=docker(['port',name,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/)?.[1];
 assert.ok(port,'Expected loopback port');
 const options={host:'127.0.0.1',port:Number(port),password,connectionTimeoutMillis:1000};
 root=new pg.Pool({...options,user:'postgres',database});
 let ready=false;
 for(let i=0;i<40;i++){try{await root.query('SELECT 1');ready=true;break}catch{await new Promise(resolve=>setTimeout(resolve,500))}}
 assert.ok(ready,'Isolated PostgreSQL not ready');
 await root.query(`CREATE ROLE ${ownerRole} NOLOGIN; CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${password}'; ALTER DATABASE ${database} OWNER TO ${ownerRole}`);
 await root.query(`CREATE DATABASE ${targetDatabase} OWNER ${ownerRole}`);
 const migrations=await loadDatabaseMigrations(),migrationOptions={pool:root,database,ownerRole,runtimeRole,migrations};
 const first=await migrateDatabase(migrationOptions);
 assert.deepEqual(first.applied,migrations.map(m=>m.version));
 runtime=new pg.Pool({...options,user:runtimeRole,database});
 target=new pg.Pool({...options,user:'postgres',database:targetDatabase});
 await migrateDatabase({pool:target,database:targetDatabase,ownerRole,runtimeRole,migrations});
 const seeded=(await root.query('SELECT * FROM aitab_lite.app_center_apps ORDER BY sort_order')).rows;
 targetRuntime=new pg.Pool({...options,user:runtimeRole,database:targetDatabase});
 assert.equal(seeded.length,appCenterCatalog.length);
 for(const [index,app] of appCenterCatalog.entries()){
  const row=seeded[index];
  assert.deepEqual({id:row.id,name:row.name,description:row.description,url:row.url,allowIframe:row.allow_iframe,showCursor:row.show_cursor,featured:row.featured,tags:row.tags,icon_url:row.icon_url,cover_image:row.cover_image,media:row.media,is_live:row.is_live,source:row.source,published:row.published,sortOrder:row.sort_order},
   {id:app.id,name:app.name,description:app.description||'',url:app.url,allowIframe:app.allowIframe!==false,showCursor:app.showCursor!==false,featured:app.featured===true,tags:app.tags||[],icon_url:app.icon_url||'',cover_image:app.cover_image||'',media:app.media||[],is_live:app.is_live!==false,source:app.source||null,published:true,sortOrder:index},'seed mapping '+app.id);
 }
 for(const [index,token] of tokens.entries()){
  const owner='fixture-user-'+index;
  await root.query('INSERT INTO aitab_lite.members(id) VALUES($1)',[owner]);
  await root.query("INSERT INTO aitab_lite.sessions(token_hash,member_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[sessionHash(token),owner]);
  await root.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES($1,'desktop',1,$2::jsonb)",[owner,JSON.stringify({owner,navConfig:[{id:'keep',children:[]}]})]);
 }
 for(const [id,component,published] of [[widgetId,'fixture',true],[pdfId,'pdfConvert',false],[gamesId,'games',false]]){
  await root.query('INSERT INTO aitab_lite.public_widgets(id,original,name,categories,sort_order,published,recommended) VALUES($1,$2::jsonb,$3,$4,0,$5,false)',[id,JSON.stringify({component}),`Fixture ${component}`,['tool'],published]);
 }
 const apps=createApplications({pool:runtime}),stats=createAppCenterStats({pool:runtime});
 const all=await apps.list(runtime,params({pageSize:'100'}));
 assert.equal(all.summary.web,appCenterCatalog.length);
 assert.ok(all.summary.native>=3);
 const key=appCenterCatalog[0].id,otherKey=appCenterCatalog[1].id,nativeKey='widget-'+widgetId;
 const find=async key=>{const result=await apps.list(runtime,params({q:key,pageSize:'100'}));const row=result.items.find(item=>item.key===key);assert.ok(row,'missing '+key);return row};
 let web=await find(key),native=await find(nativeKey);
 assert.equal(web.kind,'web');assert.equal(native.kind,'native');assert.deepEqual(native.tags,['utility']);
 const edited={...input(web),name:'Fixture edited application',url:'https://example.org/edited',tags:['education','fixture'],featured:true,published:false,sortOrder:42};
 for(const allowIframe of [true,false])await assert.rejects(apps.save(runtime,key,{...edited,published:true,allowIframe}),{status:409});
 await apps.save(runtime,key,edited);
 const beforeReplay=(await root.query('SELECT * FROM aitab_lite.app_center_apps WHERE id=$1',[key])).rows[0];
 await assert.rejects(apps.save(runtime,key,{...edited,url:'https://user:password@example.org/'}),{status:400});
 await assert.rejects(apps.save(runtime,'bad',edited),{status:400});
 await assert.rejects(apps.list(runtime,params({pageSize:'101'})),{status:400});
 assert.deepEqual((await migrateDatabase(migrationOptions)).applied,[]);
 assert.deepEqual((await root.query('SELECT * FROM aitab_lite.app_center_apps WHERE id=$1',[key])).rows[0],beforeReplay);
 let catalog=await apps.publicCatalog();
 assert.equal(catalog.catalog.some(row=>row.id===key),false);
 assert.ok(catalog.widgets.some(row=>row._id===widgetId));
 const otherBefore=(await root.query("SELECT * FROM aitab_lite.documents WHERE owner_id='fixture-user-1'")).rows;
 await assert.rejects(stats.addApp(key),{status:404});await assert.rejects(stats.rate(tokens[0],key,5),{status:404});
 await stats.addApp(nativeKey);await stats.rate(tokens[1],nativeKey,4);
 web=await find(key);native=await find(nativeKey);
 const latest=await apps.list(runtime,params({kind:'native',sort:'latest',pageSize:'100'}));
 assert.ok(latest.items.some(row=>row.key===nativeKey));
 for(let i=1;i<latest.items.length;i++)assert.ok(latest.items[i-1].sortOrder<=latest.items[i].sortOrder,'native latest order');
 const latestWeb=await apps.list(runtime,params({kind:'web',sort:'latest',pageSize:'100'}));
 for(let i=1;i<latestWeb.items.length;i++)assert.ok(latestWeb.items[i-1].sortOrder>=latestWeb.items[i].sortOrder,'web latest order');
 assert.deepEqual(web.stats,{adds:0,ratingCount:0,ratingAverage:0});
 assert.deepEqual(native.stats,{adds:1,ratingCount:1,ratingAverage:4});
 const webFilter=await apps.list(runtime,params({kind:'web',q:'Fixture edited',category:'education',status:'unpublished',featured:'yes'}));
 assert.equal(webFilter.total,1);assert.equal(webFilter.items[0].key,key);
 const nativeFilter=await apps.list(runtime,params({kind:'native',q:'Fixture fixture',category:'utility',status:'published',featured:'no'}));
 assert.equal(nativeFilter.total,1);assert.equal(nativeFilter.items[0].key,nativeKey);
 assert.equal((await apps.list(runtime,params({kind:'web',q:'Fixture edited',status:'published'}))).total,0);
 const hot=await apps.list(runtime,params({sort:'hot',pageSize:'100'}));
 assert.ok(hot.items.findIndex(row=>row.key===nativeKey)<hot.items.findIndex(row=>row.key===key));
 const rated=await apps.list(runtime,params({sort:'rated',pageSize:'100'}));
 assert.ok(rated.items.findIndex(row=>row.key===nativeKey)<rated.items.findIndex(row=>row.key===key));
 const last=await apps.list(runtime,params({page:'9999',pageSize:'20'}));
 assert.equal(last.page,Math.max(1,Math.ceil(last.total/20)));assert.ok(last.items.length>0&&last.items.length<=20);
 await apps.save(runtime,key,{...edited,published:false});
 catalog=await apps.publicCatalog();assert.ok(!catalog.catalog.some(row=>row.id===key));
 await assert.rejects(stats.addApp(key),{status:404});await assert.rejects(stats.rate(tokens[0],key,4),{status:404});
 await assert.rejects(apps.save(runtime,key,{...edited,published:true}),{status:409});
 for(const id of [pdfId,gamesId]){
  const protectedKey='widget-'+id,row=await find(protectedKey);
  await assert.rejects(apps.save(runtime,protectedKey,{...input(row),published:true}),{status:409});
  assert.ok(!(await apps.publicCatalog()).widgets.some(item=>item._id===id));
 }
 await apps.remove(runtime,'widget-'+pdfId);await apps.remove(runtime,'widget-'+gamesId);
 await apps.save(runtime,nativeKey,{...input(native),published:false});
 assert.ok(!(await apps.publicCatalog()).widgets.some(item=>item._id===widgetId));
 await assert.rejects(stats.addApp(nativeKey),{status:404});
 await apps.save(runtime,nativeKey,{...input(native),published:true});
 // Import into a separately migrated database retaining its pristine seeds.
 const archive=await exportPublicCatalog(runtime);
 assert.ok(archive.tables.app_center_apps.some(row=>row.id===key&&row.name===edited.name));
 await assert.rejects(importPublicCatalog(target,archive),{code:'CATALOG_EXTERNAL_APP_PUBLISHED'});
 await apps.remove(runtime,key);await apps.remove(runtime,nativeKey);
 assert.ok(!(await apps.publicCatalog()).catalog.some(row=>row.id===key));
 assert.ok(!(await apps.publicCatalog()).widgets.some(row=>row._id===widgetId));
 await assert.rejects(stats.addApp(key),{status:404});await assert.rejects(stats.addApp(nativeKey),{status:404});
 await assert.rejects(apps.remove(runtime,key),{status:404});await assert.rejects(apps.remove(runtime,nativeKey),{status:404});
 assert.ok(!(await apps.publicCatalog()).catalog.some(row=>row.id===otherKey));
 assert.deepEqual((await root.query("SELECT * FROM aitab_lite.documents WHERE owner_id='fixture-user-1'")).rows,otherBefore);
 assert.equal((await root.query('SELECT rating FROM aitab_lite.app_center_ratings WHERE app_key=$1 AND owner_id=$2',[nativeKey,'fixture-user-1'])).rows[0].rating,4);
 passed=true;console.log('Isolated application management regression passed');
}catch(error){console.error(String(error.stack||error).replaceAll(password,'[REDACTED]'));process.exitCode=1;}
finally{
 for(const pool of [runtime,targetRuntime,target,root])if(pool)await pool.end().catch(()=>{passed=false;process.exitCode=1});
 if(created){try{docker(['rm','-f',name])}catch{passed=false;process.exitCode=1;console.error('Disposable container cleanup failed: '+name)}}
 if(!passed)process.exitCode=1;
}
