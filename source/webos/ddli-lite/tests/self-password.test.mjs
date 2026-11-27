import test from 'node:test'
import assert from 'node:assert/strict'
import {createAuth} from '../src/auth.mjs'
import {createAuthHandler} from '../src/auth-handler.mjs'
import {transportMethods} from '../src/cloud-routes.mjs'
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs'

const origin='https://itab.example.invalid',csrfSecret='synthetic-auth-unit-secret-long-enough'
const token='t'.repeat(43),user={id:'unit-a',username:'unit-a',nickname:'Unit',email:''}
const session={user,expiresAt:1999999999999}
function fixture(overrides={}){
  return createAuthHandler({origin,csrfSecret,auth:{login:async()=>({token,...session}),session:async()=>session,logout:async()=>{},...overrides}})
}
function request(path,headers={},body={}){
  return new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',
    'x-dtab-client':'newtab-v1',cookie:'ddli_web_token='+token,...headers},body:JSON.stringify(body)})
}


const passwordPath='/dtab/auth/password'
const passwordBody={currentPassword:'unit-current-password',newPassword:'unit-next-password'}
const passwordHeaders={'x-dtab-csrf':csrfFor(token,csrfSecret)}
test('self-password route is exact POST, uses the session owner and clears its cookie only on success',async()=>{
  assert.deepEqual(transportMethods(passwordPath),['POST'])
  assert.equal(transportMethods(passwordPath+'/other'),undefined)
  let calls=0
  const handle=fixture({changePassword:async(received,current,next)=>{
    assert.equal(received,token)
    assert.equal(current,passwordBody.currentPassword)
    assert.equal(next,passwordBody.newPassword)
    calls++
  },logout:async()=>assert.fail('password change revokes all sessions in its own transaction')})
  const response=await handle(request(passwordPath,passwordHeaders,passwordBody))
  assert.equal(response.status,200);assert.equal(calls,1)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  // Two clears: retire the legacy path-scoped cookie, then the root-scoped replacement.
  assert.deepEqual(response.headers.getSetCookie(),[
    'ddli_web_token=; HttpOnly; SameSite=Strict; Path=/dtab; Max-Age=0; Secure',
    'ddli_web_token=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0; Secure',
  ])
  assert.deepEqual(await response.json(),{code:200,data:{authenticated:false}})
})
test('self-password requires an active session, Origin, client header and current CSRF',async()=>{
  const changePassword=async()=>assert.fail('rejected request must not reach password verification')
  const handle=fixture({changePassword})
  for(const headers of [{origin:'https://evil.invalid'},{'x-dtab-client':'bad'},{'x-dtab-csrf':''},{'x-dtab-csrf':'invalid'}]){
    const response=await handle(request(passwordPath,{...passwordHeaders,...headers},passwordBody))
    assert.equal(response.status,403);assert.equal(response.headers.get('set-cookie'),null)
  }
  const anonymous=fixture({session:async()=>null,changePassword})
  const response=await anonymous(request(passwordPath,{},passwordBody))
  assert.equal(response.status,401);assert.equal(response.headers.get('set-cookie'),null)
})
test('self-password body rejects caller-selected members and preserves the bounded JSON contract',async()=>{
  const handle=fixture({changePassword:async()=>assert.fail('invalid body must not reach repository')})
  for(const extra of [{memberId:'another-member'},{username:'another-member'},{role:'admin'}])
    assert.equal((await handle(request(passwordPath,passwordHeaders,{...passwordBody,...extra}))).status,400)
  assert.equal((await handle(request(passwordPath,passwordHeaders,[]))).status,400)
  assert.equal((await handle(request(passwordPath,passwordHeaders,{...passwordBody,newPassword:'x'.repeat(9001)}))).status,413)
  assert.equal((await handle(request(passwordPath,{...passwordHeaders,'content-type':'text/plain'},passwordBody))).status,415)
  assert.equal((await handle(new Request(origin+passwordPath))).status,405)
})
test('self-password failures keep the cookie, explain 400 and retain existing retry/error responses',async()=>{
  for(const status of [400,401,403,429]){
    const response=await fixture({changePassword:async()=>{throw {status}}})(request(passwordPath,passwordHeaders,passwordBody))
    assert.equal(response.status,status);assert.equal(response.headers.get('set-cookie'),null)
    const result=await response.json()
    assert.equal(result.code,status)
    if(status===400)assert.equal(result.msg,'当前密码不正确，或新密码不符合要求')
    assert.equal(response.headers.get('retry-after'),status===429?'60':null)
  }
  const response=await fixture({changePassword:async()=>{throw Error('private-database-detail')}})(request(passwordPath,passwordHeaders,passwordBody))
  assert.equal(response.status,502);assert.equal(response.headers.get('set-cookie'),null)
  assert.ok(!(await response.text()).includes('private-database-detail'))
})
test('self-password rejects invalid password inputs before querying or hashing',async()=>{
  const auth=createAuth({pool:{query:()=>assert.fail('must not query'),connect:()=>assert.fail('must not connect')}})
  for(const current of [undefined,'','😀'.repeat(19),'a'.repeat(73),'nul\0byte'])
    await assert.rejects(auth.changePassword(token,current,passwordBody.newPassword),e=>e.status===400)
  for(const next of [undefined,'','short','😀'.repeat(19),'a'.repeat(73),'nul\0byte'])
    await assert.rejects(auth.changePassword(token,passwordBody.currentPassword,next),e=>e.status===400)
  await assert.rejects(auth.changePassword('invalid',passwordBody.currentPassword,passwordBody.newPassword),e=>e.status===401)
})
test('self-password reuses persistent global and per-member admission before the write transaction',async()=>{
  for(const exhausted of ['global','member']){
    let charges=0
    const auth=createAuth({pool:{
      async query(sql,params){
        if(sql.includes('FROM aitab_lite.sessions'))return {rows:[{member_id:'unit-a'}]}
        assert.match(sql,/login_buckets/);charges++
        if(params[0]==='global')return {rows:[{attempts:exhausted==='global'?121:1}]}
        assert.match(params[0],/^[a-f0-9]{64}$/)
        return {rows:[{attempts:6}]}
      },
      connect:()=>assert.fail('exhausted admission must not enter the write transaction')
    }})
    await assert.rejects(auth.changePassword(token,passwordBody.currentPassword,passwordBody.newPassword),e=>e.status===429)
    assert.equal(charges,exhausted==='global'?1:2)
  }
})
