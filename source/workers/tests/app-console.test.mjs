import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createCatalogServices} from '../src/catalog.mjs';
import {tokenHash} from '../src/security.mjs';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';
import {nativeIconUrl} from '../../webos/ddli-lite/src/app-icons.mjs';
import {buildAppCenterItems} from '../../webos/ddli-lite/src/app-center-listing.mjs';

function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec("CREATE TABLE members(id TEXT PRIMARY KEY,username TEXT,nickname TEXT,email TEXT,disabled INTEGER DEFAULT 0); CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,member_id TEXT,revoked INTEGER DEFAULT 0,expires_at INTEGER); CREATE TABLE administrators(member_id TEXT); CREATE TABLE request_guards(valid INTEGER CHECK(valid=1));");
 for(const file of ['003-catalog.sql','004-files.sql','008-user-files.sql','012-system-storage.sql','023-app-acquisitions.sql'])sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 const token='a'.repeat(43);sql.exec("INSERT INTO members(id,username) VALUES('admin','admin'); INSERT INTO administrators VALUES('admin');");sql.prepare('INSERT INTO sessions(token_hash,member_id,expires_at) VALUES(?,?,?)').run(tokenHash(token),'admin',Date.now()+3600000);
 const ids={reader:'1'.repeat(24),wallpaper:'2'.repeat(24),clock:'3'.repeat(24)};
 for(const [component,id] of Object.entries(ids))sql.prepare('INSERT INTO public_widgets(id,original,name,categories,published) VALUES(?,?,?,?,?)').run(id,JSON.stringify({component}),component,'["tool"]',component==='clock'?0:1);
 const db={prepare(query){let args=[];return {bind(...values){args=values;return this;},async first(){return sql.prepare(query).get(...args)||null;},async all(){return {results:sql.prepare(query).all(...args)};},run(){const statement=sql.prepare(query);if(statement.columns().length)return {results:statement.all(...args)};const result=statement.run(...args);return {results:[],meta:{changes:result.changes}};}};},async batch(statements){sql.exec('BEGIN');try{const result=statements.map(statement=>statement.run());sql.exec('COMMIT');return result;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const {admin,appCenterHandler}=createCatalogServices({db,origin:'https://tab.example.test',csrfSecret:'fixture-secret-'.repeat(4)});
 const payload=component=>({name:component,description:'',icon:nativeIconUrl(component),nativeCategories:['tool'],featured:false,published:component!=='clock',sortOrder:0});
 return {sql,admin,appCenterHandler,token,ids,payload};
}

test('acquisitions are owner-scoped, counted once per account, and retain their name after removal',async t=>{
 const {sql,token,ids,appCenterHandler}=fixture(t),key='widget-'+ids.reader,other='b'.repeat(43),origin='https://tab.example.test';
 sql.exec('PRAGMA foreign_keys=ON');
 sql.prepare("INSERT INTO members(id,username) VALUES('other','other')").run();
 sql.prepare('INSERT INTO sessions(token_hash,member_id,expires_at) VALUES(?,?,?)').run(tokenHash(other),'other',Date.now()+3600000);
 const add=async credential=>{
  const headers={origin,'content-type':'application/json','x-dtab-client':'newtab-v1'};
  if(credential){headers.cookie='ddli_web_token='+credential;headers['x-dtab-csrf']=csrfFor(credential,'fixture-secret-'.repeat(4));}
  const response=await appCenterHandler(new Request(origin+'/dtab/app-center/adds',{method:'POST',headers,body:JSON.stringify({key})}));
  assert.equal(response.status,200);return (await response.json()).data;
 };
 const summary=async credential=>{const response=await appCenterHandler(new Request(origin+'/dtab/app-center/stats',{headers:credential?{cookie:'ddli_web_token='+credential}:{}}));assert.equal(response.status,200);return (await response.json()).data;};
 assert.deepEqual(await add(),{key,adds:1});
 assert.deepEqual((await summary()).acquired,{});
 assert.deepEqual(await add(token),{key,adds:2,acquired:{name:'reader'}});
 assert.deepEqual(await add(token),{key,adds:2,acquired:{name:'reader'}});
 assert.deepEqual((await summary(other)).acquired,{});
 assert.deepEqual(await add(other),{key,adds:3,acquired:{name:'reader'}});
 assert.deepEqual((await summary(token)).acquired,{[key]:'reader'});
 assert.equal(sql.prepare('SELECT count(*) AS n FROM app_center_acquisitions').get().n,2);
 sql.prepare('DELETE FROM public_widgets WHERE id=?').run(ids.reader);
 assert.deepEqual((await summary(other)).acquired,{[key]:'reader'});
 sql.prepare("DELETE FROM members WHERE id='other'").run();
 assert.equal(sql.prepare('SELECT count(*) AS n FROM app_center_acquisitions').get().n,1);
});

test('a failed public count update rolls back the account acquisition',async t=>{
 const {sql,token,ids,appCenterHandler}=fixture(t),key='widget-'+ids.reader,origin='https://tab.example.test';
 sql.exec("CREATE TRIGGER reject_app_count BEFORE INSERT ON app_center_stats BEGIN SELECT RAISE(ABORT,'count unavailable'); END;");
 const response=await appCenterHandler(new Request(origin+'/dtab/app-center/adds',{method:'POST',headers:{origin,'content-type':'application/json','x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,'fixture-secret-'.repeat(4)),cookie:'ddli_web_token='+token},body:JSON.stringify({key})}));
 assert.equal(response.status,502);
 assert.equal(sql.prepare('SELECT count(*) AS n FROM app_center_acquisitions').get().n,0);
 assert.equal(sql.prepare('SELECT count(*) AS n FROM app_center_stats').get().n,0);
});

test('removing a personal rating preserves the other account and public average',async t=>{
 const {sql,token,ids,appCenterHandler}=fixture(t),key='widget-'+ids.reader,origin='https://tab.example.test';
 sql.prepare("INSERT INTO members(id,username) VALUES('other','other')").run();
 sql.prepare('INSERT INTO app_center_ratings(app_key,owner_id,rating,updated_at) VALUES(?,?,?,1),(?,?,?,1)').run(key,'admin',2,key,'other',5);
 const request=()=>new Request(origin+'/dtab/app-center/rating',{method:'DELETE',headers:{origin,'content-type':'application/json','x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,'fixture-secret-'.repeat(4)),cookie:'ddli_web_token='+token},body:JSON.stringify({key})});
 for(let i=0;i<2;i++){
  const response=await appCenterHandler(request());
  assert.equal(response.status,200);
  assert.deepEqual((await response.json()).data,{key,rating:null,ratingCount:1,ratingAverage:5});
 }
 assert.deepEqual(sql.prepare('SELECT owner_id FROM app_center_ratings WHERE app_key=?').all(key).map(r=>r.owner_id),['other']);
});

test('application policies change real per-user upload limits and stale writes roll back metadata',async t=>{
 const {sql,admin,token,ids,payload}=fixture(t);
 await admin.saveApp(token,'widget-'+ids.reader,{...payload('reader'),bookSlots:2,maxBookBytes:128,expectedSettingsRevision:1});
 const config=sql.prepare('SELECT * FROM asset_settings').get();assert.equal(config.book_slots,2);assert.equal(config.max_book_bytes,128);assert.equal(config.wallpaper_slots,5);
 assert.throws(()=>sql.prepare("INSERT INTO reader_books VALUES('book','admin','Book','','txt',129,'sha','key','{}','uploading',1,1,NULL)").run(),/SYSTEM_BOOK_SIZE/);
 await assert.rejects(()=>admin.saveApp(token,'widget-'+ids.reader,{...payload('reader'),name:'Stale name',bookSlots:3,expectedSettingsRevision:1}),error=>error.status===409);
 assert.equal(sql.prepare('SELECT name FROM public_widgets WHERE id=?').get(ids.reader).name,'reader');assert.equal(sql.prepare('SELECT book_slots FROM asset_settings').get().book_slots,2);
 const list=await admin.apps(token,new URLSearchParams());const reader=list.items.find(row=>row.component==='reader'),wallpaper=list.items.find(row=>row.component==='wallpaper'),clock=list.items.find(row=>row.component==='clock');
 assert.deepEqual(reader.capabilities,['storage.book']);assert.equal(reader.bookSlots,2);assert.equal(reader.maxBookBytes,128);assert.equal(reader.wallpaperSlots,undefined);
 assert.deepEqual(wallpaper.capabilities,['storage.wallpaper']);assert.equal(wallpaper.bookSlots,undefined);assert.deepEqual(clock.capabilities,[]);assert.equal(clock.bookSlots,undefined);
});

test('an app cannot change another capability and local icon URLs survive editor saves',async t=>{
 const {sql,admin,token,ids,payload}=fixture(t);
 await assert.rejects(()=>admin.saveApp(token,'widget-'+ids.clock,{...payload('clock'),bookSlots:1,expectedSettingsRevision:1}),error=>error.status===400);
 await assert.rejects(()=>admin.saveApp(token,'widget-'+ids.reader,{...payload('reader'),wallpaperSlots:1,expectedSettingsRevision:1}),error=>error.status===400);
 await admin.saveApp(token,'widget-'+ids.reader,{...payload('reader'),icon:'/file/reader-custom.webp',bookSlots:4,expectedSettingsRevision:1});assert.equal(sql.prepare('SELECT icon FROM public_widgets WHERE id=?').get(ids.reader).icon,'/file/reader-custom.webp');
 for(const icon of ['//evil.example/icon.svg','/\\evil.example/icon.svg','javascript:alert(1)'])await assert.rejects(()=>admin.saveApp(token,'widget-'+ids.clock,{...payload('clock'),icon}),error=>error.status===400);
 assert.equal(sql.prepare('SELECT wallpaper_slots FROM asset_settings').get().wallpaper_slots,5);
});

test('preview media survives editing and reaches the public App Center without overwriting other widget data',async t=>{
 const {sql,admin,appCenterHandler,token,ids,payload}=fixture(t),id=ids.clock;
 sql.prepare('UPDATE public_widgets SET original=? WHERE id=?').run(JSON.stringify({component:'clock',screenshots:['/legacy.png'],preview:'/other.png',cover_image:'/old.svg',config:{keep:true}}),id);
 let row=(await admin.apps(token,new URLSearchParams())).items.find(item=>item.id===id);
 assert.deepEqual(row.media,['/legacy.png','/other.png']);
 await admin.saveApp(token,'widget-'+id,{...payload('clock'),media:['/new.png','https://example.test/second.webp']});
 const original=JSON.parse(sql.prepare('SELECT original FROM public_widgets WHERE id=?').get(id).original);
 assert.deepEqual(original.media,['/new.png','https://example.test/second.webp']);
 assert.deepEqual(original.config,{keep:true});
 assert.equal(original.cover_image,'/old.svg');
 assert.equal(original.screenshots,undefined);
 assert.equal(original.preview,undefined);
 row=(await admin.apps(token,new URLSearchParams())).items.find(item=>item.id===id);
 assert.deepEqual(row.media,original.media);
 await admin.saveApp(token,'widget-'+id,{...payload('clock'),published:true});
 const response=await appCenterHandler(new Request('https://tab.example.test/dtab/app-center/catalog'));
 const {data}=await response.json(),item=buildAppCenterItems({widgets:data.widgets}).find(item=>item.row._id===id);
 assert.equal(item.cover,'/new.png');
 assert.deepEqual(item.media,original.media);
 await admin.saveApp(token,'widget-'+id,{...payload('clock'),media:[]});
 assert.deepEqual(JSON.parse(sql.prepare('SELECT original FROM public_widgets WHERE id=?').get(id).original).media,[]);
 for(const value of ['//evil.example/a.png','javascript:alert(1)','/\\evil.example/a.png'])await assert.rejects(()=>admin.saveApp(token,'widget-'+id,{...payload('clock'),media:[value]}),error=>error.status===400);
});
test('worker catalog excludes retired and unapproved frames while retaining local frames',async t=>{
 const {sql,appCenterHandler}=fixture(t);
 const insert=sql.prepare('INSERT INTO public_widgets(id,original,name,categories,published) VALUES(?,?,?,?,1)');
 for(const [digit,original] of [['4',{component:'games'}],['5',{component:'custom',iframeSrc:'https://example.test/app'}],['6',{component:'custom',iframeSrc:'/local/app'}],['7',{component:'imgCompress'}],['8',{component:'imgCompress',iframeSrc:'/local/app'}],['9',{component:'custom',iframeSrc:'/a/../aitab-assets/live/x'}],['a',{component:'custom',iframeSrc:'/%62ing-assets/th'}],['b',{component:'custom',insetType:'iframe'}]]){
  insert.run(digit.repeat(24),JSON.stringify(original),digit,'["tool"]');
 }
 const response=await appCenterHandler(new Request('https://tab.example.test/dtab/app-center/catalog'));
 const {data}=await response.json(),ids=new Set(data.widgets.map(row=>row._id));
 for(const digit of ['4','5','7','9','a','b'])assert.equal(ids.has(digit.repeat(24)),false);
 for(const digit of ['6','8'])assert.equal(ids.has(digit.repeat(24)),true);
});


test('invalid catalogue cleanup preserves unpublished local apps and all user file tables',t=>{
 const {sql,ids}=fixture(t);
 const insert=sql.prepare('INSERT INTO public_widgets(id,original,name) VALUES(?,?,?)');
 insert.run('4'.repeat(24),JSON.stringify({component:'imgCompress'}),'old iframe');
 insert.run('5'.repeat(24),JSON.stringify({component:'custom',iframeSrc:'https://external.example/app'}),'external');
 insert.run('6'.repeat(24),JSON.stringify({component:'custom-local',iframeSrc:'/local/app'}),'local');
 sql.exec("INSERT INTO reader_books VALUES('keep-book','admin','Book','','txt',10,'sha','key','{}','ready',1,1,NULL); INSERT INTO app_center_stats VALUES('widget-555555555555555555555555',2);");
 for(const file of ['014-clean-invalid-apps.sql','015-clean-external-iframes.sql'])sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 assert.equal(sql.prepare('SELECT name FROM public_widgets WHERE id=?').get(ids.clock).name,'clock');assert.equal(sql.prepare('SELECT count(*) AS count FROM public_widgets WHERE id IN (?,?)').get('4'.repeat(24),'5'.repeat(24)).count,0);assert.equal(sql.prepare('SELECT name FROM public_widgets WHERE id=?').get('6'.repeat(24)).name,'local');assert.equal(sql.prepare("SELECT size FROM reader_books WHERE id='keep-book'").get().size,10);assert.equal(sql.prepare('SELECT count(*) AS count FROM app_center_stats').get().count,0);
});

