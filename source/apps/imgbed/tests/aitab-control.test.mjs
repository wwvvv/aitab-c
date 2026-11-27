import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleAitabControl} from '../aitab-control.mjs';

const origin = 'https://cloud.aitab.de';
const token = 'dedicated-test-control-token';
const auth = {Authorization:`Bearer ${token}`};
function setup(t, settings = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync('source/apps/imgbed/database/init.sql','utf8'));
  t.after(() => sqlite.close());
  sqlite.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('manage@sysConfig@upload',JSON.stringify(settings));
  let beforeWrite;
  const env = {AITAB_CONTROL_TOKEN:token,img_d1:{prepare(sql) {
    const statement = sqlite.prepare(sql);
    return {bind(...values) { const params = values.map(value => typeof value === 'boolean' ? Number(value) : value); return {
      first:async () => statement.get(...params) ?? null,
      all:async () => { if (beforeWrite && /^(UPDATE|INSERT INTO) settings/.test(sql)) { const hook = beforeWrite; beforeWrite = null; hook(); } return {results:statement.all(...params)}; },
      run:async () => { if (beforeWrite && /^(UPDATE|INSERT INTO) settings/.test(sql)) { const hook = beforeWrite; beforeWrite = null; hook(); } return statement.run(...params); },
    }; }};
  }}};
  return {env,sqlite,onWrite(fn) { beforeWrite = fn; }};
}
async function api(env, path, method = 'GET', body, headers = auth) {
  const request = new Request(origin+'/api/aitab'+path,{method,headers, ...(body === undefined ? {} : {body:JSON.stringify(body)})});
  const res = await handleAitabControl(request,env);
  assert.equal(res.headers.get('cache-control'),'no-store');
  return {status:res.status, body:await res.json()};
}
function file(db,id,channel,name,metadata) {
  db.prepare('INSERT INTO files(id,metadata,file_name,file_type,file_size,timestamp,directory,channel,channel_name) VALUES(?,?,?,?,?,?,?,?,?)').run(id,JSON.stringify(metadata),id.split('/').at(-1),'image/png','42',1000,id.split('/').slice(0,-1).join('/'),channel,name);
}

test('dedicated token fails closed and never accepts another credential',async t => {
  const {env} = setup(t);
  for (const invalid of [undefined,'','short']) {
    assert.equal((await api({...env,AITAB_CONTROL_TOKEN:invalid},'/service')).status,503);
  }
  for (const headers of [{},{Authorization:'Bearer wrong-control-token'}, {Authorization:'Bearer '+token+'x'}]) {
    assert.equal((await api(env,'/service','GET',undefined,headers)).status,401);
  }
  assert.equal((await api(env,'/service')).status,200);
});

test('projection masks secrets, preserves unmodified configuration, rejects stale and concurrent revisions',async t => {
  const secret = 'private-control-test-secret';
  const {env,sqlite,onWrite} = setup(t,{webdav:{channels:[{name:'dav',type:'webdav',enabled:true,baseUrl:'https://dav.example.com/root',username:'private-user',password:secret,headers:{Authorization:'Bearer '+secret},unknownOption:'keep'}]}, other:{marker:'keep'}});
  const initial = (await api(env,'/service')).body.data;
  assert.ok(!JSON.stringify(initial).includes(secret));
  assert.ok(!JSON.stringify(initial).includes('private-user'));
  assert.deepEqual(initial.channels[0].configuredSecrets,['username','password','headers']);
  const payload = {expectedRevision:initial.revision,originalKey:'webdav:dav',type:'webdav',name:'dav',enabled:false,fields:{baseUrl:'https://dav.example.com/root'},secrets:{password:''}};
  const saved = await api(env,'/channels','POST',payload);
  assert.equal(saved.status,200);
  const raw = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('manage@sysConfig@upload').value);
  assert.equal(raw.webdav.channels[0].password,secret);
  assert.equal(raw.webdav.channels[0].unknownOption,'keep');
  assert.equal(raw.other.marker,'keep');
  assert.equal((await api(env,'/channels','POST',payload)).status,409);
  payload.expectedRevision = saved.body.data.revision;
  onWrite(() => sqlite.prepare('UPDATE settings SET value=? WHERE key=?').run(JSON.stringify({external:true}),'manage@sysConfig@upload'));
  assert.equal((await api(env,'/channels','POST',payload)).status,409);
  assert.deepEqual(JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('manage@sysConfig@upload').value),{external:true});
});

