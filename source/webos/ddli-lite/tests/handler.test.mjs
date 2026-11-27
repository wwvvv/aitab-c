import test from 'node:test'
import assert from 'node:assert/strict'
import { createDocumentHandler } from '../src/handler.mjs'
import { csrfFor, emptyApps } from '../../ddli-api/src/lib/contracts.mjs'
import { createDocuments, sessionHash } from '../src/documents.mjs'

const origin = 'https://itab.example.invalid', csrfSecret = 'test-only-not-deployment-secret-1234567890'
const token = 'a'.repeat(43), desktop = { schemaVersion: 1, navConfig: [], baseConfig: {} }
function fixture(overrides = {}, options = {}) {
  return createDocumentHandler({ origin, csrfSecret, initialDesktop: desktop, ...options, documents: {
    read: async () => ({ owner: 'fixture-a', stored: null }),
    write: async () => ({ owner: 'fixture-a', revision: 1 }), ...overrides,
  } })
}
function request(path='/dtab/desktop', body={expectedRevision:0,desktop}, headers={}) {
  return new Request(origin+path, {method:'PUT', headers:{'content-type':'application/json',
    origin,'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,csrfSecret),
    cookie:'ddli_web_token='+token,...headers},body:JSON.stringify(body)})
}
test('native first-run desktop response stays compatible', async () => {
  const response=await fixture()(new Request(origin+'/dtab/desktop'))
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.deepEqual(await response.json(),{code:200,data:{revision:0,initialized:false,desktop}})
})
test('apps means original notes and todos, not application center', async () => {
  const response=await fixture()(new Request(origin+'/dtab/apps'))
  assert.deepEqual((await response.json()).data.apps,emptyApps())
})
test('write success and CAS conflict retain native DTO', async () => {
  assert.equal((await fixture()(request())).status,200)
  const response=await fixture({write:async()=>({conflict:true,currentRevision:8})})(request())
  assert.equal(response.status,409)
  assert.equal((await response.json()).data.currentRevision,8)
})
test('origin, client and CSRF gates precede persistence', async () => {
  const handle=fixture({write:async()=>assert.fail('must not write')})
  for(const headers of [{origin:'https://evil.invalid'},{'x-dtab-client':'bad'},{'x-dtab-csrf':'bad'}])
    assert.equal((await handle(request(undefined,undefined,headers))).status,403)
})
test('an expired desktop session is rejected without consuming the body', async () => {
  const handle=fixture({write:async()=>assert.fail('must not write')},{
    authorizeDesktopWrite:async()=>{throw {status:401}},
  })
  const req=request()
  assert.equal((await handle(req)).status,401)
  assert.equal(req.bodyUsed,false)
})
test('owner cannot be supplied through JSON', async () => {
  assert.equal((await fixture()(request(undefined,{expectedRevision:0,desktop,owner:'b'}))).status,400)
})
test('bounded JSON and content type enforced', async () => {
  assert.equal((await fixture()(request(undefined,{data:'x'.repeat(510001)}))).status,413)
  assert.equal((await fixture()(request(undefined,undefined,{'content-type':'text/plain'}))).status,415)
})
test('unimplemented login and application center fail closed', async () => {
  for(const path of ['/dtab/auth/login','/api/catalog','/api/ai'])
    assert.equal((await fixture()(new Request(origin+path))).status,404)
})
test('database messages never escape HTTP', async () => {
  const response=await fixture({read:async()=>{throw Error('private-data')}})(new Request(origin+'/dtab/desktop'))
  assert.equal(response.status,502)
  assert.ok(!(await response.text()).includes('private-data'))
})
test('repository rejects tokens and invalid documents before database access', () => {
  const documents=createDocuments({connect:()=>assert.fail('must not connect')})
  assert.throws(()=>sessionHash('bad'))
  assert.throws(()=>documents.write(token,'desktop',Number.MAX_SAFE_INTEGER,desktop))
  assert.throws(()=>documents.write(token,'desktop',0,{}))
  assert.throws(()=>documents.read(token,'users'))
})
