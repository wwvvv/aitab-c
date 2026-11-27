// Metadata only. Keep every original response; never download image files.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),run=new Date().toISOString().replace(/[^0-9]/g,'');
const relative='artifacts/itab-2.3.31/wallpaper-import/snapshot-'+run+'/',directory=new URL(relative,root);
await mkdir(directory,{recursive:true});
async function read(path,params={}){
 const url=new URL(path,'https://base.itab.link');for(const[k,v]of Object.entries(params))url.searchParams.set(k,String(v));
 const response=await fetch(url,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(30000)});assert.equal(response.status,200);
 const body=await response.json();assert.equal(body.code,200);return {url:url.href,fetchedAt:new Date().toISOString(),body};
}
const categoryResponse=await read('/wallpaper/main-category');
await writeFile(new URL('categories.json',directory),JSON.stringify(categoryResponse,null,2),{flag:'wx'});
const categories=categoryResponse.body.data;assert.ok(Array.isArray(categories));
assert.deepEqual(categories.map(c=>c.id),['','nature','acg','art','architecture','life','geometry','people','other']);
const lists=[];
for(const {category,sortKey} of [{category:'',sortKey:'updateTime'},{category:'',sortKey:'useTotal'},...categories.filter(c=>c.id).map(c=>({category:c.id,sortKey:'updateTime'}))]){
 const rows=[];let count;
 for(let page=1;page<=100;page++){
  const record=await read('/wallpaper/list',{category,sortKey,page,size:2000});
  await writeFile(new URL(`${category||'all'}-${sortKey}-${page}.json`,directory),JSON.stringify(record,null,2),{flag:'wx'});
  const body=record.body;assert.ok(Array.isArray(body.data));assert.ok(body.data.length<=2000);
  if(body.count!==undefined){assert.ok(Number.isSafeInteger(body.count)&&body.count>=0);if(count===undefined)count=body.count;else assert.equal(body.count,count,'Source changed during capture');}
  rows.push(...body.data);
  if(rows.length===count||body.data.length<2000)break;
 }
 if(count!==undefined)assert.equal(rows.length,count);else count=rows.length;
 assert.equal(new Set(rows.map(r=>r._id)).size,count);
 lists.push({category,sortKey,count,rows});console.log({category:category||'all',sortKey,count});
}
const latest=lists[0].rows,hot=lists[1].rows,index=new Map(latest.map((r,i)=>[r._id,{original:r,latestRank:i,hotRank:hot.findIndex(h=>h._id===r._id),categories:[]} ]));
assert.deepEqual([...index.keys()].sort(),hot.map(r=>r._id).sort());
for(const list of lists.slice(2))for(const row of list.rows){const item=index.get(row._id);assert.ok(item);assert.equal(item.original.raw,row.raw);assert.equal(item.original.thumb,row.thumb);item.categories.push(list.category);}
for(const item of index.values()){assert.match(item.original._id,/^[a-f0-9]{24}$/);for(const key of ['raw','thumb']){const url=new URL(item.original[key]);assert.ok(['http:','https:'].includes(url.protocol));assert.equal(url.hostname,'files.itab.link');}assert.ok(item.hotRank>=0);}
const snapshot={fetchedAt:new Date().toISOString(),categories,lists:lists.map(({rows,...rest})=>({...rest,ids:rows.map(r=>r._id)})),items:[...index.values()]};
await writeFile(new URL('snapshot.json',directory),JSON.stringify(snapshot,null,2),{flag:'wx'});
await writeFile(new URL('artifacts/itab-2.3.31/wallpaper-import/current-snapshot.json',root),JSON.stringify({snapshot:relative+'snapshot.json',count:index.size},null,2));
console.log({complete:true,count:index.size,multipleCategories:snapshot.items.filter(i=>i.categories.length>1).length,uncategorized:snapshot.items.filter(i=>!i.categories.length).length,snapshot:relative+'snapshot.json'});

