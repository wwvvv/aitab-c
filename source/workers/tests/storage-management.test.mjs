import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createStorageManagement} from '../src/storage-management.mjs';
import {tokenHash} from '../src/security.mjs';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';

function fixture(t,remote){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec('CREATE TABLE members(id TEXT PRIMARY KEY,username TEXT,nickname TEXT,email TEXT,disabled INTEGER DEFAULT 0);CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,member_id TEXT,revoked INTEGER DEFAULT 0,expires_at INTEGER);CREATE TABLE administrators(member_id TEXT);');
 const admin='a'.repeat(43),user='b'.repeat(43);
 for(const [id,token] of [['admin',admin],['user',user]]){sql.prepare('INSERT INTO members(id,username) VALUES(?,?)').run(id,id);sql.prepare('INSERT INTO sessions(token_hash,member_id,expires_at) VALUES(?,?,?)').run(tokenHash(token),id,Date.now()+3600000);}
 sql.exec("INSERT INTO administrators VALUES('admin')");
 const db={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)||null};}};}};
 const env={APP_ORIGIN:'http://127.0.0.1:18187',CSRF_SECRET:'fixture-csrf-'.repeat(4),IMGBED_ORIGIN:'https://cloud.aitab.de',IMGBED_CONTROL_TOKEN:'control-'.repeat(8),IMGBED_API_TOKEN:'files-'.repeat(8)};
 let calls=0;
 const handler=createStorageManagement({db,env,fetchImpl:async(...args)=>{calls++;return remote(...args);}});
 const request=(path,method='GET',body,actor=admin,extra={})=>handler.handle(new Request(env.APP_ORIGIN+'/dtab/admin/storage/'+path,{method,headers:{Cookie:'ddli_web_token='+actor,'X-Dtab-Client':'newtab-v1',...(method==='GET'?{}:{Origin:env.APP_ORIGIN,'X-Dtab-CSRF':csrfFor(actor,env.CSRF_SECRET),'Content-Type':'application/json'}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})}));
 return {sql,env,admin,user,handler,request,calls:()=>calls};
}

test('only active administrators can use storage controls or private previews',async t=>{
 const f=fixture(t,()=>{throw Error('Unexpected remote access');});
 for(const route of ['service','files','directories','file?id=folder/test.png']){
  assert.equal((await f.request(route,'GET',undefined,f.user)).status,403);
  assert.equal((await f.request(route,'GET',undefined,'invalid')).status,401);
 }
 f.sql.exec("UPDATE sessions SET revoked=1 WHERE member_id='admin'");
 assert.equal((await f.request('service')).status,401);assert.equal(f.calls(),0);
});

test('origin, CSRF and route validation prevent mutations reaching ImgBed',async t=>{
 const f=fixture(t,()=>{throw Error('Unexpected remote access');});
 for(const [route,method,body,headers] of [
  ['channels','POST',{}, {'X-Dtab-CSRF':'invalid'}],
  ['files','DELETE',{ids:['a']},{Origin:'https://other.test'}],
  ['check','POST',{}, {'Sec-Fetch-Site':'cross-site'}],
  ['file-actions','POST',{action:'move',ids:['a'],dir:'b'},{'X-Dtab-CSRF':'invalid'}],
 ])assert.equal((await f.request(route,method,body,f.admin,headers)).status,403);
 assert.equal((await f.request('service?origin=https://other.test')).status,400);
 assert.equal((await f.request('file?id=../secret')).status,400);
 assert.equal((await f.request('file?id=x&id=y')).status,400);
 assert.equal((await f.request('toString')).status,404);
 assert.equal(f.calls(),0);
});

test('private previews stream bytes without disclosing service credentials or executable content',async t=>{
 const bytes=new Uint8Array([1,2,3]);
 const f=fixture(t,async(url,options)=>{
  assert.equal(new URL(url).origin,'https://cloud.aitab.de');
  assert.equal(new URL(url).pathname,'/file/folder/image.svg');
  assert.equal(options.headers.Cookie,undefined);
  assert.equal(options.headers.Authorization,'Bearer '+f.env.IMGBED_API_TOKEN);
  return new Response(bytes,{headers:{'Content-Type':'image/svg+xml','Cache-Control':'public,max-age=3600','Set-Cookie':'remote=secret','Location':'https://secret.test'}});
 });
 const response=await f.request('file?id=folder%2Fimage.svg','GET',undefined,f.admin,{'X-Dtab-Client':''});
 assert.equal(response.status,200);assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes);
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 assert.match(response.headers.get('Content-Disposition'),/^attachment;/);
 assert.equal(response.headers.get('Set-Cookie'),null);assert.equal(response.headers.get('Location'),null);
 assert.match(response.headers.get('Content-Security-Policy'),/sandbox/);
});

test('upstream redirects and raw failure bodies cannot expose credentials',async t=>{
 let redirect=true;
 const f=fixture(t,async(_url,options)=>{
  assert.equal(options.redirect,'manual');
  return redirect?new Response(null,{status:302,headers:{Location:'https://other.test/'+f.env.IMGBED_CONTROL_TOKEN}}):new Response(f.env.IMGBED_CONTROL_TOKEN,{status:500});
 });
 for(const route of ['service','file?id=probe.png']){
  const response=await f.request(route);assert.equal(response.status,502);assert.ok(!(await response.text()).includes(f.env.IMGBED_CONTROL_TOKEN));
 }
 redirect=false;const response=await f.request('service');assert.equal(response.status,502);assert.ok(!(await response.text()).includes(f.env.IMGBED_CONTROL_TOKEN));
});

