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
const mode=process.argv[2];assert.ok(['before','after'].includes(mode));
const testCase=process.argv[3]||'initial';assert.ok(['initial','retry'].includes(testCase));
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg'),pool=new Pool({...config.poolOptions,statement_timeout:5000});
const groupId='nav_xow-av0M_X',linkId='sVdwd2XhUN',file=new URL(testCase==='initial'?'desktop-drag-18149-before.json':'desktop-drag-18149-retry-before.json',state);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function find(rows){
 const row=rows.find(r=>r.owner_id==='historyadmin'&&r.kind==='desktop');assert.ok(row);
 const group=row.document.navConfig.find(g=>g.id===groupId);assert.ok(group);
 const icon=group.children.find(n=>n.id===linkId);assert.ok(icon);assert.equal(icon.url,'https://example.com/ddlitab-desktop-edited');
 return {row,icon};
}
function differencePaths(a,b,path='documents'){
 if(isDeepStrictEqual(a,b))return [];
 if(a&&b&&typeof a==='object'&&typeof b==='object')return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(key=>differencePaths(a[key],b[key],`${path}.${key}`));
 return [path];
}
try{
 const db=await pool.connect();let documents,stable;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  documents=(await db.query('SELECT owner_id,kind,revision,document FROM aitab_lite.documents ORDER BY owner_id,kind')).rows;
  stable={};for(const table of ['notes_v2','notes_state','notes_receipts','history_snapshots','history_receipts']){
   const rows=(await db.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t ORDER BY to_jsonb(t)::text`)).rows;stable[table]={count:rows.length,sha256:hash(rows)};
  }
 }finally{await db.query('ROLLBACK');db.release();}
 const current={database:config.poolOptions.database,at:new Date().toISOString(),documents,stable};
 const {row,icon}=find(documents);
 if(mode==='before'){
  await writeFile(file,JSON.stringify(current),{flag:'wx',mode:0o600});
  console.log({captured:true,position:icon.pos,revision:row.revision});
 }else{
  const before=JSON.parse(await readFile(file,'utf8'));assert.equal(before.database,current.database);
  const old=find(before.documents);assert.notEqual(icon.pos,old.icon.pos,'Dragging must change the saved grid position');
  assert.ok(Number(row.revision)>Number(old.row.revision));
  assert.equal(old.row.document.baseConfig.icon.autoSort,testCase==='initial');
  assert.equal(row.document.baseConfig.icon.autoSort,false,'Original free layout must remain enabled for this test');
  const reverted=structuredClone(documents);const target=find(reverted);target.icon.pos=old.icon.pos;target.row.revision=old.row.revision;
  target.row.document.baseConfig.icon.autoSort=old.row.document.baseConfig.icon.autoSort;
  const unexpectedPaths=differencePaths(reverted,before.documents);
  await writeFile(new URL(`artifacts/itab-2.3.31/history-desktop-drag-${testCase}-observed.json`,root),JSON.stringify({checkedAt:current.at,testCase,beforePosition:old.icon.pos,afterPosition:icon.pos,unexpectedPaths,searchEnginesChanged:!isDeepStrictEqual(row.document.baseConfig.searchEngine,old.row.document.baseConfig.searchEngine),passed:unexpectedPaths.length===0},null,2)+'\n');
  assert.ok(!unexpectedPaths.length,'No other document field may change; see observed report');
  assert.deepEqual(stable,before.stable,'Notes and history must not change');
  const report={checkedAt:current.at,origin:config.origin,testCase,groupId,linkId,beforePosition:old.icon.pos,afterPosition:icon.pos,beforeRevision:old.row.revision,afterRevision:row.revision,autoSortBefore:old.row.document.baseConfig.icon.autoSort,autoSortAfter:false,onlyTargetPositionAndExpectedLayoutModeChanged:true,searchEnginesUnchanged:true,notesAndHistoryUnchanged:true,readOnlyVerification:true,passed:true,scope:'One synthetic icon moved inside its existing group in original free layout; initial failure and saved search URLs were not erased or reset, not cross-group/folder or multi-icon drag'};
  await writeFile(new URL('artifacts/itab-2.3.31/history-desktop-drag-db.json',root),JSON.stringify(report,null,2)+'\n');console.log(report);
 }
}finally{await pool.end();}
