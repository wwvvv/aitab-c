import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareNativeSession,ownerKey,localizeStoredAssets,localizeStoredPicture} from '../src/browser/startup.mjs';
function fixture(status,user,entries=[]){
 const data=new Map(entries);let cleared=0;
 return {data,get cleared(){return cleared;},options:{storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},clearCache:async()=>{cleared++;data.clear();},fetchImpl:async()=>({status,ok:status===200,json:async()=>({code:status,data:user?{authenticated:true,user}:null})})}};
}
test('startup removes expired and switched user caches before native imports',async()=>{
 for(const f of [fixture(401,null,[['token','stale'],['navConfig','private']]),fixture(200,{userId:'new'},[[ownerKey,'old'],['navConfig','private']])]){
  await prepareNativeSession(f.options);assert.equal(f.cleared,1);assert.equal(f.data.has('navConfig'),false);
 }
});
test('same account keeps pending cache; cookie-only login restores UI marker',async()=>{
 const f=fixture(200,{userId:'same'},[[ownerKey,'same'],['navConfig','pending']]);await prepareNativeSession(f.options);assert.equal(f.cleared,0);assert.equal(f.data.get('navConfig'),'pending');assert.equal(f.data.get('token'),'"ddli-cookie-session"');
 const guest=fixture(401,null,[['navConfig','guest']]);await prepareNativeSession(guest.options);assert.equal(guest.cleared,0);
});
test('timestamp cache migration removes the old field and never crosses account boundaries',async()=>{
 const old={_id:'same',itabAsyncTime:{baseConfig:7},other:'keep'};
 const f=fixture(200,{userId:'same'},[[ownerKey,'same'],['userInfo',JSON.stringify(old)]]);
 await prepareNativeSession(f.options);
 assert.deepEqual(JSON.parse(f.data.get('userInfo')),{_id:'same',other:'keep',aitabAsyncTime:{baseConfig:7}});
 const current={...old,aitabAsyncTime:{baseConfig:9}};
 f.data.set('userInfo',JSON.stringify(current));await prepareNativeSession(f.options);
 assert.deepEqual(JSON.parse(f.data.get('userInfo')),{_id:'same',other:'keep',aitabAsyncTime:{baseConfig:9}});
 f.data.set('itabAsyncTime','{"notes":4}');await prepareNativeSession(f.options);
 assert.equal(f.data.get('aitabAsyncTime'),'{"notes":4}');assert.equal(f.data.has('itabAsyncTime'),false);
 f.data.set('itabAsyncTime','{"notes":2}');await prepareNativeSession(f.options);
 assert.equal(f.data.get('aitabAsyncTime'),'{"notes":4}');assert.equal(f.data.has('itabAsyncTime'),false);
 f.data.set('userInfo','{broken');await prepareNativeSession(f.options);assert.equal(f.data.get('userInfo'),'{broken');
 const switched=fixture(200,{userId:'new'},[[ownerKey,'same'],['userInfo',JSON.stringify(old)]]);
 await prepareNativeSession(switched.options);assert.equal(switched.cleared,1);assert.equal(switched.data.has('userInfo'),false);
});
test('network/server failure blocks startup without deleting local changes',async()=>{
 const f=fixture(503,null,[[ownerKey,'old']]);await assert.rejects(prepareNativeSession(f.options),/无法确认/);assert.equal(f.cleared,0);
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
