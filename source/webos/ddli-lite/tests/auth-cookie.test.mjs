import test from 'node:test'
import assert from 'node:assert/strict'
import {createAuthHandler} from '../src/auth-handler.mjs'
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs'
const origin='https://session.example.invalid',csrfSecret='cookie-fixture-'.repeat(4),token='c'.repeat(43)
const attributes=header=>Object.fromEntries(header.split(/;\s*/).slice(1).map(value=>{const i=value.indexOf('=');return i<0?[value.toLowerCase(),true]:[value.slice(0,i).toLowerCase(),value.slice(i+1)]}))
function fixture(){const session={user:{id:'cookie-user',username:'cookie-user'},expiresAt:Date.now()+60000};return createAuthHandler({origin,csrfSecret,auth:{login:async()=>({token,...session}),session:async()=>session,logout:async()=>{}}})}
function request(path,method='GET',body){return new Request(origin+path,{method,headers:{origin,'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,csrfSecret),cookie:'ddli_web_token='+token,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})})}
test('login issues an Agent-accessible protected cookie and removes the competing old scope',async()=>{
 const response=await fixture()(request('/dtab/auth/login','POST',{username:'fixture',password:'fixture'}))
 const cookies=response.headers.getSetCookie().map(attributes),root=cookies.find(cookie=>cookie.path==='/'),old=cookies.find(cookie=>cookie.path==='/dtab')
 assert.equal(old['max-age'],'0');assert.ok(Number(root['max-age'])>0)
 assert.equal(root.secure,true);assert.equal(root.httponly,true);assert.equal(root.samesite,'Strict');assert.equal(root.domain,undefined)
})
test('an existing path-scoped session migrates without a second login or extending its server lifetime',async()=>{
 const response=await fixture()(request('/dtab/auth/session'))
 assert.equal(response.status,200);assert.equal((await response.json()).data.csrfToken,csrfFor(token,csrfSecret))
 const cookies=response.headers.getSetCookie().map(attributes),root=cookies.find(cookie=>cookie.path==='/')
 assert.ok(Number(root['max-age'])>0&&Number(root['max-age'])<=60)
 assert.equal(cookies.find(cookie=>cookie.path==='/dtab')['max-age'],'0')
})
test('logout clears both credential scopes so neither can keep Agent access alive',async()=>{
 const response=await fixture()(request('/dtab/auth/logout','POST'))
 const cookies=response.headers.getSetCookie().map(attributes)
 assert.equal(response.status,200);assert.equal(cookies.find(cookie=>cookie.path==='/')['max-age'],'0');assert.equal(cookies.find(cookie=>cookie.path==='/dtab')['max-age'],'0')
})
