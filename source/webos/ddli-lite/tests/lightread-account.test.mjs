import test from 'node:test';
import assert from 'node:assert/strict';
import {readerLightReadPatch,readerRoute} from '../src/reader-contract.mjs';
import {createReaderHandler} from '../src/reader-handler.mjs';
import {transportMethods,requestBodyLimit} from '../src/cloud-routes.mjs';
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs';
const id='12345678-1234-4123-8123-123456789abc',origin='https://reader.test',token='a'.repeat(43),secret='s'.repeat(40);
const path='/dtab/reader/books/'+id+'/lightread';
test('LightRead namespaced patch accepts original metadata and progress',()=>{
 const patch={title:'原版书籍',location:'epubcfi(/6/4!/4/2/1:12)',progress:.6,readingSeconds:20,tags:['小说'],fileName:'书籍.txt',kind:'book',description:'第一行\n第二行'};
 assert.deepEqual(readerLightReadPatch(patch),patch);
 for(const bad of [{ownerId:'other'},{id},{format:'pdf'},{progress:2},{location:null},{location:'x'.repeat(4097)},{tags:['x'.repeat(65)]},{title:''},{__proto__:null,invalid:'x'},[],{},null])assert.throws(()=>readerLightReadPatch(bad));
});
test('LightRead route has an explicit bounded PUT transport',()=>{
 assert.equal(readerRoute(path).action,'lightread');assert.deepEqual(transportMethods(path),['PUT']);
 assert.equal(requestBodyLimit(path,new Headers()),16384);assert.equal(readerRoute(path+'/extra'),null);
});
test('LightRead saves use the same session and CSRF gates, not a second login',async()=>{
 const calls=[],reader={saveLightRead:async(t,bookId,patch)=>{calls.push([t,bookId,readerLightReadPatch(patch)]);return {book:{id:bookId}};}};
 const handler=createReaderHandler({reader,origin,csrfSecret:secret});
 const req=(headers={},body={progress:.5})=>handler(new Request(origin+path,{method:'PUT',headers:{Cookie:'ddli_web_token='+token,Origin:origin,'X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':csrfFor(token,secret),'Content-Type':'application/json',...headers},body:JSON.stringify(body)}));
 assert.equal((await req({Cookie:''})).status,401);assert.equal((await req({'X-Dtab-CSRF':'bad'})).status,403);assert.equal(calls.length,0);
 assert.equal((await req()).status,200);assert.deepEqual(calls,[[token,id,{progress:.5}]]);
 assert.equal((await req({}, {ownerId:'someone'})).status,400);
});