test('default and in-use channels cannot be deleted; hostile IDs cannot reach deletion',async t => {
  const {env,sqlite} = setup(t,{telegram:{channels:[{name:'default',botToken:'x',chatId:'y'}]},webdav:{channels:[{name:'used',baseUrl:'https://dav.example.com'}]}});
  file(sqlite,'dir/file.png','WebDAV','used',{Channel:'WebDAV',ChannelName:'used',WebDAVFilePath:'dir/file.png'});
  const revision = (await api(env,'/service')).body.data.revision;
  assert.equal((await api(env,'/channels','DELETE',{expectedRevision:revision,key:'telegram:default'})).status,409);
  assert.equal((await api(env,'/channels','DELETE',{expectedRevision:revision,key:'webdav:used'})).status,409);
  for (const id of ['manage@sysConfig@upload','../file','/file','x/../file','x\\file','x//file']) assert.equal((await api(env,'/files','DELETE',{ids:[id]})).status,400);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM files').get().n,1);
});

test('canonical listing is bounded and provider check blocks unsafe endpoints and redirects',async t => {
  const {env,sqlite} = setup(t,{webdav:{channels:[{name:'unsafe',baseUrl:'https://127.0.0.1/a',password:'hidden'},{name:'redirect',baseUrl:'https://dav.example.com/a',password:'hidden'}]}});
  file(sqlite,'a/one.png','WebDAV','unsafe',{Channel:'WebDAV'});
  file(sqlite,'ab/two.png','WebDAV','unsafe',{Channel:'WebDAV'});
  const original = globalThis.fetch; let calls = 0;
  globalThis.fetch = async (_url,options) => { calls++; assert.equal(options.redirect,'manual'); return new Response(null,{status:302,headers:{Location:'https://evil.example'}}); };
  t.after(() => {globalThis.fetch=original;});
  const listing = await api(env,'/files?dir=a&page=1&pageSize=1');
  assert.equal(listing.body.data.total,1);
  assert.equal(listing.body.data.items[0].id,'a/one.png');
  assert.ok(!JSON.stringify(listing.body).includes('metadata'));
  assert.equal((await api(env,'/check','POST',{key:'webdav:unsafe'})).body.data.ok,false);
  assert.equal(calls,0);
  const checked = await api(env,'/check','POST',{key:'webdav:redirect'});
  assert.equal(checked.body.data.ok,false); assert.equal(calls,1);
  assert.ok(!JSON.stringify(checked.body).includes('hidden'));
});

test('provider deletion failure retains its record and reports partial failure',async t => {
  const {env,sqlite} = setup(t,{webdav:{channels:[{name:'dav',baseUrl:'https://dav.example.com/root',username:'user',password:'secret'}]}});
  file(sqlite,'failed.png','WebDAV','dav',{Channel:'WebDAV',ChannelName:'dav',WebDAVFilePath:'failed.png'});
  file(sqlite,'success.png','CloudflareR2','r2',{Channel:'CloudflareR2'});
  env.img_r2 = {delete:async()=>{},list:async()=>({objects:[]})};
  const originalFetch = globalThis.fetch, originalCaches = globalThis.caches;
  globalThis.fetch = async () => new Response('secret upstream response',{status:500});
  globalThis.caches = {default:{put:async()=>{}}};
  t.after(() => {globalThis.fetch=originalFetch; if (originalCaches === undefined) delete globalThis.caches; else globalThis.caches=originalCaches;});
  const result = await api(env,'/files','DELETE',{ids:['failed.png','success.png']});
  assert.deepEqual(result.body.data.deleted,['success.png']);
  assert.deepEqual(result.body.data.failed,[{id:'failed.png',message:'删除失败'}]);
  assert.ok(!JSON.stringify(result.body).includes('secret'));
  assert.deepEqual(sqlite.prepare('SELECT id FROM files').all().map(row=>row.id),['failed.png']);
});

