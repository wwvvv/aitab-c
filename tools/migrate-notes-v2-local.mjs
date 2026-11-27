// Explicit additive migration of this project's NEW local test DB only.
import assert from 'node:assert/strict';import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url),state=new URL('runtime/local2331/',root);
const owner=JSON.parse(await readFile(new URL('owner.json',state),'utf8'));
assert.equal(owner.container,'ddlitab-2331-pg');assert.equal(owner.volume,'ddlitab-2331-pg-data');
function docker(args,input){const result=spawnSync('docker',args,{input,windowsHide:true,timeout:120000,maxBuffer:64*1024*1024});assert.equal(result.status,0,'Docker '+args[0]+' failed');return result.stdout;}
const container=JSON.parse(docker(['inspect',owner.container]).toString())[0];
assert.equal(container.Config.Labels.project,'ddlitab-2331');assert.ok(container.Mounts.some(m=>m.Name===owner.volume));
assert.deepEqual(container.HostConfig.PortBindings['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:'15439'}]);
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg');
const pool=new Pool({host:'127.0.0.1',port:15439,user:'postgres',password:owner.adminPassword,database:'ddli_lite_2331'});
try{
 assert.equal((await pool.query('SELECT current_database() AS name')).rows[0].name,'ddli_lite_2331');
 const exists=(await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='aitab_lite' AND tablename IN ('notes_state','notes_v2','notes_receipts')")).rows;
 assert.equal(exists.length,0,'V2 tables already exist; inspect before attempting another migration');
 const archive=docker(['exec',owner.container,'pg_dump','-U','postgres','-d','ddli_lite_2331','-Fc','--no-owner','--no-acl']);
 docker(['exec','-i',owner.container,'pg_restore','--list'],archive);
 const dir=new URL('backups/',state);await mkdir(dir,{recursive:true});
 const name='before-notes-v2-'+Date.now()+'.dump';await writeFile(new URL(name,dir),archive,{flag:'wx',mode:0o600});
 const hash=createHash('sha256').update(archive).digest('hex');await writeFile(new URL(name+'.sha256',dir),hash+'\n',{flag:'wx',mode:0o600});
 let sql=await readFile(new URL('source/webos/ddli-lite/migrations/004-notes-v2.sql',root),'utf8');
 assert.equal(sql.split('COMMIT;').length,2);
 sql=sql.replace('COMMIT;',`GRANT SELECT,INSERT,UPDATE ON aitab_lite.notes_state,aitab_lite.notes_v2 TO ddlitab_runtime;
 GRANT SELECT,INSERT ON aitab_lite.notes_receipts TO ddlitab_runtime;
 COMMIT;`);
 await pool.query(sql);
 const report={timestamp:new Date().toISOString(),database:'ddli_lite_2331',additiveMigration:true,
  tables:['notes_state','notes_v2','notes_receipts'],preMigrationBackup:'runtime/local2331/backups/'+name,
  backupBytes:archive.length,backupSHA256:hash,existingRowsNotMigrated:true,originalAppsPreserved:true};
 await writeFile(new URL('artifacts/itab-2.3.31/notes-v2-local-migration.json',root),JSON.stringify(report,null,2));console.log(report);
}finally{await pool.end();}
