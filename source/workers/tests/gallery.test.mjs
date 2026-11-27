import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createGallery} from '../src/gallery.mjs';
import {tokenHash} from '../src/security.mjs';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';

function fixture(t,remote=()=>{throw Error('unexpected storage call');}){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec("CREATE TABLE members(id TEXT PRIMARY KEY,username TEXT,nickname TEXT,email TEXT,disabled INTEGER DEFAULT 0);CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,member_id TEXT,revoked INTEGER DEFAULT 0,expires_at INTEGER);CREATE TABLE administrators(member_id TEXT);CREATE TABLE request_guards(valid INTEGER NOT NULL CHECK(valid=1));");
 sql.exec(readFileSync(new URL('../migrations/016-infinite-album.sql',import.meta.url),'utf8'));
 const tokens={alice:'a'.repeat(43),bob:'b'.repeat(43),admin:'c'.repeat(43)};for(const [id,token] of Object.entries(tokens)){sql.prepare('INSERT INTO members(id,username) VALUES(?,?)').run(id,id);sql.prepare('INSERT INTO sessions(token_hash,member_id,expires_at) VALUES(?,?,?)').run(tokenHash(token),id,Date.now()+3600000);}sql.exec("INSERT INTO administrators VALUES('admin')");
 const db={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)||null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>({meta:{changes:Number(sql.prepare(query).run(...args).changes)}})};}};},async batch(items){sql.exec('BEGIN');try{const results=[];for(const item of items)results.push(await item.run());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const env={APP_ORIGIN:'http://localhost:18187',CSRF_SECRET:'csrf-'.repeat(10),IMGBED_ORIGIN:'https://cloud.aitab.de',IMGBED_CONTROL_TOKEN:'control-'.repeat(8),IMGBED_API_TOKEN:'files-'.repeat(8)};
 const handler=createGallery({db,env,fetchImpl:remote});
 const request=(path,{actor='alice',method='GET',input,form,headers={}}={})=>{const token=tokens[actor];return handler.handle(new Request(env.APP_ORIGIN+path,{method,headers:{Cookie:'ddli_web_token='+token,'X-Dtab-Client':'newtab-v1',...(method==='GET'?{}:{Origin:env.APP_ORIGIN,'X-Dtab-CSRF':csrfFor(token,env.CSRF_SECRET)}),...(input===undefined?{}:{'Content-Type':'application/json'}),...headers},...(input===undefined?form?{body:form}:{}:{body:JSON.stringify(input)})}));};
 return {sql,tokens,request};
}
const gallery='/dtab/gallery';
const service=()=>Response.json({code:200,data:{defaultChannel:'telegram',defaultChannelName:'main',channels:[{type:'telegram',name:'main',enabled:true,fields:{}}]}});
function photo(sql,id,owner,original='gallery/original',thumbnail='gallery/thumb'){sql.prepare("INSERT INTO gallery_photos(id,owner_id,name,type,size,width,height,created_at,original_id,thumbnail_id,state) VALUES(?,?,'a.png','image/png',24,1,1,1,?,?,'ready')").run(id,owner,original,thumbnail);}
const a='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';

test('owner isolation applies to media, album selection and the entire batch',async t=>{
 let calls=0;const f=fixture(t,()=>{calls++;throw Error();});photo(f.sql,a,'alice');photo(f.sql,b,'bob');
 let res=await f.request(gallery+'/photos/'+b+'/file');assert.equal(res.status,404);
 res=await f.request(gallery+'/photos/actions',{method:'POST',input:{ids:[a,b],action:'favorite',favorite:true}});assert.equal(res.status,404);assert.equal(f.sql.prepare('SELECT favorite FROM gallery_photos WHERE id=?').get(a).favorite,0);assert.equal(calls,0);
 res=await f.request(gallery+'/photos');assert.equal((await res.json()).data.total,1);
});

test('failed provider delete keeps the photo and remaining reference for retry',async t=>{
 let count=0;const f=fixture(t,async(url,options)=>{assert.equal(new URL(url).pathname,'/api/aitab/files');const id=JSON.parse(options.body).ids[0];count++;return Response.json({code:200,data:count===1?{deleted:[id],failed:[]}:{deleted:[],failed:[{id,message:'secret'}]}});});photo(f.sql,a,'alice');
 const res=await f.request(gallery+'/photos/actions',{method:'POST',input:{ids:[a],action:'delete'}}),data=(await res.json()).data;assert.deepEqual(data.succeeded,[]);assert.equal(data.failed.length,1);assert.ok(!JSON.stringify(data).includes('secret'));const row=f.sql.prepare('SELECT * FROM gallery_photos WHERE id=?').get(a);assert.equal(row.state,'error');assert.equal(row.original_id,null);assert.equal(row.thumbnail_id,'gallery/thumb');
});

test('settings revisions are atomic and public Hugging Face channels are rejected',async t=>{
 const f=fixture(t,async()=>Response.json({code:200,data:{channels:[{type:'huggingface',name:'public',enabled:true,fields:{isPrivate:false}}]}}));
 const input={expectedRevision:0,enabled:true,uploadsEnabled:true,maxFileBytes:1000,channel:'',channelName:''};let res=await f.request('/dtab/admin/gallery/settings',{actor:'admin',method:'PUT',input});assert.equal(res.status,200);res=await f.request('/dtab/admin/gallery/settings',{actor:'admin',method:'PUT',input});assert.equal(res.status,409);
 res=await f.request('/dtab/admin/gallery/settings',{actor:'admin',method:'PUT',input:{...input,expectedRevision:1,channel:'huggingface',channelName:'public'}});assert.equal(res.status,422);res=await f.request('/dtab/admin/gallery/settings',{actor:'alice'});assert.equal(res.status,403);
});

test('revocation during upload preserves upstream pointer without publishing',async t=>{
 let f;f=fixture(t,async(url)=>{const u=new URL(url);if(u.pathname==='/api/aitab/service')return service();f.sql.prepare('UPDATE sessions SET revoked=1 WHERE member_id=?').run('alice');return Response.json([{src:'/file/'+u.searchParams.get('uploadFolder')+'/upload.png'}]);});
 const png=new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1]);const jpg=new Uint8Array([255,216,255,192,0,7,8,0,1,0,1,255,217]);const form=new FormData();form.append('file',new Blob([png],{type:'image/png'}),'x.png');form.append('thumbnail',new Blob([jpg],{type:'image/jpeg'}),'t.jpg');
 const res=await f.request(gallery+'/photos',{method:'POST',form});assert.equal(res.status,401);const row=f.sql.prepare('SELECT * FROM gallery_photos').get();assert.equal(row.state,'error');assert.equal(row.original_id,'gallery/alice/'+row.id+'/upload.png');assert.equal(row.thumbnail_id,null);
});

