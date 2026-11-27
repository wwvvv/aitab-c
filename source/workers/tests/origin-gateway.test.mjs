import test from 'node:test';
import assert from 'node:assert/strict';
import {
 applyOriginGateway,clientIpForLogin,entryErrorResponse,publicHealthzResponse,shouldExposeHealthzDetails,
 ORIGIN_SECRET_HEADER,PUBLIC_APP_ORIGIN,DEFAULT_BACKEND_ORIGIN
} from '../src/origin-gateway.mjs';
import {createAuthHandler} from '../../webos/ddli-lite/src/auth-handler.mjs';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';
import {publicOrigins} from '../src/public-origins.mjs';

const CURRENT='current-origin-secret-'.repeat(2);
const PREVIOUS='previous-origin-secret-'.repeat(2);
const CSRF='gateway-csrf-secret-'.repeat(2);
const TOKEN='a'.repeat(43);
const prodEnv={
 APP_ORIGIN:PUBLIC_APP_ORIGIN,
 CSRF_SECRET:CSRF,
 PUBLIC_ASSET_ORIGIN:'',
 ESA_ORIGIN_SECRET_CURRENT:CURRENT,
 ESA_ORIGIN_SECRET_PREVIOUS:PREVIOUS,
 BACKEND_ORIGIN:DEFAULT_BACKEND_ORIGIN,
};

function backendRequest(path='/',{method='GET',headers={},body,secret=CURRENT}={}){
 const h=new Headers(headers);
 if(secret!==undefined&&secret!==null)h.set(ORIGIN_SECRET_HEADER,secret);
 const init={method,headers:h};
 if(body!==undefined)init.body=body;
 return new Request(DEFAULT_BACKEND_ORIGIN+path,init);
}

test('gateway stays closed and leaves the request unchanged when secrets are absent in local mode',()=>{
 const request=new Request('http://127.0.0.1:8787/healthz',{headers:{[ORIGIN_SECRET_HEADER]:'ignored','X-Forwarded-Host':'evil.example'}});
 const gate=applyOriginGateway(request,{APP_ORIGIN:'http://127.0.0.1:8787'});
 assert.equal(gate.closed,true);
 assert.equal(gate.authenticated,false);
 assert.equal(gate.request,request);
 assert.equal(new URL(gate.request.url).origin,'http://127.0.0.1:8787');
});

test('production APP_ORIGIN without secrets fails closed',()=>{
 let error;try{applyOriginGateway(new Request(PUBLIC_APP_ORIGIN+'/healthz'),{APP_ORIGIN:PUBLIC_APP_ORIGIN});}catch(e){error=e;}
 assert.equal(error.status,503);
 const response=entryErrorResponse(error);
 assert.equal(response.status,503);
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');
});

test('missing or wrong origin secret is rejected; current and previous secrets are accepted',()=>{
 const path='/dtab/auth/session';
 for(const secret of [null,'','wrong-origin-secret-'.repeat(2)]){
  let error;try{applyOriginGateway(backendRequest(path,{secret}),prodEnv);}catch(e){error=e;}
  assert.equal(error.status,403);
  const response=entryErrorResponse(error);
  assert.equal(response.status,403);
  assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 }
 const current=applyOriginGateway(backendRequest(path,{secret:CURRENT}),prodEnv);
 const previous=applyOriginGateway(backendRequest(path,{secret:PREVIOUS}),prodEnv);
 assert.equal(current.authenticated,true);
 assert.equal(previous.authenticated,true);
 assert.equal(current.closed,false);
 assert.equal(new URL(current.request.url).origin,PUBLIC_APP_ORIGIN);
 assert.equal(new URL(current.request.url).pathname,path);
 assert.equal(current.request.headers.has(ORIGIN_SECRET_HEADER),false);
});

test('X-Forwarded-Host cannot choose the rewritten origin, and a mismatched backend Host is rejected',()=>{
 const forged=applyOriginGateway(backendRequest('/dtab/sync?b=1&a=2',{headers:{'X-Forwarded-Host':'evil.example','X-Forwarded-Proto':'http'}}),prodEnv);
 assert.equal(forged.request.url,PUBLIC_APP_ORIGIN+'/dtab/sync?b=1&a=2');
 assert.equal(forged.request.headers.get('X-Forwarded-Host'),'evil.example');
 let error;try{applyOriginGateway(new Request('https://evil.example/dtab/sync',{headers:{[ORIGIN_SECRET_HEADER]:CURRENT}}),prodEnv);}catch(e){error=e;}
 assert.equal(error.status,403);
 try{applyOriginGateway(new Request(PUBLIC_APP_ORIGIN+'/dtab/sync',{headers:{[ORIGIN_SECRET_HEADER]:CURRENT}}),prodEnv);}catch(e){error=e;}
 assert.equal(error.status,403);
});

