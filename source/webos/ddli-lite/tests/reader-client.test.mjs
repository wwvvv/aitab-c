import test from 'node:test';
import assert from 'node:assert/strict';
import {createReaderApi} from '../src/browser/reader/reader-api.mjs';
function fixture(){
 let identity=null,unavailable=false;const calls=[],local=[];
 const guest={list:async()=>{local.push('list');return {books:[{id:'guest-book'}]};},upload:async()=>{local.push('upload');return {book:{id:'guest-book'}};},file:async()=>{local.push('file');return new ArrayBuffer(1);},progress:async()=>{local.push('progress');return {book:{id:'guest-book'}};},remove:async()=>{local.push('remove');return {deleted:true};}};
 const fetchImpl=async(path,init={})=>{calls.push({path,init});if(path==='/api/v1/auth/session'){if(unavailable)throw Error('network failure');return identity?Response.json({data:{user:{id:identity},csrfToken:'csrf-'+identity}}):Response.json({error:{code:'REQUEST_REJECTED',message:'未登录',retryable:false}},{status:401});}return Response.json({code:200,data:{books:[],book:{id:'account-book'}}});};
 return {api:createReaderApi({fetchImpl,guest}),calls,local,set identity(value){identity=value;},set unavailable(value){unavailable=value;}};
}
test('anonymous reading uses guest library for all operations and never uploads books',async()=>{
 const f=fixture();assert.equal(await f.api.session(),null);assert.equal(f.api.isGuest,true);
 await f.api.list();await f.api.upload(new File(['文本'],'book.txt'),'Book','');await f.api.file('id');await f.api.progress('id',{});await f.api.remove('id');
 assert.deepEqual(f.local,['list','upload','file','progress','remove']);assert.ok(f.calls.every(c=>c.path==='/api/v1/auth/session'));
});
test('authenticated reader does not request legacy service and reports unavailable',async()=>{
 const f=fixture();f.identity='alice';await assert.rejects(f.api.list(),/暂不可用/);
 assert.equal(f.api.userId,'alice');assert.equal(f.api.isGuest,false);assert.deepEqual(f.local,[]);
 assert.ok(f.calls.every(c=>c.path==='/api/v1/auth/session'));
});
test('guest to account transition blocks existing operations rather than merging or uploading',async()=>{
 const f=fixture();await f.api.list();f.identity='alice';await assert.rejects(f.api.upload(new File(['x'],'x.txt'),'x',''),{code:'READER_IDENTITY_CHANGED'});
 assert.deepEqual(f.local,['list']);assert.ok(f.calls.every(c=>c.path==='/api/v1/auth/session'));
});
test('account to guest and account to another account never redirect pending progress',async()=>{
 for(const next of [null,'bob']){const f=fixture();f.identity='alice';await f.api.session();f.identity=next;await assert.rejects(f.api.progress('alice-book',{}),{code:'READER_IDENTITY_CHANGED'});assert.deepEqual(f.local,[]);assert.ok(f.calls.every(c=>c.path==='/api/v1/auth/session'));}
});
test('network failure does not masquerade as guest mode or create a local copy',async()=>{
 const f=fixture();f.unavailable=true;await assert.rejects(f.api.list(),/network failure/);assert.deepEqual(f.local,[]);
});
