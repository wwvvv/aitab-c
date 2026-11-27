import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createReader} from '../src/reader.mjs';
import {readerLightReadPatch,READER_MAX_BOOKS,READER_MAX_LIBRARY_BYTES} from '../src/reader-contract.mjs';
import {readerBookId,readerMetadata,readerProgress,readerRoute,READER_MAX_FILE_BYTES,READER_UPLOAD_LIMIT} from '../src/reader-contract.mjs';
import {createReaderHandler} from '../src/reader-handler.mjs';
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs';
import {transportMethods,requestBodyLimit,responseBodyLimit} from '../src/cloud-routes.mjs';
import {decodeReaderText,readerTextChapters} from '../src/browser/reader/reader-text.mjs';
const origin='https://reader.test',token='a'.repeat(43),secret='s'.repeat(40),id='12345678-1234-4123-8123-123456789abc';
const progress={location:'epubcfi(/6/2!/4/1:0)',percentage:.25,chapter:'第一章',fontSize:20,theme:'sepia'};
function fixture(){
 const calls=[];
 const reader={list:async t=>{calls.push(['list',t]);return {books:[{id,title:'原书'}]};},importBook:async(t,x)=>{calls.push(['import',t,x]);return {book:{id,title:x.title}};},file:async(t,b)=>{calls.push(['file',t,b]);return {bytes:Buffer.from('PKtest'),format:'epub',title:'Book'};},saveProgress:async(t,b,x)=>{calls.push(['progress',t,b,x]);return {book:{id:b,progress:readerProgress(x)}};},remove:async(t,b)=>{calls.push(['remove',t,b]);return {deleted:true};}};
 const handler=createReaderHandler({reader,origin,csrfSecret:secret});
 const request=(path='',method='GET',body,headers={})=>handler(new Request(origin+'/dtab/reader/books'+path,{method,headers:{Cookie:'ddli_web_token='+token,Origin:origin,'X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':csrfFor(token,secret),...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{}),...headers},...(body===undefined?{}:{body:body instanceof FormData?body:JSON.stringify(body)})}));
 return {calls,handler,request,reader};
}
test('reader contract bounds book metadata, UUIDs and exact progress',()=>{
 assert.equal(readerBookId(id),id);assert.throws(()=>readerBookId('../book'));
 assert.deepEqual(readerMetadata({title:' 中文书 ',author:' 作者 ',format:'txt'}),{title:'中文书',author:'作者',format:'txt'});
 assert.deepEqual(readerProgress(progress),progress);
 for(const bad of [{...progress,ownerId:'other'},{...progress,percentage:1.1},{...progress,fontSize:99},{...progress,theme:'script'},{...progress,location:'x'.repeat(2049)}])assert.throws(()=>readerProgress(bad));
 assert.throws(()=>readerMetadata({title:'x',format:'pdf'}));
});
test('reader transport supports only its methods and bounded upload/download',()=>{
 assert.deepEqual(transportMethods('/dtab/reader/books'),['GET','POST']);
 assert.deepEqual(transportMethods('/dtab/reader/books/'+id+'/progress'),['PUT']);
 assert.deepEqual(transportMethods('/dtab/reader/books/'+id+'/file'),['GET']);
 assert.equal(readerRoute('/dtab/reader/books/nope'),null);
 assert.equal(requestBodyLimit('/dtab/reader/books',new Headers()),READER_UPLOAD_LIMIT);
 assert.ok(responseBodyLimit('/dtab/reader/books/'+id+'/file',new Response('x',{headers:{'content-type':'application/epub+zip'}}))>=READER_MAX_FILE_BYTES);
});
test('reader authentication and write CSRF gates precede service access',async()=>{
 const f=fixture();
 assert.equal((await f.request('','GET',undefined,{Cookie:''})).status,401);
 assert.equal((await f.request('/'+id,'DELETE',undefined,{'X-Dtab-CSRF':'wrong'})).status,403);
 assert.equal((await f.request('/'+id,'DELETE',undefined,{Origin:'https://other.test'})).status,403);
 assert.equal((await f.request('','PATCH')).status,405);assert.equal(f.calls.length,0);
 const r=await f.request();assert.equal(r.status,200);assert.deepEqual((await r.json()).data.books,[{id,title:'原书'}]);
});
test('reader multipart import and progress preserve original bytes and existing account token',async()=>{
 const f=fixture(),form=new FormData();form.set('file',new File(['第一章\n这是正文'],'原书.txt'));form.set('title','原书');form.set('author','作者');
 assert.equal((await f.request('','POST',form)).status,200);assert.equal(f.calls[0][1],token);assert.equal(f.calls[0][2].bytes.toString(),'第一章\n这是正文');assert.equal(f.calls[0][2].format,'txt');
 assert.equal((await f.request('/'+id+'/progress','PUT',progress)).status,200);
 assert.deepEqual(f.calls[1][3],progress);
 const bad=new FormData();bad.set('file',new File(['bad'],'evil.html'));assert.equal((await f.request('','POST',bad)).status,400);
 const oversized=await f.handler(new Request(origin+'/dtab/reader/books',{method:'POST',headers:{Cookie:'ddli_web_token='+token,Origin:origin,'X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':csrfFor(token,secret),'Content-Type':'multipart/form-data; boundary=x','Content-Length':String(READER_UPLOAD_LIMIT+1)},body:'x'}));assert.equal(oversized.status,413);
});
test('reader binary download and failures do not expose internal errors',async()=>{
 const f=fixture(),r=await f.request('/'+id+'/file');assert.equal(r.status,200);assert.equal(await r.text(),'PKtest');assert.equal(r.headers.get('cache-control'),'no-store');assert.match(r.headers.get('content-disposition'),/^attachment/);
 f.reader.list=async()=>{throw Error('database-private-password');};const failed=await f.request();assert.equal(failed.status,502);assert.ok(!(await failed.text()).includes('password'));
 f.reader.list=async()=>{throw Object.assign(Error('missing table'),{code:'42P01'});};assert.equal((await f.request()).status,503);
});
test('TXT UTF-8 and GB18030 decoding, chapter detection and text preservation',()=>{
 const sample='书名\n第一章 开始\n<script>not executed</script>\n第二章 旅程\n中文正文';
 const decoded=decodeReaderText(new TextEncoder().encode('\uFEFF'+sample.replaceAll('\n','\r\n')));assert.equal(decoded.text,sample);
 const parts=readerTextChapters(decoded.text);assert.deepEqual(parts.map(p=>p.label),['前言','第一章 开始','第二章 旅程']);
 assert.equal(parts.map(c=>sample.slice(c.start,c.end)).join(''),sample);
 assert.equal(decodeReaderText(new Uint8Array([0xd6,0xd0,0xce,0xc4])).text,'中文');
 assert.deepEqual(readerTextChapters('第一章 开始\n第1章第1段：这是一句正文。\n第二章：旅程\n下一行正文。').map(x=>x.label),['第一章 开始','第二章：旅程']);
 assert.throws(()=>decodeReaderText(new Uint8Array()));assert.throws(()=>decodeReaderText(new Uint8Array([0])));
 const long='正文'.repeat(20000);assert.ok(readerTextChapters(long).every(c=>c.end-c.start<=16000));
});

