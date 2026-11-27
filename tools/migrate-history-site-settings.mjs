// Add one public-settings column to the approved 18149 database only.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8'))),instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.database,instance.database);
assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const inspect=spawnSync('docker',['inspect','ddlitab-2331-pg'],{encoding:'utf8',windowsHide:true});assert.equal(inspect.status,0);assert.equal(JSON.parse(inspect.stdout)[0].Config.Labels.project,'ddlitab-2331');
const owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));
const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg');
const pool=new Pool({...config.poolOptions,user:'postgres',password:owner.adminPassword});
const stable=['administrators','documents','history_receipts','history_snapshots','members','notes_receipts','notes_state','notes_v2','schema_version','public_websites'];
async function snapshot(){const value={};for(const name of stable){const rows=(await pool.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')).rows;value[name]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};}return value;}
try{
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='aitab_lite' AND table_name='site_settings' AND column_name='site_basics'")).rows[0].n,0,'Already migrated; do not repeat');
 const before=await snapshot(),oldSettings=(await pool.query('SELECT registration_open,default_desktop,revision FROM aitab_lite.site_settings WHERE singleton')).rows[0];
 const backup=spawnSync('docker',['exec','ddlitab-2331-pg','pg_dump','-U','postgres','-d',instance.database,'-Fc','--no-owner','--no-acl'],{windowsHide:true,maxBuffer:64e6});assert.equal(backup.status,0);
 const backupPath='runtime/history2331/backups/before-site-settings-'+new Date().toISOString().replace(/[^0-9]/g,'')+'.dump';
 await mkdir(new URL('backups/',state),{recursive:true});await writeFile(new URL(backupPath,root),backup.stdout,{flag:'wx',mode:0o600});
 await pool.query(await readFile(new URL('source/webos/ddli-lite/migrations/008-site-basics.sql',root),'utf8'));
 const after=await snapshot(),settings=(await pool.query('SELECT registration_open,default_desktop,revision,site_basics FROM aitab_lite.site_settings WHERE singleton')).rows[0];
 const {site_basics,...originalColumns}=settings;assert.deepEqual(after,before);assert.deepEqual(originalColumns,oldSettings);
 const report={checkedAt:new Date().toISOString(),passed:true,database:instance.database,backupPath,backupBytes:backup.stdout.length,backupSha256:createHash('sha256').update(backup.stdout).digest('hex'),addedColumn:'aitab_lite.site_settings.site_basics',personalAndPublicWebsiteTablesUnchanged:true,existingSettingsColumnsUnchanged:true,before,after,defaultSiteBasics:site_basics};
 await writeFile(new URL('artifacts/itab-2.3.31/site-settings-migration.json',root),JSON.stringify(report,null,2)+'\n');
 console.log({passed:true,backupBytes:backup.stdout.length,unchangedTables:stable.length,existingSettingsColumnsUnchanged:true});
}finally{await pool.end();}