test('browser Origin is preserved for CSRF after the Host is rewritten to aitab.ddli.cn',async()=>{
 const auth={login:async()=>({user:{id:'u',username:'u'},token:TOKEN,expiresAt:Date.now()+60000}),session:async()=>({user:{id:'u',username:'u'}}),logout:async()=>{}};
 const handle=createAuthHandler({auth,origin:PUBLIC_APP_ORIGIN,csrfSecret:CSRF});
 const headers={Origin:PUBLIC_APP_ORIGIN,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1'};
 const body=JSON.stringify({username:'u',password:'p'});
 const ok=applyOriginGateway(backendRequest('/dtab/auth/login',{method:'POST',headers,body}),prodEnv);
 const allowed=await handle(ok.request);
 assert.equal(allowed.status,200);
 assert.equal(allowed.headers.get('Cache-Control'),'private, no-store');
 const forged=applyOriginGateway(backendRequest('/dtab/auth/login',{method:'POST',headers:{...headers,Origin:'https://evil.example'},body}),prodEnv);
 assert.equal(forged.request.headers.get('origin'),'https://evil.example');
 assert.equal(new URL(forged.request.url).origin,PUBLIC_APP_ORIGIN);
 const denied=await handle(forged.request);
 assert.equal(denied.status,403);
 assert.equal(denied.headers.get('Cache-Control'),'private, no-store');
});

test('unauthenticated healthz only returns ok and never caches',async()=>{
 assert.equal(shouldExposeHealthzDetails({authenticated:false,closed:true},false),false);
 assert.equal(shouldExposeHealthzDetails({authenticated:true,closed:false},false),true);
 assert.equal(shouldExposeHealthzDetails({authenticated:false,closed:true},true),true);
 const response=publicHealthzResponse();
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true});
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');
});

test('CF-Connecting-IP is used only on a closed gateway; ESA-authenticated requests do not bucket by it',()=>{
 const request=new Request('https://example.invalid/',{headers:{'CF-Connecting-IP':'203.0.113.10','X-Forwarded-For':'198.51.100.20'}});
 assert.equal(clientIpForLogin(request,{allowLocal:false,gateway:{closed:true,authenticated:false}}),'203.0.113.10');
 assert.equal(clientIpForLogin(request,{allowLocal:false,gateway:{closed:false,authenticated:true}}),undefined);
 assert.equal(clientIpForLogin(request,{allowLocal:true,gateway:{closed:true,authenticated:false}}),undefined);
});

test('public origin allowlist includes the exact AiTab web origin and no wildcard parent',()=>{
 const allowed=publicOrigins('http://127.0.0.1:8787');
 assert.equal(allowed.has('https://aitab.ddli.cn'),true);
 assert.equal(allowed.has('https://evil.aitab.ddli.cn'),false);
 assert.equal(allowed.has('https://ddli.cn'),true);
});

test('dual ingress derives the site from the URL and authenticates only the technical origin',async()=>{
 const env={...prodEnv,APP_ORIGIN:'https://aitab.de'};
 const origin='https://ddli.aitab.de';
 for(const secret of [null,'wrong']){
  const headers=secret?{[ORIGIN_SECRET_HEADER]:secret}:{};
  for(const path of ['/','/chunks/app.js','/memora/deep','/asset.wasm']){
   assert.throws(()=>applyOriginGateway(new Request(origin+path,{headers}),env),{status:403});
  }
 }
 assert.throws(()=>applyOriginGateway(new Request(origin),{APP_ORIGIN:env.APP_ORIGIN}),{status:503});
 const abort=new AbortController();
 const headers={Origin:'https://web.ddli.cn',[ORIGIN_SECRET_HEADER]:PREVIOUS,'X-Forwarded-Host':'aitab.de'};
 const gate=applyOriginGateway(new Request(origin+'/upload?a=2&a=1',{method:'POST',headers,body:'data',signal:abort.signal}),env);
 assert.equal(gate.site.id,'dtab');
 assert.equal(gate.request.url,'https://web.ddli.cn/upload?a=2&a=1');
 assert.equal(gate.request.headers.get('Origin'),headers.Origin);
 assert.equal(gate.request.headers.has(ORIGIN_SECRET_HEADER),false);
 assert.equal(await gate.request.text(),'data');
 abort.abort();
 assert.equal(gate.request.signal.aborted,true);
 assert.equal(applyOriginGateway(new Request('https://aitab.de/?site=dtab',{headers:{'X-Site-ID':'dtab',[ORIGIN_SECRET_HEADER]:'wrong'}}),env).site.id,'aitab');
 assert.throws(()=>applyOriginGateway(new Request('https://unknown.invalid/',{headers}),env),{status:403});
});

test('isolated loopback has two exact mappings and closes registration for both',()=>{
 const env={APP_ORIGIN:'http://127.0.0.1:18192',P1_ISOLATED:'1'};
 for(const [host,id] of [['127.0.0.1','aitab'],['localhost','dtab']]){
  const gate=applyOriginGateway(new Request(`http://${host}:18192/`),env);
  assert.equal(gate.site.id,id);
  assert.equal(gate.registrationClosed,true);
 }
 assert.throws(()=>applyOriginGateway(new Request('http://localhost:8787/'),env),{status:403});
});
