// Operates only on an explicitly provided loopback test Worker and its own newly
// generated records. The named public game must already be acquired and approved.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const origin=process.env.AITAB_RUNTIME_TEST_ORIGIN,appId=process.env.AITAB_RUNTIME_TEST_APP;
if(!/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin)||!/^desktop\.[a-f0-9]+$/.test(appId))throw Error('Dedicated loopback Worker and desktop fixture required');
const credentials={username:process.env.AITAB_TEST_USERNAME,password:process.env.AITAB_TEST_PASSWORD};
if(!credentials.username||!credentials.password)throw Error('Missing test credentials');
let cookie='',csrf='';
async function call(path,input,{skipCsrf=false}={}){
 const res=await fetch(origin+'/api/v1'+path,{method:input?'POST':'GET',headers:{Origin:origin,Cookie:cookie,...(input?{'Content-Type':'application/json'}:{}),...(!skipCsrf&&csrf?{'X-CSRF-Token':csrf}:{})},body:input?JSON.stringify(input):undefined,redirect:'error'});
 if(path==='/auth/login')cookie=res.headers.get('set-cookie')?.split(';')[0]||'';
 assert.equal(res.headers.get('cache-control'),'no-store');return {status:res.status,...await res.json()};
}
const ok=res=>{assert.equal(res.status,200,res.error?.code);return res.data};
ok(await call('/auth/login',credentials));assert.ok(cookie);csrf=ok(await call('/auth/session')).csrfToken;
ok(await call('/me/apps/'+appId,{}));const ticket=ok(await call('/runtime/tickets',{appId,device:'desktop'}));
const grant=ok(await call('/runtime/tickets/'+ticket.ticketId+'/consume',{secret:ticket.secret,runtimeOrigin:ticket.runtimeOrigin}));assert.equal(grant.services,true);assert.ok(grant.runtimeServiceProof);
const context={appId,sessionId:grant.sessionId,releaseId:grant.releaseId,mode:'published',runtimeServiceProof:grant.runtimeServiceProof};
const service=(path,args={},extra)=>call('/runtime/'+path,{...context,...args},extra);
const collection='acceptance-'+randomUUID();
assert.equal((await service('cloud/query',{collection},{skipCsrf:true})).status,403);
const oversized=await service('cloud/add',{collection,items:[{content:{s:'x'.repeat(65537-8)}}]});
assert.equal(oversized.error.code,1003);
const batch=Array.from({length:100},(_,i)=>({content:i?{i}:{s:'x'.repeat(65536-8)}}));
assert.equal((await service('cloud/add',{collection,items:[...batch,batch[0]]})).error.code,1002);
const saved=ok(await service('cloud/add',{collection,items:batch})).data;
assert.equal(saved.length,100);assert.ok(saved.every(x=>x.status==='SUCCESS'&&/^[a-f0-9]{24}$/.test(x.id)));
const first=ok(await service('cloud/query',{collection})).data;assert.equal(first.items.length,20);assert.equal(first.hasMore,true);
const last=ok(await service('cloud/query',{collection,cursor:first.nextCursor,limit:100})).data;assert.equal(last.items.length,80);assert.equal(last.hasMore,false);assert.equal(last.nextCursor,undefined);
const batchIds=saved.map(x=>x.id);ok(await service('cloud/remove',{collection,ids:batchIds}));
assert.ok(ok(await service('cloud/remove',{collection,ids:batchIds})).data.every(x=>x.status==='SUCCESS'));
assert.equal((await service('cloud/query',{collection,runtimeServiceProof:'invalid'})).status,401);
const add=ok(await service('cloud/add',{collection,items:[{content:{n:1}},{content:{n:2}}]}));assert.deepEqual(add.data.map(x=>x.status),['SUCCESS','SUCCESS']);const ids=add.data.map(x=>x.id);
const mixed=ok(await service('cloud/update',{collection,items:[{id:'ffffffffffffffffffffffff',content:{n:4}},{id:ids[0],content:{n:3}}]}));assert.deepEqual(mixed.data.map(x=>x.status),['FAILED','SUCCESS']);
assert.equal(ok(await service('cloud/update',{collection:collection+'-other',items:[{id:ids[0],content:{n:8}}]})).data[0].status,'FAILED');
const records=ok(await service('cloud/query',{collection,ids})).data.items;assert.deepEqual(records.map(x=>x.content.n).sort(),[2,3]);
assert.deepEqual(ok(await service('cloud/remove',{collection,ids})).data.map(x=>x.status),['SUCCESS','SUCCESS']);
assert.deepEqual(ok(await service('cloud/query',{collection,ids})).data.items,[]);
assert.deepEqual(ok(await service('cloud/update',{collection,items:[{id:ids[0],content:{n:5}}]})).data.map(x=>x.status),['FAILED']);
const score=ok(await service('rank/submit',{score:4.75})).data.score;assert.ok(score>=4.75);
assert.equal(ok(await service('rank/submit',{score:2})).data.score,score);assert.equal(ok(await service('rank/me')).data.status,'EXACT');
assert.ok(ok(await service('rank/list')).data.data.some(x=>x.score===score&&!Object.hasOwn(x,'user_id')));
console.log('PASS: real local session, CSRF and proof rejection, no-store, isolated collection writes, no resurrection, fractional best score and rank.');