test('large uploads and invalid channel selection are rejected before contacting storage',async t=>{
 const f=fixture(t,()=>{throw Error('Unexpected remote access');});
 const base={method:'POST',headers:{Cookie:'ddli_web_token='+f.admin,Origin:f.env.APP_ORIGIN,'X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':csrfFor(f.admin,f.env.CSRF_SECRET),'Content-Type':'multipart/form-data; boundary=probe','Content-Length':'99999999'},body:'probe'};
 const response=await f.handler.handle(new Request(f.env.APP_ORIGIN+'/dtab/admin/storage/upload?channel=telegram&channelName=tg01',base));
 assert.equal(response.status,413);
 assert.equal((await f.handler.handle(new Request(f.env.APP_ORIGIN+'/dtab/admin/storage/upload?channel=unknown&channelName=test',base))).status,400);
 assert.equal(f.calls(),0);
});

test('uploads without Content-Length are still bounded while streaming',async t=>{
 const f=fixture(t,async(_url,options)=>{await new Response(options.body).arrayBuffer();return Response.json([{src:'/file/probe.png'}]);});
 let sent=0;const chunk=new Uint8Array(64*1024);
 const body=new ReadableStream({pull(controller){if(sent++<260)controller.enqueue(chunk);else controller.close();}});
 const response=await f.handler.handle(new Request(f.env.APP_ORIGIN+'/dtab/admin/storage/upload?channel=telegram&channelName=tg01',{method:'POST',headers:{Cookie:'ddli_web_token='+f.admin,Origin:f.env.APP_ORIGIN,'X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':csrfFor(f.admin,f.env.CSRF_SECRET),'Content-Type':'multipart/form-data; boundary=probe'},body,duplex:'half'}));
 assert.equal(response.status,413);
});

test('unconfigured service fails closed and concurrency conflicts remain visible',async t=>{
 const f=fixture(t,()=>Response.json({code:409,msg:'changed'},{status:409}));
 assert.equal((await f.request('channels','POST',{})).status,409);
 delete f.env.IMGBED_CONTROL_TOKEN;
 assert.equal((await f.request('service')).status,503);
 assert.equal(f.calls(),1);
});

test('media preview preserves range semantics and downloads remain explicit',async t=>{
 const bytes=new Uint8Array([7,8,9]);
 const f=fixture(t,async(_url,options)=>{
  assert.equal(options.headers.Range,'bytes=0-2');
  return new Response(bytes,{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes 0-2/100','Content-Length':'3','Accept-Ranges':'bytes'}});
 });
 const preview=await f.request('file?id=video.mp4','GET',undefined,f.admin,{Range:'bytes=0-2'});
 assert.equal(preview.status,206);assert.equal(preview.headers.get('Content-Range'),'bytes 0-2/100');
 assert.match(preview.headers.get('Content-Disposition'),/^inline;/);
 assert.deepEqual(new Uint8Array(await preview.arrayBuffer()),bytes);
 const download=await f.request('file?id=video.mp4&download=1','GET',undefined,f.admin,{Range:'bytes=0-2'});
 assert.match(download.headers.get('Content-Disposition'),/^attachment;/);
});

test('native file operations remain administrator-only and hide provider authorization',async t=>{
 const f=fixture(t,async(url,options)=>{
  assert.equal(new URL(url).origin,'https://cloud.aitab.de');
  assert.equal(options.headers.Authorization,'Bearer '+f.env.IMGBED_CONTROL_TOKEN);
  const path=new URL(url).pathname;
  if(path.endsWith('/file-actions')){
   const body=JSON.parse(options.body);assert.equal(body.action,'move');
   return Response.json({code:200,data:{succeeded:[{id:body.ids[0],newId:'目标/图片.png'}],failed:[]}});
  }
  if(path.endsWith('/files')){
   const query=new URL(url).searchParams;
   assert.equal(query.get('includeTags'),'旅行');assert.equal(query.get('excludeTags'),'私密');
   assert.equal(query.get('channelName'),'dc01');assert.equal(query.get('recursive'),'false');
   return Response.json({code:200,data:{items:[],directories:[],total:0,page:1,pageSize:25,directory:'',fileCount:0,folderCount:0}});
  }
  assert.ok(path.endsWith('/directories'));return Response.json({code:200,data:{directories:['目标']}});
 });
 const body={action:'move',ids:['原图/图片.png'],dir:'目标'};
 assert.equal((await f.request('file-actions','POST',body,f.user)).status,403);
 const result=await f.request('file-actions','POST',body);
 assert.deepEqual((await result.json()).data,{succeeded:[{id:'原图/图片.png',newId:'目标/图片.png'}],failed:[]});
 assert.deepEqual((await (await f.request('directories')).json()).data,{directories:['目标']});
 assert.equal((await f.request('files?sort=time&order=desc&recursive=false&channelName=dc01&fileType=image&includeTags=旅行&excludeTags=私密')).status,200);
});
