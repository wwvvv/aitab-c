import test from 'node:test'
import assert from 'node:assert/strict'
import {testPgPasswordUrl} from './test-pg-credentials.mjs'
import {createEgressProbe} from '../scripts/cloud-egress-probe.mjs'
import {cloudConfig} from '../scripts/makers-region-config.mjs'
const token='t'.repeat(40),now=Date.now()
const ctx=()=>({env:{DDLI_PROBE_TOKEN:token,DDLI_PROBE_EXPIRES_AT:new Date(now+600000).toISOString()},server:{region:'ap-shanghai'},request:new Request('https://probe.test/check',{method:'POST',headers:{authorization:'Bearer '+token}})})
test('canonical explicit regions and invalid region rejection',()=>{
 assert.deepEqual(cloudConfig({mainlandRegion:'ap-shanghai'}),{maxDuration:30,regions:{mainland:['ap-shanghai']}})
 assert.throws(()=>cloudConfig({overseasRegion:'ap-shanghai'}));assert.deepEqual(cloudConfig(),{maxDuration:30})
})
test('unauthorized or expired probes perform no network work',async()=>{
 const probe=createEgressProbe({now:()=>now,observe:async()=>null,tcp:()=>{throw Error('network should not run')}})
 const a=ctx();a.env.DDLI_PROBE_TOKEN='wrong';assert.equal((await probe(a)).status,404)
 const b=ctx();b.env.DDLI_PROBE_EXPIRES_AT=new Date(now-1).toISOString();assert.equal((await probe(b)).status,404)
})
test('probe uses fixed dual stack targets and never claims stable cloud egress',async()=>{
 const hosts=[];const probe=createEgressProbe({now:()=>now,observe:async()=>null,tcp:async host=>{hosts.push(host);return {connected:true}}})
 const result=await (await probe(ctx())).json();assert.equal(hosts.length,2);assert.equal(result.region,'ap-shanghai')
 assert.equal(result.cloudDeploymentVerified,false);assert.equal(result.database.reason,'TLS_NOT_REQUESTED');assert.ok(!JSON.stringify(result).includes(token))
})
test('request supplied target rejected before TCP',async()=>{
 const c=ctx();c.request=new Request('https://probe.test/check?host=evil',{method:'POST',headers:{authorization:'Bearer '+token}})
 assert.equal((await createEgressProbe({now:()=>now,observe:async()=>null,tcp:()=>{throw Error()}})(c)).status,400)
})
test('TLS target outside dedicated VPS is never connected',async()=>{
 const c=ctx();c.env.DDLI_PROBE_TLS='1';c.env.DDLI_LITE_DATABASE_URL=`postgresql://x:${testPgPasswordUrl}@other.test:15439/ddli_lite_preview`
 const probe=createEgressProbe({now:()=>now,observe:async()=>null,tcp:async()=>({connected:false}),check:()=>{throw Error('should not execute')}})
 assert.equal((await (await probe(c)).json()).database.reason,'PROBE_CONFIG_INVALID')
})
test('platform preview query is accepted without permitting visitor targets',async()=>{
 const c=ctx();c.request=new Request('https://probe.test/check?eo_token=fixture&eo_time=1',{method:'POST',headers:{authorization:'Bearer '+token}})
 assert.equal((await createEgressProbe({now:()=>now,observe:async()=>null,tcp:async()=>({connected:false})})(c)).status,200)
})
test('split base64 CA is restored only inside the TLS checker',async()=>{
 const c=ctx();c.env.DDLI_PROBE_TLS='1';c.env.DDLI_LITE_DATABASE_URL=`postgresql://u:${testPgPasswordUrl}@1.15.106.203:15439/ddli_lite_preview`
 const pem='-----BEGIN CERTIFICATE-----\nsynthetic-only\n-----END CERTIFICATE-----';const b=Buffer.from(pem).toString('base64');c.env.DDLI_PROBE_CA_0=b.slice(0,20);c.env.DDLI_PROBE_CA_1=b.slice(20)
 let verified=false;const probe=createEgressProbe({now:()=>now,observe:async()=>null,tcp:async()=>({connected:true}),check:async env=>{assert.equal(env.DDLI_LITE_DB_CA,pem);verified=true;return {passed:true}}});assert.equal((await probe(c)).status,200);assert.equal(verified,true)
})
