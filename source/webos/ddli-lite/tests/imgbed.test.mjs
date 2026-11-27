import test from 'node:test';
import assert from 'node:assert/strict';
import {imgbedConfig,createImgBed} from '../src/imgbed.mjs';
const config=()=>imgbedConfig({DDLI_LITE_IMGBED_ORIGIN:'https://images.example',DDLI_LITE_IMGBED_TOKEN:'secret',DDLI_LITE_IMGBED_CHANNEL:'telegram',DDLI_LITE_IMGBED_CHANNEL_NAME:'default',DDLI_LITE_IMGBED_CHANNEL_NAME_ICON:'icons'});
const json=data=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
test('ImgBed is disabled unless explicitly configured, and requires a secure origin',()=>{
 assert.equal(imgbedConfig({}),null);
 for(const env of [{DDLI_LITE_IMGBED_ORIGIN:'http://images.example',DDLI_LITE_IMGBED_TOKEN:'secret'},{DDLI_LITE_IMGBED_ORIGIN:'https://images.example/path',DDLI_LITE_IMGBED_TOKEN:'secret'},{DDLI_LITE_IMGBED_TOKEN:'secret'}])assert.throws(()=>imgbedConfig(env));
});
test('uploads use server-only authorization, explicit channel and disable upstream retry and compression',async()=>{
 let observed;const gateway=createImgBed(config(),{fetcher:async(url,options)=>{observed={url,options};return json({src:'/file/name.webp'});}});
 assert.deepEqual(await gateway.upload(Buffer.from('image'),'name.webp','icon'),{remotePath:'name.webp',url:'https://images.example/file/name.webp'});
 assert.equal(observed.url.searchParams.get('autoRetry'),'false');assert.equal(observed.url.searchParams.get('serverCompress'),'false');assert.equal(observed.url.searchParams.get('channelName'),'icons');assert.equal(observed.options.headers.Authorization,'Bearer secret');assert.equal(observed.options.redirect,'error');assert.ok(observed.options.signal);
 assert.equal(observed.options.cache,'no-store');assert.equal(observed.options.body.get('file').type,'image/webp');
});
test('rejects invalid responses, traversal and remote failures',async()=>{
 for(const response of [json({src:'/file/../secret'}),json({src:'https://evil.example/file/x'}),json([]),json([{src:'/file/a'},{src:'/file/b'}]),new Response('bad',{status:500})]){
  const gateway=createImgBed(config(),{fetcher:async()=>response});await assert.rejects(gateway.upload(Buffer.from('x'),'x.jpg','icon'),{status:502});
 }
 const gateway=createImgBed(config(),{fetcher:async()=>{throw Error('private upstream detail');}});await assert.rejects(gateway.remove('../secret'),{status:502});await assert.rejects(gateway.list({start:0,count:50,search:''}),{status:502});
});
test('accepts legacy single-element upload responses and maps validated extensions',async()=>{
 for(const [extension,type] of [['png','image/png'],['jpg','image/jpeg'],['jpeg','image/jpeg'],['webp','image/webp'],['gif','image/gif']]){
  const gateway=createImgBed(config(),{fetcher:async(_url,options)=>{assert.equal(options.body.get('file').type,type);return json([{src:'/file/legacy.'+extension}]);}});
  assert.equal((await gateway.upload(Buffer.from('x'),'x.'+extension,'icon')).remotePath,'legacy.'+extension);
 }
});
test('delete accepts only matching successful ImgBed receipts',async()=>{
 const seen=[];const gateway=createImgBed(config(),{fetcher:async(url,options)=>{seen.push({url,options});return json({success:true,fileId:'folder/a.webp',existed:true});}});
 assert.equal(await gateway.remove('folder/a.webp'),true);assert.equal(seen[0].url.pathname,'/api/manage/delete/folder/a.webp');assert.equal(seen[0].options.redirect,'error');
 const wrong=createImgBed(config(),{fetcher:async()=>json({success:true,fileId:'other',existed:true})});await assert.rejects(wrong.remove('a.webp'),{status:502});
});
test('remote list exposes only whitelisted metadata',async()=>{
 const gateway=createImgBed(config(),{fetcher:async()=>json({totalCount:1,files:[{name:'a.webp',metadata:{Channel:'telegram',ChannelName:'a','File-Size':'3',TimeStamp:'1700000000000',token:'secret'}}]})});
 const result=await gateway.list({start:0,count:50,search:''});assert.equal(result.total,1);assert.equal(result.items[0].size,3);assert.equal(JSON.stringify(result).includes('secret'),false);assert.equal(result.items[0].remotePath,'a.webp');
});
