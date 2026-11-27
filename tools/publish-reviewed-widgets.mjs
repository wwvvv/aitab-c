// Publish only this import's reviewed built-in entries. No recurring sync.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),load=async p=>JSON.parse(await readFile(new URL(p,root)));
const imported=await load('artifacts/itab-2.3.31/widget-import-result.json'),snapshot=await load(imported.sourceSnapshot),preview=await load('artifacts/itab-2.3.31/widgets-original-preview.json');
assert.equal(imported.passed,true);assert.equal(preview.actualBrowser,true);assert.deepEqual(preview.errors,[]);assert.equal(preview.rows.length,45);
const config=buildConfig(await load('runtime/history2331/config.json'));assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.database,imported.database);
const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg'),pool=new Pool(config.poolOptions),db=await pool.connect();
try{
 await db.query('BEGIN');const rows=(await db.query('SELECT * FROM aitab_lite.public_widgets ORDER BY id FOR UPDATE')).rows;
 assert.equal(rows.length,45);assert.ok(rows.every(r=>!r.published&&!r.recommended),'Do not repeat or overwrite later administrator changes');
 const reviewed=rows.filter(r=>r.original.component!=='games'&&imported.eligibleForReview.includes(r.original.component));
 for(const r of rows)assert.deepEqual(r.original,snapshot.items.find(i=>i.original._id===r.id).original);
 for(const r of reviewed)assert.ok(preview.rows.some(p=>p.name===r.name&&p.text.includes('添加')));
 await db.query("UPDATE aitab_lite.public_widgets SET published=true,recommended=true,review_note='原版入口及实际卡片预览通过；未逐项重测完整操作' WHERE id=ANY($1::text[])",[reviewed.map(r=>r.id)]);
 await db.query('COMMIT');await writeFile(new URL('artifacts/itab-2.3.31/widgets-publication.json',root),JSON.stringify({checkedAt:new Date().toISOString(),database:imported.database,passed:true,published:reviewed.map(r=>({id:r.id,component:r.original.component,name:r.name})),pending:rows.filter(r=>!reviewed.includes(r)).map(r=>({id:r.id,name:r.name,reason:r.review_note})),scope:'Built-in original entry and browser preview smoke; not every full workflow. External tools and specialized functions remain unpublished.',pdfPublished:false},null,2));
 console.log({published:reviewed.length,pending:rows.length-reviewed.length,pdfPublished:false});
}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();await pool.end();}
