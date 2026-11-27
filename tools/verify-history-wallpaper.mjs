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
const file=new URL('wallpaper-ui-before.json',state),hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function desktop(rows){const row=rows.find(r=>r.owner_id==='historyadmin'&&r.kind==='desktop');assert.ok(row);return row;}
function wallpaperIcon(doc){const icon=doc.navConfig.flatMap(g=>g.children).find(n=>n.id==='GgyleQxDTXqLy4T841UO35806');assert.ok(icon);return icon;}
try{
 const db=await pool.connect();let current;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const documents=(await db.query('SELECT owner_id,kind,revision,document FROM aitab_lite.documents ORDER BY owner_id,kind')).rows;
  const stable={};for(const table of ['administrators','members','notes_v2','notes_state','notes_receipts','history_snapshots','history_receipts','schema_version','site_settings']){
   const rows=(await db.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t ORDER BY to_jsonb(t)::text`)).rows;stable[table]={count:rows.length,sha256:hash(rows)};
  }current={database:config.poolOptions.database,checkedAt:new Date().toISOString(),documents,stable};
 }finally{await db.query('ROLLBACK');db.release();}
 if(phase==='before'){
  await writeFile(file,JSON.stringify(current),{flag:'wx',mode:0o600});
  console.log({beforeCaptured:true,revision:desktop(current.documents).revision,wallpaperSource:desktop(current.documents).document.baseConfig.wallpaper.src});
 }else{
  const before=JSON.parse(await readFile(file,'utf8'));assert.equal(before.database,current.database);
  const selected=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/history-wallpaper-selection.json',root),'utf8'));
  const old=desktop(before.documents),saved=desktop(current.documents);
  assert.notEqual(saved.document.baseConfig.wallpaper.src,old.document.baseConfig.wallpaper.src);
  const savedUrl=new URL(saved.document.baseConfig.wallpaper.src),thumbnailUrl=new URL(selected.selectedThumbnail);
  assert.equal(savedUrl.protocol,'https:');
  // The visible list uses an OSS-resized thumbnail; the saved desktop uses the
  // full image. Their origin and path must identify the very same selected file.
  assert.equal(savedUrl.origin+savedUrl.pathname,thumbnailUrl.origin+thumbnailUrl.pathname);
  assert.ok(Number(saved.revision)>Number(old.revision));
  const copy=structuredClone(current.documents),reset=desktop(copy);
  reset.revision=old.revision;reset.document.baseConfig.wallpaper=old.document.baseConfig.wallpaper;
  const oldIcon=wallpaperIcon(old.document),newIcon=wallpaperIcon(reset.document),usageDelta=(newIcon.view??0)-(oldIcon.view??0);
  assert.ok(usageDelta===0||usageDelta===1,'Only the single original wallpaper-icon click may add a usage count');
  if(Object.hasOwn(oldIcon,'view'))newIcon.view=oldIcon.view;else delete newIcon.view;
  assert.ok(isDeepStrictEqual(copy,before.documents),'Unrelated desktop fields or other accounts changed');
  assert.ok(isDeepStrictEqual(current.stable,before.stable),'Account, notes, history or site settings changed');
  const report={checkedAt:current.checkedAt,origin:config.origin,beforeRevision:old.revision,afterRevision:saved.revision,beforeSource:old.document.baseConfig.wallpaper.src,afterSource:saved.document.baseConfig.wallpaper.src,wallpaperIconUsageDelta:usageDelta,selectedThumbnailIdentityMatchesDatabase:true,otherDesktopFieldsAndAccountsUnchanged:true,notesAndHistoryUnchanged:true,readOnlyVerification:true,passed:true,scope:'One original official-wallpaper selection, thumbnail/full-image identity by exact origin+path; no private upload, automatic wallpaper rotation or video-wallpaper acceptance'};
  await writeFile(new URL('artifacts/itab-2.3.31/history-wallpaper-db.json',root),JSON.stringify(report,null,2)+'\n');console.log(report);
 }
}finally{await pool.end();}
