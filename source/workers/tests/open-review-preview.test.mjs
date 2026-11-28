import assert from 'node:assert/strict';
import test from 'node:test';
import {runtimeResponse} from '../src/runtime/response.mjs';
import worker from '../src/index.mjs';

const env={APP_ORIGIN:'https://web.aitab.de',APP_RUNTIME_DOMAIN:'https://app.aitab.de',OPEN_REVIEW_ORIGIN:'https://open.aitab.de'};
const request=new Request('https://app.aitab.de/preview/sample/',{headers:{'Sec-Fetch-Dest':'iframe'}});
const render=(config,reviewPreview)=>runtimeResponse(request,config,async()=>({body:'ok',type:'text/html',reviewPreview}));
test('reviewer session changes only its own frame ancestor, never that of public or creator content',async()=>{
  for(const [isReview,ancestor] of [[true,env.OPEN_REVIEW_ORIGIN],[false,env.APP_ORIGIN]]){
    const res=await render(env,isReview);assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
    assert.ok(res.headers.get('content-security-policy').split('; ').includes('frame-ancestors '+ancestor));
  }
  const local=await runtimeResponse(new Request('http://127.0.0.1:19443/preview/sample/',{headers:{'Sec-Fetch-Dest':'iframe'}}),{APP_ORIGIN:'http://localhost:19442',APP_RUNTIME_DOMAIN:'http://127.0.0.1:19443',OPEN_REVIEW_ORIGIN:'http://open.localhost:19444'},async()=>({body:'ok',type:'text/html',reviewPreview:true}));
  assert.match(local.headers.get('content-security-policy'),/frame-ancestors http:\/\/open\.localhost:19444$/);
  for(const host of [undefined,'https://foreign.example','http://[::1]:19444']){
    const denied=await render({...env,OPEN_REVIEW_ORIGIN:host},true);
    assert.equal(denied.status,403);
    assert.ok(denied.headers.get('content-security-policy').split('; ').includes('frame-ancestors '+env.APP_ORIGIN));
    assert.ok(denied.headers.has('permissions-policy'));
    assert.equal(denied.headers.has('access-control-allow-origin'),false);
    assert.equal(denied.headers.get('cache-control'),'no-store');
  }
});

test('runtime Worker keeps headers on assets, redirects and every refusal class',async()=>{
  for(const [path,method,dest,settings,status,asset] of [
    ['/__aitab/sdk.v1.js','GET','script',env,200,true],
    ['/__aitab/sdk.v1.js','HEAD','script',env,200,true],
    ['/','GET','document',env,302,false],
    ['/api/v1/catalog/apps','GET','iframe',env,404,false],
    ['/api/v1/catalog/apps','POST','iframe',env,405,false],
    ['/run/not-enabled','GET','iframe',env,403,false],
    ['/','GET','iframe',{...env,ACCESS_JWKS_URL:'invalid'},403,false],
    ['/','GET','iframe',{},503,false],
  ]){
    const res=await worker.fetch(new Request('https://app.aitab.de'+path,{method,headers:{'Sec-Fetch-Dest':dest}}),settings,{});
    assert.equal(res.status,status);
    const csp=res.headers.get('Content-Security-Policy').split('; ');
    for(const rule of ['sandbox allow-scripts',"connect-src 'none'",'frame-ancestors '+env.APP_ORIGIN])assert.ok(csp.includes(rule));
    assert.ok(!csp.some(s=>s.includes('unsafe-eval')));
    assert.ok(res.headers.get('Permissions-Policy'));
    assert.equal(res.headers.get('Access-Control-Allow-Origin'),asset?'*':null);
    assert.ok(res.headers.get('Vary').includes('Sec-Fetch-Dest'));
    assert.equal(res.headers.has('Set-Cookie'),false);
  }
});
