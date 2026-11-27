import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),run=new Date().toISOString().replace(/\D/g,'');
const directory=`artifacts/itab-2.3.31/widget-import/snapshot-${run}/`;
await mkdir(new URL(directory,root),{recursive:true});
const categories=['efficiency','tool','develop','design','ideas','game','others'],lists=[];
for(const category of ['',...categories]){
 const url=new URL('https://base.itab.link/widget/list');url.search=new URLSearchParams({category,size:'50',page:'1',sortKey:'updateTime'});
 const response=await fetch(url,{signal:AbortSignal.timeout(30000)});assert.equal(response.status,200);const body=await response.json();
 await writeFile(new URL(directory+(category||'all')+'.json',root),JSON.stringify({url:url.href,body},null,2),{flag:'wx'});
 assert.equal(body.code,200);assert.equal(body.data.length,body.count);assert.equal(new Set(body.data.map(r=>r._id)).size,body.count);
 lists.push({category,rows:body.data});
}
const items=lists[0].rows.map((row,index)=>({original:row,originalRank:index,categories:lists.slice(1).filter(l=>l.rows.some(r=>r._id===row._id)).map(l=>l.category)}));
for(const l of lists.slice(1))assert.ok(l.rows.every(r=>items.some(i=>i.original._id===r._id)));
await writeFile(new URL(directory+'snapshot.json',root),JSON.stringify({capturedAt:new Date().toISOString(),items},null,2),{flag:'wx'});
await writeFile(new URL('artifacts/itab-2.3.31/widget-import/current-snapshot.json',root),JSON.stringify({snapshot:directory+'snapshot.json',count:items.length},null,2));
console.log({count:items.length,categories:lists.map(l=>({category:l.category,count:l.rows.length})),items:items.map(i=>({component:i.original.component,name:i.original.name,categories:i.categories}))});
