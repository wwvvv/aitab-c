// One-off recovery explicitly approved on 2026-11-02. Fresh targets only;
// preserves the archive, old private configuration and all 18148 files.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';

const root=new URL('../',import.meta.url),cwd=fileURLToPath(root);
const state=new URL('runtime/history2331/',root),run=Date.now()+'_'+randomBytes(3).toString('hex');
const database='ddli_lite_historyui_'+run;
const container='ddlitab-2331-pg',volume='ddlitab-2331-pg-data',network='ddlitab-2331-net';
const backupPath='runtime/history2331/scheduled-backups/scheduled-20261101T234844Z-1.dump';
const report={checkedAt:new Date().toISOString(),run,passed:false,database,backupPath,
 userApprovedFreshRecovery:true,existingDatabaseOverwritten:false,old18148Recreated:false};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
let step='validate-inputs';
function docker(args,options={}){
 const p=spawnSync('docker',args,{cwd,encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:16e6,...options});
 if(p.status!==0)throw Object.assign(Error('Docker operation failed'),{code:'RECOVERY_DOCKER_'+args[0].toUpperCase()});
 return p.stdout.trim();
}
function absent(kind,name){
 const p=spawnSync('docker',[kind,'inspect',name],{cwd,encoding:'utf8',windowsHide:true,timeout:10000});
 assert.notEqual(p.status,0,'Target already exists; never adopt or overwrite');
 assert.match(p.stderr,/(?:No such (?:object|container|volume|network)|network \S+ not found)/i,'Not a confirmed missing resource');
}

