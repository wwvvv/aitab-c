import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createAiHandler} from '../src/ai.mjs';
import {tokenHash} from '../src/security.mjs';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';

function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec('CREATE TABLE members(id TEXT PRIMARY KEY,username TEXT,nickname TEXT,email TEXT,disabled INTEGER DEFAULT 0); CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,member_id TEXT,revoked INTEGER DEFAULT 0,expires_at INTEGER); CREATE TABLE administrators(member_id TEXT);');
 const token='a'.repeat(43),origin='http://127.0.0.1:18187',csrfSecret='fixture-csrf-secret-'.repeat(3),calls=[];
 sql.exec("INSERT INTO members(id,username) VALUES('user','user')");
 sql.prepare('INSERT INTO sessions(token_hash,member_id,expires_at) VALUES(?,?,?)').run(tokenHash(token),'user',Date.now()+3600000);
 const queries=[];
 const db={prepare(query){queries.push(query);let args=[];return {bind(...values){args=values;return this;},async first(){return sql.prepare(query).get(...args)||null;}};}};
 const env={WORKERS_AI_MODEL:'@cf/meta/llama-3.3-70b-instruct-fp8-fast',AI:{run(...args){calls.push(args);throw Error('unexpected inference');}},AI_GATEWAY_API_KEY:'obsolete'};
 const handler=createAiHandler({db,env,origin,csrfSecret,allowLocal:true});
 const request=({path='/ddli-ai/v1/chat/completions',token:requestToken=token,headers={},method=path.endsWith('/status')?'GET':'POST'}={})=>handler(new Request(origin+path,{method,headers:{'X-Dtab-Client':'newtab-v1',Cookie:'ddli_web_token='+requestToken,Origin:origin,'X-Dtab-CSRF':csrfFor(requestToken,csrfSecret),...headers},...(method==='POST'?{body:'{}'}:{})}));
 return {request,token,calls,queries};
}

test('AI status and completion fail closed even with a valid model binding',async t=>{
 const f=fixture(t);
 for(const path of ['/ddli-ai/v1/status','/dtab/ai/status']){
  const response=await f.request({path});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{code:200,data:{enabled:false,reason:'AI_APP_NOT_ENABLED'}});
 }
 const response=await f.request();
 assert.equal(response.status,503);
 assert.equal((await response.json()).error.code,'AI_APP_NOT_ENABLED');
 assert.equal(f.calls.length,0);
 assert.ok(f.queries.every(query=>!/\bbilling_|\bai_(?:runs|accounts|conversations)\b/i.test(query)));
});

test('both AI routes reject unauthenticated, invalid token, CSRF and origin requests',async t=>{
 const f=fixture(t);
 for(const path of ['/ddli-ai/v1/status','/dtab/ai/status','/ddli-ai/v1/chat/completions']){
  assert.equal((await f.request({path,headers:{Cookie:''}})).status,401);
  assert.equal((await f.request({path,token:'b'.repeat(43)})).status,401);
  assert.equal((await f.request({path,headers:{'X-Dtab-CSRF':'invalid'}})).status,403);
  assert.equal((await f.request({path,headers:{Origin:'https://elsewhere.example'}})).status,403);
  assert.equal((await f.request({path,headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
 }
 assert.equal(f.calls.length,0);
});