test('expired operations become visible errors and only owner may clean them up',async t=>{
 const f=fixture(t);photo(f.sql,a,'alice',null,null);f.sql.prepare("UPDATE gallery_photos SET state='pending',lease_until=? WHERE id=?").run(Date.now()-1000,a);
 let res=await f.request(gallery+'/photos');const item=(await res.json()).data.items[0];assert.equal(item.state,'error');assert.equal(item.id,a);
 res=await f.request(gallery+'/photos/actions',{actor:'bob',method:'POST',input:{ids:[a],action:'delete'}});assert.equal(res.status,404);
 res=await f.request(gallery+'/photos/actions',{method:'POST',input:{ids:[a],action:'delete'}});assert.deepEqual((await res.json()).data.succeeded,[a]);
});

test('strict keys and disabled settings do not require a live stale channel',async t=>{
 const f=fixture(t);photo(f.sql,a,'alice');let res=await f.request(gallery+'/photos?unknown=1');assert.equal(res.status,400);
 res=await f.request(gallery+'/photos/actions',{method:'POST',input:{ids:[a],action:'delete',folders:['other']}});assert.equal(res.status,400);
 const input={expectedRevision:0,enabled:false,uploadsEnabled:false,maxFileBytes:1000,channel:'telegram',channelName:'gone'};res=await f.request('/dtab/admin/gallery/settings',{actor:'admin',method:'PUT',input});assert.equal(res.status,200);
});

test('photo page is clamped after deletions',async t=>{
 const f=fixture(t);photo(f.sql,a,'alice');const res=await f.request(gallery+'/photos?page=2&pageSize=1');const data=(await res.json()).data;assert.equal(data.page,1);assert.equal(data.items[0].id,a);
});

test('a waiting photo upload does not block another account',async t=>{
 let unblock,started,serviceCalls=0;const pending=new Promise(resolve=>{unblock=resolve;}),entered=new Promise(resolve=>{started=resolve;});
 const f=fixture(t,async(url)=>{
  const u=new URL(url);
  if(u.pathname==='/api/aitab/service'){
   if(++serviceCalls===1){started();await pending;return new Response('unavailable',{status:503});}
   return service();
  }
  return Response.json([{src:'/file/'+u.searchParams.get('uploadFolder')+'/'+crypto.randomUUID()+'.img'}]);
 });
 const form=()=>{const value=new FormData();value.append('file',new Blob([new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1])],{type:'image/png'}),'x.png');value.append('thumbnail',new Blob([new Uint8Array([255,216,255,192,0,7,8,0,1,0,1,255,217])],{type:'image/jpeg'}),'t.jpg');return value;};
 const first=f.request(gallery+'/photos',{method:'POST',form:form()});
 await entered;
 try{
  const second=await f.request(gallery+'/photos',{actor:'bob',method:'POST',form:form()});
  assert.equal(second.status,200);
  assert.deepEqual(f.sql.prepare('SELECT owner_id,state FROM gallery_photos').all().map(r=>[r.owner_id,r.state]),[['bob','ready']]);
 }finally{unblock();await first;}
 assert.equal((await first).status,502);
});

test('missing provider files remain 404 and revoked media streams are cancelled',async t=>{
 let canceled=false,f;f=fixture(t,async()=>new Response(new ReadableStream({cancel(){canceled=true;}})));
 photo(f.sql,a,'alice');const before=f.sql.prepare('SELECT token_hash FROM sessions WHERE member_id=?').get('alice').token_hash;
 const missing=fixture(t,async()=>new Response(null,{status:404}));photo(missing.sql,a,'alice');
 assert.equal((await missing.request(gallery+'/photos/'+a+'/file')).status,404);
 const revoking=fixture(t,async()=>{revoking.sql.prepare('UPDATE sessions SET revoked=1 WHERE token_hash=?').run(before);return new Response(new ReadableStream({cancel(){canceled=true;}}));});photo(revoking.sql,a,'alice');
 assert.equal((await revoking.request(gallery+'/photos/'+a+'/file')).status,401);assert.equal(canceled,true);
});
