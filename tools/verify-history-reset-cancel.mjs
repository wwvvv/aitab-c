// No reset is applied. Compare stable business tables before/after native previews.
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
const phase=process.argv[2];assert.ok(['before','after'].includes(phase));
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg'),pool=new Pool({...config.poolOptions,statement_timeout:5000});
const file=new URL('reset-cancel-ui-before.json',state),hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
try{
 const db=await pool.connect();let result;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const tables={};
  for(const name of ['administrators','documents','members','notes_v2','notes_state','notes_receipts','history_snapshots','history_receipts','schema_version','site_settings']){
   const rows=(await db.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${name} t ORDER BY to_jsonb(t)::text`)).rows;tables[name]={count:rows.length,sha256:hash(rows)};
  }
  result={checkedAt:new Date().toISOString(),database:config.poolOptions.database,tables};
 }finally{await db.query('ROLLBACK');db.release();}
 if(phase==='before'){
  await writeFile(file,JSON.stringify(result),{flag:'wx',mode:0o600});console.log({baselineCaptured:true,stableTables:10});
 }else{
  const before=JSON.parse(await readFile(file,'utf8'));assert.equal(before.database,result.database);
  assert.ok(isDeepStrictEqual(before.tables,result.tables),'Preview/cancel must not modify stable business tables');
  const report={checkedAt:result.checkedAt,origin:config.origin,stableTablesUnchanged:10,readOnlyVerification:true,resetApplied:false,passed:true,scope:'Native desktop reset preview/cancel only; does not prove actual reset commit'};
  await writeFile(new URL('artifacts/itab-2.3.31/history-reset-cancel-db.json',root),JSON.stringify(report,null,2)+'\n');console.log(report);
 }
}finally{await pool.end();}
