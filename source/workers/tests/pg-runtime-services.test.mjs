import test from 'node:test';
import assert from 'node:assert/strict';
import {formatWithOptions} from 'node:util';
import {beijingPeriods, createRuntimeServices, createTestRuntimeModelProvider, runtimeServicePreAuth} from '../src/pg/runtime-services.mjs';
import {signRuntimeServiceProof} from '../src/pg/runtime-service-proof.mjs';

const ENV={CSRF_SECRET:'test-runtime-proof-secret-long-enough-32'};
const existingRecords=new Map([['aabbccddeeff001122334455','other']]);
const signed=at=>signRuntimeServiceProof(ENV,{appId:'owned-app',sessionId:'signed-session',releaseId:'release-1'},at);
const makeServices=(queries,limiter={limit:async()=>({success:true})})=>createRuntimeServices({
  withClientImpl:async(_env,fn)=>fn({query:async(sql,args=[])=>{
    queries.push({sql,args});
    if(sql.includes('FROM aitab_lite.app_sessions'))return {rows:[{app_id:'owned-app',release_id:'release-1',status:'published',nickname_auth:true,suspended:false,is_active:true}]};
    if(sql.includes('app_capability_grants'))return {rows:[{ok:1}]};
    if(sql.startsWith('UPDATE aitab_lite.rt_cloud_records'))return {rows:existingRecords.get(args[2])===args[3]?[{id:args[2]}]:[]};
    if(sql.startsWith('INSERT INTO aitab_lite.rt_cloud_records'))return {rows:[{id:args[2]}]};
    return {rows:[]};
  }}),limiter,
});
function routeFor(routes,suffix){return routes.find(([,path])=>path.endsWith(suffix))[2];}
function request(body){return new Request('https://web.aitab.de/api/v1/runtime/cloud/update',{method:'POST',body:JSON.stringify(body)});}
const invoke=(handler,body)=>handler({env:ENV,request:request({...body,runtimeServiceProof:signed()}),actorId:'owner'});

test('Beijing periods switch at midnight and Monday boundaries',()=>{
  assert.deepEqual(beijingPeriods(Date.UTC(2026,0,4,15,59,59)),{day:'2026-01-04',week:'2025-12-29',month:'2026-01-01',all:'1970-01-01'});
  assert.deepEqual(beijingPeriods(Date.UTC(2026,0,4,16,0,0)),{day:'2026-01-05',week:'2026-01-05',month:'2026-01-01',all:'1970-01-01'});
});

test('rank consumer selects current Beijing periods and protects score boundaries',async()=>{
  const calls=[];
  const at=Date.UTC(2026,0,31,16,0,0);
  const service=createRuntimeServices({withClientImpl:async(_env,fn)=>fn({query:async(sql,args=[])=>{
    calls.push({sql,args});
    if(sql.includes('FROM aitab_lite.app_sessions'))return {rows:[{app_id:'owned-app',release_id:'release-1',status:'published',nickname_auth:true,suspended:false,is_active:true}]};
    if(sql.includes('app_capability_grants'))return {rows:[{ok:1}]};
    if(sql.includes('SELECT score,reached_at,user_id'))return {rows:[{score:0,reached_at:'2026-02-01T00:00:00Z',user_id:'owner'}]};
    if(sql.includes('SELECT count(*)'))return {rows:[{n:0}]};
    return {rows:[]};
  }}),now:()=>at,limiter:{limit:async()=>({success:true})}});
  const handler=routeFor(service,'/rank/me');
  const response=await handler({env:ENV,request:request({mode:'published',board:5,period:'month',runtimeServiceProof:signed(at)}),actorId:'owner'});
  assert.equal(response.status,200);
  assert.deepEqual((await response.json()).data.data,{status:'EXACT',rank:1,score:0});
  const ownScore=calls.find(x=>x.sql.includes('SELECT score,reached_at,user_id'));
  assert.deepEqual(ownScore.args,['owned-app',5,'month','2026-02-01','owner']);
  const ahead=calls.find(x=>x.sql.includes('SELECT count(*)'));
  assert.deepEqual(ahead.args,['owned-app',5,'month','2026-02-01',0,'2026-02-01T00:00:00Z','owner']);
});