// Model the transaction-scoped owner lock so concurrent service calls exercise
// their ordering; PostgreSQL locking itself is covered by the database.
function storageFixture(seed=[]){
 const books=new Map(seed.map(book=>[book.id,book])),locks=[];let locked=false;
 const pool={async connect(){
  let holdsLock=false;
  return {async query(sql,args=[]){
   if(sql==='BEGIN')return {};
   if(sql==='COMMIT'||sql==='ROLLBACK'){
    if(holdsLock){holdsLock=false;const next=locks.shift();if(next)next();else locked=false;}
    return {};
   }
   if(sql.startsWith('SELECT member_id FROM aitab_lite.sessions'))return {rows:[{member_id:'owner'}]};
   if(sql.startsWith('SELECT id FROM aitab_lite.members'))return {rows:[{id:'owner'}]};
   if(sql.startsWith('SELECT 1 FROM aitab_lite.sessions'))return {rowCount:1};
   if(sql.startsWith('SELECT pg_advisory_xact_lock')){
    if(locked)await new Promise(resolve=>locks.push(resolve));else locked=true;
    holdsLock=true;return {rows:[]};
   }
   if(sql.includes('WHERE owner_id=$1 AND sha256=$2'))return {rows:[...books.values()].filter(book=>book.sha256===args[1])};
   if(sql.startsWith('SELECT count(*)'))return {rows:[{count:books.size,bytes:String([...books.values()].reduce((n,book)=>n+book.size,0))}]};
   if(sql.startsWith('INSERT INTO aitab_lite.reader_books')){
    const [bookId,,title,author,format,size,sha256,bytes]=args,book={id:bookId,title,author,format,size,sha256,bytes,progress:{}};
    books.set(bookId,book);return {rows:[book]};
   }
   if(sql.startsWith('DELETE FROM aitab_lite.reader_books'))return {rowCount:books.delete(args[1])?1:0};
   if(sql.startsWith('SELECT file AS bytes'))return {rows:books.has(args[1])?[books.get(args[1])]:[]};
   if(sql.startsWith('SELECT id,title'))return {rows:[...books.values()]};
   if(sql.startsWith('UPDATE aitab_lite.reader_books SET progress=')){
    const book=books.get(args[1]);if(!book)return {rows:[]};
    book.progress={...book.progress,...JSON.parse(args[2])};return {rows:[book]};
   }
   throw Error('Unexpected query: '+sql);
  },release(){}};
 }};
 return {reader:createReader({pool}),books};
}
const bookFixture=(n,size=1)=>{
 const bytes=Buffer.from('book '+n);
 return {id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,title:'Book '+n,author:'',format:'txt',size,bytes,sha256:createHash('sha256').update(bytes).digest('hex'),progress:{}};
};
const upload=bytes=>({title:'New',author:'',format:'txt',bytes});
test('reader serializes competing imports and deletion, preserving duplicate and overflow behavior',async()=>{
 const initial=Array.from({length:READER_MAX_BOOKS-1},(_,i)=>bookFixture(i)),f=storageFixture(initial);
 const first=upload(Buffer.from('new one')),second=upload(Buffer.from('new two'));
 const results=await Promise.allSettled([f.reader.importBook(token,first),f.reader.importBook(token,second)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
 const existing=initial[0],duplicate=await f.reader.importBook(token,upload(existing.bytes));
 assert.equal(duplicate.duplicate,true);assert.equal(duplicate.book.id,existing.id);
 const [removed,added]=await Promise.all([f.reader.remove(token,existing.id),f.reader.importBook(token,upload(existing.bytes))]);
 assert.equal(removed.deleted,true);assert.equal(added.duplicate,false);assert.equal(f.books.size,READER_MAX_BOOKS);
});
test('reader byte quota rejection preserves file, progress and removal',async()=>{
 const existing=bookFixture(1,READER_MAX_LIBRARY_BYTES),f=storageFixture([existing]);
 await assert.rejects(f.reader.importBook(token,upload(Buffer.from('overflow'))),{status:409});
 await assert.rejects(f.reader.importBook(token,upload(Buffer.alloc(READER_MAX_FILE_BYTES+1))),{status:413});
 assert.deepEqual((await f.reader.file(token,existing.id)).bytes,existing.bytes);
 assert.equal((await f.reader.list(token)).books[0].title,existing.title);
 assert.deepEqual((await f.reader.saveProgress(token,existing.id,progress)).book.progress,progress);
 assert.equal((await f.reader.remove(token,existing.id)).deleted,true);
});
test('reader LightRead patches cannot accumulate arbitrary metadata',()=>{
 const patch={description:'x'.repeat(4096),location:'x'.repeat(4096),tags:Array(32).fill('x'.repeat(64))};
 assert.deepEqual(readerLightReadPatch(patch),patch);
 for(const bad of [{description:'x'.repeat(4097)},{tags:Array(33).fill('x')},{extra:'x'},{location:'x'.repeat(4097)}])assert.throws(()=>readerLightReadPatch(bad));
});
