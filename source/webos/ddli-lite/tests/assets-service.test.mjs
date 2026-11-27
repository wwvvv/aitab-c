import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssetsHandler} from '../src/assets-handler.mjs';
import {createAssets} from '../src/assets.mjs';
import sharp from 'sharp';
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs';

const origin='http://127.0.0.1:18138',secret='assets-handler-secret-'.repeat(3),token='a'.repeat(43);
const id='00000000-0000-4000-8000-000000000001';
test('asset handler enforces session, origin, CSRF, admin and input boundaries',async()=>{
 const calls=[];
 const assets={maxFileBytes:1024,list:async(t,p)=>(calls.push(['list',t,p.get('purpose')]),{items:[],enabled:false}),adminList:async()=>({items:[]}),favorite:async(t,i,f)=>(calls.push(['favorite',t,i,f]),{item:{id:i,favorite:f}}),remove:async()=>({removed:true}),remoteList:async()=>({items:[]}),uploads:async()=>({items:[]}),cleanup:async(t,i,c)=>(calls.push(['cleanup',t,i,c]),{cleaned:true,unresolved:[]})};
 const admin={authorize:async t=>{calls.push(['admin',t]);if(t!==token)throw Object.assign(Error('denied'),{status:403});}};
 const handle=createAssetsHandler({assets,admin,origin,csrfSecret:secret,allowLocal:true});
 const cookie='ddli_web_token='+token;
 const request=(path,options={})=>handle(new Request(origin+path,options));
 assert.equal((await request('/dtab/assets')).status,401);
 assert.equal((await request('/dtab/assets?owner=other',{headers:{cookie}})).status,400);
 assert.equal((await request('/dtab/assets?purpose=icon',{headers:{cookie}})).status,200);
 assert.deepEqual(calls[0],['list',token,'icon']);
 assert.equal((await request('/dtab/assets/'+id,{method:'PATCH',headers:{cookie,'content-type':'application/json'},body:'{"favorite":true}'})).status,403);
 const headers={cookie,origin,'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,secret),'content-type':'application/json'};
 assert.equal((await request('/dtab/assets/'+id,{method:'PATCH',headers,body:'{"favorite":true,"owner":"other"}'})).status,400);
 assert.equal((await request('/dtab/assets/'+id,{method:'PATCH',headers,body:'{"favorite":true}'})).status,200);
 assert.deepEqual(calls.at(-1),['favorite',token,id,true]);
 assert.equal((await request('/dtab/admin/assets/remote',{headers:{cookie}})).status,200);
 assert.deepEqual(calls.at(-1),['admin',token]);
 assert.equal((await request('/dtab/admin/assets/uploads',{headers:{cookie}})).status,200);
 assert.equal((await request('/dtab/admin/assets/uploads/'+id+'/cleanup',{method:'POST',headers:{cookie,'content-type':'application/json'},body:'{}'})).status,403);
 assert.equal((await request('/dtab/admin/assets/uploads/'+id+'/cleanup',{method:'POST',headers,body:'{"confirmMissing":"yes"}'})).status,400);
 assert.equal((await request('/dtab/admin/assets/uploads/'+id+'/cleanup',{method:'POST',headers,body:'{"confirmMissing":true}'})).status,200);
 assert.deepEqual(calls.at(-1),['cleanup',token,id,true]);
 assert.equal((await request('/dtab/assets/invalid',{headers:{cookie}})).status,404);
});

test('disabled service supports authenticated listings on pre-assets databases',async()=>{
 const db={async query(sql){
  if(sql.includes('SELECT member_id FROM aitab_lite.sessions WHERE token_hash=$1'))return {rows:[{member_id:'owner'}],rowCount:1};
  if(sql.includes('SELECT id FROM aitab_lite.members'))return {rows:[{id:'owner'}],rowCount:1};
  if(sql.includes('SELECT member_id FROM aitab_lite.sessions'))return {rows:[{member_id:'owner'}],rowCount:1};
  if(sql.includes('SELECT 1 FROM aitab_lite.sessions'))return {rows:[{}],rowCount:1};
  if(sql.includes('aitab_lite.lock_asset_administrator'))return {rows:[{allowed:true}],rowCount:1};
  if(sql.includes('to_regclass'))return {rows:[{assets:null,uploads:null}],rowCount:1};
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[],rowCount:0};
  throw Error('Unexpected query: '+sql);
 },release(){}};
 const assets=createAssets({pool:{connect:async()=>db}});
 const list=await assets.list(token,new URLSearchParams('page=2&pageSize=10'));
 assert.deepEqual(list,{items:[],total:0,page:2,pageSize:10,usage:{bytes:0,files:0,limitBytes:1073741824,maxFileBytes:10485760},enabled:false});
 assert.deepEqual(await assets.adminList(token,new URLSearchParams()),{items:[],total:0,page:1,pageSize:50,enabled:false});
});

