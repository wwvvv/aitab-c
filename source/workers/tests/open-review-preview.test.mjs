import assert from 'node:assert/strict';
import test from 'node:test';
import {runtimeResponse} from '../src/runtime/response.mjs';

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
  for(const host of [undefined,'https://foreign.example','http://[::1]:19444'])assert.equal((await render({...env,OPEN_REVIEW_ORIGIN:host},true)).status,403);
});
