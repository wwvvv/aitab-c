import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {createRuntime} from '../src/runtime.mjs';
import {createReader} from '../src/reader.mjs';
import {sessionHash} from '../src/documents.mjs';
import {READER_MAX_BOOKS,READER_MAX_FILE_BYTES,READER_MAX_LIBRARY_BYTES} from '../src/reader-contract.mjs';
import {transportMethods} from '../src/cloud-routes.mjs';

const database=process.env.DDLI_LITE_TEST_DB,adminUrl=process.env.DDLI_LITE_TEST_ADMIN;
if(!database||!adminUrl||new URL(database).hostname!=='127.0.0.1'||new URL(database).pathname!=='/ddli_lite_fixture'||new URL(adminUrl).hostname!=='127.0.0.1'||new URL(adminUrl).pathname!=='/ddli_lite_fixture')throw Error('Isolated loopback fixture required');
const origin='http://127.0.0.1:18138',a='a'.repeat(43),b='b'.repeat(43);
const env={DDLI_LITE_MODE:'local',DDLI_LITE_ORIGIN:origin,DDLI_LITE_DATABASE_URL:database,DDLI_LITE_CSRF_SECRET:'storage-fixture-secret-'.repeat(3)};
const desktop={schemaVersion:1,navConfig:[],baseConfig:{}};

