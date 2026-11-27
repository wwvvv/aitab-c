// Isolated history DB backup/restore. No source overwrite or shared PG restart.
import {spawnSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url));const {Pool}=require('pg');
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));
assert.equal(owner.container,'ddlitab-2331-pg');assert.equal(owner.volume,'ddlitab-2331-pg-data');
function docker(args,input){const r=spawnSync('docker',args,{input,windowsHide:true,timeout:120000,maxBuffer:64*1024*1024});if(r.status!==0)throw Error('Docker operation failed: '+args[0]);return r.stdout;}
const inspected=JSON.parse(docker(['inspect',owner.container]).toString())[0];
assert.equal(inspected.Config.Labels.project,'ddlitab-2331');assert.ok(inspected.Mounts.some(m=>m.Name===owner.volume));
assert.equal(inspected.NetworkSettings.Ports['5432/tcp'][0].HostIp,'127.0.0.1');assert.equal(inspected.NetworkSettings.Ports['5432/tcp'][0].HostPort,'15439');
const instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
assert.equal(instance.origin,'http://127.0.0.1:18149');
const connection={host:'127.0.0.1',port:15439,user:'postgres',password:owner.adminPassword,database:instance.database,connectionTimeoutMillis:2000};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const tables=['administrators','documents','history_receipts','history_snapshots','login_buckets','members','notes_receipts','notes_state','notes_v2','public_wallpapers','public_websites','public_widgets','schema_version','sessions','site_settings'];
async function summary(pool){
 const actual=(await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='aitab_lite' ORDER BY tablename")).rows.map(r=>r.tablename);
 assert.deepEqual(actual,tables,'Review backup coverage whenever the schema changes');
 const result={};for(const table of tables){
 const rows=(await pool.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t ORDER BY to_jsonb(t)::text`)).rows;
 result[table]={count:rows.length,sha256:hash(JSON.stringify(rows))};
}return result;}
const source=new Pool(connection);let before,backup;
const id=new Date().toISOString().replace(/[^0-9]/g,'')+'_'+randomBytes(3).toString('hex');
const backupDir=new URL('backups/',state);await mkdir(backupDir,{recursive:true});
// Hold short-lived SHARE locks so the reference hashes and pg_dump see the same
// data even if a local browser tries to save during this acceptance check.
const snapshot=await source.connect();
try{
 await snapshot.query('BEGIN');
 await snapshot.query("SET LOCAL lock_timeout='5s'");
 await snapshot.query('LOCK TABLE '+tables.map(t=>'aitab_lite.'+t).join(',')+' IN SHARE MODE');
 before=await summary(snapshot);
 backup=docker(['exec',owner.container,'pg_dump','-U','postgres','-d',connection.database,'-Fc','--no-owner','--no-acl']);
}finally{await snapshot.query('ROLLBACK').catch(()=>{});snapshot.release();await source.end();}
const file=new URL(id+'.dump',backupDir);await writeFile(file,backup,{flag:'wx',mode:0o600});
const restoredName='ddli_lite_hrestore_'+id.toLowerCase();
// createdb fails if the target exists. Never use DROP or --clean.
docker(['exec',owner.container,'createdb','-U','postgres',restoredName]);
docker(['exec','-i',owner.container,'pg_restore','-U','postgres','-d',restoredName,'--no-owner','--no-acl','--exit-on-error'],await readFile(file));
const restored=new Pool({...connection,database:restoredName});let afterRestore;
try{afterRestore=await summary(restored);assert.deepEqual(afterRestore,before);}finally{await restored.end();}
// Do not restart the shared project PG: this check only owns the new history DB.
const sourceAfter=new Pool(connection);let afterSource;
try{afterSource=await summary(sourceAfter);assert.deepEqual(afterSource,before);}finally{await sourceAfter.end();}
const report={timestamp:new Date().toISOString(),container:owner.container,sourceDatabase:instance.database,backupFile:'runtime/history2331/backups/'+id+'.dump',backupBytes:backup.length,backupSHA256:hash(backup),restoredDatabase:restoredName,restoredDatabaseRetained:true,sourceNotOverwritten:true,restoreMatches:true,sourceUnchanged:true,restartTested:false,tables:before,scope:'all fifteen current aitab_lite tables including public widgets, wallpapers and websites, V2 notes and history snapshots/receipts; restore excludes ownership and ACL',scheduledBackupNotEvaluatedByThisScript:true};
await writeFile(new URL('artifacts/itab-2.3.31/history-backup-restore.json',root),JSON.stringify(report,null,2));
console.log(JSON.stringify({restoreMatches:true,sourceUnchanged:true,restartTested:false,backupBytes:backup.length,restoredDatabase:restoredName}));

