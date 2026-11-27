import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHmac,randomUUID} from 'node:crypto';
import omggif from 'omggif';
import {createFeedbackHandler} from '../src/feedback.mjs';
import {tokenHash} from '../src/security.mjs';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';

function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec('PRAGMA foreign_keys=ON; CREATE TABLE members(id TEXT PRIMARY KEY,username TEXT,nickname TEXT,email TEXT,disabled INTEGER DEFAULT 0); CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,member_id TEXT,revoked INTEGER DEFAULT 0,expires_at INTEGER); CREATE TABLE administrators(member_id TEXT); CREATE TABLE request_guards(valid INTEGER CHECK(valid=1));');
 const admin='a'.repeat(43),user='b'.repeat(43);
 for(const [id,token] of [['admin',admin],['user',user]]){sql.prepare('INSERT INTO members(id,username) VALUES(?,?)').run(id,id);sql.prepare('INSERT INTO sessions(token_hash,member_id,expires_at) VALUES(?,?,?)').run(tokenHash(token),id,Date.now()+3600000);}
 sql.exec("INSERT INTO administrators VALUES('admin');");
 sql.exec(readFileSync(new URL('../migrations/020-feedback.sql',import.meta.url),'utf8'));
 sql.prepare('INSERT INTO feedback VALUES(?,?,?,?,?,?,?,?)').run('old','user','old-request','bug','旧反馈','旧联系','1.0.0',123);
 sql.exec(readFileSync(new URL('../migrations/021-anonymous-feedback.sql',import.meta.url),'utf8'));
 const db={prepare(query){let args=[];return {bind(...values){args=values;return this;},async first(){return sql.prepare(query).get(...args)||null;},run(){const statement=sql.prepare(query);if(statement.columns().length)return {results:statement.all(...args)};return {results:[],meta:statement.run(...args)};}};},async batch(statements){sql.exec('BEGIN');try{const result=statements.map(statement=>statement.run());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const origin='http://localhost:18191',csrfSecret='fixture-secret-'.repeat(3),handler=createFeedbackHandler({db,origin,csrfSecret});
 const payload={requestId:randomUUID(),category:'bug',content:'反馈正文',contact:'test@example.com',version:'1.2.31'};
 const request=({path='/dtab/feedback',cookie='',data=payload,headers={},raw,method='POST'}={})=>handler(new Request(origin+path,{method,headers:{Cookie:cookie,Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json',...headers},...(method==='GET'?{}:{body:raw??JSON.stringify(data)})}));
 const adminRequest=(token,headers={})=>request({path:'/dtab/admin/feedback',method:'GET',cookie:'ddli_web_token='+token,headers:{'X-Dtab-CSRF':csrfFor(token,csrfSecret),...headers}});
 const resign=(token,changes)=>{const payload={...JSON.parse(Buffer.from(token.split('.')[0],'base64url').toString()),...changes},encoded=Buffer.from(JSON.stringify(payload)).toString('base64url');return encoded+'.'+createHmac('sha256',csrfSecret).update('feedback:'+encoded).digest('base64url');};
 const knownAnswer=token=>{const nonce=JSON.parse(Buffer.from(token.split('.')[0],'base64url').toString()).nonce;return resign(token,{answerHash:createHmac('sha256',csrfSecret).update('feedback-image-answer:'+nonce+':abcde').digest('hex')});};
 const issue=async()=>{const response=await request({path:'/dtab/feedback/challenge',data:{}});assert.equal(response.status,200);const header=response.headers.get('set-cookie');assert.match(header,/Path=\/dtab\/feedback/);assert.match(header,/HttpOnly/);assert.match(header,/SameSite=Strict/);const data=(await response.json()).data;assert.deepEqual(Object.keys(data).sort(),['challenge','image']);assert.match(data.image,/^data:image\/gif;base64,/);const gif=new omggif.GifReader(Buffer.from(data.image.slice('data:image/gif;base64,'.length),'base64'));assert.equal(gif.width,200);assert.equal(gif.height,70);assert.ok(gif.numFrames()>0);const pixels=new Uint8Array(gif.width*gif.height*4);gif.decodeAndBlitFrameRGBA(0,pixels);assert.ok(pixels.some(value=>value!==0));return {cookie:header.split(';')[0],challenge:data.challenge};};
 const verified=async()=>{const issued=await issue(),challenge=knownAnswer(issued.challenge);const response=await request({path:'/dtab/feedback/verify',cookie:issued.cookie,data:{challenge,answer:' AbCdE '}});assert.equal(response.status,200);return {...issued,challenge,verification:(await response.json()).data.verification};};
 return {sql,admin,user,payload,request,adminRequest,issue,verified,resign,knownAnswer};
}
test('migration retains old feedback and admin authorization',async t=>{
 const f=fixture(t),old=f.sql.prepare('SELECT * FROM feedback WHERE id=?').get('old');
 assert.equal(old.owner_id,'user');assert.equal(old.visitor_key,'member:user');assert.equal(old.verification_id,null);assert.equal(old.created_at,123);assert.equal(old.contact,'旧联系');assert.equal(old.version,'1.0.0');
 assert.equal((await f.adminRequest(f.user)).status,403);
 assert.equal((await f.adminRequest(f.admin,{'X-Dtab-CSRF':'bad'})).status,403);
 const response=await f.adminRequest(f.admin);assert.equal(response.status,200);assert.equal((await response.json()).data.items[0].username,'user');
});
test('anonymous feedback is validated, idempotent and visible to administrators',async t=>{
 const f=fixture(t),v=await f.verified(),data={...f.payload,verification:v.verification};
 assert.equal((await f.request({cookie:v.cookie,data:{...data,contact:'   '}})).status,400);
 assert.equal((await f.request({cookie:v.cookie,data:{...data,content:'x'.repeat(4001)}})).status,400);
 assert.equal((await f.request({cookie:v.cookie,raw:' '.repeat(16385)})).status,413);
 const first=await f.request({cookie:v.cookie,data});assert.equal(first.status,200);const result=(await first.json()).data;
 const issuedAt=Date.now()-301000,expiredProof=f.resign(v.verification,{issuedAt,expiresAt:issuedAt+300000});
 const retry=await f.request({cookie:v.cookie,data:{...data,verification:expiredProof}});assert.equal(retry.status,200);assert.deepEqual((await retry.json()).data,result);
 assert.equal((await f.request({cookie:v.cookie,data:{...data,content:'不同'}})).status,409);
 assert.equal((await f.request({cookie:v.cookie,data:{...data,requestId:randomUUID()}})).status,403);
 const row=f.sql.prepare('SELECT * FROM feedback WHERE id=?').get(result.id);assert.equal(row.owner_id,null);assert.equal(row.contact,'test@example.com');
 const listing=await f.adminRequest(f.admin);const items=(await listing.json()).data.items;assert.equal(items.length,2);assert.equal(items[0].username,'访客');assert.equal(items[1].username,'user');
});
test('challenge, proof, cookie and write boundaries are enforced',async t=>{
 const f=fixture(t),v=await f.verified(),other=await f.issue(),data={...f.payload,verification:v.verification};
 for(const path of ['/dtab/feedback/challenge','/dtab/feedback/verify','/dtab/feedback']){
  assert.equal((await f.request({path,data:{},headers:{Origin:'https://elsewhere.example'}})).status,403);
  assert.equal((await f.request({path,data:{},headers:{Origin:''}})).status,403);
  assert.equal((await f.request({path,data:{},headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
  assert.equal((await f.request({path,data:{},headers:{'X-Dtab-Client':'bad'}})).status,403);
  assert.equal((await f.request({path,data:{},headers:{'Content-Type':'text/plain'}})).status,415);
 }
 assert.equal((await f.request({cookie:v.cookie,data:{...data,verification:undefined}})).status,403);
 assert.equal((await f.request({cookie:v.cookie,data:{...data,verification:v.verification+'x'}})).status,403);
 assert.equal((await f.request({cookie:v.cookie,data:{...data,verification:v.challenge}})).status,403);
 assert.equal((await f.request({cookie:other.cookie,data})).status,403);
 assert.equal((await f.request({data})).status,403);
 const issuedAt=Date.now()-301000,expired=f.resign(v.verification,{issuedAt,expiresAt:issuedAt+300000});
 assert.equal((await f.request({cookie:v.cookie,data:{...data,verification:expired}})).status,403);
 const challenge=f.knownAnswer(other.challenge),verify=(cookie,data)=>f.request({path:'/dtab/feedback/verify',cookie,data});
 assert.equal((await verify(other.cookie,{challenge,answer:'wrong'})).status,403);
 assert.equal((await verify(other.cookie,{challenge})).status,400);
 assert.equal((await verify(other.cookie,{challenge,answer:''})).status,400);
 assert.equal((await verify(other.cookie,{challenge,answer:'abcd1'})).status,400);
 assert.equal((await verify(other.cookie,{challenge,value:100})).status,400);
 assert.equal((await verify(other.cookie,{challenge:f.resign(challenge,{kind:'challenge'}),answer:'abcde'})).status,403);
 assert.equal((await verify(other.cookie,{challenge:v.challenge,answer:'abcde'})).status,403);
 assert.equal((await verify('',{challenge,answer:'abcde'})).status,403);
 assert.equal((await verify(other.cookie,{challenge:f.resign(challenge,{issuedAt,expiresAt:issuedAt+300000}),answer:'abcde'})).status,403);
 assert.equal((await f.request({cookie:v.cookie,data:{...data,verification:f.resign(v.verification,{kind:'verification'})}})).status,403);
 assert.equal((await verify(other.cookie,{challenge,answer:'aBcDe'})).status,200);
});
