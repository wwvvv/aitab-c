// Read-only corroboration for the Vben default-desktop save/restore UI workflow.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {readFile,writeFile} from 'node:fs/promises';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8')));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.host,'127.0.0.1');assert.equal(config.poolOptions.port,15439);
assert.match(config.poolOptions.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const phase=process.argv[2];assert.ok(['before','saved','restored'].includes(phase));
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg');
const pool=new Pool({...config.poolOptions,statement_timeout:5000});
const file=new URL('template-ui-before.json',state),hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
try{
 const db=await pool.connect();let current;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const settings=(await db.query('SELECT registration_open,default_desktop,revision FROM aitab_lite.site_settings WHERE singleton')).rows[0];assert.ok(settings);
  const desktop=(await db.query("SELECT document FROM aitab_lite.documents WHERE owner_id='historyadmin' AND kind='desktop'")).rows[0]?.document;assert.ok(desktop);
  const stable={};
  for(const table of ['administrators','documents','members','notes_v2','notes_state','notes_receipts','history_snapshots','history_receipts','schema_version']){
   const rows=(await db.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t ORDER BY to_jsonb(t)::text`)).rows;
   stable[table]={count:rows.length,sha256:hash(rows)};
  }
  current={checkedAt:new Date().toISOString(),database:config.poolOptions.database,settings,desktop,stable};
 }finally{await db.query('ROLLBACK');db.release();}
 if(phase==='before'){
  assert.equal(current.settings.registration_open,false);assert.equal(current.settings.default_desktop,null,'Do not overwrite a pre-existing custom default');
  await writeFile(file,JSON.stringify(current),{flag:'wx',mode:0o600});
  console.log({baselineCaptured:true,registrationOpen:false,defaultDesktop:null,settingsRevision:current.settings.revision});
 }else{
  const before=JSON.parse(await readFile(file,'utf8'));assert.equal(before.database,current.database);
  assert.ok(isDeepStrictEqual(before.stable,current.stable),'Existing accounts, documents, notes or history changed');
  assert.equal(current.settings.registration_open,false,'Never open registration in this workflow');
  const expected=phase==='saved'?before.desktop:before.settings.default_desktop;
  assert.ok(isDeepStrictEqual(current.settings.default_desktop,expected),'Default template does not match the intended UI action');
  assert.equal(BigInt(current.settings.revision),BigInt(before.settings.revision)+BigInt(phase==='saved'?1:2));
  const report={checkedAt:current.checkedAt,origin:config.origin,phase,readOnlyVerification:true,beforeRevision:before.settings.revision,afterRevision:current.settings.revision,registrationStayedClosed:true,defaultMatchesIntendedAction:true,existingAccountAndDocumentTablesUnchanged:true,notesAndHistoryUnchanged:true,defaultTemplateRestored:phase==='restored',newUserInheritanceTested:false,passed:true,scope:'Actual Vben save/null restore corroborated by PG; no user creation, credential changes or account disable'};
  await writeFile(new URL(`artifacts/itab-2.3.31/history-default-template-${phase}.json`,root),JSON.stringify(report,null,2)+'\n');console.log(report);
 }
}finally{await pool.end();}
