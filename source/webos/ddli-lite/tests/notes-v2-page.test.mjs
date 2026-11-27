import test from 'node:test';import assert from 'node:assert/strict';
import {notesSyncPage} from '../src/notes-v2-page.mjs';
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
