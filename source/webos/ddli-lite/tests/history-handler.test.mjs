import test from 'node:test';import assert from 'node:assert/strict';
import {createHistoryHandler} from '../src/history-handler.mjs';
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs';
const origin='https://history.example.invalid',csrfSecret='history-test-secret-not-for-production',token='a'.repeat(43),id='11111111-1111-4111-8111-111111111111';
const request=(action,input={},headers={})=>new Request(origin+'/dtab/history/'+action,{method:'POST',headers:{origin,'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,csrfSecret),cookie:'ddli_web_token='+token,'content-type':'application/json',...headers},body:JSON.stringify(input)});
test('history handler routes validated identity/inputs and strips content from preview',async()=>{
 const calls=[];const history=Object.fromEntries(['list','create','restore','receipt'].map(action=>[action,async(...args)=>{calls.push([action,...args]);return {ok:true};}]));
 history.preview=async(...args)=>{calls.push(['preview',...args]);return {snapshotId:id,expected:{notesCursor:4},snapshot:{desktop:{navConfig:[{}]},notes:[{content:'private content'}],apps:{todo:[],todoFolder:[]}}};};
 const handle=createHistoryHandler({history,origin,csrfSecret});
 for(const [action,input] of [['list',{}],['create',{requestId:id}],['receipt',{requestId:id}],['restore',{requestId:id,snapshotId:id,scopes:['notes'],expected:{desktopRevision:1,appsRevision:1,notesCursor:4,notesEnabled:true}}]])assert.equal((await handle(request(action,input))).status,200);
 const preview=await handle(request('preview',{snapshotId:id}));assert.equal(preview.status,200);assert.equal(preview.headers.get('cache-control'),'no-store');const body=await preview.json();assert.deepEqual(body.data.summary,{groups:1,notes:1,todos:0,todoFolders:0});assert.ok(!JSON.stringify(body).includes('private content'));assert.ok(calls.every(call=>call[1]===token));
});
test('history gates reject origins, csrf, identity, method, unknown keys and oversized input before storage',async()=>{
 const history=new Proxy({},{get(){return ()=>assert.fail('must not reach storage');}}),handle=createHistoryHandler({history,origin,csrfSecret});
 for(const headers of [{origin:'https://other.invalid'},{'x-dtab-client':'bad'},{'x-dtab-csrf':'bad'},{cookie:''}])assert.equal((await handle(request('list',{},headers))).status,headers.cookie===''?401:403);
 for(const [action,input] of [['list',{ownerId:'other'}],['preview',{snapshotId:'bad'}],['receipt',{requestId:id,ownerId:'other'}],['restore',{}]])assert.equal((await handle(request(action,input))).status,400);
 assert.equal((await handle(request('list?token=x'))).status,403);assert.equal((await handle(new Request(origin+'/dtab/history/list'))).status,405);assert.equal((await handle(request('delete'))).status,404);
 assert.equal((await handle(request('list',{}, {'content-type':'text/plain'}))).status,415);assert.equal((await handle(request('create',{requestId:id,label:'中'.repeat(6000)}))).status,413);
});
test('history errors preserve missing/conflict states and hide internal details',async()=>{
 for(const status of [404,409,502]){const handle=createHistoryHandler({origin,csrfSecret,history:{list:async()=>{throw Object.assign(Error('private DB address'),{status});}}});const response=await handle(request('list'));assert.equal(response.status,status);assert.ok(!(await response.text()).includes('private DB'));}
});
