import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareCreatorReleaseMedia, serveCreatorMedia} from '../src/pg/creator-media.mjs';

const bytes=Buffer.from('transcoded webp bytes');
const digest=createHash('sha256').update(bytes).digest('hex');
function database(rows,seen=[]){return async(_env,fn)=>fn({query:async(sql,args)=>{seen.push({sql,args});return {rows};}});}

 test('release media is copied only into its private release-scoped key',async()=>{
  const puts=[];
  const env={
   PRIVATE_FILES:{
    get:async key=>key==='staged/app/icon.webp'?{arrayBuffer:async()=>bytes}:null,
    put:async(key,body,options)=>{puts.push({key,body,options});return {etag:'stored'};},
   },
   PUBLIC_FILES:{get:async()=>{throw Error('public media access is forbidden');},put:async()=>{throw Error('public media writes are forbidden');}},
  };
  await prepareCreatorReleaseMedia(env,{releaseId:'rel-app-1-stable-1234'},database([{staged_key:'staged/app/icon.webp',release_key:`creator-media/app/rel-app-1-stable-1234/icon/${digest}.webp`,content_hash:digest}]));
  assert.equal(puts.length,1);
  assert.equal(puts[0].key,`creator-media/app/rel-app-1-stable-1234/icon/${digest}.webp`);
  assert.deepEqual(puts[0].body,bytes);
  assert.equal(puts[0].options.httpMetadata.cacheControl,'private,no-store');
 });
test('release media refuses bytes that do not match the snapshotted content hash',async()=>{
 let writes=0;
 const env={PRIVATE_FILES:{
  get:async()=>({arrayBuffer:async()=>Buffer.from('tampered')}),
  put:async()=>{writes++;return {etag:'stored'};},
 }};
 await assert.rejects(
  prepareCreatorReleaseMedia(env,{releaseId:'release'},database([{staged_key:'staged',release_key:'private/release.webp',content_hash:digest}])),
  error=>error.code==='CREATOR_MEDIA_HASH',
 );
 assert.equal(writes,0);
});

test('media reads require the exact active release and never read the public bucket',async()=>{
 const queries=[];let privateReads=0,publicReads=0;
 const env={
  PRIVATE_FILES:{get:async key=>{privateReads++;assert.equal(key,`creator-media/app/rel-app-2-stable-1234/icon/${digest}.webp`);return {body:bytes};}},
  PUBLIC_FILES:{get:async()=>{publicReads++;throw Error('public media access is forbidden');}},
 };
 const withActiveRelease=database([{release_key:`creator-media/app/rel-app-2-stable-1234/icon/${digest}.webp`}],queries);
 const active=await serveCreatorMedia(env,{appId:'app',releaseId:'rel-app-2-stable-1234',slot:'icon',digest},withActiveRelease);
 assert.equal(active.status,200);
 assert.equal(active.headers.get('content-type'),'image/webp');
 assert.equal(await active.text(),bytes.toString());
 assert.match(queries[0].sql,/app_release_pointer/);
 assert.match(queries[0].sql,/suspended/);
 assert.deepEqual(queries[0].args,['app','rel-app-2-stable-1234','icon',digest]);
 const stale=await serveCreatorMedia(env,{appId:'app',releaseId:'rel-app-1-stable-1234',slot:'icon',digest},database([]));
 assert.equal(stale.status,404);
 assert.equal(privateReads,1);
 assert.equal(publicReads,0);
});
