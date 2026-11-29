import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ossUpload} from '../src/browser/native-asset-upload.mjs';
import {adaptItabAssetUpload,adaptItabCustomIcon,adaptItabAssetWebsite,adaptItabAssetWallpaper} from '../src/itab-2331-assets.mjs';
import {adaptItabWebsitePanel} from '../src/itab-2331-websites.mjs';
import {adaptItabAddIconPanel} from '../src/itab-2331-add-entry.mjs';
import {adaptItabWallpaperPanel} from '../src/itab-2331-wallpapers.mjs';

const original=name=>readFile(new URL('../../../vendor/itab-2.3.31/chunks/'+name,import.meta.url));

test('native upload creates a private file and sends signed bytes without session credentials',async()=>{
 const file=new File(['png bytes'],'fixture.png',{type:'image/png'});
 const fileId='e506d3c7-a355-4289-bbf4-6e0cf7e4c9e3';
 const storage='https://local-storage.example.invalid/put?signature=fixture';
 const steps=[
  ['/api/v1/auth/session','GET',{csrfToken:'test-csrf'}],
  ['/api/v1/uploads','POST',{uploadId:'upload-id',mode:'single',put:{url:storage,method:'PUT',headers:{'content-type':'image/png'}}}],
  [storage,'PUT',null],
  ['/api/v1/uploads/upload-id/finalize','POST',{verified:true}],
  ['/api/v1/files','POST',{fileId}],
  [`/api/v1/files/${fileId}/references`,'POST',{referenceId:'reference-id'}],
 ];
 const url=await ossUpload({file},{fetchImpl:async(path,init)=>{
  const [expectedPath, method, data]=steps.shift();
  assert.equal(path,expectedPath);
  assert.equal(init.method,method);
  assert.equal(init.cache,'no-store');
  if(path===storage){
   assert.equal(init.credentials,'omit');
   assert.equal(init.body,file);
   assert.deepEqual(init.headers,{'content-type':'image/png'});
   return new Response(null,{status:200});
  }
  assert.equal(init.credentials,'same-origin');
  if(method==='POST')assert.equal(init.headers['X-CSRF-Token'],'test-csrf');
  if(path==='/api/v1/uploads'){
   const {appId,contentType,sha256,size}=JSON.parse(init.body);
   assert.equal(appId,'desktop-images');
   assert.equal(contentType,'image/png');
   assert.equal(size,file.size);
   assert.match(sha256,/^[a-f0-9]{64}$/);
  }
  if(path.endsWith('/references'))assert.deepEqual(JSON.parse(init.body),{appId:'desktop-images',purpose:'asset'});
  return Response.json({data});
 }});
 assert.equal(url,`/api/v1/files/${fileId}/content`);
 assert.deepEqual(steps,[]);
 await assert.rejects(ossUpload({file:new Blob(['svg'],{type:'image/svg+xml'})},{fetchImpl:()=>assert.fail('unsupported image reached the API')}),/JPG/);
});


test('wallpaper upload offers a private link and keeps existing placement callers isolated',async()=>{
 const upload=adaptItabAssetUpload().toString();
 assert.match(upload,/export \{ossUpload as uploadPrivateImage\} from "\/ddli\.cn\/native-asset-upload.mjs"/);
 assert.match(upload,/function ossUpload\(\)\{throw Error\(/);
 const icon=adaptItabCustomIcon(await original('CustomAdd-B29J5Fmj.js')).toString();
 assert.ok(icon.includes('b({path:t,file:H.bolb}).then(async o=>{C.src=o'));
 assert.ok(icon.includes('自定义桌面图标内容'));assert.ok(!icon.includes('自定义iTab桌面图标内容'));
 const website=adaptItabAssetWebsite(adaptItabAddIconPanel(adaptItabWebsitePanel(await original('index-C3xmfr-9.js')))).toString();
 assert.ok(website.includes('u.src=await O({path:a,file:g.bolb})'));
 assert.ok(website.includes('u.src=await O({path:t,file:a})'));
 const wallpaper=adaptItabAssetWallpaper(adaptItabWallpaperPanel(await original('index-CEPrUn3D.js'))).toString();
 assert.match(wallpaper,/import\{uploadPrivateImage as de\}/);
 assert.match(wallpaper,/await de\(\{file:e.raw\}\);if\(o.value._id===owner\)uploaded.value=\{owner,url\}/);
 assert.match(wallpaper,/href:uploaded.value.url/);
 assert.ok(!wallpaper.includes('a.value.wallpaper.type=4'));
 assert.ok(wallpaper.includes('a.value.wallpaper.src=r.value,a.value.wallpaper.thumb=r.value'));
 assert.ok(wallpaper.includes('图片将由该链接的服务提供商提供'));assert.ok(!wallpaper.includes('减轻iTab服务器压力'));
 for(const adapt of [adaptItabCustomIcon,adaptItabAssetWebsite,adaptItabAssetWallpaper])assert.throws(()=>adapt(Buffer.from('changed')),/ITAB_ASSET_UPLOAD_SEAM_CHANGED/);
});
