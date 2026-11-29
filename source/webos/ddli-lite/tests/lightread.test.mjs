import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createLightReadAssets} from '../src/lightread-assets.mjs';
const upstream=new URL('../../../apps/lightread/',import.meta.url);
test('LightRead import is pinned and preserves upstream license',async()=>{
 const pin=JSON.parse(await readFile(new URL('UPSTREAM.json',upstream),'utf8'));
 assert.equal(pin.commit,'3f47e05806e5266c8cb3dfc7c5d775a41354b69b');assert.equal(pin.ref,'v2.7.1');
 assert.match(await readFile(new URL('LICENSE',upstream),'utf8'),/GNU AFFERO GENERAL PUBLIC LICENSE/);
});
test('LightRead static handler owns only its prefix and does not serve siblings',async()=>{
 const handle=createLightReadAssets(fileURLToPath(upstream));
 assert.equal(await handle(new Request('http://localhost/dtab/reader/books')),null);
 assert.equal((await handle(new Request('http://localhost/lightread'))).status,302);
 assert.equal((await handle(new Request('http://localhost/lightread/package.json',{method:'POST'}))).status,405);
 assert.equal((await handle(new Request('http://localhost/lightread/%2e%2e%2fprivate.json'))).status,404);
 assert.equal((await handle(new Request('http://localhost/lightread/.gitignore'))).status,404);
 const r=await handle(new Request('http://localhost/lightread/package.json'));assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'application/json');assert.equal((await r.json()).version,'2.7.1');
});
test('LightRead native shell launches static page without legacy bridge requests',async()=>{
 const base=new URL('../src/browser/',import.meta.url);
 const dialog=await readFile(new URL('reader-dialog.mjs',base),'utf8'),content=await readFile(new URL('lightread-content.mjs',base),'utf8'),host=await readFile(new URL('lightread-host.mjs',base),'utf8'),api=await readFile(new URL('reader/reader-api.mjs',base),'utf8');
 assert.match(dialog,/LIGHTREAD_URL/);assert.match(content,/src:this\.frameUrl/);assert.match(host,/LIGHTREAD_URL='\/lightread\/'/);
 assert.doesNotMatch(content+host+api,/['"`]\/dtab\//);
 assert.match(api,/阅读暂不可用/);
});
test('LightRead embedded worker retires offline HTML while keeping its own manifest scope',async()=>{
 const config=await readFile(new URL('vite.config.ts',upstream),'utf8');assert.match(config,/ddliBase = '\/lightread\/'/);assert.match(config,/scope: ddliBase/);assert.match(config,/selfDestroying: ddli \|\|/);assert.match(config,/navigateFallback: null/);assert.match(config,/display: ddli \? 'fullscreen'/);
});
test('LightRead bridge preserves legacy storage and restricts host messages',async()=>{
 const bridge=await readFile(new URL('src/ddli/index.ts',upstream),'utf8');assert.doesNotMatch(bridge,/\/dtab\/reader|indexedDB\.deleteDatabase|clearPersonalCache/);assert.match(bridge,/event\.origin\s*!==\s*location\.origin/);assert.match(bridge,/event\.source\s*!==\s*window\.parent/);assert.match(bridge,/settings\.usageStats = false/);
});
