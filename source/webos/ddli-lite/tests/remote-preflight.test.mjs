import test from 'node:test'
import assert from 'node:assert/strict'
import {preflight,validateRemoteConfig,publicAddress} from '../scripts/check-remote-pg.mjs'
import {testPgPasswordUrl} from './test-pg-credentials.mjs'
const env={DDLI_LITE_MODE:'makers',DDLI_LITE_ORIGIN:'https://preview.example.org',DDLI_LITE_DATABASE_URL:`postgresql://ddli_runtime:${testPgPasswordUrl}@pg.example.org:5432/ddli_lite_preview`,DDLI_LITE_CSRF_SECRET:'fixture-only-new-secret-'.repeat(3)}
test('remote preflight refuses local config and secret reuse before connecting',async()=>{
 for(const url of [`postgresql://user:${testPgPasswordUrl}@127.0.0.1/ddli_lite_preview`,`postgresql://user:${testPgPasswordUrl}@10.1.2.3/ddli_lite_preview`,`postgresql://user:${testPgPasswordUrl}@pg.example.org/ddli_lite_local`])assert.throws(()=>validateRemoteConfig({...env,DDLI_LITE_DATABASE_URL:url}))
 assert.throws(()=>validateRemoteConfig(env,env),/LOCAL_SECRET_REUSE/)
 assert.throws(()=>validateRemoteConfig({...env,DDLI_LITE_ORIGIN:'https://example.invalid'}),/PLACEHOLDER_CONFIG/)
 for(const ip of ['127.0.0.1','::1','::ffff:127.0.0.1','169.254.169.254','192.168.1.1','100.64.0.1','fd01::1'])assert.equal(publicAddress(ip),false)
 let connected=false
 const r=await preflight(env,{resolve:async()=>[{address:'127.0.0.1'}],Client:class{constructor(){connected=true}}})
 assert.equal(r.reason,'NON_PUBLIC_DNS_ADDRESS');assert.equal(connected,false)
})
function fixture(overrides={},missingWidgetColumn=null){
 const calls=[]
 class Client{
  constructor(options){assert.equal(options.ssl.rejectUnauthorized,true);assert.match(options.options,/read_only=on/)}
  async connect(){calls.push('CONNECT')}
  async end(){calls.push('END')}
  async query(sql){calls.push(sql)
   if(sql.includes('server_version_num'))return {rows:[{version:180006,readonly:'on',tls:true,elevated:false,create_db_objects:false,...overrides}]}
   if(sql.includes('to_regclass'))return {rows:[{relation:'present'}]}
   if(sql.startsWith('SELECT version'))return {rows:[{version:2}]}
   if(missingWidgetColumn&&sql.includes('FROM aitab_lite.public_widgets LIMIT 0')&&sql.slice(7,sql.indexOf(' FROM ')).split(',').includes(missingWidgetColumn))throw Error('column does not exist')
   if(sql.includes('has_schema_privilege'))return {rows:[{ddl:false,unsafe:false,required:true}]}
   return {rows:[]}
  }
 }
 return {calls,Client,resolve:async()=>[{address:'203.0.113.25'}]}
}
test('remote checker performs only read-only metadata queries and rolls back',async()=>{
 const f=fixture(),r=await preflight(env,f);assert.equal(r.passed,true)
 assert.equal(r.cloudReachabilityVerified,false);assert.equal(r.writesPerformed,false)
 assert.equal(f.calls.at(-2),'ROLLBACK');assert.equal(f.calls.at(-1),'END')
 assert.ok(f.calls.every(x=>/^(CONNECT|END|BEGIN READ ONLY|ROLLBACK|SELECT)/.test(x)))
})
test('API preflight rejects schemas missing widget policy columns',async()=>{
 const api={...env,DDLI_LITE_MODE:'api',DDLI_LITE_DATABASE_URL:`postgresql://ddli_runtime:${testPgPasswordUrl}@127.0.0.1:15439/ddli_lite_preview`,DDLI_SERVICE_KEY:'a'.repeat(64)}
 assert.equal((await preflight(api,fixture())).passed,true)
 for(const column of ['requires_login','tier']){
  const f=fixture({},column),result=await preflight(api,f)
  assert.equal(result.passed,false)
  assert.equal(result.reason,'CONNECTION_OR_SCHEMA_CHECK_FAILED')
  assert.equal(f.calls.at(-2),'ROLLBACK')
 }
})
test('wrong PG major, disabled TLS and elevated role fail closed',async()=>{
 for(const value of [{version:170000},{tls:false},{elevated:true},{create_db_objects:true}]){const f=fixture(value),r=await preflight(env,f);assert.equal(r.passed,false);assert.equal(f.calls.at(-2),'ROLLBACK')}
})
test('connection errors never expose credentials in report',async()=>{
 const f=fixture();f.Client=class{async connect(){throw Error(env.DDLI_LITE_DATABASE_URL)}async end(){}}
 const r=await preflight(env,f);assert.equal(r.reason,'CONNECTION_OR_SCHEMA_CHECK_FAILED');assert.ok(!JSON.stringify(r).includes(testPgPasswordUrl))
})

test('database-only preflight does not claim Makers Origin validation',async()=>{
 const f=fixture();const r=await preflight({...env,DDLI_LITE_ORIGIN:'https://REPLACE.example.invalid'},{...f,databaseOnly:true})
 assert.equal(r.passed,true);assert.equal(r.applicationOriginChecked,false)
 const normal=await preflight({...env,DDLI_LITE_ORIGIN:'https://REPLACE.example.invalid'},fixture())
 assert.equal(normal.passed,false)
})
