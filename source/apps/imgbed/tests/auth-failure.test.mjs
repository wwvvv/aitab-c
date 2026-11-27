import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {authenticate} from '../functions/utils/auth/authCore.js';
import worker from '../worker.mjs';

const origin='https://cloud.aitab.de';
const outage=()=>({img_d1:{prepare(){throw Error('D1 unavailable');}},BASIC_USER:'admin',BASIC_PASS:'strong-deployment-password',AUTH_CODE:'strong-upload-auth-code'});

test('database outages never grant anonymous administrative or upload access',async()=>{
 for(const authScope of ['admin','user','either']){
  const request=new Request(origin+'/api/manage/list');
  const result=await authenticate({env:outage(),request,url:new URL(request.url),authScope});
  assert.equal(result.authorized,false);
  assert.equal(result.authType,null);
 }
});

test('deployment blocks dynamic routes when credentials or security config are unavailable',async()=>{
 for(const path of ['/api/manage/list','/upload','/file/private.png']){
  for(const env of [{},outage()]){
   const response=await worker.fetch(new Request(origin+path),env,{});
   assert.equal(response.status,503);
   assert.equal(response.headers.get('cache-control'),'no-store');
  }
 }
 const response=await worker.fetch(new Request(origin+'/upload',{method:'POST',headers:{Origin:'https://untrusted.example'}}),outage(),{});
 assert.equal(response.status,403);
});

function database(t) {
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(readFileSync('source/apps/imgbed/database/init.sql','utf8'));
 t.after(()=>sqlite.close());
 const security={auth:{admin:{adminUsername:'admin',adminPassword:'strong-deployment-password'},user:{authCode:'strong-upload-auth-code'}},apiTokens:{tokens:{
  reader:{token:'test-reader',permissions:['list']},
  writer:{token:'test-writer',permissions:['upload']}
 }}};
 sqlite.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('manage@sysConfig@security',JSON.stringify(security));
 const env={...outage(),img_d1:{prepare(sql){
  const stmt=sqlite.prepare(sql);
  return {bind(...values){return {first:async()=>stmt.get(...values)??null,all:async()=>({results:stmt.all(...values)}),run:async()=>stmt.run(...values)};}};
 }}};
 return {env,sqlite};
}

test('shared codes, forged referrers and upload-only tokens cannot read files',async t=>{
 const {env}=database(t);
 for(const suffix of ['/file/private.png','/file/private.png?authCode=strong-upload-auth-code','/file/private.png?token=test-reader']){
  for(const headers of [{},{authCode:env.AUTH_CODE},{Referer:origin},{Authorization:'Bearer test-writer'}]){
   const response=await worker.fetch(new Request(origin+suffix,{headers}),env,{});
   assert.equal(response.status,401);
   assert.equal(response.headers.get('cache-control'),'no-store');
  }
 }
 for(const headers of [{authCode:env.AUTH_CODE},{Authorization:'Bearer test-reader'}]){
  const response=await worker.fetch(new Request(origin+'/upload',{method:'POST',headers}),env,{});
  assert.equal(response.status,401);
 }
});

test('public browsing, shared login, random images and WebDAV stay unavailable',async()=>{
 for(const path of ['/api/public/list','/api/auth/login','/api/auth/resetAuth','/random','/dav/file.png']){
  assert.equal((await worker.fetch(new Request(origin+path),{},{})).status,404);
 }
 const root=await worker.fetch(new Request(origin),{},{});
 assert.equal(root.status,302);
 assert.equal(root.headers.get('location'),'/dashboard');
});

test('missing or ambiguous channels never fall back to another configured channel',async t=>{
 const {env,sqlite}=database(t);
 sqlite.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('manage@sysConfig@upload',JSON.stringify({
  telegram:{channels:[{name:'tg01',enabled:true}]},
  huggingface:{channels:[{name:'private',enabled:true},{name:'public',enabled:true}]}
 }));
 for(const query of ['uploadChannel=telegram&channelName=missing','uploadChannel=huggingface','uploadChannel=cfr2']){
  const response=await worker.fetch(new Request(origin+'/upload?'+query+'&autoRetry=true',{method:'POST',headers:{Authorization:'Bearer test-writer'}}),env,{});
  assert.equal(response.status,400);
  assert.equal(await response.text(),'Invalid upload channel');
 }
});

test('a stale edge cache cannot resurrect a deleted private file',async t=>{
 const {env}=database(t);
 const previous=globalThis.caches;
 t.after(()=>{if(previous===undefined)delete globalThis.caches;else globalThis.caches=previous;});
 globalThis.caches={default:{match:async()=>new Response('deleted private bytes'),put:async()=>{}}};
 const response=await worker.fetch(new Request(origin+'/file/deleted.png',{headers:{Authorization:'Bearer test-reader'}}),env,{waitUntil(){}});
 assert.equal(response.status,404);
 assert.equal(response.headers.get('cache-control'),'private, no-store');
});

test('private file paths preserve commas, percent sequences and Unicode after relocation',async t=>{
 const {env,sqlite}=database(t);
 const id='归档😀/重命名, %25 图片.png',bytes=new Uint8Array([137,80,78,71]);
 sqlite.prepare('INSERT INTO files(id,metadata) VALUES(?,?)').run(id,JSON.stringify({Channel:'CloudflareR2',FileName:'显示名称.png',FileType:'image/png',ListType:'White'}));
 env.img_r2={async get(key){assert.equal(key,id);return {body:bytes,writeHttpMetadata(headers){headers.set('Content-Type','image/png');}};}};
 const path=id.split('/').map(encodeURIComponent).join('/');
 const response=await worker.fetch(new Request(origin+'/file/'+path,{headers:{Authorization:'Bearer test-reader'}}),env,{waitUntil(){}});
 assert.equal(response.status,200);
 assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes);
 assert.equal(response.headers.get('cache-control'),'private, no-store');
});
