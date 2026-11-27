// Disposable PostgreSQL fixture; never connects to reader-preview or pulls an image.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import pg from '../source/webos/ddli-lite/node_modules/pg/lib/index.js';
import {migrateDatabase,loadDatabaseMigrations} from '../source/webos/ddli-lite/src/cloud-database.mjs';
import {createWidgets} from '../source/webos/ddli-lite/src/widgets.mjs';

const name='ddlitab-app-center-test-'+randomBytes(8).toString('hex');
const password=randomBytes(32).toString('hex');
const database='ddli_lite_fixture',ownerRole='ddli_app_center_owner',runtimeRole='ddli_app_center_runtime';
const appId='00000000000000000000dd12',readerId='00000000000000000000dd11';
const report={at:new Date().toISOString(),isolated:true,passed:false};
function docker(args,env=process.env){
 const result=spawnSync('docker',args,{env,encoding:'utf8',timeout:60000,windowsHide:true});
 if(result.status!==0) throw Error('Docker operation failed: '+args[0]);
 return result.stdout.trim();
}
let created=false,admin;
try {
 docker(['run','--pull=never','-d','--name',name,'--label','io.ddli.scope=app-center-disposable-test','-p','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB='+database,'postgres:18.6-alpine'],{...process.env,POSTGRES_PASSWORD:password});
 created=true;
 const port=docker(['port',name,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/)?.[1];
 if(!port) throw Error('Expected loopback port');
 admin=new pg.Pool({host:'127.0.0.1',port:Number(port),user:'postgres',password,database,connectionTimeoutMillis:1000});
 let ready=false;
 for(let i=0;i<40;i++){try{await admin.query('SELECT 1');ready=true;break}catch{await new Promise(resolve=>setTimeout(resolve,500))}}
 if(!ready) throw Error('Isolated PostgreSQL not ready');
 await admin.query(`CREATE ROLE ${ownerRole} NOLOGIN; CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${password}'; ALTER DATABASE ${database} OWNER TO ${ownerRole}`);
 const migrations=await loadDatabaseMigrations();
 const options={pool:admin,database,ownerRole,runtimeRole,migrations};
 const first=await migrateDatabase(options);
 assert.deepEqual(first.applied,migrations.map(m=>m.version));
 const rows=(await admin.query('SELECT id,original FROM aitab_lite.public_widgets WHERE id=ANY($1::text[])',[[appId,readerId]])).rows;
 assert.equal(rows.find(r=>r.id===appId)?.original.component,'appcenter');
 assert.equal(rows.find(r=>r.id===readerId)?.original.component,'reader');
 const published=await createWidgets({pool:admin}).listPublic(new URLSearchParams('name=App Center'));
 assert.equal(published.code,200);
 assert.ok(published.data.some(row=>row._id===appId && row.component==='appcenter'));
 await admin.query("INSERT INTO aitab_lite.members(id) VALUES ('synthetic-member')");
 const desktop={groups:[{id:'synthetic-group',children:[{id:'synthetic-icon',component:'reader'}]}]};
 await admin.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES ('synthetic-member','desktop',1,$1::jsonb)",[JSON.stringify(desktop)]);
 await admin.query("UPDATE aitab_lite.public_widgets SET description='Synthetic administrator edit',sort_order=42 WHERE id=$1",[appId]);
 const beforeWidget=(await admin.query('SELECT * FROM aitab_lite.public_widgets WHERE id=$1',[appId])).rows[0];
 const second=await migrateDatabase(options);
 assert.deepEqual(second.applied,[]);
 assert.deepEqual((await admin.query('SELECT * FROM aitab_lite.public_widgets WHERE id=$1',[appId])).rows[0],beforeWidget);
 assert.deepEqual((await admin.query("SELECT document FROM aitab_lite.documents WHERE owner_id='synthetic-member' AND kind='desktop'")).rows[0].document,desktop);
 report.passed=true;
 report.migrations=first.applied;
 report.replayApplied=second.applied;
 report.readerPreserved=true;
 report.desktopPreserved=true;
 report.adminEditPreserved=true;
 report.listPublic=true;
} catch(error) {
 report.error=error instanceof assert.AssertionError ? 'Fixture assertion failed' : (error.message.startsWith('Docker operation failed:') || error.message==='Expected loopback port' || error.message==='Isolated PostgreSQL not ready' ? error.message : 'Fixture database operation failed');
} finally {
 if(admin) await admin.end().catch(()=>{report.passed=false;report.error='Fixture connection cleanup failed'});
 if(created) {try{docker(['rm','-f',name]);report.containerRemoved=true}catch{report.passed=false;report.containerRemoved=false;report.error='Disposable container cleanup failed: '+name}}
 await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});
 await writeFile(new URL('../artifacts/app-center-postgres.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report));
 if(!report.passed) process.exitCode=1;
}