test('saved provider checks perform read-only authenticated operations',async t => {
  const {env} = setup(t,{
    telegram:{channels:[{name:'tg',botToken:'bot-token',chatId:'42',proxyUrl:'proxy.example.com'}]},
    discord:{channels:[{name:'dc',botToken:'discord-token',channelId:'123'}]},
    huggingface:{channels:[{name:'hf',token:'hf-token',repo:'owner/dataset'}]},
    webdav:{channels:[{name:'dav',baseUrl:'https://dav.example.com/root',headers:{Authorization:'Bearer custom'}}]},
  });
  let r2Lists = 0;
  env.img_r2 = {list:async options => {assert.equal(options.limit,1); r2Lists++; return {objects:[]};}};
  const original = globalThis.fetch, seen = [];
  globalThis.fetch = async (url,options) => {
    seen.push({url:String(url),options});
    return String(url).includes('getChat') ? Response.json({ok:true}) : new Response(null,{status:200});
  };
  t.after(() => {globalThis.fetch=original;});
  for (const key of ['telegram:tg','discord:dc','huggingface:hf','webdav:dav','cfr2:R2_env']) {
    const result = await api(env,'/check','POST',{key});
    assert.equal(result.body.data.ok,true,key);
  }
  assert.equal(r2Lists,1);
  assert.equal(seen.length,4);
  assert.ok(seen[0].url.startsWith('https://proxy.example.com/'));
  assert.equal(seen[1].options.headers.Authorization,'Bot discord-token');
  assert.equal(seen[2].options.headers.Authorization,'Bearer hf-token');
  assert.equal(seen[3].options.method,'PROPFIND');
  assert.equal(seen[3].options.headers.get('Authorization'),'Bearer custom');
  assert.ok(seen.every(call => call.options.redirect === 'manual'));
});

test('body limits and explicit secret clearing are enforced',async t => {
  const {env,sqlite} = setup(t,{webdav:{channels:[{name:'dav',baseUrl:'https://dav.example.com',password:'private',username:'user'}]}});
  const initial = (await api(env,'/service')).body.data;
  const result = await api(env,'/channels','POST',{expectedRevision:initial.revision,originalKey:'webdav:dav',type:'webdav',name:'dav',enabled:true,fields:{},secrets:{},clearSecrets:['password']});
  assert.equal(result.status,200);
  const raw = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE key=?').get('manage@sysConfig@upload').value);
  assert.equal(raw.webdav.channels[0].password,undefined);
  assert.equal(raw.webdav.channels[0].username,'user');
  const oversized = await api(env,'/check','POST',{key:'x'.repeat(33000)});
  assert.equal(oversized.status,400);
});

test('folder listing uses canonical boundaries, mixed pagination, filters and safe projections',async t => {
  const {env,sqlite} = setup(t);
  file(sqlite,'a/one.png','TelegramNew','main',{Channel:'TelegramNew',Tags:['red'],FileSizeBytes:30,WebDAVPassword:'never-return'});
  file(sqlite,'a/sub/two.png','TelegramNew','main',{Channel:'TelegramNew',Tags:['red','blue'],FileSizeBytes:20});
  file(sqlite,'a/sub/deep/three.png','TelegramNew','other',{Channel:'TelegramNew',Tags:['blue'],FileSizeBytes:10});
  file(sqlite,'ab/outside.png','TelegramNew','main',{Channel:'TelegramNew',Tags:['red']});
  sqlite.prepare('UPDATE files SET directory = directory || ? WHERE id LIKE ?').run('/','a/sub/%');
  let result = (await api(env,'/files?dir=a&pageSize=1')).body.data;
  assert.equal(result.total,2); assert.equal(result.fileCount,1); assert.equal(result.folderCount,1);
  assert.deepEqual(result.directories,[{id:'a/sub',path:'a/sub',name:'sub',count:2}]); assert.deepEqual(result.items,[]);
  result = (await api(env,'/files?dir=a&pageSize=1&page=2')).body.data;
  assert.equal(result.items[0].id,'a/one.png'); assert.ok(!JSON.stringify(result).includes('never-return'));
  result = (await api(env,'/files?dir=a&recursive=true&includeTags=red&excludeTags=blue&sort=size&order=asc')).body.data;
  assert.deepEqual(result.items.map(item => item.id),['a/one.png']); assert.deepEqual(result.directories,[]);
  result = (await api(env,'/files?dir=a&recursive=true&sort=size&order=asc')).body.data;
  assert.deepEqual(result.items.map(item => item.id),['a/sub/deep/three.png','a/sub/two.png','a/one.png']);
  result = (await api(env,'/files?dir=a&includeTags=blue&channelName=main')).body.data;
  assert.deepEqual(result.directories.map(item => [item.path,item.count]),[['a/sub',1]]);
  assert.deepEqual((await api(env,'/directories')).body.data.directories,['a','a/sub','a/sub/deep','ab']);
  assert.equal((await api(env,'/files?dir=a&recursive=maybe')).status,400);
});

