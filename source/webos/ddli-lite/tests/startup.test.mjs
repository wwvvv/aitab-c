import test from 'node:test';
import assert from 'node:assert/strict';
import {waitForLoginTransition,loginTransitionKey} from '../src/browser/login-selection.mjs';
import {prepareNativeSession,ownerKey,prepareSiteSettings,localizeStoredAssets,localizeStoredPicture} from '../src/browser/startup.mjs';
function fixture(status,user,entries=[]){
 const data=new Map(entries);let cleared=0,calls=0;
 return {data,get cleared(){return cleared;},get calls(){return calls;},options:{storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},clearCache:async()=>{cleared++;data.clear();},fetchImpl:async(path,init)=>{calls++;assert.equal(path,'/api/v1/auth/session');assert.equal(init.credentials,'same-origin');assert.equal(init.cache,'no-store');return status===401?Response.json({error:{code:'REQUEST_REJECTED',message:'未登录',retryable:false}},{status}):status===200?Response.json({data:{user,csrfToken:'csrf'}}):Response.json({error:{code:'SERVICE_UNAVAILABLE',message:'服务暂不可用',retryable:true}},{status});}}};
}
test('startup removes expired and switched user caches before native imports',async()=>{
 for(const f of [fixture(401,null,[['token','stale'],['navConfig','private']]),fixture(200,{id:'new'},[[ownerKey,'old'],['navConfig','private']])]){
  await prepareNativeSession(f.options);assert.equal(f.cleared,1);assert.equal(f.data.has('navConfig'),false);
 }
});
test('same account keeps its cache; cookie-only login restores the UI marker',async()=>{
 const f=fixture(200,{id:'same',username:'same'},[[ownerKey,'same'],['navConfig','pending']]);
 const user=await prepareNativeSession(f.options);
 assert.equal(f.cleared,0);assert.equal(f.data.get('navConfig'),'pending');
 assert.equal(f.data.get('token'),JSON.stringify('aitab-session'));assert.equal(user.userId,'same');
 const guest=fixture(401,null,[['navConfig','guest']]);await prepareNativeSession(guest.options);assert.equal(guest.cleared,0);
});
test('the platform session response maps id to the UI userId and ignores legacy fields',async()=>{
 const f=fixture(200,{id:'member-1',username:'member',nickname:'昵称',roles:['user']},[[ownerKey,'member-1'],['userInfo','{"itabAsyncTime":{"baseConfig":7}}']]);
 const user=await prepareNativeSession(f.options);
 assert.equal(user.userId,'member-1');assert.equal(user.nickname,'昵称');assert.equal(user.authenticated,undefined);
 assert.equal(f.data.get('userInfo'),'{"itabAsyncTime":{"baseConfig":7}}','old cache is preserved, not rewritten');
});
test('network/server failure blocks startup without deleting local changes',async()=>{
 for(const status of [503,500]){
  const f=fixture(status,null,[[ownerKey,'old'],['navConfig','private']]);
  await assert.rejects(prepareNativeSession(f.options),/无法确认/);assert.equal(f.cleared,0);assert.equal(f.data.get('navConfig'),'private');
 }
});
test('site metadata no longer requests a retired endpoint',()=>{
 const document={title:'',querySelector:()=>null};
 const scope={};
 const basics=prepareSiteSettings({document,scope});
 assert.equal(basics.name,'AiTab');assert.equal(document.title,'AiTab 新标签页');assert.equal(scope.__DDLI_SITE_BASICS__.name,'AiTab');
});
test('saved picture addresses are moved to this origin, once',async()=>{
 const store=new Map([
  ['todayBing',JSON.stringify({thumb:'https://cn.bing.com//th?id=a&w=360',enddate:'20261119'})],
  ['baseConfig',JSON.stringify({wallpaper:{type:1,src:'https://cn.bing.com//th?id=b',thumb:'https://files.itab.link/wallpaper/x.jpg'}})],
 ]);
 const storage={get length(){return store.size;},key:i=>[...store.keys()][i],getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
 localizeStoredAssets(storage);
 assert.equal(JSON.parse(store.get('todayBing')).thumb,'/bing-assets/th?id=a&w=360');
 const wall=JSON.parse(store.get('baseConfig')).wallpaper;
 assert.equal(wall.src,'/bing-assets/th?id=b');
 assert.equal(wall.thumb,'/aitab-assets/live/wallpaper/x.jpg');
 const rows=new Map([['todayBing',{thumb:'https://cn.bing.com//th?id=c',fullSrc:'/bing-assets/th?id=c'}]])
 const database={get:async k=>rows.get(k),set:async(k,v)=>rows.set(k,v)};
 assert.equal(await localizeStoredPicture(database),true);
 assert.equal(rows.get('todayBing').thumb,'/bing-assets/th?id=c');
 assert.equal(await localizeStoredPicture(database),false);
});
test('stale login markers are cleared without reading recovery snapshots',async()=>{
 const values=new Map([[loginTransitionKey,'interrupted-transition']]);
 const storage={getItem:key=>values.get(key)??null,removeItem:key=>values.delete(key)};
 const locks={request:async(_key,_options,callback)=>callback(null)};
 await waitForLoginTransition({storage,locks,target:{addEventListener(){},removeEventListener(){}}});
 assert.equal(values.has(loginTransitionKey),false);
});
