import test from 'node:test';
import assert from 'node:assert/strict';
import {loadAdminAssets} from '../src/admin-assets.mjs';
import {fileURLToPath} from 'node:url';
const origin='http://127.0.0.1:18148';
test('admin built resources stay under admin and enforce origin/method',async()=>{
 const handle=await loadAdminAssets(fileURLToPath(new URL('../../../../artifacts/admin-public/',import.meta.url)),origin);
 const get=(p,method='GET')=>handle(new Request(origin+p,{method}));
 assert.equal(get('/admin').status,308);
 const html=await get('/admin/').text();
 assert.match(html,/DDLI Tab/);
 assert.equal(get('/admin/','HEAD').status,200);
 assert.equal(await get('/admin/','HEAD').text(),'');
 assert.equal(get('/admin/','POST').status,405);
 assert.equal(get('/admin/missing').status,404);
 assert.equal(get('/index.html').status,404);
 assert.equal(handle(new Request('http://wrong.invalid/admin/')).status,403);
 for(const [,asset] of html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)){
  assert.ok(asset.startsWith('/admin/'),asset);
  assert.equal(get(asset).status,200,asset);
 }
 assert.ok(!html.includes('hm.baidu.com'));
});
