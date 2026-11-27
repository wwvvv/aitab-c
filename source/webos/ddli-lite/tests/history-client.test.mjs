import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionClient} from '../src/browser/session-client.mjs';
const id='11111111-1111-4111-8111-111111111111',snapshotId='22222222-2222-4222-8222-222222222222';
const ok=data=>Response.json({code:200,data});
async function setup(transport){
 const calls=[];const client=createSessionClient({fetchImpl:async(path,init)=>{
  calls.push({path,init});
  if(path==='/dtab/auth/login')return ok({authenticated:true,user:{userId:'fixture'},csrfToken:'fixture-csrf'});
  if(path==='/dtab/auth/logout')return ok({});
  if(path==='/dtab/desktop')return ok({revision:4,desktop:{navConfig:[],baseConfig:{}}});
  assert.equal(init.headers['X-Dtab-CSRF'],'fixture-csrf');return transport(path,JSON.parse(init.body),init);
 }});await client.login('fixture','test');return {client,calls};
}
test('history lost response queries receipt once without repeating restore, clears old revisions',async()=>{
 const result={requestId:id,snapshotId,backupSnapshotId:id};
 const {client,calls}=await setup(async path=>{
  if(path.endsWith('/restore'))throw Error('lost response');
  assert.equal(path,'/dtab/history/receipt');return ok({found:true,action:'restore',result});
 });
 await client.read('desktop');
 assert.deepEqual(await client.history('restore',{requestId:id,snapshotId,scopes:['notes']}),result);
 assert.equal(calls.filter(c=>c.path.endsWith('/restore')).length,1);
 assert.equal(calls.filter(c=>c.path.endsWith('/receipt')).length,1);
 await assert.rejects(client.write('desktop',{}),/Read document/);
});
test('unconfirmed mutation blocks subsequent history and ordinary saves instead of blind retry',async()=>{
 const {client,calls}=await setup(async path=>{if(path.endsWith('/create'))throw Error('lost');return ok({found:false});});
 await assert.rejects(client.history('create',{requestId:id}),/uncertain/);
 await assert.rejects(client.history('create',{requestId:id}),/refresh/);
 await assert.rejects(client.notes('push',{}),/refresh/);
 assert.equal(calls.filter(c=>c.path.endsWith('/create')).length,1);
});
test('definitive conflict does not query receipt; login change rejects delayed result',async()=>{
 const first=await setup(async()=>Response.json({code:409,msg:'changed'},{status:409}));
 await assert.rejects(first.client.history('restore',{requestId:id,snapshotId}),e=>e.status===409);
 assert.ok(!first.calls.some(c=>c.path.endsWith('/receipt')));
 let resolve;const gate=new Promise(r=>resolve=r);
 const {client,calls}=await setup(async()=>{await gate;return ok({requestId:id,snapshotId});});
 const pending=client.history('create',{requestId:id});await client.logout();resolve();
 await assert.rejects(pending,/Session changed/);assert.ok(!calls.some(c=>c.path.endsWith('/receipt')));
});
test('history blocks concurrent notes/save and waits for in-flight sync before starting',async()=>{
 let resolve;let gate=new Promise(r=>resolve=r);
 const {client}=await setup(async(path)=>{await gate;return path.includes('/notes/')?ok({updates:[],deletes:[],serverTime:1}):ok({requestId:id,snapshotId});});
 const sync=client.notes('sync',{since:0});await assert.rejects(client.history('create',{requestId:id}),/refresh/);resolve();await sync;
 gate=new Promise(r=>resolve=r);const creating=client.history('create',{requestId:id});
 await assert.rejects(client.notes('push',{}),/refresh/);await assert.rejects(client.read('desktop'),/refresh/);
 resolve();await creating;
});

test('receipt lookup 404 cannot turn an ambiguous restore into a safe retry',async()=>{
 const {client}=await setup(async path=>{if(path.endsWith('/restore'))throw Error('lost');return Response.json({code:404},{status:404});});
 await assert.rejects(client.history('restore',{requestId:id,snapshotId}),/uncertain/);
 await assert.rejects(client.read('desktop'),/refresh/);
});