test('image validation and uncertain uploads retain serialized quota reservations',async()=>{
 let journal=null,unlock=null,lockQueue=Promise.resolve(),releaseUpload,startedUpload;
 const started=new Promise(resolve=>{startedUpload=resolve;});
 const gate=new Promise(resolve=>{releaseUpload=resolve;});
 const run=async(sql,args=[])=>{
  if(sql.includes('SELECT member_id FROM aitab_lite.sessions WHERE token_hash=$1'))return {rows:[{member_id:'owner'}],rowCount:1};
  if(sql.includes('SELECT id FROM aitab_lite.members'))return {rows:[{id:'owner'}],rowCount:1};
  if(sql.includes('SELECT member_id FROM aitab_lite.sessions'))return {rows:[{member_id:'owner'}],rowCount:1};
  if(sql.includes('SELECT 1 FROM aitab_lite.sessions'))return {rows:[{}],rowCount:1};
  if(sql.includes('pg_try_advisory_xact_lock'))return {rows:[{locked:true}],rowCount:1};
  if(sql.includes('SELECT 1 FROM aitab_lite.asset_uploads'))return {rows:journal?[{}]:[],rowCount:journal?1:0};
  if(sql.includes('pg_advisory_xact_lock')){const previous=lockQueue;lockQueue=new Promise(resolve=>{unlock=resolve;});await previous;return {rows:[{}],rowCount:1};}
  if(sql.includes('AS bytes'))return {rows:[{bytes:journal?.reserved||0,files:0}],rowCount:1};
  if(sql.includes('INSERT INTO aitab_lite.asset_uploads')){journal={id:args[0],reserved:args[2],status:'uploading'};return {rows:[],rowCount:1};}
  if(sql.includes('SELECT 1 FROM aitab_lite.assets'))return {rows:[],rowCount:0};
  if(sql.includes("SET status='cleanup'")){journal.status='cleanup';return {rows:[],rowCount:1};}
  if(sql==='COMMIT'||sql==='ROLLBACK'){if(unlock){const done=unlock;unlock=null;done();}return {rows:[],rowCount:0};}
  if(sql==='BEGIN')return {rows:[],rowCount:0};
  throw Error('Unexpected query: '+sql);
 };
 const pool={connect:async()=>({query:run,release(){}}),query:run};
 const imgbed={async upload(){startedUpload();await gate;throw Object.assign(Error('uncertain remote result'),{status:502});},async remove(){throw Error('unexpected removal');}};
 const bytes=await sharp({create:{width:8,height:8,channels:3,background:'#123456'}}).png().toBuffer();
 const thumb=await sharp(bytes).rotate().resize({width:512,height:512,fit:'inside',withoutEnlargement:true}).webp().toBuffer();
 const total=bytes.length+thumb.length,assets=createAssets({pool,imgbed,limits:{limitBytes:total,maxFileBytes:100000}});
 await assert.rejects(assets.upload(token,{bytes:Buffer.from('<svg/>'),name:'a.svg',purpose:'icon'}),e=>e.status===415);
 const first=assets.upload(token,{bytes,name:'a.png',purpose:'icon'});
 await started;
 await assert.rejects(assets.upload(token,{bytes,name:'b.png',purpose:'icon'}),e=>e.status===409);
 releaseUpload();await assert.rejects(first,e=>e.status===502);
 assert.equal(journal.status,'cleanup');assert.equal(journal.reserved,total);
 await assert.rejects(assets.upload(token,{bytes,name:'c.png',purpose:'icon'}),e=>e.status===409);
});