test('rank submit rejects non-finite and out-of-range scores before transaction',async()=>{
  for(const score of [NaN,Infinity,-Infinity,1000001,-1000001]){
    const calls=[];
    const response=await invoke(routeFor(makeServices(calls),'/rank/submit'),{mode:'published',board:1,score});
    assert.equal(response.status,400);
    assert.equal((await response.json()).error.code,1004);
    assert.equal(calls.some(x=>x.sql==='BEGIN'||x.sql.startsWith('INSERT INTO aitab_lite.rt_leaderboard_scores')),false);
  }
});

test('update with absent id or wrong collection is FAILED and never inserts',async()=>{
  const calls=[];const routes=makeServices(calls);
  const response=await invoke(routeFor(routes,'/cloud/update'),{appId:'forged-app',sessionId:'forged-session',mode:'published',collection:'scores',items:[
    {id:'00112233445566778899aabb',content:{n:2}},
    {id:'aabbccddeeff001122334455',content:{n:3}},
  ]});
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.deepEqual((await response.json()).data.data,[{id:'00112233445566778899aabb',status:'FAILED'},{id:'aabbccddeeff001122334455',status:'FAILED'}]);
  assert.equal(calls.filter(x=>x.sql.startsWith('UPDATE aitab_lite.rt_cloud_records')).length,2);
  assert.equal(calls.filter(x=>x.sql.startsWith('UPDATE aitab_lite.rt_cloud_records'))[1].args[3],'scores');
  assert.equal(calls.some(x=>x.sql.startsWith('INSERT INTO aitab_lite.rt_cloud_records')),false);
  const sessionQuery=calls.find(x=>x.sql.includes('FROM aitab_lite.app_sessions'));
  assert.deepEqual(sessionQuery.args,['signed-session','owner','owned-app','release-1']);
  assert.equal(calls.some(x=>x.args.includes('forged-app')||x.args.includes('forged-session')),false);
});

test('add alone creates records with server ids',async()=>{
  const calls=[];const routes=makeServices(calls);
  const response=await invoke(routeFor(routes,'/cloud/add'),{appId:'spoofed-app',sessionId:'spoofed-session',mode:'published',collection:'scores',items:[{content:{n:2}}]});
  const result=(await response.json()).data.data[0];
  assert.equal(result.status,'SUCCESS');
  assert.match(result.id,/^[0-9a-f]{24}$/);
  assert.equal(calls.filter(x=>x.sql.startsWith('INSERT INTO aitab_lite.rt_cloud_records')).length,1);
  assert.equal(calls.some(x=>x.args.includes('spoofed-app')),false);
});

test('pre-auth limiter verifies signed app identity before counting',async()=>{
  let key='';const limiter={limit:async value=>{key=value.key;return {success:false};}};
  const response=await runtimeServicePreAuth(request({appId:'forged-app',runtimeServiceProof:signed()}),{env:ENV,limiter,interfaceName:'cloud.add'});
  assert.equal(key,'owned-app:POST:cloud.add');
  assert.equal(response.status,429);
  assert.deepEqual(await response.json(),{error:{code:2009,message:'调用过于频繁'}});
  assert.equal(response.headers.get('Cache-Control'),'no-store');
});

test('invalid runtime proof is rejected before touching limiter',async()=>{
  let calls=0;const limiter={limit:async()=>{calls++;return {success:true};}};
  const response=await runtimeServicePreAuth(request({appId:'forged-app',runtimeServiceProof:'bad.token'}),{env:ENV,limiter,interfaceName:'cloud.add'});
  assert.equal(response.status,401);
  assert.equal(calls,0);
});
function makeAiServices({moderator=async()=>true,usageRows=[{n:1}],provider=true,moderationCalls=[]}={}) {
  const calls=[];
  const routes=createRuntimeServices({
    limiter:{limit:async()=>({success:true})},
    modelProvider:typeof provider==='function'?provider:provider?createTestRuntimeModelProvider({choices:[{message:{role:'assistant',content:'safe output'}}]}):undefined,
    contentModerator:async(text,meta)=>{moderationCalls.push({text,...meta});return moderator(text,meta);},
    withClientImpl:async(_env,fn)=>fn({query:async(sql,args=[])=>{
      calls.push({sql,args});
      if(sql.includes('FROM aitab_lite.app_sessions'))return {rows:[{app_id:'owned-app',release_id:'release-1',status:'published',nickname_auth:true,suspended:false,is_active:true}]};
      if(sql.includes('app_capability_grants'))return {rows:[{ok:1}]};
      if(sql.includes('rt_ai_usage'))return {rows:usageRows};
      return {rows:[]};
    }}),
  });
  return {routes,calls};
}
const aiInput={mode:'published',messages:[{role:'system',content:'system prompt'},{role:'user',content:'user input'}]};
const invokeAi=(routes,input=aiInput)=>routeFor(routes,'/ai/generate')({env:ENV,request:request({...input,runtimeServiceProof:signed()}),actorId:'owner'});