test('storage uses authenticated owner, real logical JSON and reader file bytes',async()=>{
 const admin=new pg.Pool({connectionString:adminUrl});
 let runtime;
 try{
  await admin.query("INSERT INTO aitab_lite.members(id) VALUES ('storage-a'),('storage-b')");
  await admin.query("INSERT INTO aitab_lite.sessions(token_hash,member_id,expires_at) VALUES ($1,'storage-a',now()+interval '1 hour'),($2,'storage-b',now()+interval '1 hour')",[sessionHash(a),sessionHash(b)]);
  await admin.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES ('storage-a','desktop',1,$1::jsonb),('storage-a','apps',1,$2::jsonb),('storage-b','desktop',1,$3::jsonb)",[JSON.stringify({text:'中文'}),JSON.stringify({notes:['旧']}),JSON.stringify({text:'other account'})]);
  await admin.query("INSERT INTO aitab_lite.notes_state(owner_id,enabled) VALUES ('storage-a',true),('storage-b',true)");
  await admin.query("INSERT INTO aitab_lite.notes_v2(owner_id,note_id,cursor,document) VALUES ('storage-a','n',1,$1::jsonb),('storage-b','n',1,$2::jsonb)",[JSON.stringify({id:'n',text:'笔记'}),JSON.stringify({id:'n',text:'not yours'})]);
  await admin.query("UPDATE aitab_lite.notes_state SET legacy_snapshot=$1::jsonb WHERE owner_id='storage-a'",[JSON.stringify({text:'旧快照'})]);
  await admin.query("INSERT INTO aitab_lite.history_snapshots(owner_id,id,ordinal,label,reason,snapshot) VALUES ('storage-a','00000000-0000-4000-8000-000000000001',1,'label excluded','manual',$1::jsonb),('storage-b','00000000-0000-4000-8000-000000000002',1,'other','manual',$2::jsonb)",[JSON.stringify({text:'历史'}),JSON.stringify({text:'other history'})]);
  runtime=await createRuntime({env,initialDesktop:desktop});
  const reader=createReader({pool:runtime.pool}),bytes=Buffer.from('书籍 content');
  const imported=await reader.importBook(a,{title:'书',author:'',format:'txt',bytes});
  const duplicate=await reader.importBook(a,{title:'书',author:'',format:'txt',bytes});
  assert.equal(duplicate.duplicate,true);
  await reader.importBook(b,{title:'other',author:'',format:'txt',bytes:Buffer.from('not yours')});
  const request=(token,path='/dtab/storage',method='GET')=>runtime.handle(new Request(origin+path,{method,headers:token?{cookie:'ddli_web_token='+token}:{}}));
  assert.deepEqual(transportMethods('/dtab/storage'),['GET']);
  assert.equal((await request()).status,401);
  assert.equal((await request(a,'/dtab/storage?owner=storage-b')).status,403);
  assert.equal((await request(a,'/dtab/storage','POST')).status,405);
  let response=await request(a);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  let usage=(await response.json()).data;
  assert.equal(usage.documents.bytes,Buffer.byteLength('{"text": "中文"}')+Buffer.byteLength('{"notes": ["旧"]}'));
  assert.equal(usage.notes.legacySnapshotBytes,Buffer.byteLength('{"text": "旧快照"}'));
  assert.equal(usage.notes.bytes,Buffer.byteLength('{"id": "n", "text": "笔记"}'));
  assert.equal(usage.history.bytes,Buffer.byteLength('{"text": "历史"}'));
  assert.deepEqual(usage.reader,{bytes:bytes.length,books:1,limits:{fileBytes:READER_MAX_FILE_BYTES,books:READER_MAX_BOOKS,bytes:READER_MAX_LIBRARY_BYTES},remaining:{books:READER_MAX_BOOKS-1,bytes:READER_MAX_LIBRARY_BYTES-bytes.length},exceeded:{books:false,bytes:false}});
  const other=(await (await request(b)).json()).data;
  assert.equal(other.reader.bytes,Buffer.byteLength('not yours'));assert.notEqual(other.documents.bytes,usage.documents.bytes);
  await admin.query("INSERT INTO aitab_lite.reader_books(id,owner_id,title,format,size,sha256,file) SELECT gen_random_uuid(),'storage-b','extra','txt',1,repeat(md5(n::text),2),decode('61','hex') FROM generate_series(1,50) n");
  const over=(await (await request(b)).json()).data.reader;
  assert.equal(over.books,51);assert.equal(over.remaining.books,0);assert.equal(over.exceeded.books,true);
  await reader.remove(a,imported.book.id);
  usage=(await (await request(a)).json()).data;
  assert.equal(usage.reader.bytes,0);assert.equal(usage.reader.books,0);assert.equal(usage.reader.remaining.bytes,READER_MAX_LIBRARY_BYTES);
  await admin.query("INSERT INTO aitab_lite.reader_books(id,owner_id,title,format,size,sha256,file) SELECT gen_random_uuid(),'storage-a','existing','txt',1,repeat(md5(n::text),2),decode('61','hex') FROM generate_series(1,49) n");
  const imports=await Promise.allSettled(['first concurrent','second concurrent'].map(text=>reader.importBook(a,{title:text,author:'',format:'txt',bytes:Buffer.from(text)})));
  assert.equal(imports.filter(result=>result.status==='fulfilled').length,1);
  assert.equal(imports.find(result=>result.status==='rejected').reason.status,409);
  const winner=imports.find(result=>result.status==='fulfilled').value.book;
  const winnerBytes=(await reader.file(a,winner.id)).bytes;
  assert.equal((await reader.importBook(a,{title:winner.title,author:'',format:'txt',bytes:winnerBytes})).duplicate,true);
  const held=await runtime.pool.connect();
  try{
   await held.query('BEGIN');
   await held.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 1145326666))',['storage-a']);
   await held.query('DELETE FROM aitab_lite.reader_books WHERE owner_id=$1 AND id=$2',['storage-a',winner.id]);
   const replacement=reader.importBook(a,{title:'Replacement',author:'',format:'txt',bytes:winnerBytes});
   await held.query('COMMIT');
   assert.equal((await replacement).duplicate,false);
  }finally{await held.query('ROLLBACK');held.release();}
  assert.equal((await (await request(a)).json()).data.reader.books,READER_MAX_BOOKS);
  await admin.query('UPDATE aitab_lite.sessions SET revoked=true WHERE token_hash=$1',[sessionHash(a)]);
  assert.equal((await request(a)).status,401);assert.equal((await request(b)).status,200);
 }finally{if(runtime)await runtime.close();await admin.end();}
});
