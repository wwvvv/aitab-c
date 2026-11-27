import test from 'node:test';
import assert from 'node:assert/strict';
import {imageInfo} from '../src/gallery-image.mjs';
import {createGalleryStorage} from '../src/gallery-storage.mjs';

const env={IMGBED_ORIGIN:'https://cloud.aitab.de',IMGBED_CONTROL_TOKEN:'control-'.repeat(8),IMGBED_API_TOKEN:'files-'.repeat(8)};
const req=new Request('http://localhost/');
test('private channel resolution and upload preserve exact bytes without forwarding secrets',async()=>{
 const bytes=new Uint8Array([1,2,3,4]);let uploaded;
 const folder='gallery/owner/photo';
 const storage=createGalleryStorage({env,fetchImpl:async(url,options)=>{const u=new URL(url);if(u.pathname==='/api/aitab/service')return Response.json({code:200,data:{defaultChannel:'telegram',defaultChannelName:'main',channels:[{type:'telegram',name:'main',enabled:true,fields:{}}]}});assert.equal(u.pathname,'/upload');assert.equal(u.searchParams.get('autoRetry'),'false');assert.equal(u.searchParams.get('serverCompress'),'false');assert.equal(u.searchParams.get('uploadFolder'),folder);uploaded=new Uint8Array(await options.body.get('file').arrayBuffer());return Response.json([{src:'/file/'+folder+'/a.png'}]);}});
 const channel=await storage.resolve('','',req);assert.deepEqual(channel,{channel:'telegram',name:'main'});assert.equal(await storage.upload(bytes,'image/png','a.png',channel,folder,req),folder+'/a.png');assert.deepEqual(uploaded,bytes);
});
test('provider cannot return a pointer outside the allocated folder',async()=>{
 const storage=createGalleryStorage({env,fetchImpl:async()=>Response.json([{src:'/file/gallery/somebody-else/a.png'}])});
 await assert.rejects(storage.upload(new Uint8Array([1]),'image/png','x.png',{channel:'telegram',name:'main'},'gallery/owner/photo',req),error=>error.status===502);
});
test('image header parser enforces dimensions and thumbnail-compatible JPEG',()=>{
 const jpeg=new Uint8Array([255,216,255,192,0,7,8,0,1,0,2,255,217]);assert.deepEqual(imageInfo(jpeg),{type:'image/jpeg',width:2,height:1});
 const png=new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,1,0,0,0,1,0,0]);assert.throws(()=>imageInfo(png));assert.throws(()=>imageInfo(new Uint8Array([1,2,3])));
});
