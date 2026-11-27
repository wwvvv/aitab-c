import test from 'node:test';import assert from 'node:assert/strict';
import {notesSyncPage} from '../src/notes-v2-page.mjs';
import {createSessionClient} from '../src/browser/session-client.mjs';
import {responseBodyLimit} from '../src/component-transport.mjs';
const rows=Array.from({length:6},(_,i)=>({cursor:i+1,document:{id:'n'+i,version:1,content:'中文'.repeat(100),deleted:i===3}}));
test('byte-limited pages preserve every update/deletion and do not advance past unsent data',()=>{
 let since=0;const found=[];
 for(let i=0;i<10;i++){
  const page=notesSyncPage(rows.filter(row=>row.cursor>since),since,9,{byteLimit:1500});
  assert.ok(Buffer.byteLength(JSON.stringify({code:200,data:page}))<=1500);
  found.push(...page.updates.map(n=>n.id),...page.deletes.map(n=>n.id));
  if(!page.hasMore){assert.equal(page.serverTime,9);break}
  assert.ok(page.serverTime>since);assert.ok(page.serverTime<9);since=page.serverTime;
 }
 assert.deepEqual(found.sort(),rows.map(row=>row.document.id).sort());
 assert.equal(new Set(found).size,6);
 assert.throws(()=>notesSyncPage(rows,0,9,{byteLimit:200}),error=>error.status===413);
 const limited=notesSyncPage(rows,0,9,{rowLimit:2});assert.equal(limited.serverTime,2);assert.equal(limited.hasMore,true);
 assert.equal(responseBodyLimit('/dtab/notes/sync',new Response()),4*1024*1024);
});
function clientFixture(pages){
 const calls=[];const client=createSessionClient({fetchImpl:async(path,options)=>{
  if(path==='/dtab/auth/login')return Response.json({code:200,data:{authenticated:true,user:{userId:'fixture'},csrfToken:'csrf'}});
  calls.push(JSON.parse(options.body));const item=pages.shift();if(item instanceof Error)throw item;
  return Response.json({code:200,data:item});
 }});return {client,calls};
}
test('browser gathers pages, resolves newer updates/tombstones, and returns only completed cursor',async()=>{
 const f=clientFixture([{updates:[{id:'a',version:1},{id:'b',version:1}],deletes:[],serverTime:2,hasMore:true},
  {updates:[{id:'b',version:2}],deletes:[{id:'a',version:2}],serverTime:4,hasMore:false}]);
 await f.client.login('fixture','synthetic');const value=await f.client.notes('sync',{since:0});
 assert.deepEqual(f.calls,[{since:0},{since:2}]);assert.deepEqual(value,{updates:[{id:'b',version:2}],deletes:[{id:'a',version:2}],serverTime:4});
});
test('failed or non-advancing later page rejects whole result, with no partial success',async()=>{
 for(const last of [Error('offline'),{updates:[],deletes:[],serverTime:2,hasMore:true}]){
  const f=clientFixture([{updates:[{id:'a'}],deletes:[],serverTime:2,hasMore:true},last]);await f.client.login('fixture','synthetic');
  await assert.rejects(f.client.notes('sync',{since:0}),/offline|pagination/);assert.equal(f.calls.length,2);
 }
});