test('file and folder actions preserve exact paths, reject collisions and update the native index',async t => {
  const {env,sqlite} = setup(t);
  const old = '源😀/a, %20 file.png', renamed = '源😀/新, %25 名.png';
  file(sqlite,old,'TelegramNew','main',{Channel:'TelegramNew',ChannelName:'main',Directory:'源😀/',FileName:'display.png',FileType:'image/png',Tags:['one']});
  file(sqlite,'source/nested/a.png','TelegramNew','main',{Channel:'TelegramNew',Directory:'source/nested/',FileName:'a.png',FileType:'image/png'});
  file(sqlite,'source2/untouched.png','TelegramNew','main',{Channel:'TelegramNew',Directory:'source2/'});
  file(sqlite,'target/nested/a.png','TelegramNew','main',{Channel:'TelegramNew',Directory:'target/nested/'});
  let result = (await api(env,'/file-actions','POST',{action:'rename',ids:[old],name:'新, %25 名.png'})).body.data;
  assert.deepEqual(result.succeeded,[{id:old,newId:renamed}]); assert.deepEqual(result.failed,[]);
  assert.ok(sqlite.prepare('SELECT id FROM files WHERE id=?').get(renamed));
  assert.equal(sqlite.prepare('SELECT file_name FROM files WHERE id=?').get(renamed).file_name,'display.png');
  result = (await api(env,'/file-actions','POST',{action:'rename',folders:['source'],name:'target'})).body.data;
  assert.equal(result.failed[0].id,'source'); assert.ok(sqlite.prepare('SELECT id FROM files WHERE id=?').get('source/nested/a.png'));
  result = (await api(env,'/file-actions','POST',{action:'move',folders:['source'],dir:'source/nested'})).body.data;
  assert.equal(result.failed[0].id,'source');
  result = (await api(env,'/file-actions','POST',{action:'rename',folders:['source'],name:'moved'})).body.data;
  assert.deepEqual(result.succeeded,[{id:'source/nested/a.png',newId:'moved/nested/a.png'}]);
  assert.ok(sqlite.prepare('SELECT id FROM files WHERE id=?').get('source2/untouched.png'));
  await api(env,'/file-actions','POST',{action:'tags',ids:[renamed],tagAction:'add',tags:['two']});
  await api(env,'/file-actions','POST',{action:'metadata',ids:[renamed],fileName:'edited',fileType:'video/mp4'});
  await api(env,'/file-actions','POST',{action:'listType',ids:[renamed],listType:'Block'});
  const listed = (await api(env,'/files?dir='+encodeURIComponent('源😀'))).body.data.items[0];
  assert.deepEqual(listed.tags,['one','two']); assert.equal(listed.name,'edited'); assert.equal(listed.type,'video/mp4'); assert.equal(listed.blocked,true);
  const blocked = (await api(env,'/files?recursive=true&accessStatus=blocked&listType=Block&fileType=video')).body.data;
  assert.deepEqual(blocked.items.map(item => item.id),[renamed]);
  await api(env,'/file-actions','POST',{action:'tags',ids:[renamed],tagAction:'remove',tags:['one']});
  assert.deepEqual((await api(env,'/files?dir='+encodeURIComponent('源😀')+'&includeTags=two&excludeTags=one')).body.data.items[0].tags,['two']);
  const operations = sqlite.prepare('SELECT type,data FROM index_operations ORDER BY rowid').all();
  assert.ok(operations.some(op => op.type === 'move' && JSON.parse(op.data).newFileId === renamed));
  assert.ok(operations.filter(op => op.type === 'add').length >= 3);
  result = (await api(env,'/files','DELETE',{folders:['moved']})).body.data;
  assert.deepEqual(result.deleted,['moved/nested/a.png']);
  assert.ok(sqlite.prepare('SELECT id FROM files WHERE id=?').get('source2/untouched.png'));
  assert.ok(sqlite.prepare("SELECT id FROM index_operations WHERE type='remove' AND json_extract(data,'$.fileId')=?").get('moved/nested/a.png'));
});
