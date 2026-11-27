// Read-only database check after the real UI round trip.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root),artifacts=new URL('artifacts/itab-2.3.31/',root);
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8'))),instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.database,instance.database);
const migration=JSON.parse(await readFile(new URL('site-settings-migration.json',artifacts),'utf8'));
const report=JSON.parse(await readFile(new URL('site-settings-browser.json',artifacts),'utf8'));
assert.equal(migration.database,instance.database);assert.equal(report.passed,true);assert.equal(report.configurationRestored,true);
const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg'),pool=new Pool(config.poolOptions);
try{
 const after={};for(const name of Object.keys(migration.before)){
  assert.ok(['administrators','documents','history_receipts','history_snapshots','members','notes_receipts','notes_state','notes_v2','schema_version','public_websites'].includes(name));
  const rows=(await pool.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')).rows;
  after[name]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};
 }
 assert.deepEqual(after,migration.before);
 const settings=(await pool.query('SELECT site_basics,registration_open,default_desktop,revision FROM aitab_lite.site_settings WHERE singleton')).rows[0];
 assert.deepEqual(settings.site_basics,migration.defaultSiteBasics);assert.equal(settings.registration_open,false);assert.equal(settings.default_desktop,null);
 const publicValue=await (await fetch(config.origin+'/dtab/site-settings')).json();assert.deepEqual(publicValue,{code:200,data:settings.site_basics});
 Object.assign(report,{database:instance.database,dataCheckedAt:new Date().toISOString(),personalAndPublicWebsiteTablesUnchanged:true,before:migration.before,after,configurationAfter:settings.site_basics,registrationOpen:false,defaultTemplateUnchanged:true,settingsRevision:Number(settings.revision)});
 delete report.personalDataChecksPending;
 await writeFile(new URL('site-settings-browser.json',artifacts),JSON.stringify(report,null,2)+'\n');
 console.log({passed:true,unchangedTables:Object.keys(after).length,siteConfigurationRestored:true,registrationStillClosed:true});
}finally{await pool.end();}
