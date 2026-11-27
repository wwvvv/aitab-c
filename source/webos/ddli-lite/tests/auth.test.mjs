// Handler/repository contract units with fake dependencies. Real PG evidence is
// maintained separately by postgres.contract.mjs; these tests are not DB proof.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createAuth,canonicalUsername} from '../src/auth.mjs'
import {createAuthHandler} from '../src/auth-handler.mjs'
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs'

const origin='https://itab.example.invalid',csrfSecret='synthetic-auth-unit-secret-long-enough'
const token='t'.repeat(43),user={id:'unit-a',username:'unit-a',nickname:'Unit',email:''}
const session={user,expiresAt:1999999999999}
function fixture(overrides={}){
  return createAuthHandler({origin,csrfSecret,auth:{login:async()=>({token,...session}),session:async()=>session,logout:async()=>{},...overrides}})
}
function request(path='/dtab/auth/login',headers={},body={username:'unit-a',password:'synthetic'}){
  return new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',
    'x-dtab-client':'newtab-v1',cookie:'ddli_web_token='+token,...headers},body:JSON.stringify(body)})
}
test('login preserves native DTO and host-only secure cookie without token JSON',async()=>{
  const response=await fixture()(request())
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  const result=await response.json()
  assert.deepEqual(result.data,{authenticated:true,user:{userId:'ddli-pg-v1:unit-a',username:'unit-a',nickname:'Unit',email:'',phone:'',avatar:''},csrfToken:csrfFor(token,csrfSecret),expiresAt:session.expiresAt})
  assert.equal(Object.hasOwn(result.data,'token'),false)
})
test('session endpoint rejects anonymous and provides the same CSRF binding',async()=>{
  const get=()=>new Request(origin+'/dtab/auth/session',{headers:{cookie:'ddli_web_token='+token}})
  assert.equal((await fixture({session:async()=>null})(get())).status,401)
  const result=await (await fixture()(get())).json()
  assert.equal(result.data.csrfToken,csrfFor(token,csrfSecret))
})
test('login Origin and client gates run before password verification',async()=>{
  const handle=fixture({login:async()=>assert.fail('must not authenticate')})
  for(const headers of [{origin:'https://evil.invalid'},{'x-dtab-client':'bad'}])assert.equal((await handle(request(undefined,headers))).status,403)
})
test('logout requires session CSRF, revokes, then clears cookie',async()=>{
  let calls=0
  const handle=fixture({logout:async received=>{assert.equal(received,token);calls++}})
  assert.equal((await handle(request('/dtab/auth/logout'))).status,403)
  const response=await handle(request('/dtab/auth/logout',{'x-dtab-csrf':csrfFor(token,csrfSecret)}))
  assert.equal(response.status,200);assert.equal(calls,1)
  assert.match(response.headers.get('set-cookie'),/Max-Age=0/)
  assert.deepEqual(await response.json(),{code:200,data:{authenticated:false}})
})
test('already revoked session logout is idempotent but still Origin gated',async()=>{
  const handle=fixture({session:async()=>null})
  assert.equal((await handle(request('/dtab/auth/logout'))).status,200)
  assert.equal((await handle(request('/dtab/auth/logout',{origin:'https://evil.invalid'}))).status,403)
})
test('login JSON is bounded and rejects unsupported owner or roles',async()=>{
  assert.equal((await fixture()(request(undefined,{}, {username:'x',password:'x',role:'admin'}))).status,400)
  assert.equal((await fixture()(request(undefined,{}, {password:'x'.repeat(9001)}))).status,413)
  assert.equal((await fixture()(request(undefined,{'content-type':'text/plain'}))).status,415)
})
test('unknown and unimplemented routes remain closed; internal errors scrubbed',async()=>{
  assert.equal((await fixture()(new Request(origin+'/dtab/auth/register'))).status,405)
  assert.equal((await fixture()(new Request(origin+'/dtab/auth/login'))).status,405)
  const response=await fixture({login:async()=>{throw Error('private-password-or-database-url')}})(request())
  assert.equal(response.status,502);assert.ok(!(await response.text()).includes('private-password'))
})
test('database admission 429 has bounded retry hint',async()=>{
  const response=await fixture({login:async()=>{throw {status:429}}})(request())
  assert.equal(response.status,429);assert.equal(response.headers.get('retry-after'),'60')
})
test('local cleartext cookie allowed only through explicit local mode',async()=>{
  const auth={login:async()=>({token,...session}),session:async()=>null,logout:async()=>{}}
  assert.throws(()=>createAuthHandler({auth,origin:'http://127.0.0.1:18189',csrfSecret}))
  assert.doesNotThrow(()=>createAuthHandler({auth,origin:'http://127.0.0.1:18189',csrfSecret,allowLocal:true}))
  assert.throws(()=>createAuthHandler({auth,origin:'http://remote.invalid',csrfSecret,allowLocal:true}))
})
test('username and bcrypt byte bounds reject before querying',async()=>{
  assert.equal(canonicalUsername(' Alice.Example '),'alice.example')
  const auth=createAuth({pool:{query:()=>assert.fail('must not query'),connect:()=>assert.fail('must not connect')}})
  for(const password of ['', '😀'.repeat(19), 'a'.repeat(73), 'nul\0byte'])
    await assert.rejects(auth.login('alice',password),e=>e.status===400)
  await assert.rejects(auth.login('bad unicode 登录','valid'),e=>e.status===400)
})
test('global DB admission stops before account lookup when exhausted',async()=>{
  let calls=0
  const auth=createAuth({pool:{query:async(sql,params)=>{calls++;assert.match(sql,/login_buckets/);assert.equal(params[0],'global');return {rows:[{attempts:121}]}},connect:()=>assert.fail('must not connect')}})
  await assert.rejects(auth.login('alice','synthetic'),e=>e.status===429)
  assert.equal(calls,1)
})

