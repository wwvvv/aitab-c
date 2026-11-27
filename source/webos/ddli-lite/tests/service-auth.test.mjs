import test from 'node:test'
import assert from 'node:assert/strict'
import {signServiceRequest,createServiceVerifier} from '../src/service-auth.mjs'
const key='a'.repeat(64),now=1800000000000
function signed(overrides={}){
  const input={method:'POST',target:'/dtab/auth/login?x=1',headers:new Headers({'origin':'https://ddli.example','cookie':'fixture=only','content-type':'application/json'}),body:Buffer.from('{}'),...overrides}
  for(const [name,value]of Object.entries(signServiceRequest({key,now,...input})))input.headers.set(name,value)
  return input
}
test('service signature accepts once and rejects replay',()=>{const verify=createServiceVerifier({key,clock:()=>now});const req=signed();assert.equal(verify(req),true);assert.equal(verify(req),false)})
test('service signature binds path, method, payload and user headers',()=>{
  for(const mutate of [r=>r.target+='2',r=>r.method='GET',r=>r.body=Buffer.from('changed'),r=>r.headers.set('cookie','other'),r=>r.headers.set('origin','https://other.example')]){
    const req=signed();mutate(req);assert.equal(createServiceVerifier({key,clock:()=>now})(req),false)
  }
})
test('service rejects wrong key, expiry and missing signature',()=>{
  assert.equal(createServiceVerifier({key:'b'.repeat(64),clock:()=>now})(signed()),false)
  assert.equal(createServiceVerifier({key,clock:()=>now+31000})(signed()),false)
  const req=signed();req.headers.delete('x-ddli-signature');assert.equal(createServiceVerifier({key,clock:()=>now})(req),false)
})
test('nonce cache fails closed at capacity and expires old entries',()=>{
  let time=now;const verify=createServiceVerifier({key,clock:()=>time,maxEntries:1});assert.equal(verify(signed()),true);assert.equal(verify(signed()),false)
  time+=61000;assert.equal(verify(signed({now:time})),true)
})
