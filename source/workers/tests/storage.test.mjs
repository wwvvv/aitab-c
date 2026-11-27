import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createAppStorage} from '../src/app-storage.mjs';
import {tokenHash} from '../src/security.mjs';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';

function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec("CREATE TABLE members(id TEXT PRIMARY KEY,username TEXT,nickname TEXT,email TEXT,disabled INTEGER DEFAULT 0); CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,member_id TEXT,revoked INTEGER DEFAULT 0,expires_at INTEGER); CREATE TABLE administrators(member_id TEXT); CREATE TABLE request_guards(valid INTEGER CHECK(valid=1));");
 const admin='a'.repeat(43),user='b'.repeat(43);
 for(const [id,token] of [['admin',admin],['user',user]]){sql.prepare('INSERT INTO members(id,username) VALUES(?,?)').run(id,id);sql.prepare('INSERT INTO sessions(token_hash,member_id,expires_at) VALUES(?,?,?)').run(tokenHash(token),id,Date.now()+3600000);}
 sql.exec("INSERT INTO administrators VALUES('admin');");
 sql.exec(readFileSync(new URL('../migrations/013-app-storage.sql',import.meta.url),'utf8'));
 const db={prepare(query){let args=[];return {bind(...values){args=values;return this;},async first(){return sql.prepare(query).get(...args)||null;},async all(){return {results:sql.prepare(query).all(...args)};},run(){const statement=sql.prepare(query);if(statement.columns().length)return {results:statement.all(...args)};return {results:[],meta:statement.run(...args)};}};},async batch(statements){sql.exec('BEGIN');try{const results=statements.map(statement=>statement.run());sql.exec('COMMIT');return results;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const env={APP_ORIGIN:'http://127.0.0.1:18187',CSRF_SECRET:'fixture-csrf-secret-'.repeat(3),APP_STORAGE_KEY:Buffer.alloc(32,7).toString('base64url')};
 const service=createAppStorage({db,env});
 const request=(app='gallery',input,actor=admin,extra={})=>service.handle(new Request(env.APP_ORIGIN+'/dtab/admin/app-storage/'+app,{method:input?'PUT':'GET',headers:{'X-Dtab-Client':'newtab-v1',Cookie:'ddli_web_token='+actor,...(input?{Origin:env.APP_ORIGIN,'Content-Type':'application/json','X-Dtab-CSRF':csrfFor(actor,env.CSRF_SECRET)}:{}),...extra},...(input?{body:JSON.stringify(input)}:{})}));
 const fields={expectedRevision:0,enabled:true,origin:'https://media.example.test',channel:'telegram',channelName:'album',token:'fixture-token-not-a-real-credential'};
 return {sql,env,service,request,admin,user,fields};
}

test('application credentials are encrypted, isolated and never returned to the client',async t=>{
 const {sql,service,request,fields}=fixture(t);
 const saved=await request('gallery',fields);assert.equal(saved.status,200);
 const data=(await saved.json()).data;assert.equal(data.tokenConfigured,true);assert.equal(data.token,undefined);
 const persisted=sql.prepare("SELECT token_ciphertext FROM app_storage_settings WHERE app_id='gallery'").get().token_ciphertext;
 assert.ok(!persisted.includes(fields.token));assert.equal((await service.resolve('gallery')).token,fields.token);assert.equal(await service.resolve('ai-image'),null);
 const retained=await request('gallery',{...fields,token:'',expectedRevision:data.revision,channelName:'changed'});assert.equal(retained.status,200);assert.equal((await service.resolve('gallery')).token,fields.token);
 const view=(await(await request()).json()).data;assert.equal(view.token,undefined);assert.equal(view.channelName,'changed');
 const cleared=await request('gallery',{...fields,token:'',enabled:false,clearToken:true,expectedRevision:view.revision});assert.equal(cleared.status,200);assert.equal((await cleared.json()).data.tokenConfigured,false);assert.equal(await service.resolve('gallery'),null);
});

test('configuration writes enforce admin, CSRF, origins, revisions and application boundaries',async t=>{
 const {request,fields,user}=fixture(t);
 assert.equal((await request('gallery',undefined,user)).status,403);
 assert.equal((await request('gallery',fields,user)).status,403);
 assert.equal((await request('gallery',fields,undefined,{'X-Dtab-CSRF':'invalid'})).status,403);
 assert.equal((await request('gallery',fields,undefined,{Origin:'https://other.example.test'})).status,403);
 assert.equal((await request('gallery',{...fields,origin:'https://media.example.test/path'})).status,400);
 assert.equal((await request('gallery',{...fields,origin:'https://user:secret@media.example.test'})).status,400);
 assert.equal((await request('reader',fields)).status,404);
 const responses=await Promise.all([request('gallery',fields),request('gallery',{...fields,channelName:'other'})]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
 assert.equal((await request('gallery',fields)).status,409);
});

test('disabled extensions remain configurable without a key and cannot decrypt another application token',async t=>{
 const {sql,env,service,request,fields}=fixture(t);
 const key=env.APP_STORAGE_KEY;delete env.APP_STORAGE_KEY;
 assert.equal((await request()).status,200);assert.equal(await service.resolve('gallery'),null);
 assert.equal((await request('gallery',fields)).status,503);
 assert.equal((await request('ai-image',{...fields,enabled:false,token:''})).status,200);
 env.APP_STORAGE_KEY=key;
 assert.equal((await request('gallery',fields)).status,200);
 sql.exec("UPDATE app_storage_settings SET enabled=1,origin='https://media.example.test',token_ciphertext=(SELECT token_ciphertext FROM app_storage_settings WHERE app_id='gallery') WHERE app_id='ai-image';");
 await assert.rejects(()=>service.resolve('ai-image'),error=>error.status===503);
 assert.equal((await service.resolve('gallery')).token,fields.token);
});

test('system quotas reserve concurrent uploads and do not delete existing files when limits shrink',t=>{
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec('CREATE TABLE members(id TEXT PRIMARY KEY);');
 for(const file of ['004-files.sql','008-user-files.sql','012-system-storage.sql'])sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 sql.exec("INSERT INTO members VALUES('owner'); UPDATE asset_settings SET wallpaper_slots=1,book_slots=1,max_book_bytes=100 WHERE singleton=1;");
 const image=sql.prepare("INSERT INTO asset_uploads(id,owner_id,reserved_bytes,original_name,thumb_name,original_path,thumb_path,purpose,status,created_at) VALUES(?,'owner',1,'image','thumb',?,? ,?,'uploading',1)");
 image.run('first','first.png','first.webp','wallpaper');assert.throws(()=>image.run('second','second.png','second.webp','wallpaper'),/SYSTEM_WALLPAPER_SLOTS/);
 image.run('icon','icon.png','icon.webp','icon');sql.exec("DELETE FROM asset_uploads WHERE id='first';");image.run('replacement','replacement.png','replacement.webp','wallpaper');
 const book=sql.prepare("INSERT INTO reader_books(id,owner_id,title,author,format,size,sha256,object_key,status,created_at,updated_at) VALUES(?,'owner','Book','','txt',?,?,?,'uploading',1,1)");
 assert.throws(()=>book.run('oversize',101,'large','large'),/SYSTEM_BOOK_SIZE/);book.run('one',10,'one','one');assert.throws(()=>book.run('two',10,'two','two'),/SYSTEM_BOOK_SLOTS/);
 sql.exec('UPDATE asset_settings SET max_book_bytes=1 WHERE singleton=1;');assert.equal(sql.prepare("SELECT size FROM reader_books WHERE id='one'").get().size,10);
});
