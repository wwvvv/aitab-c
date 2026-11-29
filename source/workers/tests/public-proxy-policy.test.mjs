import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizePublicProxy,cachedPublicProxy} from '../src/public-proxy-policy.mjs';
const origin='https://app.example';
function request(path='/',headers={}){return new Request(origin+path,{headers:{Origin:origin,Referer:origin+'/', 'Sec-Fetch-Site':'same-origin','CF-Connecting-IP':'203.0.113.7',...headers}})}
function env(){let count=0;return {CORS_USER_ORIGINS:[origin],PUBLIC_PROXY_LIMITER:{async limit({key}){assert.equal(key,'203.0.113.7');count++;return {success:true}}},get count(){return count}}}
const cacheStore=new Map();
const cache={async match(key){return key?cacheStore.get(key.url)?.clone():undefined},async put(key,response){if(key)cacheStore.set(key.url,response.clone())}};
function withCache(fn){const old=globalThis.caches;globalThis.caches={default:cache};return Promise.resolve().then(fn).finally(()=>{globalThis.caches=old;cacheStore.clear()})}

test('guard rejects absent or non-same-origin fetch metadata and non-whitelisted exact origins',async()=>{
 const e=env();
 for(const headers of [{},{'Sec-Fetch-Site':'cross-site'},{'Sec-Fetch-Site':'same-origin',Origin:'https://app.example.evil'},{'Sec-Fetch-Site':'same-origin',Origin:'https://evil.example'}]){
  const response=await authorizePublicProxy(new Request(origin+'/',{headers}),e,origin);
  assert.equal(response?.status,403);
 }
 assert.equal(e.count,0);
});
test('guard requires explicit allowed origin and trusted client IP; fails closed without limiter',async()=>{
 const e=env();assert.equal(await authorizePublicProxy(request(),e,origin),null);assert.equal(e.count,1);
 assert.equal((await authorizePublicProxy(request('/',{'CF-Connecting-IP':'','X-Forwarded-For':'203.0.113.7'}),e,origin)).status,503);
 assert.equal((await authorizePublicProxy(request(),{CORS_USER_ORIGINS:[origin]},origin)).status,503);
 assert.equal((await authorizePublicProxy(request(),{...e,PUBLIC_PROXY_LIMITER:{limit:async()=>({success:false})}},origin)).status,429);
});
test('GET-only limiter preserves legacy public POST contract by allowing handler fallback',async()=>{
 const post=new Request(origin+'/stat/updateSearchEngien',{method:'POST',headers:{Origin:origin,Referer:origin+'/','Sec-Fetch-Site':'same-origin','CF-Connecting-IP':'203.0.113.7'}});
 assert.equal(await authorizePublicProxy(post,env(),origin),null);
});
test('live proxy responses are never shared-cacheable',async()=>withCache(async()=>{
 let reads=0;const policy=new Map();
 const response=await cachedPublicProxy(request('/aitab-assets/live/icons/a.png'),{},async()=>{reads++;return new Response('live')},policy);
 assert.equal(await response.text(),'live');assert.equal(reads,1);assert.equal(cacheStore.size,0);
}));
test('public cache bypasses credentials, unknown/repeated query and errors, only caches 200',async()=>withCache(async()=>{
 let reads=0;
 const policy=new Map([['/api/getWeather',new Set(['city'])]]);
 const fetcher=async()=>{reads++;return new Response('ok')};
 for(const r of [request('/api/getWeather?city=x',{Cookie:'ddli_web_token=secret'}),request('/api/getWeather?city=x',{Authorization:'Bearer a'}),request('/api/getWeather?city=x',{Access:'credential'}),request('/api/getWeather?unknown=x'),request('/api/getWeather?city=x&city=y')])await cachedPublicProxy(r,{},fetcher,policy);
 const err=await cachedPublicProxy(request('/api/getWeather?city=err'),{},async()=>new Response('no',{status:503}),policy);
 assert.equal(err.status,503);assert.equal(cacheStore.size,0);assert.equal(reads,5);
 await cachedPublicProxy(request('/api/getWeather?city=x'),{},fetcher,policy);
 assert.equal(cacheStore.size,1);assert.equal(reads,6);
 await cachedPublicProxy(request('/api/getWeather?city=x'),{},fetcher,policy);
 assert.equal(reads,6);
}));
test('cache key is deterministic and only permits explicitly mapped query keys',async()=>withCache(async()=>{
 let reads=0;const policy=new Map([['/api/getWeather',new Set(['city','lang'])]]);
 const run=url=>cachedPublicProxy(request(url),{},async()=>{reads++;return new Response('ok')},policy);
 await run('/api/getWeather?lang=en&city=Paris');await run('/api/getWeather?city=Paris&lang=en');
 assert.equal(reads,1);
}));
test('empty rankings and business errors are retried; only a populated ranking is shared',async()=>withCache(async()=>{
 const key=request('/api/top/list?id=weibo&size=10');
 const replies=[{code:200,data:[]},{code:503,data:[{title:'stale'}]},{code:200,data:[{title:'fresh'}]}];
 let calls=0;
 const fetcher=()=>Response.json(replies[calls++]);
 for(const expected of [...replies,replies[2]]){
  const result=await cachedPublicProxy(key,{},fetcher);
  assert.deepEqual(await result.json(),expected);
 }
 assert.equal(calls,3);
}));
