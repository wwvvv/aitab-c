import test from 'node:test';
import assert from 'node:assert/strict';
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs';
import {APP_CENTER_STATS_PATHS as paths,appCenterKey,appCenterRating,appCenterStatsRoute} from '../src/app-center-stats-contract.mjs';
import {transportMethods,requestBodyLimit} from '../src/cloud-routes.mjs';
import {createAppCenterHandler} from '../src/app-center-handler.mjs';
import {loadAppCenterStats,rateAppCenterApp} from '../src/browser/app-center-service.mjs';

const origin='https://fixture.invalid',secret='fixture-secret-'.repeat(4),token='a'.repeat(43);
const web='web-'+ 'a'.repeat(24),widget='widget-'+ 'b'.repeat(24);
function request(path,{method='GET',input,headers={},raw}={}) {
 return new Request(origin+path,{method,headers:{origin,'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,secret),cookie:'ddli_web_token='+token,'content-type':'application/json',...headers},...(input!==undefined||raw!==undefined?{body:raw??JSON.stringify(input)}:{})});
}
test('stats contract accepts only canonical keys and integer ratings',()=>{
 assert.deepEqual(appCenterKey(web),{kind:'web',key:web});
 assert.deepEqual(appCenterKey(widget),{kind:'widget',key:widget});
 for(const key of [null,'',web.toUpperCase(),'web-'+ 'a'.repeat(23),'other-'+ 'a'.repeat(24),web+'/x'])assert.throws(()=>appCenterKey(key),{status:400});
 for(const rating of [1,2,3,4,5])assert.equal(appCenterRating(rating),rating);
 for(const rating of [null,0,6,1.5,'5',NaN])assert.throws(()=>appCenterRating(rating),{status:400});
 assert.equal(appCenterStatsRoute('/unrelated'),null);
});
test('statistics transport exposes only the exact bounded routes',()=>{
 for(const [path,methods] of [[paths.catalog,['GET']],[paths.stats,['GET']],[paths.adds,['POST']],[paths.rating,['PUT','DELETE']]]){
  assert.deepEqual(transportMethods(path),methods);
  assert.equal(requestBodyLimit(path,new Headers()),1024);
  assert.equal(transportMethods(path+'/extra'),undefined);
 }
});
test('HTTP boundary enforces routes, trust, strict payloads and private errors',async()=>{
 const calls=[];
 const stats={summary:async t=>(calls.push(['summary',t]),{authenticated:!!t,items:{},mine:{}}),addApp:async k=>(calls.push(['add',k]),{key:k,adds:1}),rate:async(t,k,r)=>(calls.push(['rate',t,k,r]),{key:k,rating:r,ratingCount:1,ratingAverage:r})};
 const handle=createAppCenterHandler({stats,origin,csrfSecret:secret});
 assert.equal((await handle(request('/unknown'))).status,404);
 assert.equal((await handle(request(paths.stats,{method:'POST'}))).status,405);
 assert.equal((await handle(request(paths.stats+'?x=1'))).status,403);
 let response=await handle(request(paths.stats,{headers:{cookie:''}}));
 assert.equal(response.status,200);assert.equal((await response.json()).data.authenticated,false);
 response=await handle(request(paths.stats));assert.equal((await response.json()).data.authenticated,true);
 response=await handle(request(paths.adds,{method:'POST',input:{key:web},headers:{cookie:'','x-dtab-csrf':''}}));
 assert.equal(response.status,200);assert.deepEqual((await response.json()).data,{key:web,adds:1});
 response=await handle(request(paths.rating,{method:'PUT',input:{key:widget,rating:4}}));
 assert.equal(response.status,200);assert.equal((await response.json()).data.rating,4);
 const count=calls.length;
 for(const headers of [{origin:'https://evil.invalid'},{'x-dtab-client':'bad'},{'x-dtab-csrf':'bad'}])
  assert.equal((await handle(request(paths.rating,{method:'PUT',input:{key:web,rating:5},headers}))).status,403);
 assert.equal((await handle(request(paths.rating,{method:'DELETE',input:{key:widget},headers:{'x-dtab-csrf':''}}))).status,403);
 assert.equal((await handle(request(paths.rating,{method:'DELETE',input:{key:widget,ownerId:'other'}}))).status,400);
 assert.equal((await handle(request(paths.rating,{method:'DELETE',input:{key:widget},headers:{cookie:''}}))).status,401);
 for(const headers of [{origin:'https://evil.invalid'},{origin:''},{'x-dtab-client':'bad'}])
  assert.equal((await handle(request(paths.adds,{method:'POST',input:{key:web},headers:{cookie:'',...headers}}))).status,403);
 assert.equal((await handle(request(paths.rating,{method:'PUT',input:{key:web,rating:5},headers:{cookie:''}}))).status,401);
 for(const input of [{key:web,ownerId:'forged'},{key:'bad'},{key:web,rating:3}])assert.equal((await handle(request(paths.adds,{method:'POST',input}))).status,400);
 for(const input of [{key:web,rating:0},{key:web,rating:2.5},{key:web,rating:3,ownerId:'forged'},{key:web}])assert.equal((await handle(request(paths.rating,{method:'PUT',input}))).status,400);
 assert.equal((await handle(request(paths.adds,{method:'POST',raw:'{'}))).status,400);
 assert.equal((await handle(request(paths.adds,{method:'POST',raw:'x'.repeat(1025)}))).status,413);
 assert.equal((await handle(request(paths.adds,{method:'POST',input:{key:web},headers:{'content-type':'text/plain'}}))).status,415);
 assert.equal(calls.length,count);
 const failed=createAppCenterHandler({stats:{...stats,addApp:async()=>{throw Error('secret database detail')}},origin,csrfSecret:secret});
 response=await failed(request(paths.adds,{method:'POST',input:{key:web}}));assert.equal(response.status,502);assert.ok(!(await response.text()).includes('secret database detail'));
});

test('a guest with no session can read public scores but cannot submit a rating',async t=>{
 const publicStats={authenticated:false,items:{[widget]:{ratingCount:1,ratingAverage:4}},mine:{}};
 t.mock.method(globalThis,'fetch',async path=>{
  if(path==='/api/v1/auth/session')return Response.json({error:{code:'REQUEST_REJECTED',message:'未登录',retryable:false}},{status:401});
  if(path===paths.stats)return Response.json({code:200,data:publicStats});
  assert.fail('a guest must not send a rating');
 });
 assert.deepEqual(await loadAppCenterStats(),{...publicStats,user:null});
 await assert.rejects(rateAppCenterApp(widget,5),{status:401});
});
