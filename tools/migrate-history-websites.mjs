// One additive migration in the current 18149 test DB. No personal rows changed.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8'))),instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.database,instance.database);assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const inspected=spawnSync('docker',['inspect','ddlitab-2331-pg'],{encoding:'utf8',windowsHide:true});assert.equal(inspected.status,0);assert.equal(JSON.parse(inspected.stdout)[0].Config.Labels.project,'ddlitab-2331');
const owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));
const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg');
const pool=new Pool({...config.poolOptions,user:'postgres',password:owner.adminPassword});
const stable=['administrators','documents','history_receipts','history_snapshots','members','notes_receipts','notes_state','notes_v2','schema_version','site_settings'];
async function snapshot(){const result={};for(const name of stable){const rows=(await pool.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')).rows;result[name]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};}return result;}
try{
 assert.equal((await pool.query("SELECT to_regclass('aitab_lite.public_websites') AS existing")).rows[0].existing,null,'Already migrated; do not overwrite');
 const before=await snapshot(),id=new Date().toISOString().replace(/[^0-9]/g,'');
 const backup=spawnSync('docker',['exec','ddlitab-2331-pg','pg_dump','-U','postgres','-d',instance.database,'-Fc','--no-owner','--no-acl'],{windowsHide:true,maxBuffer:64e6});assert.equal(backup.status,0);
 await mkdir(new URL('backups/',state),{recursive:true});const backupPath='runtime/history2331/backups/before-websites-'+id+'.dump';await writeFile(new URL(backupPath,root),backup.stdout,{flag:'wx',mode:0o600});
 const sql=await readFile(new URL('source/webos/ddli-lite/migrations/006-public-websites.sql',root),'utf8');
 await pool.query(sql.replace('COMMIT;','GRANT SELECT,INSERT,UPDATE ON aitab_lite.public_websites TO ddlitab_runtime;\nCOMMIT;'));
 const after=await snapshot();assert.deepEqual(after,before);
 const report={timestamp:new Date().toISOString(),database:instance.database,passed:true,backupPath,newTable:'aitab_lite.public_websites',initialRows:0,personalAndExistingBusinessTablesUnchanged:true,before,after};
 await writeFile(new URL('artifacts/itab-2.3.31/websites-migration.json',root),JSON.stringify(report,null,2)+'\n');console.log({passed:true,initialRows:0,existingBusinessTablesUnchanged:true});
}finally{await pool.end();}
