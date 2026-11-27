// Disposable fixture only: never pulls images or accesses reader-preview.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import pg from '../source/webos/ddli-lite/node_modules/pg/lib/index.js';
import {migrateDatabase,loadDatabaseMigrations} from '../source/webos/ddli-lite/src/cloud-database.mjs';
import {removeRetiredDesktop,removedComponents} from '../source/webos/ddli-lite/src/retired-components.mjs';
import {removeRetiredComponents} from './retired-components-cutover.mjs';

const name='ddlitab-retired-test-'+randomBytes(8).toString('hex');
const password=randomBytes(32).toString('hex');
const database='ddli_lite_fixture',ownerRole='ddli_retired_owner',runtimeRole='ddli_retired_runtime';
const report={at:new Date().toISOString(),isolated:true,passed:false};
function docker(args,env=process.env) {
 const result=spawnSync('docker',args,{env,encoding:'utf8',timeout:60000,windowsHide:true});
 if(result.status!==0) throw Error('Docker operation failed: '+args[0]);
 return result.stdout.trim();
}
function check(condition,message) {if(!condition) throw Error(message);}
let created=false,admin;
try {
 docker(['run','--pull=never','-d','--name',name,'--label','io.ddli.scope=retired-disposable-test','-p','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB='+database,'postgres:18.6-alpine'],{...process.env,POSTGRES_PASSWORD:password});
 created=true;
 const port=docker(['port',name,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/)?.[1];
 check(port,'Expected loopback port');
 admin=new pg.Pool({connectionString:`postgresql://postgres:${password}@127.0.0.1:${port}/${database}`,connectionTimeoutMillis:1000});
 let ready=false;
 for(let i=0;i<40;i++){try{await admin.query('SELECT 1');ready=true;break}catch{await new Promise(resolve=>setTimeout(resolve,500))}}
 check(ready,'Isolated PostgreSQL not ready');
 await admin.query(`CREATE ROLE ${ownerRole} NOLOGIN; CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${password}'; ALTER DATABASE ${database} OWNER TO ${ownerRole}`);
 await migrateDatabase({pool:admin,database,ownerRole,runtimeRole,migrations:await loadDatabaseMigrations()});
 await admin.query("INSERT INTO aitab_lite.members(id) VALUES ('fixture-a'),('fixture-b')");
 const desktop={navConfig:[{id:'folder',name:'Personal folder',children:[{id:'pdf',component:'pdfConvert'},{id:'inner',children:[{id:'audio',component:'audioCut'},{id:'clock',component:'clock',config:{keep:true}},{id:'link',type:'icon',url:'https://example.org/personal'}]},{id:'games',component:'games'}]}],baseConfig:{keep:'personal'},unionConfig:[]};
 const expected={navConfig:[{id:'folder',name:'Personal folder',children:[{id:'inner',children:[{id:'clock',component:'clock',config:{keep:true}},{id:'link',type:'icon',url:'https://example.org/personal'}]},{id:'games',component:'games'}]}],baseConfig:{keep:'personal'},unionConfig:[]};
 const clean={navConfig:[{id:'link',type:'icon',url:'https://example.org'}]};
 await admin.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES ('fixture-a','desktop',3,$1),('fixture-a','apps',4,$2),('fixture-b','desktop',5,$3)",[JSON.stringify(desktop),JSON.stringify({personal:'keep'}),JSON.stringify(clean)]);
 await admin.query("INSERT INTO aitab_lite.reader_books(id,owner_id,title,format,size,sha256,file) VALUES ('00000000-0000-0000-0000-000000000001','fixture-a','Private book','txt',1,repeat('a',64),decode('61','hex'))");
 await admin.query("INSERT INTO aitab_lite.history_snapshots(owner_id,id,ordinal,label,reason,snapshot) VALUES ('fixture-a','00000000-0000-0000-0000-000000000002',1,'Backup','manual',$1)",[JSON.stringify(desktop)]);
 await admin.query('UPDATE aitab_lite.site_settings SET default_desktop=$1::jsonb,revision=7 WHERE singleton',[JSON.stringify(desktop)]);
 const first=await removeRetiredComponents(admin,removeRetiredDesktop,removedComponents);
 check(first.converted.desktops===1 && first.converted.templates===1 && isDeepStrictEqual(first.before,first.after),'Cutover or protected tables failed');
 const rows=(await admin.query('SELECT owner_id,kind,revision,document FROM aitab_lite.documents ORDER BY owner_id,kind')).rows;
 check(rows.some(row=>row.owner_id==='fixture-a'&&row.kind==='desktop'&&row.revision==='4'&&isDeepStrictEqual(row.document,expected)) && rows.some(row=>row.owner_id==='fixture-b'&&row.kind==='desktop'&&row.revision==='5'&&isDeepStrictEqual(row.document,clean)) && rows.some(row=>row.kind==='apps'&&row.revision==='4'&&isDeepStrictEqual(row.document,{personal:'keep'})),'Desktop preservation failed');
 const settings=(await admin.query('SELECT default_desktop,revision FROM aitab_lite.site_settings WHERE singleton')).rows[0];
 check(settings.revision==='8' && isDeepStrictEqual(settings.default_desktop,expected),'Template conversion failed');
 const replay=await removeRetiredComponents(admin,removeRetiredDesktop,removedComponents);
 check(replay.converted.desktops===0 && replay.converted.templates===0 && isDeepStrictEqual(replay.before,replay.after),'Cutover replay failed');
 await admin.query('UPDATE aitab_lite.site_settings SET default_desktop=NULL WHERE singleton');
 const empty=await removeRetiredComponents(admin,removeRetiredDesktop,removedComponents);
 check(empty.converted.desktops===0 && empty.converted.templates===0,'Empty template failed');
 // A bad template transform must undo an earlier valid desktop update.
 await admin.query("UPDATE aitab_lite.documents SET document=$1::jsonb WHERE owner_id='fixture-a' AND kind='desktop'",[JSON.stringify(desktop)]);
 await admin.query('UPDATE aitab_lite.site_settings SET default_desktop=$1::jsonb WHERE singleton',[JSON.stringify(desktop)]);
 let calls=0,failed=false;
 try {await removeRetiredComponents(admin,value=>{calls++;return calls===5?{}:removeRetiredDesktop(value)},removedComponents)} catch {failed=true;}
 const rolledBack=(await admin.query("SELECT revision,document FROM aitab_lite.documents WHERE owner_id='fixture-a' AND kind='desktop'")).rows[0];
 check(failed && rolledBack.revision==='4' && isDeepStrictEqual(rolledBack.document,desktop),'Rollback failed');
 report.converted=first.converted;report.replayConverted=replay.converted;report.emptyTemplate=true;report.rollback=true;report.passed=true;
} catch(error) {
 const allowed=['Expected loopback port','Isolated PostgreSQL not ready','Cutover or protected tables failed','Desktop preservation failed','Template conversion failed','Cutover replay failed','Empty template failed','Rollback failed'];
 report.error=allowed.includes(error.message)||error.message.startsWith('Docker operation failed:')?error.message:'Fixture database operation failed';
} finally {
 if(admin) await admin.end().catch(()=>{report.passed=false;report.error='Fixture connection cleanup failed'});
 if(created) {try{docker(['rm','-f',name]);report.containerRemoved=true}catch{report.passed=false;report.containerRemoved=false;report.error='Disposable container cleanup failed: '+name}}
 await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});
 await writeFile(new URL('../artifacts/retired-components-postgres.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report));
 if(!report.passed) process.exitCode=1;
}
