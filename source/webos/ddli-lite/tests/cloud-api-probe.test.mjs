import test from 'node:test'
import assert from 'node:assert/strict'
import {createApiProbe} from '../scripts/cloud-api-probe.mjs'
import {createServiceVerifier} from '../src/service-auth.mjs'
import {probeUpstreams} from '../../../../tools/cloud-upstream-probe.mjs'
test('temporary API probe authenticates, expires and signs only the nonbusiness API probe route',async()=>{
 const time=Date.now(),key='b'.repeat(64),verify=createServiceVerifier({key})
 let calls=0
 const env={DDLI_LITE_ORIGIN:'https://preview.test',DDLI_SERVICE_KEY:key,DDLI_PROBE_TOKEN:'temporary-probe-token-'.repeat(3),DDLI_PROBE_EXPIRES_AT:new Date(time+60000).toISOString()}
 const probe=createApiProbe({now:()=>time,fetcher:async(url,init)=>{
  calls++;assert.equal(url,'https://tabapi.ddli.cn/ddli.cn/probe')
  assert.equal(verify({method:init.method,target:'/ddli.cn/probe',headers:init.headers,body:Buffer.alloc(0)}),true)
  assert.equal(init.headers.has('authorization'),false)
  return Response.json({pgMajor:18,schema:2,ssl:true,tls:'TLSv1.3'})
 }})
 const request=(authorized=true)=>new Request('https://diagnostic.test/probe',{method:'POST',headers:authorized?{authorization:'Bearer '+env.DDLI_PROBE_TOKEN}:{}})
 assert.equal((await probe({env,request:request(false)})).status,404);assert.equal(calls,0)
 const response=await probe({env,request:request(),clientIp:'fixture-value',geo:{city:'Fixture city'}})
 assert.equal(response.status,200)
 const data=await response.json();assert.equal(data.apiReachable,true);assert.deepEqual(data.platformContext,{clientIpPresent:true,geoKeys:['city']})
 assert.ok(!JSON.stringify(data).includes('Fixture city'));assert.equal(data.cloudDeploymentVerified,false)
 assert.equal((await probe({env:{...env,DDLI_PROBE_EXPIRES_AT:new Date(time-1).toISOString()},request:request()})).status,404)
 assert.equal(calls,1)
})
test('server network probe bounds responses and labels evidence as the executing host only',async()=>{
 const result=await probeUpstreams({fetcher:async url=>url.endsWith('.svg')?new Response('<svg/>',{headers:{'content-type':'image/svg+xml'}}):Response.json({ok:true})})
 assert.equal(result.passed,true);assert.equal(result.checks.length,5);assert.equal(result.cloudVerified,false)
 const failed=await probeUpstreams({fetcher:async()=>new Response('not json',{headers:{'content-type':'text/plain'}})})
 assert.equal(failed.passed,false)
 assert.ok(failed.checks.every(check=>!check.passed))
})
