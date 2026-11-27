import test from 'node:test'
import assert from 'node:assert/strict'
import {createAiGateway} from '../src/ai-gateway.mjs'
import {createServiceVerifier} from '../src/service-auth.mjs'
import {createHttpsProxy} from '../src/https-proxy.mjs'

const origin='https://reader.example.invalid',key='a'.repeat(64)
const env={DDLI_LITE_ORIGIN:origin,DDLI_SERVICE_KEY:key,AI_GATEWAY_API_KEY:'fixture',AI_GATEWAY_BASE_URL:'https://ai-gateway.edgeone.link/v1',AI_GATEWAY_MODEL:'fixture'}
test('configured chat never reaches a model or an old authorization service',async()=>{
 let modelCalls=0,serviceCalls=0
 const gateway=createAiGateway({modelFetch:async()=>{modelCalls++;throw Error('unexpected')},callService:async()=>{serviceCalls++;throw Error('unexpected')}})
 for(const maxCostUnits of [0,100000,Number.MAX_SAFE_INTEGER]){
  const request=new Request(origin+'/ddli-ai/v1/chat/completions',{method:'POST',headers:{origin,'x-dtab-client':'newtab-v1','x-dtab-csrf':'fixture'},body:JSON.stringify({maxCostUnits})})
  const response=await gateway({request,env})
  assert.equal(response.status,503)
  assert.equal((await response.json()).error.code,'AI_APP_NOT_ENABLED')
 }
 assert.equal(modelCalls,0);assert.equal(serviceCalls,0)
})
test('status forwards only a signed session check and cannot advertise an old enabled service',async()=>{
 const verify=createServiceVerifier({key});let calls=0
 const gateway=createAiGateway({serviceFetch:async(url,options)=>{
  calls++;assert.equal(new URL(url).pathname,'/dtab/ai/status')
  assert.equal(verify({method:'GET',target:'/dtab/ai/status',headers:options.headers,body:Buffer.alloc(0)}),true)
  return Response.json({code:200,data:{enabled:true}})
 }})
 const request=new Request(origin+'/ddli-ai/v1/status',{headers:{origin,cookie:'ddli_web_token=fixture','x-dtab-client':'newtab-v1','x-dtab-csrf':'fixture'}})
 assert.deepEqual(await (await gateway({request,env})).json(),{code:200,data:{enabled:false,reason:'AI_APP_NOT_ENABLED'}})
 assert.equal(calls,1)
 const proxy=createHttpsProxy({origin,key,upstream:'https://tabapi.ddli.cn',fetcher:async()=>{throw Error('unexpected')},writes:true})
 for(const path of ['/internal/ai/reserve','/internal/ai/settle','/dtab/billing/wallet','/dtab/admin/billing/ledger'])assert.equal((await proxy(new Request(origin+path,{headers:{origin}}))).status,404)
})
