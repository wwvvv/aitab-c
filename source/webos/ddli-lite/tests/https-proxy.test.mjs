import test from 'node:test'
import assert from 'node:assert/strict'
import {createHttpsProxy} from '../src/https-proxy.mjs'
import {createServiceVerifier} from '../src/service-auth.mjs'
const origin='https://site.example',upstream='https://api.example',key='a'.repeat(64)
test('proxy fixed destination authenticates request and retains CSRF/cookie',async()=>{
 const verify=createServiceVerifier({key})
 const proxy=createHttpsProxy({origin,upstream,key,writes:true,fetcher:async(url,init)=>{
  assert.equal(url,upstream+'/dtab/desktop');assert.equal(init.redirect,'manual');assert.equal(init.headers.get('x-dtab-csrf'),'fixture');assert.equal(init.headers.get('authorization'),null)
  assert.equal(verify({method:init.method,target:'/dtab/desktop',headers:init.headers,body:init.body}),true)
  return new Response('{}',{headers:{'set-cookie':'ddli_web_token=fixture; Secure; HttpOnly; Path=/dtab','content-type':'application/json'}})
 }})
 const res=await proxy(new Request(origin+'/dtab/desktop',{method:'PUT',headers:{origin,'x-dtab-csrf':'fixture',authorization:'discard'},body:'{}'}))
 assert.equal(res.status,200);assert.equal(res.headers.getSetCookie().length,1);assert.equal(res.headers.get('cache-control'),'no-store')
})
test('proxy denies unknown routes, foreign origins, disabled writes and diagnostics',async()=>{
 let calls=0;const proxy=createHttpsProxy({origin,upstream,key,fetcher:()=>{calls++;throw Error()}})
 for(const [path,init,status]of [['/arbitrary',{},404],['/dtab/auth/session',{headers:{origin:'https://evil.example'}},403],['/dtab/auth/login',{method:'POST',headers:{origin},body:'{}'},403],['/ddli.cn/probe',{},404],['/__ddli_probe',{},404]])assert.equal((await proxy(new Request(origin+path,init))).status,status)
 assert.equal(calls,0)
})
test('proxy rejects upstream redirect and foreign cookie domain',async()=>{
 for(const response of [new Response(null,{status:302,headers:{location:'https://evil.example'}}),new Response('{}',{headers:{'set-cookie':'ddli_web_token=x; Domain=api.example'}})]){
  const proxy=createHttpsProxy({origin,upstream,key,fetcher:async()=>response});assert.equal((await proxy(new Request(origin+'/dtab/auth/session'))).status,502)
 }
})

for(const [route,method] of [
 ...['list','create','preview','restore','receipt'].map(action=>['/dtab/history/'+action,'POST']),
 ['/dtab/auth/register','POST'],['/dtab/auth/registration','GET'],
 ['/dtab/notes/sync','POST'],['/dtab/notes/push','POST'],
 ['/dtab/admin/users','GET'],['/dtab/admin/users','POST'],
 ['/dtab/admin/settings','GET'],['/dtab/admin/settings','PUT'],
 ['/dtab/admin/users/fixture-user/disabled','PUT'],['/dtab/admin/users/fixture-user/password','PUT'],
])test('explicit first-version proxy route retains signed authorization context: '+method+' '+route,async()=>{
 const verify=createServiceVerifier({key});let calls=0;
 const proxy=createHttpsProxy({origin,upstream,key,writes:true,fetcher:async(url,init)=>{
  calls++;assert.equal(url,upstream+route);assert.equal(init.method,method);
  assert.equal(init.headers.get('cookie'),'ddli_web_token=synthetic');assert.equal(init.headers.get('x-dtab-client'),'newtab-v1');
  assert.equal(init.headers.get('x-dtab-csrf'),'synthetic');
  assert.equal(verify({method,target:route,headers:init.headers,body:init.body||Buffer.alloc(0)}),true);
  return Response.json({code:403,msg:'fixture backend denies non-admin'},{status:403});
 }});
 const response=await proxy(new Request(origin+route,{method,headers:{origin,cookie:'ddli_web_token=synthetic','x-dtab-client':'newtab-v1','x-dtab-csrf':'synthetic'},...(method==='GET'?{}:{body:'{}'})}));
 assert.equal(response.status,403);assert.equal(calls,1);
});

test('admin route patterns do not expose deletion, arbitrary actions, or malformed identifiers',async()=>{
 let calls=0;const proxy=createHttpsProxy({origin,upstream,key,writes:true,fetcher:async()=>{calls++;return new Response('{}')}});
 for(const route of ['/dtab/admin/users/id/delete','/dtab/admin/users/id/role','/dtab/admin/users/id/password/extra','/dtab/admin/users/a%2Fb/disabled','/dtab/admin/users/'+ 'x'.repeat(121)+'/disabled']){
  assert.equal((await proxy(new Request(origin+route,{method:'PUT',headers:{origin},body:'{}'}))).status,404);
 }
 assert.equal((await proxy(new Request(origin+'/dtab/admin/users/id/disabled',{method:'DELETE',headers:{origin}}))).status,405);
 assert.equal(calls,0);
});

test('V2 payload above legacy 510KB reaches upstream unchanged, but 3MB limit remains enforced',async()=>{
 let calls=0;const body=JSON.stringify({synthetic:'x'.repeat(600000)});
 const proxy=createHttpsProxy({origin,upstream,key,writes:true,fetcher:async(url,init)=>{calls++;assert.equal(init.body.toString(),body);return Response.json({code:200})}});
 assert.equal((await proxy(new Request(origin+'/dtab/notes/push',{method:'POST',headers:{origin},body}))).status,200);
 assert.equal((await proxy(new Request(origin+'/dtab/notes/push',{method:'POST',headers:{origin},body:'x'.repeat(3000001)}))).status,502);
 assert.equal(calls,1);
});


test('history proxy restricts exact paths, methods and 16KiB payload before contacting upstream',async()=>{
 let calls=0;const proxy=createHttpsProxy({origin,upstream,key,writes:true,fetcher:async()=>{calls++;return Response.json({code:200});}});
 for(const path of ['/dtab/history/delete','/dtab/history/create/extra','/dtab/history/%63reate'])assert.equal((await proxy(new Request(origin+path,{method:'POST',headers:{origin},body:'{}'}))).status,404);
 assert.equal((await proxy(new Request(origin+'/dtab/history/list'))).status,405);
 assert.equal((await proxy(new Request(origin+'/dtab/history/create',{method:'POST',headers:{origin},body:'x'.repeat(16385)}))).status,502);
 assert.equal(calls,0);
 assert.equal((await proxy(new Request(origin+'/dtab/history/create',{method:'POST',headers:{origin},body:'x'.repeat(16384)}))).status,200);
 assert.equal(calls,1);
});
