// Restore an actual scheduler-produced archive into a NEW local database.
import {readFile,readdir,realpath,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg');
const root=new URL('../',import.meta.url),dir=fileURLToPath(new URL('runtime/history2331/scheduled-backups/',root));
const files=(await readdir(dir)).filter(n=>/^scheduled-\d{8}T\d{6}Z-\d+\.dump$/.test(n)).sort();
assert.ok(files.length,'No completed scheduled archive');const name=files.at(-1),file=path.join(dir,name);
assert.equal(await realpath(file),file);const bytes=await readFile(file);
const sha=x=>createHash('sha256').update(x).digest('hex');
assert.equal(sha(bytes),(await readFile(file+'.sha256','utf8')).split(/\s/)[0]);
function docker(args,input){const r=spawnSync('docker',args,{input,windowsHide:true,timeout:120000,maxBuffer:16e6});if(r.status!==0)throw Error('Local Docker verification failed: '+args[0]);return r.stdout;}
const container='ddlitab-2331-pg',info=JSON.parse(docker(['inspect',container]))[0];
assert.equal(info.Config.Labels.project,'ddlitab-2331');assert.ok(info.Mounts.some(m=>m.Name==='ddlitab-2331-pg-data'));
assert.deepEqual(info.NetworkSettings.Ports['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:'15439'}]);
const backupInfo=JSON.parse(docker(['inspect','ddlitab-history2331-backup']))[0];
assert.equal(backupInfo.Config.Labels.project,'ddlitab-history2331');assert.equal(backupInfo.State.Health.Status,'healthy');
assert.equal(Object.keys(backupInfo.HostConfig.PortBindings||{}).length,0);
const owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));assert.equal(owner.container,container);
const restoredName='ddli_lite_hsched_'+Date.now()+'_'+randomBytes(3).toString('hex');
docker(['exec',container,'createdb','-U','postgres',restoredName]);
docker(['exec','-i',container,'pg_restore','-U','postgres','-d',restoredName,'--no-owner','--no-acl','--exit-on-error'],bytes);
const opts={host:'127.0.0.1',port:15439,user:'postgres',password:owner.adminPassword,connectionTimeoutMillis:3000};
const instance=JSON.parse(await readFile(new URL('runtime/history2331/instance.json',root),'utf8'));
assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);assert.equal(instance.origin,'http://127.0.0.1:18149');
assert.equal((await readFile(new URL('runtime/history2331/backup.database',root),'utf8')).trim(),instance.database);
const source=new Pool({...opts,database:instance.database}),restored=new Pool({...opts,database:restoredName});
const tables=['administrators','documents','history_receipts','history_snapshots','login_buckets','members','notes_receipts','notes_state','notes_v2','schema_version','sessions','site_settings'];
const stable=tables.filter(t=>!['sessions','login_buckets'].includes(t)),counts={};
try{
 assert.deepEqual((await restored.query("SELECT tablename FROM pg_tables WHERE schemaname='aitab_lite' ORDER BY tablename")).rows.map(r=>r.tablename),tables);
 for(const table of tables){
  const query=`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t ORDER BY to_jsonb(t)::text`;
  const rows=(await restored.query(query)).rows;counts[table]=rows.length;
  if(stable.includes(table))assert.equal(sha(JSON.stringify(rows)),sha(JSON.stringify((await source.query(query)).rows)),table+' changed since scheduled backup');
 }
}finally{await source.end();await restored.end();}
const report={timestamp:new Date().toISOString(),archive:name,archiveBytes:bytes.length,archiveSHA256:sha(bytes),scheduledContainerHealthy:true,noPublishedPorts:true,restoredDatabase:restoredName,sourceNotOverwritten:true,allTwelveTablesRestored:true,stableTablesMatchCurrent:stable,restoredRowCounts:counts,sessionAndRateLimitRowsRestoredButNotComparedToLive:true,rolesAndACLRestored:false};
await writeFile(new URL('artifacts/itab-2.3.31/history-scheduled-backup-restore.json',root),JSON.stringify(report,null,2));
console.log({archive:name,archiveBytes:bytes.length,allTwelveTablesRestored:true,stableTablesMatchCurrent:true,restoredDatabase:restoredName});
