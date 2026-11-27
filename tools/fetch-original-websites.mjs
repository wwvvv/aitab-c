// Read the original public catalog only; no account, cookies, or user desktop.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {websiteCategories} from '../source/webos/ddli-lite/src/website-contract.mjs';
const root=new URL('../',import.meta.url),run=new Date().toISOString().replace(/[^0-9]/g,'');
const relative='artifacts/itab-2.3.31/website-import/snapshot-'+run+'/',directory=new URL(relative,root);
await mkdir(directory,{recursive:false});
const categories=[],index=new Map();
for(const type of ['',...websiteCategories.filter(Boolean)]){
 const collected=[];let count,pages;
 for(let page=1;page<=Math.max(pages||1,1);page++){
  const url=new URL('https://base.itab.link/website/list');
  for(const[key,value]of Object.entries({type,page:String(page),size:'100',lang:'zh',name:'',source:'itab'}))url.searchParams.set(key,value);
  const r=await fetch(url,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(20000)});assert.equal(r.status,200);
  const body=await r.json();assert.equal(body.code,200);assert.ok(Array.isArray(body.data));assert.ok(Number.isSafeInteger(body.count)&&body.count>=0&&body.count<=20000);
  if(page===1){count=body.count;pages=Math.ceil(count/100);}assert.equal(body.count,count,'Catalog changed during read; keep partial snapshot and retry explicitly');
  await writeFile(new URL((type||'popular')+'-'+page+'.json',directory),JSON.stringify({url:url.href,fetchedAt:new Date().toISOString(),body},null,2)+'\n',{flag:'wx'});
  assert.equal(body.data.length,Math.min(100,count-(page-1)*100));
  for(const row of body.data){assert.equal(typeof row._id,'string');assert.equal(typeof row.name,'string');assert.equal(typeof row.url,'string');collected.push(row._id);let item=index.get(row._id);if(!item){item={originalId:row._id,original:row,memberships:[]};index.set(row._id,item);}item.memberships.push({category:type,rank:collected.length-1});}
 }
 assert.equal(collected.length,count);assert.equal(new Set(collected).size,count,'Duplicate original ID across pages');
 categories.push({type,count,pages,ids:collected});console.log({category:type||'popular',count,pages});
}
const websites=[...index.values()],special=websites.filter(w=>!/^https?:\/\//i.test(w.original.url));
const result={fetchedAt:new Date().toISOString(),source:'https://base.itab.link/website/list',directory:relative,categories,websites};
await writeFile(new URL('snapshot.json',directory),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
await writeFile(new URL('artifacts/itab-2.3.31/website-import/current-snapshot.json',root),JSON.stringify({directory:relative,snapshot:relative+'snapshot.json',websites:websites.length,categories:categories.map(({type,count,pages})=>({type,count,pages})),special:special.map(w=>({originalId:w.originalId,name:w.original.name,url:w.original.url})),multipleCategories:websites.filter(w=>w.memberships.filter(m=>m.category).length>1).length},null,2)+'\n');
console.log({complete:true,websites:websites.length,special:special.length,multipleCategories:websites.filter(w=>w.memberships.filter(m=>m.category).length>1).length,snapshot:relative+'snapshot.json'});
