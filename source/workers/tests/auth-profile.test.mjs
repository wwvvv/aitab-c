import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import bcrypt from 'bcryptjs';
import {createAuth} from '../src/auth.mjs';
import {tokenHash} from '../src/security.mjs';
import {createAuthHandler} from '../../webos/ddli-lite/src/auth-handler.mjs';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';

async function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec(readFileSync(new URL('../migrations/001-identity.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('../migrations/024-member-avatar.sql',import.meta.url),'utf8'));
 sql.exec('PRAGMA foreign_keys=ON; CREATE TABLE assets(owner_id TEXT,status TEXT); CREATE TABLE asset_uploads(owner_id TEXT); CREATE TABLE reader_books(owner_id TEXT); CREATE TABLE gallery_photos(owner_id TEXT); CREATE TABLE album_accounts(owner_id TEXT); CREATE TABLE billing_wallets(owner_id TEXT); CREATE TABLE billing_requests(owner_id TEXT); CREATE TABLE billing_orders(owner_id TEXT); CREATE TABLE billing_entitlements(owner_id TEXT); CREATE TABLE billing_feature_runs(owner_id TEXT); CREATE TABLE billing_ai_usage(owner_id TEXT); CREATE TABLE billing_legacy_migrations(owner_id TEXT); CREATE TABLE billing_legacy_migration_runs(owner_id TEXT); CREATE TABLE billing_admin_audit(actor_id TEXT)');
 sql.exec('CREATE TABLE request_guards(valid INTEGER CHECK(valid=1))');
 const password='Profile-test-ordinary-user',hash=await bcrypt.hash(password,4),tokens=['a'.repeat(43),'b'.repeat(43),'c'.repeat(43)];
 for(const id of ['one','two'])sql.prepare('INSERT INTO members(id,username,password_hash,nickname,created_at) VALUES(?,?,?,?,?)').run(id,id,hash,id,Date.now());
 for(const [index,owner] of ['one','one','two'].entries())sql.prepare('INSERT INTO sessions(token_hash,member_id,expires_at,created_at) VALUES(?,?,?,?)').run(tokenHash(tokens[index]),owner,Date.now()+3600000,Date.now());
 const db={prepare(query){let args=[];return {bind(...values){args=values;return this},async first(){return sql.prepare(query).get(...args)||null},async all(){return {results:sql.prepare(query).all(...args)}},run(){const statement=sql.prepare(query);return statement.columns().length?{results:statement.all(...args)}:{meta:statement.run(...args)}}}},async batch(statements){sql.exec('BEGIN');try{const result=statements.map(s=>s.run());sql.exec('COMMIT');return result}catch(error){sql.exec('ROLLBACK');throw error}}};
 const origin='http://127.0.0.1:18187',csrfSecret='profile-test-secret-'.repeat(3),auth=createAuth({db}),handle=createAuthHandler({auth,origin,csrfSecret,allowLocal:true});
 const request=(path,body,headers={},token=tokens[0])=>handle(new Request(origin+'/dtab/auth/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1',Cookie:'ddli_web_token='+token,'X-Dtab-CSRF':csrfFor(token,csrfSecret),...headers},body:JSON.stringify(body)}));
 return {sql,auth,password,tokens,request};
}

test('ordinary account updates only its nickname with session and CSRF gates',async t=>{
 const f=await fixture(t);
 assert.equal((await f.request('profile',{nickname:'新昵称'},{Origin:'https://foreign.test'})).status,403);
 assert.equal((await f.request('profile',{nickname:'新昵称'},{'X-Dtab-CSRF':'bad'})).status,403);
 assert.equal((await f.request('profile',{nickname:'越权',userId:'two'})).status,400);
 for(const nickname of ['', 'a'.repeat(41), 'bad\u0000name'])assert.equal((await f.request('profile',{nickname})).status,400);
 const result=await f.request('profile',{nickname:'  中文昵称  '});assert.equal(result.status,200);
 assert.equal((await result.json()).data.user.nickname,'中文昵称');
 assert.equal(f.sql.prepare("SELECT nickname FROM members WHERE id='two'").get().nickname,'two');
 f.sql.exec("UPDATE sessions SET revoked=1 WHERE member_id='one'");
 assert.equal((await f.request('profile',{nickname:'不应写入'})).status,401);
 assert.equal(f.sql.prepare("SELECT nickname FROM members WHERE id='one'").get().nickname,'中文昵称');
});

test('self-service password change verifies old password and revokes only owner sessions',async t=>{
 const f=await fixture(t),newPassword='Changed-self-password-123';
 assert.equal((await f.request('password',{currentPassword:'wrong',newPassword})).status,400);
 assert.ok(await f.auth.session(f.tokens[0]));
 const response=await f.request('password',{currentPassword:f.password,newPassword});assert.equal(response.status,200);
 assert.match(response.headers.get('set-cookie'),/Max-Age=0/);
 assert.equal(await f.auth.session(f.tokens[0]),null);assert.equal(await f.auth.session(f.tokens[1]),null);
 assert.ok(await f.auth.session(f.tokens[2]));
 const member=f.sql.prepare("SELECT password_hash FROM members WHERE id='one'").get();
 assert.ok(await bcrypt.compare(newPassword,member.password_hash));assert.equal(await bcrypt.compare(f.password,member.password_hash),false);
});

test('avatar is bounded PNG and round trips only for the owner',async t=>{
 const f=await fixture(t),avatar='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
 for(const body of [{avatar:'data:image/png;base64,YWJj'}, {avatar:'data:image/png;base64,'+'A'.repeat(44000)}, {avatar,nickname:'both'}, {avatar,userId:'two'}, {}])
  assert.equal((await f.request('profile',body)).status,400);
 const response=await f.request('profile',{avatar});assert.equal(response.status,200);
 assert.equal((await response.json()).data.user.avatar,avatar);
 assert.equal((await f.auth.session(f.tokens[0])).user.avatar,avatar);
 assert.equal((await f.auth.session(f.tokens[2])).user.avatar,'');
});

test('self deletion requires password, CSRF and no protected data, and revokes owner sessions',async t=>{
 const f=await fixture(t);
 assert.equal((await f.request('delete-account',{currentPassword:f.password},{'X-Dtab-CSRF':'bad'})).status,403);
 assert.equal((await f.request('delete-account',{currentPassword:f.password,userId:'two'})).status,400);
 assert.equal((await f.request('delete-account',{currentPassword:'wrong'})).status,400);
 f.sql.prepare('INSERT INTO administrators(member_id) VALUES(?)').run('one');
 assert.equal((await f.request('delete-account',{currentPassword:f.password})).status,403);
 f.sql.prepare('DELETE FROM administrators WHERE member_id=?').run('one');
 f.sql.prepare('INSERT INTO assets(owner_id,status) VALUES(?,?)').run('one','ready');
 const blocked=await f.request('delete-account',{currentPassword:f.password});
 assert.equal(blocked.status,409);assert.match((await blocked.json()).msg,/文件/);
 f.sql.prepare('DELETE FROM assets WHERE owner_id=?').run('one');
 f.sql.prepare('INSERT INTO album_accounts(owner_id) VALUES(?)').run('one');
 const response=await f.request('delete-account',{currentPassword:f.password});
 assert.equal(response.status,200);assert.match(response.headers.get('set-cookie'),/Max-Age=0/);
 assert.equal(await f.auth.session(f.tokens[0]),null);assert.equal(await f.auth.session(f.tokens[1]),null);
 assert.ok(await f.auth.session(f.tokens[2]));
 assert.equal(f.sql.prepare("SELECT count(*) AS n FROM members WHERE id='two'").get().n,1);
});
