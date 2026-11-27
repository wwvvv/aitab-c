import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ossUpload} from '../src/browser/native-asset-upload.mjs';
import {adaptItabAssetUpload,adaptItabCustomIcon,adaptItabAssetWebsite,adaptItabAssetWallpaper} from '../src/itab-2331-assets.mjs';
import {adaptItabWebsitePanel} from '../src/itab-2331-websites.mjs';
import {adaptItabAddIconPanel} from '../src/itab-2331-add-entry.mjs';
import {adaptItabWallpaperPanel} from '../src/itab-2331-wallpapers.mjs';

const original=name=>readFile(new URL('../../../vendor/itab-2.3.31/chunks/'+name,import.meta.url));
const session=()=>Response.json({code:200,data:{authenticated:true,user:{userId:'owner'},csrfToken:'csrf'}});

test('native upload preserves the object signature and returned URL for each purpose',async()=>{
 const saved=globalThis.fetch,calls=[];
 globalThis.fetch=async(url,options)=>{
  calls.push([url,options]);
  return url==='/dtab/auth/session'?session():Response.json({code:200,data:{item:{url:'https://img.example/public.png'}}});
 };
 try{
  for(const [path,purpose] of [['itab/wallpaper/202601/a.png','wallpaper'],['user-website-icon-v2/a.png','icon'],['icons-submit/a.png','icon'],['blog/avatar/a.png','component'],['itab/temp/app-stock/a.png','component']]){
   const file=new Blob(['image'],{type:'image/png'});
   assert.equal(await ossUpload({path,file}),'https://img.example/public.png');
   const [url,request]=calls.at(-2);
   assert.equal(url,'/dtab/assets');assert.equal(request.method,'POST');
   assert.equal(request.credentials,'same-origin');assert.equal(request.headers['X-Dtab-Client'],'newtab-v1');assert.equal(request.headers['X-Dtab-CSRF'],'csrf');
   assert.equal(request.body.get('purpose'),purpose);assert.equal(request.body.get('file').type,'image/png');
  }
 }finally{globalThis.fetch=saved;}
});

test('unsupported files and unauthenticated or failed requests reject without exposing details',async()=>{
 const saved=globalThis.fetch;let calls=0;
 try{
  globalThis.fetch=async()=>{calls++;return Response.json({code:401},{status:401});};
  await assert.rejects(ossUpload({path:'itab/temp/app-speedtest/a.dat',file:new Blob(['x'])}),/仅支持/);
  await assert.rejects(ossUpload({path:'user-website-icon-v2/a.svg',file:new Blob(['x'],{type:'image/svg+xml'})}),/仅支持/);
  assert.equal(calls,0);
  const file=new Blob(['x'],{type:'image/jpeg'});
  await assert.rejects(ossUpload({path:'blog/avatar/a.jpg',file}),/请先登录/);
  globalThis.fetch=async(url)=>url==='/dtab/auth/session'?session():Response.json({code:500,msg:'sensitive backend detail'},{status:500});
  await assert.rejects(ossUpload({path:'blog/avatar/a.jpg',file}),error=>error.message==='图片上传失败，请稍后重试');
  globalThis.fetch=async()=>{throw Object.assign(Error('Failed to fetch'),{status:401})};
  await assert.rejects(ossUpload({path:'blog/avatar/a.jpg',file}),error=>error.message==='图片上传失败，请稍后重试');
  let sessions=0;
  globalThis.fetch=async(url)=>url==='/dtab/auth/session'?Response.json({code:200,data:{authenticated:true,user:{userId:++sessions===1?'owner':'other'},csrfToken:'csrf'}}):Response.json({code:200,data:{item:{url:'https://img.example/x'}}});
  await assert.rejects(ossUpload({path:'blog/avatar/a.jpg',file}),/登录状态已变化/);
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