test('journal cleanup requires current administrator and protects ambiguous names',async()=>{
 let administrator=false,old=true,deleted=false,active=false;
 const removed=[],searched=[];
 const journal={original_name:'original.png',thumb_name:'thumb.webp',original_path:'known/original.png',thumb_path:null};
 const db={async query(sql){
  if(sql.includes('pg_try_advisory_xact_lock'))return {rows:[{locked:true}],rowCount:1};
  if(sql.includes('SELECT member_id FROM aitab_lite.sessions WHERE token_hash=$1'))return {rows:[{member_id:'owner'}],rowCount:1};
  if(sql.includes('SELECT id FROM aitab_lite.members'))return {rows:[{id:'owner'}],rowCount:1};
  if(sql.includes('SELECT member_id FROM aitab_lite.sessions'))return {rows:[{member_id:'owner'}],rowCount:1};
  if(sql.includes('SELECT 1 FROM aitab_lite.sessions'))return {rows:[{}],rowCount:1};
  if(sql.includes('aitab_lite.lock_asset_administrator'))return {rows:[{allowed:administrator}],rowCount:1};
  if(sql.includes('created_at<clock_timestamp()'))return {rows:[{...journal,old}],rowCount:1};
  if(sql.includes('SELECT 1 FROM aitab_lite.assets'))return {rows:[],rowCount:0};
  if(sql.includes('DELETE FROM aitab_lite.asset_uploads')){deleted=true;return {rows:[],rowCount:1};}
  if(sql.includes("SET status='cleanup'"))return {rows:[],rowCount:1};
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[],rowCount:0};
  throw Error('Unexpected query: '+sql);
 },release(){active=false;}};
 const pool={async connect(){assert.equal(active,false,'single-connection pool was borrowed twice');active=true;return db;}};
 const imgbed={async remove(path){removed.push(path);return true;},async list({search}){searched.push(search);return {items:[{remotePath:'other/not-'+search}],total:1};}};
 const assets=createAssets({pool,imgbed});
 await assert.rejects(assets.adminList(token,new URLSearchParams()),e=>e.status===403);
 await assert.rejects(assets.cleanup(token,id),e=>e.status===403);
 administrator=true;old=false;await assert.rejects(assets.cleanup(token,id),e=>e.status===409);
 old=true;assert.deepEqual(await assets.cleanup(token,id),{cleaned:false,unresolved:['thumb.webp']});
 assert.deepEqual(removed,['known/original.png']);assert.deepEqual(searched,['thumb.webp']);assert.equal(deleted,false);
 assert.deepEqual(await assets.cleanup(token,id,true),{cleaned:true,unresolved:[]});assert.equal(deleted,true);
});

test('remote listing rechecks administrator after remote request',async()=>{
 let admin=true;
 const db={async query(sql){
  if(sql.includes('SELECT member_id FROM aitab_lite.sessions WHERE token_hash=$1'))return {rows:[{member_id:'owner'}],rowCount:1};
  if(sql.includes('SELECT id FROM aitab_lite.members'))return {rows:[{id:'owner'}],rowCount:1};
  if(sql.includes('SELECT member_id FROM aitab_lite.sessions'))return {rows:[{member_id:'owner'}],rowCount:1};
  if(sql.includes('SELECT 1 FROM aitab_lite.sessions'))return {rows:[{}],rowCount:1};
  if(sql.includes('aitab_lite.lock_asset_administrator'))return {rows:[{allowed:admin}],rowCount:1};
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[],rowCount:0};
  throw Error('Unexpected query: '+sql);
 },release(){}};
 const assets=createAssets({pool:{connect:async()=>db},imgbed:{async list(){admin=false;return {items:[],total:0};}}});
 await assert.rejects(assets.remoteList(token,new URLSearchParams()),e=>e.status===403);
});

test('administrator authorization uses locked function and requires boolean true',async()=>{
 let answer='true',inTransaction=false,checked=false;
 const db={async query(sql,args){
  if(sql==='BEGIN'){inTransaction=true;return {rows:[],rowCount:0};}
  if(sql==='COMMIT'||sql==='ROLLBACK'){inTransaction=false;return {rows:[],rowCount:0};}
  if(sql.includes('SELECT member_id FROM aitab_lite.sessions WHERE token_hash=$1'))return {rows:[{member_id:'owner'}],rowCount:1};
  if(sql.includes('SELECT id FROM aitab_lite.members'))return {rows:[{id:'owner'}],rowCount:1};
  if(sql.includes('SELECT member_id FROM aitab_lite.sessions'))return {rows:[{member_id:'owner'}],rowCount:1};
  if(sql.includes('SELECT 1 FROM aitab_lite.sessions'))return {rows:[{}],rowCount:1};
  if(sql.includes('aitab_lite.lock_asset_administrator')){assert.equal(inTransaction,true);assert.deepEqual(args,['owner']);checked=true;return {rows:[{allowed:answer}],rowCount:1};}
  if(sql.includes('to_regclass'))return {rows:[{assets:null,uploads:null}],rowCount:1};
  throw Error('Unexpected query: '+sql);
 },release(){}};
 const assets=createAssets({pool:{connect:async()=>db}});
 await assert.rejects(assets.adminList(token,new URLSearchParams()),e=>e.status===403);
 assert.equal(checked,true);answer=true;
 assert.equal((await assets.adminList(token,new URLSearchParams())).enabled,false);
});
