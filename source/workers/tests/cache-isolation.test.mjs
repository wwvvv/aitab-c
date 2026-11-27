import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import bcrypt from 'bcryptjs';
import {createAuth} from '../src/auth.mjs';
import {tokenHash} from '../src/security.mjs';
import {createAuthHandler} from '../../webos/ddli-lite/src/auth-handler.mjs';
import {createFeedbackHandler} from '../src/feedback.mjs';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';
import {
  applyOriginGateway,ORIGIN_SECRET_HEADER,PUBLIC_APP_ORIGIN,DEFAULT_BACKEND_ORIGIN
} from '../src/origin-gateway.mjs';

const CURRENT='current-origin-secret-'.repeat(2);
const PREVIOUS='previous-origin-secret-'.repeat(2);
const CSRF='cache-isolation-csrf-secret-value';
const prodEnv={
  APP_ORIGIN:PUBLIC_APP_ORIGIN,
  CSRF_SECRET:CSRF,
  PUBLIC_ASSET_ORIGIN:'',
  ESA_ORIGIN_SECRET_CURRENT:CURRENT,
  ESA_ORIGIN_SECRET_PREVIOUS:PREVIOUS,
  BACKEND_ORIGIN:DEFAULT_BACKEND_ORIGIN,
};

function cacheHeadersOk(response){
  const cache=(response.headers.get('Cache-Control')||'').toLowerCase();
  const vary=(response.headers.get('Vary')||'').trim();
  return cache.includes('no-store') && (cache.includes('private') || vary.length>0);
}

function isSharedCacheable(response){
  const cache=(response.headers.get('Cache-Control')||'').toLowerCase();
  if(!cache)return true;
  if(cache.includes('no-store')||cache.includes('private')||cache.includes('no-cache'))return false;
  return true;
}

class UrlOnlySharedCache{
  constructor(){this.map=new Map();this.stored=0;}
  key(request){return `${request.method} ${new URL(request.url).href}`;}
  async fetch(request,handler){
    const key=this.key(request);
    const hit=this.map.get(key);
    if(hit)return hit.clone();
    const response=await handler(request);
    if(isSharedCacheable(response)){
      this.map.set(key,response.clone());
      this.stored+=1;
    }
    return response;
  }
}

function memoryBucket(){
  const objects=new Map();
  const wrap=(key,record)=>({
    key,
    body:record.bytes,
    size:record.bytes.byteLength ?? record.bytes.length,
    httpEtag:'"file-etag"',
    writeHttpMetadata(headers){
      const meta=record.httpMetadata||{};
      if(meta.contentType)headers.set('Content-Type',meta.contentType);
      if(meta.cacheControl)headers.set('Cache-Control',meta.cacheControl);
    },
  });
  return {
    async put(key,value,options={}){
      const bytes=typeof value==='string'?Buffer.from(value):Buffer.from(value);
      objects.set(key,{bytes,httpMetadata:options.httpMetadata||{}});
    },
    async get(key){return objects.has(key)?wrap(key,objects.get(key)):null;},
    async head(key){return this.get(key);},
  };
}