test('AI test provider moderates system, user input and output with request-local context',async()=>{
  const moderationCalls=[];const {routes,calls}=makeAiServices({moderationCalls});
  const response=await invokeAi(routes);
  const payload=await response.json();
  assert.equal(response.status,200);
  assert.equal(payload.data.data.choices[0].message.content,'safe output');
  assert.match(payload.data.data.request_id,/^[0-9a-f-]{36}$/);
  assert.deepEqual(moderationCalls.map(x=>[x.stage,x.role,x.text]),[
    ['system','system','system prompt'],['input','user','user input'],['output','assistant','safe output'],
  ]);
  assert.equal(calls.some(x=>x.sql.includes('rt_ai_usage')),true);
});

test('AI blocks input/output moderation hits and enforces per-user daily quota',async()=>{
  const inputBlocked=makeAiServices({moderator:(_text,meta)=>meta.stage!=='system'});
  const blockedInput=await invokeAi(inputBlocked.routes);
  assert.equal(blockedInput.status,400);
  assert.equal((await blockedInput.json()).error.code,'AI_CONTENT_BLOCKED');
  assert.equal(inputBlocked.calls.some(x=>x.sql.includes('rt_ai_usage')),false);

  const outputBlocked=makeAiServices({moderator:(_text,meta)=>meta.stage!=='output'});
  const blockedOutput=await invokeAi(outputBlocked.routes);
  assert.equal(blockedOutput.status,400);
  assert.equal((await blockedOutput.json()).error.code,'AI_CONTENT_BLOCKED');
  assert.equal(outputBlocked.calls.some(x=>x.sql.includes('rt_ai_usage')),true);

  const exhausted=makeAiServices({usageRows:[]});
  const quota=await invokeAi(exhausted.routes);
  assert.equal(quota.status,429);
  assert.equal((await quota.json()).error.code,'AI_QUOTA_EXCEEDED');

  const disabled=makeAiServices({provider:false});
  const noProvider=await invokeAi(disabled.routes);
  assert.equal(noProvider.status,503);
  assert.equal((await noProvider.json()).error.code,'AI_PROVIDER_DISABLED');
  assert.equal(disabled.calls.some(x=>x.sql.includes('rt_ai_usage')),false);
});

test('AI canary is not reflected or written to console logs with the test provider',async()=>{
  const canary='low-value-runtime-canary';
  const keyCanary='sk-local-test-not-a-secret';
  const logs=[];
  const methods=['log','error','warn','info','debug'];
  const original=Object.fromEntries(methods.map(name=>[name,console[name]]));
  for(const name of methods)console[name]=(...args)=>logs.push(formatWithOptions({depth:null},...args));
  try {
    const {routes}=makeAiServices();
    const response=await invokeAi(routes,{mode:'published',messages:[{role:'user',content:canary}]});
    const body=JSON.stringify(await response.json());
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.ok(!body.includes(canary));
    assert.ok(!body.includes(keyCanary));
    const failed=await invokeAi(makeAiServices({provider:async()=>{throw Error(keyCanary);}}).routes);
    assert.equal(failed.status,503);
    const diagnostic=JSON.stringify(await failed.json());
    assert.ok(diagnostic.includes('AI_PROVIDER_UNAVAILABLE')&&!diagnostic.includes(keyCanary));
    assert.ok(!logs.some(line=>line.includes(keyCanary)||line.includes(canary)));
  } finally {
    for(const name of methods)console[name]=original[name];
  }
});
