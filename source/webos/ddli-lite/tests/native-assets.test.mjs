import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ossUpload} from '../src/browser/native-asset-upload.mjs';
import {adaptItabAssetUpload,adaptItabCustomIcon,adaptItabAssetWebsite,adaptItabAssetWallpaper} from '../src/itab-2331-assets.mjs';
import {adaptItabWebsitePanel} from '../src/itab-2331-websites.mjs';
import {adaptItabAddIconPanel} from '../src/itab-2331-add-entry.mjs';
import {adaptItabWallpaperPanel} from '../src/itab-2331-wallpapers.mjs';

const original=name=>readFile(new URL('../../../vendor/itab-2.3.31/chunks/'+name,import.meta.url));

test('native upload is unavailable without making legacy or replacement API requests',async()=>{
 const saved=globalThis.fetch;let calls=0;
 try{
  globalThis.fetch=async()=>{calls++;throw Error('unexpected request');};
  await assert.rejects(ossUpload({path:'blog/avatar/a.png',file:new Blob(['image'],{type:'image/png'})}),/暂不可用/);
  assert.equal(calls,0);
 }finally{globalThis.fetch=saved;}
});


test('native replacement and caller seams use the returned public URL',async()=>{
 assert.match(adaptItabAssetUpload().toString(),/export \{ossUpload\} from "\/ddli\.cn\/native-asset-upload.mjs"/);
 const icon=adaptItabCustomIcon(await original('CustomAdd-B29J5Fmj.js')).toString();
 assert.ok(icon.includes('b({path:t,file:H.bolb}).then(async o=>{C.src=o'));
 assert.ok(icon.includes('自定义桌面图标内容'));assert.ok(!icon.includes('自定义iTab桌面图标内容'));
 const website=adaptItabAssetWebsite(adaptItabAddIconPanel(adaptItabWebsitePanel(await original('index-C3xmfr-9.js')))).toString();
 assert.ok(website.includes('u.src=await O({path:a,file:g.bolb})'));
 assert.ok(website.includes('u.src=await O({path:t,file:a})'));
 const wallpaper=adaptItabAssetWallpaper(adaptItabWallpaperPanel(await original('index-CEPrUn3D.js'))).toString();
 assert.ok(wallpaper.includes('a.value.wallpaper.src=r+(r.includes("?")?"&":"?")+"t="+o'));
 assert.ok(wallpaper.includes('a.value.wallpaper.thumb=a.value.wallpaper.src'));
 assert.ok(wallpaper.includes('图片将由该链接的服务提供商提供'));assert.ok(!wallpaper.includes('减轻iTab服务器压力'));
 for(const adapt of [adaptItabCustomIcon,adaptItabAssetWebsite,adaptItabAssetWallpaper])assert.throws(()=>adapt(Buffer.from('changed')),/ITAB_ASSET_UPLOAD_SEAM_CHANGED/);
});