function sqliteDb(sql){
  return {
    prepare(query){
      let args=[];
      return {
        bind(...values){args=values;return this;},
        async first(){return sql.prepare(query).get(...args)||null;},
        async all(){return {results:sql.prepare(query).all(...args)};},
        run(){
          const statement=sql.prepare(query);
          return statement.columns().length?{results:statement.all(...args)}:{meta:statement.run(...args)};
        },
      };
    },
    async batch(statements){
      sql.exec('BEGIN');
      try{
        const result=statements.map((item)=>item.run());
        sql.exec('COMMIT');
        return result;
      }catch(error){
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

async function serveUserFile(request,{sql,bucket}){
  const key=decodeURIComponent(new URL(request.url).pathname.replace(/^\/file\//,''));
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
  const cookie=(request.headers.get('Cookie')||'').split(';').map((item)=>item.trim()).find((item)=>item.startsWith('ddli_web_token='));
  const token=cookie?cookie.slice('ddli_web_token='.length):'';
  const session=token?sql.prepare('SELECT member_id AS id FROM sessions WHERE token_hash=? AND revoked=0 AND expires_at>?').get(tokenHash(token),Date.now()):null;
  const row=sql.prepare("SELECT owner_id FROM stored_files WHERE key=?").get(key);
  if(!row||!session||row.owner_id!==session.id){
    return new Response(null,{status:404,headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
  }
  const object=await bucket.get(key);
  if(!object)return new Response(null,{status:404,headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
  const headers=new Headers();
  object.writeHttpMetadata(headers);
  headers.set('Cache-Control','private, no-store');
  headers.set('Vary','Cookie');
  headers.set('X-Content-Type-Options','nosniff');
  return new Response(request.method==='HEAD'?null:object.body,{status:200,headers});
}

async function fixture(t){
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec(readFileSync(new URL('../migrations/001-identity.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/024-member-avatar.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/020-feedback.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/021-anonymous-feedback.sql',import.meta.url),'utf8'));
  sql.exec('PRAGMA foreign_keys=ON; CREATE TABLE request_guards(valid INTEGER CHECK(valid=1)); CREATE TABLE stored_files(key TEXT PRIMARY KEY, owner_id TEXT NOT NULL);');
  const password='Cache-isolation-user-pass',hash=await bcrypt.hash(password,4);
  const tokens={A:'a'.repeat(43),B:'b'.repeat(43)};
  for(const id of ['user-a','user-b']){
    sql.prepare('INSERT INTO members(id,username,password_hash,nickname,created_at) VALUES(?,?,?,?,?)').run(id,id,hash,id,Date.now());
  }
  sql.prepare('INSERT INTO sessions(token_hash,member_id,expires_at,created_at) VALUES(?,?,?,?)').run(tokenHash(tokens.A),'user-a',Date.now()+3600000,Date.now());
  sql.prepare('INSERT INTO sessions(token_hash,member_id,expires_at,created_at) VALUES(?,?,?,?)').run(tokenHash(tokens.B),'user-b',Date.now()+3600000,Date.now());
  const db=sqliteDb(sql);
  const localOrigin='http://127.0.0.1:8787';
  const auth=createAuth({db});
  const authLocal=createAuthHandler({auth,origin:localOrigin,csrfSecret:CSRF,allowLocal:true});
  const authProd=createAuthHandler({auth,origin:PUBLIC_APP_ORIGIN,csrfSecret:CSRF});
  const feedbackLocal=createFeedbackHandler({db,origin:localOrigin,csrfSecret:CSRF});
  const feedbackProd=createFeedbackHandler({db,origin:PUBLIC_APP_ORIGIN,csrfSecret:CSRF});
  const bucket=memoryBucket();
  await bucket.put('user-a/secret.txt','alpha-private-body',{httpMetadata:{contentType:'text/plain',cacheControl:'private,no-store'}});
  await bucket.put('user-b/secret.txt','beta-private-body',{httpMetadata:{contentType:'text/plain',cacheControl:'private,no-store'}});
  sql.prepare('INSERT INTO stored_files(key,owner_id) VALUES(?,?)').run('user-a/secret.txt','user-a');
  sql.prepare('INSERT INTO stored_files(key,owner_id) VALUES(?,?)').run('user-b/secret.txt','user-b');
  return {sql,db,tokens,localOrigin,authLocal,authProd,feedbackLocal,feedbackProd,bucket};
}

function cookie(token){
  return token?`ddli_web_token=${token}`:'';
}

function backendRequest(path,{method='GET',headers={},body,secret=CURRENT}={}){
  const h=new Headers(headers);
  if(secret!==undefined&&secret!==null)h.set(ORIGIN_SECRET_HEADER,secret);
  const init={method,headers:h};
  if(body!==undefined)init.body=body;
  return new Request(DEFAULT_BACKEND_ORIGIN+path,init);
}

async function dispatch(handler,request,gateway){
  if(!gateway)return handler(request);
  const gate=applyOriginGateway(request,prodEnv);
  assert.equal(gate.authenticated,true);
  assert.equal(new URL(gate.request.url).origin,PUBLIC_APP_ORIGIN);
  assert.equal(gate.request.headers.has(ORIGIN_SECRET_HEADER),false);
  return handler(gate.request);
}

for(const mode of ['without-gateway','with-gateway']){
  test(`A, B and guest cannot read each other's private responses (${mode})`,async(t)=>{
    const f=await fixture(t);
    const viaGateway=mode==='with-gateway';
    const origin=viaGateway?PUBLIC_APP_ORIGIN:f.localOrigin;
    const auth=viaGateway?f.authProd:f.authLocal;
    const feedback=viaGateway?f.feedbackProd:f.feedbackLocal;
    const cache=new UrlOnlySharedCache();

    const sessionOf=async(actor)=>{
      const headers={};
      if(actor!=='guest')headers.Cookie=cookie(f.tokens[actor]);
      const raw=viaGateway
        ?backendRequest('/dtab/auth/session',{headers})
        :new Request(`${origin}/dtab/auth/session`,{headers});
      return cache.fetch(raw,(request)=>dispatch(auth,request,viaGateway));
    };

    const a=await sessionOf('A');
    const b=await sessionOf('B');
    const guest=await sessionOf('guest');
    assert.equal(a.status,200);
    assert.equal(b.status,200);
    assert.equal(guest.status,401);
    const aBody=await a.clone().text();
    const bBody=await b.clone().text();
    const guestBody=await guest.clone().text();
    assert.match(aBody,/user-a/);
    assert.match(bBody,/user-b/);
    assert.doesNotMatch(bBody,/user-a/);
    assert.doesNotMatch(guestBody,/user-a|user-b|alpha-private-body|beta-private-body/);
    assert.doesNotMatch(aBody,/user-b|beta-private-body/);
    for(const response of [a,b,guest])assert.equal(cacheHeadersOk(response),true,`session Cache-Control=${response.headers.get('Cache-Control')} Vary=${response.headers.get('Vary')}`);

    const challenge=async()=>{
      const raw=viaGateway
        ?backendRequest('/dtab/feedback/challenge',{method:'POST',headers:{Origin:PUBLIC_APP_ORIGIN,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:'{}'})
        :new Request(`${origin}/dtab/feedback/challenge`,{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:'{}'});
      return cache.fetch(raw,(request)=>dispatch(feedback,request,viaGateway));
    };
    const first=await challenge();
    const second=await challenge();
    assert.equal(first.status,200);
    assert.equal(second.status,200);
    assert.equal(cacheHeadersOk(first),true);
    assert.equal(cacheHeadersOk(second),true);
    const firstChallenge=(await first.clone().json()).data.challenge;
    const secondChallenge=(await second.clone().json()).data.challenge;
    assert.notEqual(firstChallenge,secondChallenge);

    const fileOf=async(actor,key)=>{
      const headers={};
      if(actor!=='guest')headers.Cookie=cookie(f.tokens[actor]);
      const raw=viaGateway
        ?backendRequest(`/file/${key}`,{headers})
        :new Request(`${origin}/file/${key}`,{headers});
      return cache.fetch(raw,(request)=>dispatch((req)=>serveUserFile(req,{sql:f.sql,bucket:f.bucket}),request,viaGateway));
    };
    const aFile=await fileOf('A','user-a/secret.txt');
    const bTryingA=await fileOf('B','user-a/secret.txt');
    const guestTryingA=await fileOf('guest','user-a/secret.txt');
    const bFile=await fileOf('B','user-b/secret.txt');
    assert.equal(aFile.status,200);
    assert.equal(await aFile.clone().text(),'alpha-private-body');
    assert.equal(bTryingA.status,404);
    assert.equal(guestTryingA.status,404);
    assert.notEqual(await bTryingA.clone().text(),'alpha-private-body');
    assert.equal(bFile.status,200);
    assert.equal(await bFile.clone().text(),'beta-private-body');
    for(const response of [aFile,bTryingA,guestTryingA,bFile])assert.equal(cacheHeadersOk(response),true);

    assert.equal(cache.stored,0,'shared URL-only cache must not store API, captcha or user-file responses');
  });
}

test('X-Forwarded-Host still cannot change the public origin when the isolation requests go through the gateway',async()=>{
  const request=backendRequest('/dtab/auth/session',{headers:{Cookie:cookie('a'.repeat(43)),'X-Forwarded-Host':'evil.example','X-Forwarded-For':'198.51.100.20'}});
  const gate=applyOriginGateway(request,prodEnv);
  assert.equal(new URL(gate.request.url).origin,PUBLIC_APP_ORIGIN);
  assert.equal(gate.request.headers.get('X-Forwarded-Host'),'evil.example');
});
