// Read-only live verification against the archived original data, all pages.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
import {prepareOriginalWebsites} from './import-original-websites.mjs';
const root=new URL('../',import.meta.url),config=buildConfig(JSON.parse(await readFile(new URL('runtime/history2331/config.json',root),'utf8')));
assert.equal(config.origin,'http://127.0.0.1:18149');
const result=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/website-import-result.json',root),'utf8'));
assert.equal(result.database,config.poolOptions.database);assert.equal(result.passed,true);
const snapshot=JSON.parse(await readFile(new URL(result.sourceSnapshot,root),'utf8')),prepared=prepareOriginalWebsites(snapshot),byId=new Map(prepared.websites.map(w=>[w.id,w]));
const categoryChecks=[];let all=[];
for(const category of snapshot.categories){
 const collected=[];let total;
 for(let page=1;page<=Math.max(1,Math.ceil((total||0)/100));page++){
  const params=new URLSearchParams({type:category.type,page:String(page),size:'100',lang:'zh',source:'itab'});
  const response=await fetch(config.origin+'/website/list?'+params,{redirect:'error',signal:AbortSignal.timeout(10000)});assert.equal(response.status,200);
  const body=await response.json();assert.equal(body.provenance,'DDLI public website library');if(page===1)total=body.count;assert.equal(body.count,total);collected.push(...body.data);
 }
 assert.equal(collected.length,total);assert.equal(new Set(collected.map(w=>w._id)).size,collected.length);
 const expected=prepared.websites.filter(w=>!category.type||w.categories.includes(category.type)).sort((a,b)=>a.sortOrder-b.sortOrder);
 const originals=collected.filter(w=>byId.has(w._id));assert.deepEqual(originals.map(w=>w._id),expected.map(w=>w.id));
 for(const row of originals){const w=byId.get(row._id);assert.equal(row.name,w.name);assert.equal(row.url,w.url);assert.equal(row.imgSrc,w.icon);assert.equal(row.description,w.description);assert.equal(row.backgroundColor,w.backgroundColor);}
 categoryChecks.push({category:category.type||'popular',originalCount:expected.length,actualOriginalCount:originals.length,otherLocalCount:total-originals.length,orderAndFieldsMatch:true});if(!category.type)all=collected;
}
const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg'),pool=new Pool(config.poolOptions);
try{
 const after={};for(const name of Object.keys(result.before)){const rows=(await pool.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')).rows;after[name]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};}assert.deepEqual(after,result.before);
 const rows=(await pool.query('SELECT id,categories,published FROM aitab_lite.public_websites WHERE id=ANY($1::uuid[])',[prepared.websites.map(w=>w.id)])).rows;assert.equal(rows.length,4420);assert.equal(rows.filter(w=>w.categories.length>1).length,789);assert.ok(rows.every(w=>w.published));
 const report={checkedAt:new Date().toISOString(),origin:config.origin,database:config.poolOptions.database,passed:true,readOnly:true,originalWebsitesVerified:4420,multipleCategoriesPreserved:789,excludedInternalEntries:8,allPagesAndFieldsVerified:true,allSourceCategoryOrdersPreserved:true,categoryChecks,personalTablesUnchanged:true,before:result.before,after,totalPublicWebsites:all.length};
 await writeFile(new URL('artifacts/itab-2.3.31/website-import-verification.json',root),JSON.stringify(report,null,2)+'\n');console.log({passed:true,originalWebsitesVerified:4420,multipleCategories:789,allCategoryOrdersPreserved:true,personalTablesUnchanged:true,totalPublicWebsites:all.length});
}finally{await pool.end();}
