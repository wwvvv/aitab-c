import test from 'node:test'
import assert from 'node:assert/strict'
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs'
import {createAiHandler} from '../src/ai-handler.mjs'
const origin='https://ai.example.invalid',csrfSecret='fixture-secret-'.repeat(4),token='a'.repeat(43)
const request=(path='/dtab/ai/status',headers={})=>new Request(origin+path,{headers:{origin,'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,csrfSecret),cookie:'ddli_web_token='+token,...headers}})
test('status requires same-origin, CSRF and a live session and never enables AI',async()=>{
 let calls=0
 const handle=createAiHandler({auth:{session:async value=>{calls++;return value===token?{user:{id:'fixture'}}:null}},origin,csrfSecret})
 for(const headers of [{origin:'https://evil.invalid'},{'x-dtab-client':'bad'},{'x-dtab-csrf':'bad'},{cookie:''},{'sec-fetch-site':'cross-site'}])assert.equal((await handle(request(undefined,headers))).status,headers.cookie===''?401:403)
 assert.equal(calls,0)
 const response=await handle(request())
 assert.deepEqual(await response.json(),{code:200,data:{enabled:false,reason:'AI_APP_NOT_ENABLED'}})
 assert.equal((await handle(request('/internal/ai/reserve'))).status,404)
 const expired=createAiHandler({auth:{session:async()=>null},origin,csrfSecret})
 assert.equal((await expired(request())).status,401)
})
