import test from 'node:test';
import assert from 'node:assert/strict';
import {localizeText, delocalizeText, localizeResponse} from '../src/icon-map.mjs';
import {bingAssetTarget, createBingAssets} from '../src/bing-assets.mjs';
import {createLiveAssets} from '../src/aitab-assets-live.mjs';

test('bing pictures become same-origin addresses, other bing links stay', () => {
  const feed = '{"thumb":"https://cn.bing.com//th?id=OHR.A_1920x1080.jpg&rf=LaDigue&pid=hp&w=360","fullSrc":"https://cn.bing.com//th?id=OHR.A_1920x1080.jpg"}';
  const out = localizeText(feed);
  assert.ok(out.includes('"/bing-assets/th?id=OHR.A_1920x1080.jpg&rf=LaDigue&pid=hp&w=360"'));
  assert.equal(out.includes('cn.bing.com'), false);
  assert.equal(localizeText('https://bing.com/'), 'https://bing.com/');
  assert.equal(localizeText('https://cn.bing.com/images/trending?mkt=zh-CN'), 'https://cn.bing.com/images/trending?mkt=zh-CN');
});

test('saving turns the local picture address back into the upstream one', () => {
  const saved = delocalizeText('{"src":"/bing-assets/th?id=OHR.A_1920x1080.jpg&pid=hp"}');
  assert.equal(saved, '{"src":"https://cn.bing.com/th?id=OHR.A_1920x1080.jpg&pid=hp"}');
  const again = localizeText(saved);
  assert.ok(again.includes('/bing-assets/th?id=OHR.A_1920x1080.jpg&pid=hp'));
});

test('JSON attachments keep their bytes and display DTOs only localize media fields',async()=>{
 const url='https://cn.bing.com/th?id=OHR.B.jpg',snippet=JSON.stringify({src:url,description:url},null,2)+'\n';
 const file=new Response(snippet,{headers:{'Content-Type':'application/json','Content-Disposition':'attachment'}});
 const downloaded=await localizeResponse(file,value=>value);
 assert.equal(await downloaded.text(),snippet);

 const display=await localizeResponse(new Response(snippet,{headers:{'Content-Type':'application/json'}}),value=>value);
 assert.deepEqual(await display.json(),{src:'/bing-assets/th?id=OHR.B.jpg',description:url});
});

test('the proxy only answers the picture path with a plain query', async () => {
  assert.equal(bingAssetTarget('http://x/bing-assets/th?id=a&w=360'), 'https://cn.bing.com/th?id=a&w=360');
  assert.equal(bingAssetTarget('http://x/bing-assets//th?id=a'), 'https://cn.bing.com/th?id=a');
  for (const url of ['http://x/bing-assets/search', 'http://x/bing-assets/th/', 'http://x/bing-assets/th%2F..%2Fx']) {
    assert.equal(bingAssetTarget(url), null, url);
  }
  const seen = [];
  const proxy = createBingAssets({fetchImpl: async url => { seen.push(url); return new Response('jpeg', {status: 200, headers: {'content-type': 'image/jpeg'}}); }});
  const ok = await proxy(new Request('http://x/bing-assets/th?id=a'));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/jpeg');
  assert.equal(seen[0], 'https://cn.bing.com/th?id=a');
  assert.equal((await proxy(new Request('http://x/bing-assets/search'))).status, 404);
  assert.equal((await proxy(new Request('http://x/bing-assets/th', {method: 'POST'}))).status, 405);
});

test('same-origin media gateways are not embeddable application documents',async()=>{
  const fetchImpl=async()=>new Response('<html></html>',{headers:{'content-type':'text/html'}});
  for(const [create,path] of [[createLiveAssets,'/aitab-assets/live/blog/preview.html'],[createBingAssets,'/bing-assets/th?id=a']]){
    const response=await create({fetchImpl})(new Request('https://example.test'+path));
    assert.equal(response.headers.get('Content-Security-Policy'),"sandbox; frame-ancestors 'none'");
    assert.equal(response.headers.get('X-Frame-Options'),'DENY');
  }
});

test('legacy uploaded icons bypass both proxy and browser caches', async () => {
  const gateway = createLiveAssets({proxy:{files:'https://media.example',params:{variant:'resize'}},fetchImpl: async (_url, options) => {
    assert.equal(options.cache, 'no-store');
    return new Response('icon');
  }});
  for (const directory of ['icons-submit', 'user-website-icon-v2']) {
    const response = await gateway(new Request(`https://example.test/aitab-assets/live/${directory}/item.png`));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
});

test('legacy brand URLs with resize queries use local AiTab images', async () => {
  const gateway=createLiveAssets({fetchImpl:()=>{throw Error('unexpected upstream request')}});
  for(const [path,target] of [
    ['icons/itab.svg','/ddli.cn/brand/aitab.svg'],
    ['blog/avatar/default-avatar.png','/ddli.cn/brand/aitab-192.png'],
    ['itab.link/logo/avatar.png','/ddli.cn/brand/aitab-64.png'],
    ['itab.link/logo/logo.svg','/ddli.cn/brand/aitab.svg'],
  ]) {
    const response=await gateway(new Request('https://example.test/aitab-assets/live/'+path+'?w=40'));
    assert.equal(response.status,302);
    assert.equal(response.headers.get('Location'),target);
  }
});

test('live media forwards only the configured transform, without credentials or redirects',async()=>{
 const calls=[];
 const gateway=createLiveAssets({proxy:{files:'https://media.example',params:{variant:'resize'}},
  fetchImpl:async(url,options)=>{calls.push([new URL(url),options]);return new Response('ok')}});
 const asset='https://web.example/aitab-assets/live/icons/sample.png';
 for(const query of ['?token=hidden','?variant=unexpected','?variant=image/resize&variant=image/resize']){
  assert.equal((await gateway(new Request(asset+query))).status,404);
 }
 const result=await gateway(new Request(asset+'?variant=image/resize,w_50',{headers:{Cookie:'fixture=yes'}}));
 assert.equal(result.status,200);
 assert.equal(calls.length,1);
 const [[url,options]]=calls;
 assert.equal(url.origin,'https://media.example');
 assert.equal(url.searchParams.get('resize'),'image/resize,w_50');
 assert.equal(options.redirect,'manual');
 assert.equal(options.credentials,'omit');
 assert.equal(options.headers,undefined);
});

test('live media rejects upstream redirects without returning their location',async()=>{
 const gateway=createLiveAssets({proxy:{files:'https://media.example',params:{variant:'resize'}},
  fetchImpl:async()=>Response.redirect('https://other.example/image.jpg',302)});
 const result=await gateway(new Request('https://web.example/aitab-assets/live/wallpaper/example.jpg'));
 assert.equal(result.status,502);
 assert.equal(result.headers.get('location'),null);
});
