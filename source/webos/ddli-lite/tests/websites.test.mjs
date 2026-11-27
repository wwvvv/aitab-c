import {spawnSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createWebsites,parseWebsite,parseWebsiteQuery} from '../src/websites.mjs';
import {createPublic} from '../src/public.mjs';
import {createAdminHandler} from '../src/admin-handler.mjs';
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs';
import {readFile} from 'node:fs/promises';
import {adaptItabWebsitePanel} from '../src/itab-2331-websites.mjs';
const sample={name:'示例网站',url:'https://example.com',icon:'',category:'education',description:'学习资料',sortOrder:10,published:true};
test('website fields accept fixed native categories and safe URLs only',()=>{
 assert.equal(parseWebsite(sample).url,'https://example.com/');
 for(const value of [{...sample,name:''},{...sample,url:'javascript:alert(1)'},{...sample,url:'https://u:p@example.com'},{...sample,icon:'data:image/png,aaa'},{...sample,category:'new-category'},{...sample,sortOrder:1.1},{...sample,published:'true'},{...sample,ownerId:'someone'}])assert.throws(()=>parseWebsite(value),{status:400});
});
test('multiple categories preserve every selected tab and allow popular-only entries',()=>{
 const {category,...value}=sample;
 assert.deepEqual(parseWebsite({...value,categories:['ai','tech']}).categories,['ai','tech']);
 assert.deepEqual(parseWebsite({...value,categories:[]}).categories,[]);
 assert.deepEqual(parseWebsite(sample).categories,['education']);
 for(const categories of [[''],['not-native'],['ai','ai'],'ai'])assert.throws(()=>parseWebsite({...value,categories}),{status:400});
 assert.throws(()=>parseWebsite({...sample,categories:['ai','tech']}),{status:400});
 assert.equal(parseWebsite({...sample,name:'名'.repeat(128),description:'文'.repeat(843)}).description.length,843);
});
test('website native query validates categories, search and paging',()=>{
 assert.deepEqual(parseWebsiteQuery(new URLSearchParams()),{category:'',name:'',page:1,size:40});
 assert.equal(parseWebsiteQuery(new URLSearchParams('type=ai&name=test&page=2&size=1')).page,2);
 for(const query of ['page=0','page=-1','size=101','type=unknown','page=1.5','name='+'a'.repeat(121)])assert.throws(()=>parseWebsiteQuery(new URLSearchParams(query)),{status:400});
});
test('public rows use original card contract and do not expose management fields',async()=>{
 const calls=[];const websites=createWebsites({pool:{async query(sql,values){calls.push({sql,values});return sql.startsWith('SELECT count')?{rows:[{total:'3'}]}:{rows:[{id:'sample-id',name:'示例',url:sample.url,icon:'',description:'学习'}]};}}});
 const result=await websites.listPublic(new URLSearchParams('type=education&name=示例&page=2&size=1'));
 assert.equal(result.total,3);assert.equal(result.count,3);assert.equal(result.data[0]._id,'sample-id');assert.equal(result.data[0].src,'/icon/icon_192.png');assert.equal(result.data[0].sortOrder,undefined);assert.equal(result.data[0].published,undefined);
 assert.ok(calls.every(c=>c.sql.includes('published AND')&&c.sql.includes('ANY(categories)')));assert.deepEqual(calls[1].values,['education','示例',1,1]);assert.match(calls[1].sql,/ORDER BY sort_order,name,id/);
});
test('website writes use only independent public table, with no desktop document mutation',async()=>{
 const calls=[],db={async query(sql,values){calls.push({sql,values});return {rowCount:1,rows:[]};}};const service=createWebsites({pool:{}});
 const added=await service.save(db,null,sample);await service.save(db,added.id,{...sample,published:false});
 assert.match(calls[0].sql,/INSERT INTO aitab_lite.public_websites/);assert.match(calls[1].sql,/UPDATE aitab_lite.public_websites/);assert.ok(calls.every(c=>!c.sql.includes('documents')&&!c.sql.includes('members')));
 await assert.rejects(service.save({query:async()=>({rowCount:0})},added.id,sample),{status:404});
});
test('public website route uses DDLI library, keeps other providers, and rejects bad query/method',async()=>{
 let reads=0;const origin='http://127.0.0.1:18149';const api=createPublic({origin,fetchImpl:()=>{throw Error('No upstream request expected');},websites:{listPublic:async()=>{reads++;return {code:200,data:[],total:0};}}});
 assert.equal((await api.handle(new Request(origin+'/website/list?source=itab'))).status,200);assert.equal(reads,1);
 assert.equal((await api.handle(new Request(origin+'/website/list?page=-1'))).status,400);assert.equal(reads,1);
 assert.equal((await api.handle(new Request(origin+'/website/list',{method:'POST'}))).status,405);
 assert.ok(api.paths.has('/api/getWeather'));assert.ok(api.paths.has('/wallpaper/list'));
});
test('website mutations reject missing sessions and reject missing or foreign CSRF context',async()=>{
 const origin='http://127.0.0.1:18149',token='t'.repeat(43),secret='s'.repeat(40);
 const handle=createAdminHandler({origin,csrfSecret:secret,admin:{}});
 const headers={Cookie:'ddli_web_token='+token,Origin:origin,'X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':csrfFor(token,secret),'Content-Type':'application/json'};
 for(const [method,path] of [['POST','/dtab/admin/websites'],['PUT','/dtab/admin/websites/00000000-0000-4000-8000-000000000001'],['DELETE','/dtab/admin/websites/00000000-0000-4000-8000-000000000001']]){
  const request=value=>new Request(origin+path,{method,headers:value,...(method==='DELETE'?{}:{body:JSON.stringify(sample)})});
  assert.equal((await handle(request({}))).status,401);
  for(const name of ['Origin','X-Dtab-Client','X-Dtab-CSRF']){
   const bad={...headers};delete bad[name];assert.equal((await handle(request(bad))).status,403);
  }
  assert.equal((await handle(request({...headers,Origin:'https://foreign.example'}))).status,403);
 }
});
test('original website panel bypasses shared catalog cache and upstream use counter, preserving UI and originals',async()=>{
 const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/index-C3xmfr-9.js',import.meta.url));
 const before=Buffer.from(original),adapted=adaptItabWebsitePanel(original);
 assert.deepEqual(original,before);assert.equal(adapted.toString(),original.toString().replace('url:"/website/list",ref_key:"iconListRef"','url:"/website/list",cache:!1,ref_key:"iconListRef"').replace('e._id&&X({_id:e._id}),e.src=','e.src=').replaceAll('url:"widget/list","custom-class"','url:"widget/list",cache:!1,"custom-class"').replace('t=await Ye.getItem(a);l.randomList','t={data:[],isExp:!0};l.randomList').replace('t.length&&Ye.set(a,t,432e5)','void 0').replace('((e={})=>{Re.get("/widget/downCount",{params:e})})({_id:e._id});','void 0;'));
 assert.throws(()=>adaptItabWebsitePanel(Buffer.from('changed')),/ITAB_WEBSITE_PANEL_CHANGED/);
});

test('adapted native catalog remains syntactically valid ESM',async()=>{
 const bytes=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/index-C3xmfr-9.js',import.meta.url));
 const result=spawnSync(process.execPath,['--input-type=module','--check'],{input:adaptItabWebsitePanel(bytes),encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
});