try{
 assert.equal(process.argv.length,2);
 assert.equal(docker(['context','show']),'desktop-linux');
 const info=JSON.parse(docker(['info','--format','{{json .}}']));assert.equal(info.OSType,'linux');
 for(const [kind,name] of [['container',container],['volume',volume],['network',network],
  ['container','ddlitab-2331-web'],['container','ddlitab-2331-backup'],
  ['container','ddlitab-history2331-web'],['container','ddlitab-history2331-backup']])absent(kind,name);
 const oldConfigBytes=await readFile(new URL('config.json',state)),oldInstanceBytes=await readFile(new URL('instance.json',state));
 const original=JSON.parse(oldConfigBytes),oldInstance=JSON.parse(oldInstanceBytes),checked=buildConfig(original);
 assert.equal(checked.origin,'http://127.0.0.1:18149');assert.equal(checked.poolOptions.database,oldInstance.database);
 assert.equal(checked.poolOptions.host,'127.0.0.1');assert.equal(checked.poolOptions.port,15439);assert.equal(checked.poolOptions.user,'ddlitab_runtime');
 const owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));
 assert.equal(owner.container,container);assert.equal(owner.volume,volume);
 const runtimePassword=checked.poolOptions.password;assert.match(runtimePassword,/^[a-zA-Z0-9_-]+$/);
 assert.ok(typeof owner.adminPassword==='string'&&owner.adminPassword.length>=32);
 const archive=await readFile(new URL(backupPath,root));assert.equal(archive.subarray(0,5).toString(),'PGDMP');assert.equal(archive.length,90116);
 const accountsBefore=await readFile(new URL('accounts.json',state));
 const baseline=JSON.parse(await readFile(new URL('logout-20261102-before.json',state),'utf8'));
 report.backupBytes=archive.length;report.backupSha256=hash(archive);report.previousDatabase=oldInstance.database;
 const saved=new URL('recovery-'+run+'/',state);await mkdir(saved);
 for(const name of ['config.json','instance.json','container.json','backup.database','backup.pgpass'])
  await writeFile(new URL(name,saved),await readFile(new URL(name,state)),{flag:'wx',mode:0o600});
 report.previousPrivateConfigPreserved='runtime/history2331/recovery-'+run+'/';

 step='create-fresh-pg';
 docker(['image','inspect','postgres:18.6-alpine']);
 docker(['network','create','--label','project=ddlitab-2331','--label','ddlitab.recovery='+run,network]);
 docker(['volume','create','--label','project=ddlitab-2331','--label','ddlitab.recovery='+run,volume]);
 docker(['run','-d','--pull','never','--name',container,'--label','project=ddlitab-2331','--label','ddlitab.recovery='+run,
  '--network',network,'--network-alias','ddlitab-db','-p','127.0.0.1:15439:5432',
  '-e','POSTGRES_PASSWORD','-v',volume+':/var/lib/postgresql','postgres:18.6-alpine'],
  {env:{...process.env,POSTGRES_PASSWORD:owner.adminPassword}});
 const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg');
 const poolOptions={host:'127.0.0.1',port:15439,user:'postgres',password:owner.adminPassword,connectionTimeoutMillis:2000,statement_timeout:10000};
 const control=new Pool({...poolOptions,database:'postgres'});
 try{
  let ready=false;for(let i=0;i<60;i++){try{await control.query('SELECT 1');ready=true;break;}catch{await new Promise(r=>setTimeout(r,500));}}
  assert.ok(ready,'Fresh PG did not become ready');
  const version=Number((await control.query('SHOW server_version_num')).rows[0].server_version_num);assert.equal(Math.floor(version/10000),18);
  report.postgresVersionNumber=version;
  await control.query(`CREATE ROLE ddlitab_runtime LOGIN PASSWORD '${runtimePassword}'`);
  await control.query(`CREATE DATABASE "${database}"`);
 }finally{await control.end();}

 step='restore-new-database';
 docker(['exec','-i',container,'pg_restore','-U','postgres','-d',database,'--no-owner','--no-acl','--exit-on-error'],{input:archive});
 const restored=new Pool({...poolOptions,database});
 try{
  await restored.query(`GRANT USAGE ON SCHEMA aitab_lite TO ddlitab_runtime;
   GRANT SELECT ON ALL TABLES IN SCHEMA aitab_lite TO ddlitab_runtime;
   GRANT INSERT,UPDATE(disabled,password_hash) ON aitab_lite.members TO ddlitab_runtime;
   GRANT INSERT,UPDATE(revoked) ON aitab_lite.sessions TO ddlitab_runtime;
   GRANT INSERT,UPDATE,DELETE ON aitab_lite.login_buckets TO ddlitab_runtime;
   GRANT INSERT,UPDATE ON aitab_lite.documents,aitab_lite.notes_state,aitab_lite.notes_v2 TO ddlitab_runtime;
   GRANT UPDATE ON aitab_lite.site_settings TO ddlitab_runtime;
   GRANT INSERT ON aitab_lite.notes_receipts,aitab_lite.history_receipts TO ddlitab_runtime;
   GRANT INSERT,DELETE ON aitab_lite.history_snapshots TO ddlitab_runtime;`);
  step='verify-restored-data';
  const db=await restored.connect();
  try{
   await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const names=(await db.query("SELECT tablename FROM pg_tables WHERE schemaname='aitab_lite' ORDER BY tablename")).rows.map(r=>r.tablename);
   assert.deepEqual(names,['administrators','documents','history_receipts','history_snapshots','login_buckets','members','notes_receipts','notes_state','notes_v2','schema_version','sessions','site_settings']);
   const tables={};for(const name of names){
    const rows=(await db.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${name} t ORDER BY to_jsonb(t)::text`)).rows;
    tables[name]={count:rows.length,sha256:hash(JSON.stringify(rows))};
    if(baseline.tables[name])assert.deepEqual(tables[name],baseline.tables[name],name+' differs from pre-test baseline');
   }
   const notes=(await db.query('SELECT owner_id,note_id,cursor,document FROM aitab_lite.notes_v2 ORDER BY owner_id,note_id')).rows;
   const receipts=(await db.query('SELECT * FROM aitab_lite.notes_receipts ORDER BY owner_id,device_id,note_id,client_seq')).rows;
   const states=(await db.query('SELECT * FROM aitab_lite.notes_state ORDER BY owner_id')).rows;
   assert.deepEqual(notes,baseline.notes);assert.deepEqual(receipts,baseline.receipts);assert.deepEqual(states,baseline.states);
   assert.ok(!notes.some(n=>n.note_id==='0KYIGIemDnuzis9gSgPNr'));
   await db.query('ROLLBACK');report.tables=tables;
   report.tenBusinessTablesMatchPreNewNoteBaseline=true;report.newOfflineTestNoteNotInArchive=true;
  }finally{db.release();}
 }finally{await restored.end();}

 step='activate-configuration';
 const url=new URL(original.DDLI_LITE_DATABASE_URL);url.pathname='/'+database;
 const config={...original,DDLI_LITE_DATABASE_URL:url.href};buildConfig(config);
 await writeFile(new URL('config.json',state),JSON.stringify(config,null,2)+'\n',{mode:0o600});
 await writeFile(new URL('instance.json',state),JSON.stringify({...oldInstance,database,recovery:{run,previousDatabase:oldInstance.database,backupPath}},null,2)+'\n',{mode:0o600});
 assert.equal(hash(await readFile(new URL(backupPath,root))),report.backupSha256);
 assert.deepEqual(await readFile(new URL('accounts.json',state)),accountsBefore);
 for(const name of ['ddlitab-2331-web','ddlitab-2331-backup'])absent('container',name);
 const pg=JSON.parse(docker(['inspect',container]))[0];
 report.container={name:container,id:pg.Id,volume,image:pg.Image,startedAt:pg.State.StartedAt};
 report.accountsFileUnchanged=true;report.archiveUnchanged=true;report.passed=true;
 report.scope='Actual restore to a fresh PG/database from the approved 07:48 archive. All twelve tables restored; ten business tables match pre-new-note baseline. Session/login tables have no exact same-time source reference. No 18148 DB or web recreated, no old archive or original source overwritten.';
}catch(error){report.failure={step,code:/^RECOVERY_/.test(error?.code||'')?error.code:error?.name||'Error'};process.exitCode=1;}
report.finishedAt=new Date().toISOString();
await writeFile(new URL('artifacts/itab-2.3.31/history-recovery-'+run+'.json',root),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
await writeFile(new URL('artifacts/itab-2.3.31/history-recovery-current.json',root),JSON.stringify(report,null,2)+'\n');
console.log({passed:report.passed,database:report.database,tenBusinessTablesMatch:!!report.tenBusinessTablesMatchPreNewNoteBaseline,archiveUnchanged:!!report.archiveUnchanged,failure:report.failure});
